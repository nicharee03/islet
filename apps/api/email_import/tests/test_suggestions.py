from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from email_import import claude, google, services
from email_import.models import FailedEmail, HandledEmail, Suggestion, TrackerEmailImport
from progression.models import Milestone
from tracking.models import Item, StageChange, Tracker
from tracking.services import close_item, create_item, create_tracker, move_item

pytestmark = pytest.mark.django_db

BODY = "Thanks for applying to Acme as a Backend engineer. SECRET-BODY-MARKER"


def email(
    gmail_id: str, subject: str = "Thanks for applying", body: str = BODY, day: int = 1
) -> google.Email:
    return google.Email(
        gmail_id=gmail_id,
        subject=subject,
        sender="jobs@acme.example",
        date=datetime(2026, 12, day, 9, 30, tzinfo=UTC),
        snippet=body[:40],
        body=body,
    )


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


def field_id(tracker: Tracker, name: str) -> str:
    return str(tracker.fields.get(name=name).pk)


@pytest.fixture
def gmail(ada: User, monkeypatch: pytest.MonkeyPatch) -> Iterator[dict[str, Any]]:
    """Gmail and Claude, mocked. Ada has agreed to the notice and connected Gmail."""
    conn = services.connection(ada)
    conn.refresh_token = services.encrypt("refresh-secret")
    conn.google_email = "ada@gmail.example"
    conn.notice_agreed_at = timezone.now()
    conn.save()

    state: dict[str, Any] = {"emails": {}, "readings": {}, "queries": [], "read": [], "fail": set()}

    def message_ids(token: str, query: str) -> list[str]:
        state["queries"].append(query)
        return list(reversed(state["emails"]))  # Newest first, like Gmail

    def read(e: google.Email, context: claude.Context) -> Any:
        state["read"].append(e.gmail_id)
        state["context"] = context
        if e.gmail_id in state["fail"]:
            raise claude.ClaudeError("overloaded")
        return state["readings"].get(e.gmail_id)

    monkeypatch.setattr(google, "access_token", lambda refresh: "access")
    monkeypatch.setattr(google, "message_ids", message_ids)
    monkeypatch.setattr(google, "message", lambda token, gmail_id: state["emails"][gmail_id])
    monkeypatch.setattr(claude, "read", read)
    with override_settings(ANTHROPIC_API_KEY="test-key"):
        yield state


def add(state: dict[str, Any], e: google.Email, reading: claude.Reading | None = None) -> None:
    state["emails"][e.gmail_id] = e
    state["readings"][e.gmail_id] = reading


def check(api: APIClient, tracker: Tracker) -> Any:
    return api.post(f"/api/email/trackers/{tracker.pk}/check/")


def listed(api: APIClient, tracker: Tracker) -> list[dict[str, Any]]:
    data: list[dict[str, Any]] = api.get(f"/api/email/trackers/{tracker.pk}/suggestions/").json()
    return data


def test_an_import_suggests_new_items_with_checked_values(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    company, salary = field_id(tracker, "Company"), field_id(tracker, "Salary")
    reading = claude.Reading(
        title="Acme - Backend engineer",
        values={company: "Acme", salary: {"amount": "lots", "currency": "GBP"}},
    )
    add(gmail, email("m1"), reading)

    response = check(api, tracker)

    assert response.status_code == 200
    assert response.json() == {
        "suggested": 1,
        "failed": 0,
        "remaining": 0,
        "needs_reconnect": False,
    }
    [suggestion] = listed(api, tracker)
    assert suggestion["title"] == "Acme - Backend engineer"
    assert suggestion["values"] == {company: "Acme"}  # The bad Salary is dropped
    assert suggestion["subject"] == "Thanks for applying"
    assert suggestion["sender"] == "jobs@acme.example"


def test_email_bodies_are_never_stored(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))

    check(api, tracker)

    for row in Suggestion.objects.values():
        assert "SECRET-BODY-MARKER" not in str(row)
    assert "body" not in {f.name for f in Suggestion._meta.get_fields()}


def test_the_same_email_is_never_suggested_twice(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))

    check(api, tracker)
    second = check(api, tracker)

    assert second.json()["suggested"] == 0
    assert len(listed(api, tracker)) == 1
    assert gmail["read"] == ["m1"]  # Not even read again


def test_a_rejected_suggestion_never_comes_back(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))
    check(api, tracker)
    [suggestion] = listed(api, tracker)

    assert api.delete(f"/api/email/suggestions/{suggestion['id']}/").status_code == 204
    check(api, tracker)

    assert listed(api, tracker) == []


def test_each_tracker_has_its_own_handled_emails(
    ada: User, api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    other = create_tracker(ada, "Other", "job-applications")
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))

    check(api, tracker)
    check(api, other)

    assert len(listed(api, tracker)) == 1
    assert len(listed(api, other)) == 1


def test_a_failed_email_is_tried_again_next_time(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))
    add(gmail, email("m2", day=2), claude.Reading(title="Globex", values={}))
    gmail["fail"].add("m1")

    first = check(api, tracker).json()
    gmail["fail"].clear()
    second = check(api, tracker).json()

    assert (first["suggested"], first["failed"]) == (1, 1)
    assert (second["suggested"], second["failed"]) == (1, 0)
    assert [s["title"] for s in listed(api, tracker)] == ["Acme", "Globex"]  # Oldest email first


def test_emails_about_open_items_or_matching_skip_rules_make_no_suggestion(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    create_item(tracker, "Acme", {field_id(tracker, "Company"): "Acme"})
    add(gmail, email("m1"))  # Claude says it's about an open Item
    add(gmail, email("m2", subject="Your Job Alert: 20 new roles"))

    result = check(api, tracker).json()

    assert result["suggested"] == 0
    assert gmail["read"] == ["m1"]  # The job alert never reaches Claude
    assert gmail["context"].open_items == [
        {"number": 1, "title": "Acme", "stage": "Wishlist", "Company": "Acme", "Role": None}
    ]
    assert HandledEmail.objects.filter(tracker=tracker).count() == 2


def test_the_first_import_looks_back_30_days_and_later_ones_from_the_last(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    before = timezone.now()
    check(api, tracker)
    since = TrackerEmailImport.objects.get(tracker=tracker).since
    check(api, tracker)

    first, second = gmail["queries"]
    assert first.startswith("(subject:")
    first_after = datetime.fromtimestamp(int(first.rsplit("after:", 1)[1]), tz=UTC)
    second_after = datetime.fromtimestamp(int(second.rsplit("after:", 1)[1]), tz=UTC)
    assert abs(first_after - (before - timedelta(days=30))) < timedelta(minutes=1)
    assert abs(second_after - (since - timedelta(days=1))) < timedelta(seconds=1)


def test_an_import_reads_at_most_the_limit_and_leaves_the_rest_for_next_time(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(services, "MAX_EMAILS", 1)
    add(gmail, email("old"), claude.Reading(title="Old", values={}))
    add(gmail, email("new"), claude.Reading(title="New", values={}))

    first = check(api, tracker).json()

    assert (first["suggested"], first["remaining"]) == (1, 1)
    assert gmail["read"] == ["old"]  # Oldest first
    since = TrackerEmailImport.objects.get(tracker=tracker).since
    assert since < timezone.now() - timedelta(days=29)  # Not past the email still to read

    second = check(api, tracker).json()
    assert (second["suggested"], second["remaining"]) == (1, 0)
    assert gmail["read"] == ["old", "new"]


def test_accepting_creates_the_item_with_a_note_linking_to_the_email(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    company = field_id(tracker, "Company")
    add(gmail, email("m1"), claude.Reading(title="Acme", values={company: "Acme"}))
    check(api, tracker)
    [suggestion] = listed(api, tracker)

    response = api.post(f"/api/email/suggestions/{suggestion['id']}/accept/", {}, format="json")

    assert response.status_code == 201
    item = Item.objects.get(pk=response.json()["id"])
    assert (item.title, item.values) == ("Acme", {company: "Acme"})
    [note] = item.notes.all()
    assert "Thanks for applying" in note.text
    assert "01 Dec 2026" in note.text
    assert "https://mail.google.com/mail/?authuser=ada%40gmail.example#all/m1" in note.text
    assert Milestone.objects.filter(item_id=item.pk).exists()
    assert listed(api, tracker) == []


def test_a_suggestion_can_be_edited_then_accepted(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    company, role = field_id(tracker, "Company"), field_id(tracker, "Role")
    add(gmail, email("m1"), claude.Reading(title="Acme", values={company: "Acme"}))
    check(api, tracker)
    [suggestion] = listed(api, tracker)
    url = f"/api/email/suggestions/{suggestion['id']}/accept/"

    bad = api.post(url, {"values": {company: 5}}, format="json")
    good = api.post(
        url, {"title": "Acme - SRE", "values": {company: "Acme", role: "SRE"}}, format="json"
    )

    assert bad.status_code == 400
    assert company in bad.json()["values"]
    assert good.status_code == 201
    assert good.json()["title"] == "Acme - SRE"
    assert good.json()["values"] == {company: "Acme", role: "SRE"}


def test_a_tracker_whose_template_has_no_email_hints_cannot_check_email(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    assert api.get(f"/api/trackers/{tracker.pk}/").json()["email_import"] is True
    Tracker.objects.filter(pk=tracker.pk).update(template="no-such-template")

    assert api.get(f"/api/trackers/{tracker.pk}/").json()["email_import"] is False
    assert check(api, tracker).status_code == 400


def test_checking_needs_the_notice_gmail_and_a_claude_key(
    ada: User, api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    with override_settings(ANTHROPIC_API_KEY=""):
        assert "isn't set up" in check(api, tracker).json()["detail"][0]

    services.disconnect(ada)
    assert "Connect Gmail" in check(api, tracker).json()["detail"][0]


def test_an_expired_gmail_connection_asks_to_reconnect(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    def revoked(refresh: str) -> str:
        raise google.TokenRevoked

    monkeypatch.setattr(google, "access_token", revoked)

    assert check(api, tracker).json()["needs_reconnect"] is True


def test_users_only_ever_see_their_own_suggestions(
    grace: User, tracker: Tracker, gmail: dict[str, Any], api: APIClient
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))
    check(api, tracker)
    [suggestion] = listed(api, tracker)
    other = APIClient()
    other.force_login(grace)

    assert other.post(f"/api/email/trackers/{tracker.pk}/check/").status_code == 404
    assert other.get(f"/api/email/trackers/{tracker.pk}/suggestions/").status_code == 404
    assert other.post(f"/api/email/suggestions/{suggestion['id']}/accept/").status_code == 404
    assert other.delete(f"/api/email/suggestions/{suggestion['id']}/").status_code == 404
    assert Suggestion.objects.count() == 1


def test_signed_out_users_cannot_use_suggestions(tracker: Tracker) -> None:
    anon = APIClient()

    assert anon.post(f"/api/email/trackers/{tracker.pk}/check/").status_code == 403
    assert anon.get(f"/api/email/trackers/{tracker.pk}/suggestions/").status_code == 403


def test_an_email_that_keeps_failing_is_given_up_on(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))
    gmail["fail"].add("m1")

    results = [check(api, tracker).json()["failed"] for _ in range(4)]

    assert results == [1, 1, 0, 0]  # The third failure gives up; it isn't read a fourth time
    assert gmail["read"] == ["m1", "m1", "m1"]
    assert not FailedEmail.objects.exists()
    assert TrackerEmailImport.objects.get(tracker=tracker).since > timezone.now() - timedelta(
        minutes=1
    )


def test_another_gmail_account_starts_from_the_lookback(
    ada: User, api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))
    check(api, tracker)
    conn = services.connection(ada)
    conn.google_email = "ada.other@gmail.example"
    conn.save()
    add(gmail, email("m2"), claude.Reading(title="Globex", values={}))

    before = timezone.now()
    check(api, tracker)

    after = datetime.fromtimestamp(int(gmail["queries"][-1].rsplit("after:", 1)[1]), tz=UTC)
    assert abs(after - (before - timedelta(days=30))) < timedelta(minutes=1)
    globex = Suggestion.objects.get(title="Globex")
    accepted = api.post(f"/api/email/suggestions/{globex.pk}/accept/", {}, format="json")
    note = Item.objects.get(pk=accepted.json()["id"]).notes.get()
    assert "authuser=ada.other%40gmail.example#all/m2" in note.text


def test_a_suggestion_is_only_accepted_once(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))
    check(api, tracker)
    suggestion = Suggestion.objects.get()

    first = services.accept(suggestion)
    with pytest.raises(Suggestion.DoesNotExist):
        services.accept(suggestion)  # A stale copy, as a second request would hold

    assert Item.objects.filter(tracker=tracker).count() == 1
    assert first.title == "Acme"


def test_claude_being_unavailable_stops_the_check_and_blames_no_email(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    add(gmail, email("m1"), claude.Reading(title="Acme", values={}))
    add(gmail, email("m2", day=2), claude.Reading(title="Globex", values={}))

    def unavailable(e: google.Email, context: Any) -> Any:
        gmail["read"].append(e.gmail_id)
        raise claude.ClaudeUnavailable("Your Claude account has no credit left.")

    monkeypatch.setattr(claude, "read", unavailable)
    responses = [check(api, tracker) for _ in range(4)]

    assert {r.status_code for r in responses} == {502}
    assert responses[0].json() == {"detail": ["Your Claude account has no credit left."]}
    assert not FailedEmail.objects.exists()
    assert not HandledEmail.objects.exists()  # Nothing given up on
    assert not TrackerEmailImport.objects.filter(since__gt=timezone.now() - timedelta(days=29))


def stage(tracker: Tracker, name: str) -> Any:
    return tracker.stages.get(name=name)


def outcome(tracker: Tracker, label: str) -> Any:
    return tracker.outcomes.get(label=label)


def suggest(api: APIClient, tracker: Tracker, gmail: dict[str, Any], reading: Any) -> Any:
    add(gmail, email("m1", subject="Interview invitation"), reading)
    check(api, tracker)
    return Suggestion.objects.filter(gmail_id="m1").first()


def accept(api: APIClient, suggestion: Any, body: dict[str, Any] | None = None) -> Any:
    return api.post(f"/api/email/suggestions/{suggestion.pk}/accept/", body or {}, format="json")


def test_import_gives_claude_the_open_items_and_the_templates_signals(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    create_item(tracker, "Acme", {})
    add(gmail, email("m1"))

    check(api, tracker)

    context = gmail["context"]
    assert context.open_items[0]["stage"] == "Wishlist"
    assert ("an interview is offered or arranged", stage(tracker, "Interview")) in (
        context.stage_signals
    )
    assert [o.label for _, o in context.outcome_signals] == ["Rejected"]


def test_an_accepted_move_is_recorded_at_the_emails_date(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    item = create_item(tracker, "Acme", {})
    StageChange.objects.filter(item=item).update(at=datetime(2026, 11, 1, tzinfo=UTC))
    interview = stage(tracker, "Interview")
    suggestion = suggest(
        api, tracker, gmail, claude.Reading(kind="move", item_id=item.pk, stage_id=interview.pk)
    )
    [listed_one] = listed(api, tracker)
    assert listed_one["kind"] == "move"
    assert (listed_one["item_title"], listed_one["stage_name"]) == ("Acme", "Interview")
    assert (listed_one["needs_item"], listed_one["no_longer_applies"]) == (False, None)

    response = accept(api, suggestion)

    assert response.status_code == 201
    item.refresh_from_db()
    assert item.stage == interview
    change = StageChange.objects.filter(item=item).latest("at")
    assert change.at == datetime(2026, 12, 1, 9, 30, tzinfo=UTC)
    assert "Interview invitation" in item.notes.get().text
    assert Milestone.objects.filter(item_id=item.pk, stage_id=interview.pk).count() == 1


def test_a_move_is_never_dated_before_the_items_last_change(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    item = create_item(tracker, "Acme", {})  # Created now, after the email
    interview = stage(tracker, "Interview")
    suggestion = suggest(
        api, tracker, gmail, claude.Reading(kind="move", item_id=item.pk, stage_id=interview.pk)
    )

    accept(api, suggestion)

    first, last = StageChange.objects.filter(item=item).order_by("at", "id")
    assert last.to_stage == interview
    assert last.at >= first.at


def test_a_stage_reached_before_earns_no_second_milestone(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    item = create_item(tracker, "Acme", {})
    interview = stage(tracker, "Interview")
    move_item(item, interview)
    move_item(item, stage(tracker, "Applied"))
    suggestion = suggest(
        api, tracker, gmail, claude.Reading(kind="move", item_id=item.pk, stage_id=interview.pk)
    )

    assert accept(api, suggestion).status_code == 201
    assert Milestone.objects.filter(item_id=item.pk, stage_id=interview.pk).count() == 1


def test_a_close_suggestion_closes_the_item_with_the_templates_outcome(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    item = create_item(tracker, "Acme", {})
    rejected = outcome(tracker, "Rejected")
    suggestion = suggest(
        api, tracker, gmail, claude.Reading(kind="close", item_id=item.pk, outcome_id=rejected.pk)
    )
    assert listed(api, tracker)[0]["outcome_label"] == "Rejected"

    assert accept(api, suggestion).status_code == 201

    item.refresh_from_db()
    assert (item.outcome, item.closed_at is not None) == (rejected, True)


def test_an_unsure_match_asks_the_user_to_pick_the_item(
    ada: User, grace: User, api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    item = create_item(tracker, "Acme", {})
    others = create_item(create_tracker(grace, "Grace's", "job-applications"), "Theirs", {})
    interview = stage(tracker, "Interview")
    suggestion = suggest(
        api, tracker, gmail, claude.Reading(kind="move", item_id=None, stage_id=interview.pk)
    )
    assert listed(api, tracker)[0]["needs_item"] is True

    unpicked = accept(api, suggestion)
    not_mine = accept(api, suggestion, {"item": others.pk})
    picked = accept(api, suggestion, {"item": item.pk})

    assert (unpicked.status_code, unpicked.json()) == (
        400,
        {"item": ["Pick the Item this email is about."]},
    )
    assert not_mine.status_code == 400
    assert picked.status_code == 201
    item.refresh_from_db()
    assert item.stage == interview


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ("close", "Its Item is already closed."),
        ("delete", "Its Item was deleted."),
        ("past", "Its Item has already reached Interview."),
    ],
)
def test_a_stale_suggestion_cannot_be_accepted_only_dismissed(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any], change: str, reason: str
) -> None:
    item = create_item(tracker, "Acme", {})
    interview = stage(tracker, "Interview")
    suggestion = suggest(
        api, tracker, gmail, claude.Reading(kind="move", item_id=item.pk, stage_id=interview.pk)
    )
    if change == "close":
        close_item(item, outcome(tracker, "Rejected"))
    elif change == "delete":
        item.delete()
    else:
        move_item(item, stage(tracker, "Offer"))

    assert listed(api, tracker)[0]["no_longer_applies"] == reason
    response = accept(api, suggestion)
    assert response.status_code == 400
    assert response.json() == {"detail": [f"This Suggestion no longer applies. {reason}"]}
    assert api.delete(f"/api/email/suggestions/{suggestion.pk}/").status_code == 204


@pytest.mark.django_db(transaction=True)
def test_accepting_works_outside_a_test_transaction(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    """As in a real request: accept locks rows, which needs its own transaction."""
    item = create_item(tracker, "Acme", {})
    add(gmail, email("m1"), claude.Reading(title="Globex", values={}))
    rejected = outcome(tracker, "Rejected")
    add(
        gmail,
        email("m2", day=2),
        claude.Reading(kind="close", item_id=item.pk, outcome_id=rejected.pk),
    )
    check(api, tracker)

    for suggestion in Suggestion.objects.all():
        assert accept(api, suggestion).status_code == 201


def test_an_accepted_task_suggestion_adds_the_task_and_a_note(
    api: APIClient, ada: User, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    ada.time_zone = "Asia/Bangkok"
    ada.save()
    item = create_item(tracker, "Acme", {})
    due = datetime(2026, 12, 15, 8, 0, tzinfo=UTC)
    suggestion = suggest(
        api,
        tracker,
        gmail,
        claude.Reading(kind="task", title="Interview", item_id=item.pk, due_at=due),
    )
    assert gmail["context"].time_zone == "Asia/Bangkok"
    [listed_one] = listed(api, tracker)
    assert (listed_one["kind"], listed_one["title"], listed_one["no_longer_applies"]) == (
        "task",
        "Interview",
        None,
    )

    assert accept(api, suggestion).status_code == 201

    task = item.tasks.get(title="Interview")
    assert (task.due_at, task.due_date) == (due, None)
    assert "Interview invitation" in item.notes.get().text


def test_a_task_suggestion_on_a_closed_item_no_longer_applies(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    item = create_item(tracker, "Acme", {})
    suggestion = suggest(
        api,
        tracker,
        gmail,
        claude.Reading(kind="task", title="Test", item_id=item.pk, due_date=date(2026, 12, 20)),
    )
    close_item(item, outcome(tracker, "Rejected"))

    assert accept(api, suggestion).status_code == 400
    assert not item.tasks.filter(title="Test").exists()


def test_a_dated_interview_email_suggests_the_move_and_the_task(
    api: APIClient, tracker: Tracker, gmail: dict[str, Any]
) -> None:
    item = create_item(tracker, "Acme", {})
    interview = stage(tracker, "Interview")
    task = claude.Reading(
        kind="task", title="Interview", item_id=item.pk, due_date=date(2026, 12, 15)
    )
    suggest(
        api,
        tracker,
        gmail,
        claude.Reading(kind="move", item_id=item.pk, stage_id=interview.pk, task=task),
    )

    assert [s["kind"] for s in listed(api, tracker)] == ["move", "task"]
