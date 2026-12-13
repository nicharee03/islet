import base64
import contextlib
import hashlib
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts.models import User
from email_import import claude, google
from email_import.models import (
    FailedEmail,
    GmailConnection,
    HandledEmail,
    Suggestion,
    SuggestionKind,
    TrackerEmailImport,
)
from tracking import services as tracking
from tracking.models import Field, Item, Note, Task, Tracker


def _fernet() -> Fernet:
    # shortcut: the key is derived from SECRET_KEY, so rotating it means users reconnect;
    # give it its own secret once there's a deployment.
    digest = hashlib.sha256(f"islet-gmail-token:{settings.SECRET_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt(token: str) -> str:
    return _fernet().decrypt(token.encode()).decode()


def connection(user: User) -> GmailConnection:
    conn, _ = GmailConnection.objects.get_or_create(user=user)
    return conn


def finish_connect(user: User, code: str) -> GmailConnection:
    """Stores the refresh token from Google's redirect, encrypted."""
    tokens = google.exchange_code(code)
    refresh = tokens.get("refresh_token")
    if not refresh:
        raise google.GoogleError("Google didn't return a refresh token")
    conn = connection(user)
    conn.refresh_token = encrypt(refresh)
    conn.google_email = google.profile_email(tokens["access_token"])
    conn.connected_at = timezone.now()
    conn.needs_reconnect = False
    conn.save()
    return conn


def disconnect(user: User) -> GmailConnection:
    """Deletes the token. Revoking it at Google is best effort: it's gone here either way."""
    conn = connection(user)
    if conn.refresh_token:
        with contextlib.suppress(google.GoogleError, InvalidToken):
            google.revoke(decrypt(conn.refresh_token))
    conn.refresh_token = ""
    conn.google_email = ""
    conn.connected_at = None
    conn.needs_reconnect = False
    conn.save()
    return conn


def agree_to_notice(user: User) -> GmailConnection:
    conn = connection(user)
    if conn.notice_agreed_at is None:
        conn.notice_agreed_at = timezone.now()
        conn.save(update_fields=["notice_agreed_at"])
    return conn


def access_for_import(user: User) -> str | None:
    """The access token an import uses, or None when the user must reconnect.

    Refuses until the user has agreed to the notice and connected Gmail.
    """
    conn = connection(user)
    if conn.notice_agreed_at is None:
        raise ValidationError("Agree to the notice before importing email.")
    if not conn.connected:
        raise ValidationError("Connect Gmail before importing email.")
    try:
        return google.access_token(decrypt(conn.refresh_token))
    except (google.TokenRevoked, InvalidToken):
        conn.needs_reconnect = True
        conn.save(update_fields=["needs_reconnect"])
        return None


LOOKBACK = timedelta(days=30)  # How far back a Tracker's first import looks
OVERLAP = timedelta(days=1)  # Gmail's after: can round to the day; handled emails are skipped
MAX_EMAILS = 50  # Per import, so one check finishes within a request; the rest wait
READERS = 8  # Emails read at once; each waits on Gmail and Claude, not on Islet
MAX_ATTEMPTS = 3  # An email that fails this often is given up on
MAX_OPEN_ITEMS = 200  # Open Items shown to Claude for matching, most recently changed first


@dataclass(frozen=True)
class ImportResult:
    suggested: int
    failed: int
    remaining: int  # New emails left for the next import, past the per-import limit
    needs_reconnect: bool


def _checked(fields: list[Field], values: dict[str, Any]) -> dict[str, Any]:
    """Field values that pass their Field's checks. Bad ones are dropped, not guessed."""
    cleaned: dict[str, Any] = {}
    for key, value in values.items():
        with contextlib.suppress(ValidationError):
            cleaned |= tracking.clean_values(fields, {key: value})
    return cleaned


def _skipped(phrases: tuple[str, ...], email: google.Email) -> bool:
    text = f"{email.subject} {email.snippet} {email.body}".lower()
    return any(phrase in text for phrase in phrases)


# shortcut: runs inside the request, so a big first import keeps the user waiting; move it
# to a background job if imports get slow.
def check_email(tracker: Tracker) -> ImportResult:
    """Reads the Tracker's new matching emails and saves a Suggestion for each new Item.

    An email is marked handled only once its Suggestion is saved, so one that fails is
    read again next time.
    """
    hints = tracking.email_hints(tracker)
    if hints is None:
        raise ValidationError("This Tracker's Template doesn't read email.")
    if not claude.configured():
        raise ValidationError("Reading email isn't set up on this server.")
    token = access_for_import(tracker.user)
    if token is None:
        return ImportResult(suggested=0, failed=0, remaining=0, needs_reconnect=True)

    account = connection(tracker.user).google_email
    started = timezone.now()
    cursor = TrackerEmailImport.objects.filter(tracker=tracker, account=account).first()
    since = cursor.since - OVERLAP if cursor else started - LOOKBACK
    ids = google.message_ids(token, f"({hints.search}) after:{int(since.timestamp())}")
    handled = set(
        HandledEmail.objects.filter(tracker=tracker, gmail_id__in=ids).values_list(
            "gmail_id", flat=True
        )
    )
    new_ids = [i for i in reversed(ids) if i not in handled]  # Oldest first
    batch = new_ids[:MAX_EMAILS]

    fields = list(tracker.fields.all())
    shown = [f for f in fields if f.name in hints.match_fields]
    items = list(
        tracker.items.filter(closed_at=None)
        .select_related("stage")
        .order_by("-updated_at")[:MAX_OPEN_ITEMS]
    )
    # Signals name Stages and Outcomes as the Template did; ones since renamed are skipped.
    stages = {s.name: s for s in tracker.stages.all()}
    outcomes = {o.label: o for o in tracker.outcomes.all()}
    context = claude.Context(
        fields=fields,
        open_items=[
            {"number": n, "title": item.title, "stage": item.stage.name}
            | {f.name: item.values.get(str(f.pk)) for f in shown}
            for n, item in enumerate(items, 1)
        ],
        item_ids=[item.pk for item in items],
        stage_signals=[
            (s.signal, stages[s.stage]) for s in hints.stage_signals if s.stage in stages
        ],
        outcome_signals=[
            (s.signal, outcomes[s.outcome]) for s in hints.outcome_signals if s.outcome in outcomes
        ],
        time_zone=tracker.user.time_zone,
    )

    def read(gmail_id: str) -> tuple[google.Email, claude.Reading | None]:
        email = google.message(token, gmail_id)
        if _skipped(hints.skip_if_contains, email):
            return email, None
        return email, claude.read(email, context)

    suggested = failed = 0
    unavailable: claude.ClaudeUnavailable | None = None
    with ThreadPoolExecutor(READERS) as pool:
        for gmail_id, future in zip(batch, [pool.submit(read, i) for i in batch], strict=True):
            try:
                email, reading = future.result()
            except claude.ClaudeUnavailable as e:
                unavailable = e  # Not this email's fault, so it counts no attempt
                pool.shutdown(wait=False, cancel_futures=True)
                break
            except (google.GoogleError, claude.ClaudeError, KeyError, ValueError):
                if _give_up(tracker, gmail_id):
                    continue
                failed += 1
                continue
            try:
                with transaction.atomic():
                    HandledEmail.objects.create(tracker=tracker, gmail_id=gmail_id)
                    FailedEmail.objects.filter(tracker=tracker, gmail_id=gmail_id).delete()
                    # A move or close can bring a Task from the same email.
                    readings = [reading, reading.task] if reading else []
                    for reading in filter(None, readings):
                        Suggestion.objects.create(
                            tracker=tracker,
                            gmail_id=gmail_id,
                            account=account,
                            subject=email.subject,
                            sender=email.sender,
                            email_date=email.date,
                            kind=reading.kind,
                            title=reading.title,
                            values=_checked(fields, reading.values),
                            item_id=reading.item_id,
                            matched=reading.item_id is not None,
                            stage_id=reading.stage_id,
                            outcome_id=reading.outcome_id,
                            due_at=reading.due_at,
                            due_date=reading.due_date,
                        )
                        suggested += 1
            except IntegrityError:
                continue  # Another import handled it at the same time

    if unavailable:
        raise unavailable  # The cursor stays put, so the next check reads these emails again
    remaining = len(new_ids) - len(batch)
    if not failed and not remaining:
        since = started
    elif cursor:
        since = cursor.since  # Not past emails still to read
    # Saved even on a first import with emails left, so its window doesn't slide past them.
    TrackerEmailImport.objects.update_or_create(
        tracker=tracker, defaults={"since": since, "account": account}
    )
    return ImportResult(
        suggested=suggested, failed=failed, remaining=remaining, needs_reconnect=False
    )


def _give_up(tracker: Tracker, gmail_id: str) -> bool:
    """Counts a failed attempt. After too many, marks the email handled and returns True."""
    failure, _ = FailedEmail.objects.get_or_create(tracker=tracker, gmail_id=gmail_id)
    failure.attempts += 1
    if failure.attempts < MAX_ATTEMPTS:
        failure.save(update_fields=["attempts"])
        return False
    with transaction.atomic():
        failure.delete()
        HandledEmail.objects.get_or_create(tracker=tracker, gmail_id=gmail_id)
    return True


def gmail_link(account: str, gmail_id: str) -> str:
    query = f"?{urllib.parse.urlencode({'authuser': account})}" if account else ""
    return f"https://mail.google.com/mail/{query}#all/{urllib.parse.quote(gmail_id, safe='')}"


def stale_reason(suggestion: Suggestion, item: Item | None = None) -> str | None:
    """Why a move, close or Task no longer applies to its Item, or None if it still does.

    `item` is the one the user picked, when Claude wasn't sure.
    """
    if suggestion.kind == SuggestionKind.NEW_ITEM:
        return None
    if item is None and suggestion.matched:
        item = suggestion.item
        if item is None:
            return "Its Item was deleted."
    if item is None:
        return None  # Waiting for the user to pick one
    if item.closed_at is not None:
        return "Its Item is already closed."
    if suggestion.kind == SuggestionKind.MOVE:
        stage = suggestion.stage
        if stage is None or stage.hidden_at is not None:
            return "Its Stage was deleted."
        if item.stage.position >= stage.position:
            return f"Its Item has already reached {stage.name}."
    elif suggestion.kind == SuggestionKind.CLOSE and suggestion.outcome is None:
        return "Its Outcome was deleted."
    return None


@transaction.atomic
def accept(
    suggestion: Suggestion,
    title: str | None = None,
    values: dict[str, Any] | None = None,
    item: Item | None = None,
) -> Item:
    """Accepts a Suggestion, with any edits, and adds a Note linking to its email.

    A new Item is created; a move or close changes the matched Item, or the one the user
    picked if Claude wasn't sure. Raises Suggestion.DoesNotExist if it was accepted or
    rejected meanwhile, and ValidationError if it no longer applies.
    """
    suggestion = Suggestion.objects.select_for_update().get(pk=suggestion.pk)
    tracker = suggestion.tracker
    if suggestion.kind == SuggestionKind.NEW_ITEM:
        if values is None:
            # Fields may have changed since the Suggestion was made.
            values = _checked(list(tracker.fields.all()), suggestion.values)
        item = tracking.create_item(tracker, title or suggestion.title, values)
    else:
        if suggestion.matched:
            item = suggestion.item
        elif item is None:
            raise ValidationError({"item": ["Pick the Item this email is about."]})
        elif item.tracker_id != tracker.pk:
            raise ValidationError({"item": ["This Item belongs to another Tracker."]})
        if item is not None:
            # Locked, so a change made meanwhile (closing it in another tab) is seen.
            item = Item.objects.select_for_update().filter(pk=item.pk).first()
            if item is None and not suggestion.matched:
                raise ValidationError({"item": ["There is no such Item."]})
        reason = stale_reason(suggestion, item) or (
            "Its Item was deleted." if item is None else None
        )
        if reason or item is None:  # A gone Item always has a reason
            raise ValidationError({"detail": [f"This Suggestion no longer applies. {reason}"]})
        if suggestion.kind == SuggestionKind.MOVE and suggestion.stage:
            item = tracking.move_item(item, suggestion.stage, at=suggestion.email_date)
        elif suggestion.kind == SuggestionKind.TASK:
            Task.objects.create(
                item=item,
                title=suggestion.title,
                due_at=suggestion.due_at,
                due_date=suggestion.due_date,
            )
        elif suggestion.outcome:
            item = tracking.close_item(item, suggestion.outcome)
    received = timezone.localtime(suggestion.email_date).strftime("%d %b %Y")
    Note.objects.create(
        item=item,
        text=(
            f"From email: {suggestion.subject or '(no subject)'}\n"
            f"Received {received} from {suggestion.sender}\n"
            f"{gmail_link(suggestion.account, suggestion.gmail_id)}"
        ),
    )
    suggestion.delete()
    return item


def reject(suggestion: Suggestion) -> None:
    """Removes the Suggestion for good. Its email stays handled, so it never comes back."""
    suggestion.delete()
