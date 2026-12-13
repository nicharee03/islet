import json
import math
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from enum import StrEnum
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from progression import services as milestones
from tracking.models import (
    CHOICE_TYPES,
    MAX_STAGES,
    Field,
    FieldType,
    Item,
    Outcome,
    OutcomeKind,
    Stage,
    StageChange,
    Task,
    Tracker,
)

TEMPLATE_DIR = Path(__file__).parent / "template_files"


class TemplateError(Exception):
    """A Template file is missing or malformed."""


@dataclass(frozen=True)
class TemplateField:
    name: str
    type: FieldType
    choices: tuple[str, ...] = ()


@dataclass(frozen=True)
class TemplateOutcome:
    label: str
    kind: OutcomeKind


@dataclass(frozen=True)
class StageSignal:
    signal: str  # What an email says, in words Claude reads
    stage: str


@dataclass(frozen=True)
class OutcomeSignal:
    signal: str
    outcome: str


@dataclass(frozen=True)
class EmailHints:
    """How Email import finds and reads emails for a Tracker made from this Template."""

    search: str  # A Gmail search filter
    skip_if_contains: tuple[str, ...]  # Lowercase phrases; an email containing one is skipped
    match_fields: tuple[str, ...]  # Field names Claude sees for open Items, to match emails
    stage_signals: tuple[StageSignal, ...] = ()  # Emails that move an Item to a Stage
    outcome_signals: tuple[OutcomeSignal, ...] = ()  # Emails that close an Item


@dataclass(frozen=True)
class Template:
    slug: str
    name: str
    stages: tuple[str, ...]
    fields: tuple[TemplateField, ...]
    outcomes: tuple[TemplateOutcome, ...]
    default_tasks: tuple[dict[str, str], ...]
    email: EmailHints | None = None


def template_slugs() -> list[str]:
    return sorted(path.stem for path in TEMPLATE_DIR.glob("*.json"))


def load_template(slug: str) -> Template:
    # Checked against the files that exist, so a slug can never reach outside the folder.
    if slug not in template_slugs():
        raise TemplateError(f"There is no Template called {slug!r}.")
    try:
        data = json.loads((TEMPLATE_DIR / f"{slug}.json").read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise TemplateError(f"Template {slug!r} is not valid JSON: {e}") from e
    return parse_template(slug, data)


def parse_template(slug: str, data: Any) -> Template:
    """Validates a Template's data, saying exactly what is wrong if it is malformed."""

    def fail(message: str) -> TemplateError:
        return TemplateError(f"Template {slug!r}: {message}")

    def obj(
        value: Any, where: str, required: set[str], optional: frozenset[str] = frozenset()
    ) -> dict[str, Any]:
        if not isinstance(value, dict):
            raise fail(f"{where} must be an object.")
        if missing := required - value.keys():
            raise fail(f"{where} is missing {', '.join(sorted(missing))}.")
        if unknown := value.keys() - required - optional:
            raise fail(f"{where} has unknown keys: {', '.join(sorted(unknown))}.")
        return value

    def text(value: Any, where: str) -> str:
        if not isinstance(value, str) or not value.strip():
            raise fail(f"{where} must be a non-empty string.")
        return value

    def unique_texts(values: Any, where: str) -> tuple[str, ...]:
        if not isinstance(values, list):
            raise fail(f"{where} must be a list.")
        items = tuple(text(v, f"{where}[{i}]") for i, v in enumerate(values))
        if len(set(items)) != len(items):
            raise fail(f"{where} has duplicates.")
        return items

    def items(value: Any, where: str) -> list[Any]:
        if not isinstance(value, list):
            raise fail(f"{where} must be a list.")
        return value

    def named(value: Any, names: set[str], kind: str, where: str) -> str:
        if value not in names:
            raise fail(f"{where} names no {kind} called {value!r}.")
        return str(value)

    data = obj(
        data,
        "The Template",
        {"name", "stages", "fields", "outcomes", "default_tasks"},
        frozenset({"email"}),
    )

    stages = unique_texts(data["stages"], "stages")
    if not 1 <= len(stages) <= MAX_STAGES:
        raise fail(f"stages must have between 1 and {MAX_STAGES} entries, not {len(stages)}.")

    fields = []
    for i, raw in enumerate(items(data["fields"], "fields")):
        where = f"fields[{i}]"
        field = obj(raw, where, {"name", "type"}, frozenset({"choices"}))
        if field["type"] not in FieldType.values:
            raise fail(f"{where} has unknown type {field['type']!r}.")
        field_type = FieldType(field["type"])
        if field_type in CHOICE_TYPES:
            choices = unique_texts(field.get("choices"), f"{where}.choices")
            if not choices:
                raise fail(f"{where}.choices must not be empty.")
        elif "choices" in field:
            raise fail(f"{where} has choices, but only choice Fields can.")
        else:
            choices = ()
        fields.append(TemplateField(text(field["name"], f"{where}.name"), field_type, choices))
    if len({f.name for f in fields}) != len(fields):
        raise fail("fields has duplicate names.")

    outcomes = []
    for i, raw in enumerate(items(data["outcomes"], "outcomes")):
        where = f"outcomes[{i}]"
        outcome = obj(raw, where, {"label", "kind"})
        if outcome["kind"] not in OutcomeKind.values:
            raise fail(f"{where} has unknown kind {outcome['kind']!r}.")
        outcomes.append(
            TemplateOutcome(text(outcome["label"], f"{where}.label"), OutcomeKind(outcome["kind"]))
        )
    if not outcomes:
        raise fail("outcomes must not be empty.")

    default_tasks = tuple(
        {"title": text(obj(raw, f"default_tasks[{i}]", {"title"})["title"], f"default_tasks[{i}]")}
        for i, raw in enumerate(items(data["default_tasks"], "default_tasks"))
    )

    email = None
    if "email" in data:
        raw = obj(
            data["email"],
            "email",
            {"search", "skip_if_contains", "match_fields"},
            frozenset({"stage_signals", "outcome_signals"}),
        )
        names = {f.name for f in fields}
        match_fields = unique_texts(raw["match_fields"], "email.match_fields")
        for name in match_fields:
            if name not in names:
                raise fail(f"email.match_fields names no Field called {name!r}.")
        email = EmailHints(
            search=text(raw["search"], "email.search"),
            skip_if_contains=tuple(
                p.lower() for p in unique_texts(raw["skip_if_contains"], "email.skip_if_contains")
            ),
            match_fields=match_fields,
            stage_signals=tuple(
                StageSignal(
                    text(sig["signal"], f"email.stage_signals[{i}].signal"),
                    named(sig["stage"], set(stages), "Stage", f"email.stage_signals[{i}]"),
                )
                for i, raw_sig in enumerate(items(raw.get("stage_signals", []), "stage_signals"))
                if (sig := obj(raw_sig, f"email.stage_signals[{i}]", {"signal", "stage"}))
            ),
            outcome_signals=tuple(
                OutcomeSignal(
                    text(sig["signal"], f"email.outcome_signals[{i}].signal"),
                    named(
                        sig["outcome"],
                        {o.label for o in outcomes},
                        "Outcome",
                        f"email.outcome_signals[{i}]",
                    ),
                )
                for i, raw_sig in enumerate(
                    items(raw.get("outcome_signals", []), "outcome_signals")
                )
                if (sig := obj(raw_sig, f"email.outcome_signals[{i}]", {"signal", "outcome"}))
            ),
        )

    return Template(
        slug=slug,
        name=text(data["name"], "name"),
        stages=stages,
        fields=tuple(fields),
        outcomes=tuple(outcomes),
        default_tasks=default_tasks,
        email=email,
    )


def email_hints(tracker: Tracker) -> EmailHints | None:
    """The email hints of the Template a Tracker was made from, if it has any."""
    try:
        return load_template(tracker.template).email
    except TemplateError:
        return None


@transaction.atomic
def create_tracker(user: User, name: str, template_slug: str) -> Tracker:
    """Creates a Tracker with its own copy of a Template's Stages, Fields and Outcomes."""
    template = load_template(template_slug)
    tracker = Tracker.objects.create(
        user=user, name=name, template=template.slug, default_tasks=list(template.default_tasks)
    )
    Stage.objects.bulk_create(
        Stage(tracker=tracker, name=stage, position=i) for i, stage in enumerate(template.stages)
    )
    Field.objects.bulk_create(
        Field(tracker=tracker, name=f.name, type=f.type, choices=list(f.choices), position=i)
        for i, f in enumerate(template.fields)
    )
    Outcome.objects.bulk_create(
        Outcome(tracker=tracker, label=o.label, kind=o.kind, position=i)
        for i, o in enumerate(template.outcomes)
    )
    return tracker


TEXT_MAX = 200
LONG_TEXT_MAX = 10_000
LINK_MAX = 2_000
MONEY_MAX_DIGITS = 15
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
_CURRENCY = re.compile(r"[A-Z]{3}")
_url = URLValidator(schemes=["http", "https"])


def _field_value(field: Field, value: Any) -> Any:
    """Checks one value against its Field's type. Returns it cleaned, or None if empty."""
    match field.type:
        case FieldType.TEXT | FieldType.LONG_TEXT:
            limit = TEXT_MAX if field.type == FieldType.TEXT else LONG_TEXT_MAX
            if not isinstance(value, str):
                raise ValidationError("Must be text.")
            value = value.strip()
            if len(value) > limit:
                raise ValidationError(f"Must be at most {limit} characters.")
            return value or None
        case FieldType.NUMBER:
            if isinstance(value, bool) or not isinstance(value, int | float):
                raise ValidationError("Must be a number.")
            if not math.isfinite(value):
                raise ValidationError("Must be a finite number.")
            return value
        case FieldType.MONEY:
            if not isinstance(value, dict) or value.keys() != {"amount", "currency"}:
                raise ValidationError("Must have an amount and a currency.")
            amount, currency = value["amount"], value["currency"]
            # A string, so no precision is lost on the way in.
            if not isinstance(amount, str):
                raise ValidationError('The amount must be a decimal string, such as "85000.00".')
            try:
                number = Decimal(amount.strip())
            except InvalidOperation:
                raise ValidationError("The amount must be a decimal number.") from None
            if not number.is_finite() or number < 0:
                raise ValidationError("The amount must be zero or more.")
            sign, digits, exponent = number.as_tuple()
            if isinstance(exponent, int) and exponent < -2:
                raise ValidationError("The amount can have at most 2 decimal places.")
            if len(digits) > MONEY_MAX_DIGITS:
                raise ValidationError(f"The amount can have at most {MONEY_MAX_DIGITS} digits.")
            if not isinstance(currency, str) or not _CURRENCY.fullmatch(currency):
                raise ValidationError("The currency must be a 3-letter code, such as GBP.")
            return {"amount": str(number), "currency": currency}
        case FieldType.DATE:
            if not isinstance(value, str) or not _DATE.fullmatch(value):
                raise ValidationError("Must be a date as YYYY-MM-DD.")
            try:
                date.fromisoformat(value)
            except ValueError:
                raise ValidationError("Must be a real date.") from None
            return value
        case FieldType.LINK:
            if not isinstance(value, str):
                raise ValidationError("Must be a link.")
            value = value.strip()
            if len(value) > LINK_MAX:
                raise ValidationError(f"Must be at most {LINK_MAX} characters.")
            if not value:
                return None
            try:
                _url(value)
            except ValidationError:
                raise ValidationError(
                    "Must be a web link starting with http:// or https://."
                ) from None
            return value
        case FieldType.SINGLE_CHOICE:
            if value not in field.choices:
                raise ValidationError(f"Must be one of: {', '.join(field.choices)}.")
            return value
        case FieldType.MULTIPLE_CHOICE:
            if not isinstance(value, list) or any(v not in field.choices for v in value):
                raise ValidationError(f"Must be a list of: {', '.join(field.choices)}.")
            if len(set(value)) != len(value):
                raise ValidationError("Must not repeat a choice.")
            return value or None
    raise AssertionError(f"Unhandled Field type {field.type!r}")


def clean_values(fields: Iterable[Field], values: dict[str, Any]) -> dict[str, Any]:
    """Checks Field values, keyed by Field ID, against a Tracker's Fields.

    Empty values (null, blank text, an empty list) are dropped. Raises ValidationError
    with messages keyed by Field ID.
    """
    by_id = {str(f.pk): f for f in fields}
    cleaned: dict[str, Any] = {}
    errors: dict[str, list[str]] = {}
    for key, value in values.items():
        if key not in by_id:
            errors[key] = ["There is no such Field on this Tracker."]
            continue
        if value is None:
            continue
        try:
            value = _field_value(by_id[key], value)
        except ValidationError as e:
            errors[key] = e.messages
            continue
        if value is not None:
            cleaned[key] = value
    if errors:
        raise ValidationError(errors)
    return cleaned


@transaction.atomic
def create_item(
    tracker: Tracker, title: str, values: dict[str, Any], stage: Stage | None = None
) -> Item:
    """Creates an Item, in the first Stage unless another of the Tracker's Stages is given.

    Its Stage history starts with a Stage change into that Stage.
    """
    if stage is None:
        stage = tracker.stages.all()[0]  # Stages are ordered, and a Tracker always has one.
    elif stage.tracker_id != tracker.pk:
        raise ValidationError({"stage": ["This Stage belongs to another Tracker."]})
    item = Item.objects.create(
        tracker=tracker,
        stage=stage,
        title=title,
        values=clean_values(tracker.fields.all(), values),
    )
    StageChange.objects.create(item=item, to_stage=stage, at=item.created_at)
    Task.objects.bulk_create(Task(item=item, title=t["title"]) for t in tracker.default_tasks)
    milestones.item_created(user_id=tracker.user_id, tracker_id=tracker.pk, item_id=item.pk)
    return item


@transaction.atomic
def delete_item(item: Item) -> None:
    """Deletes an Item. Within 24 hours of creating it, its Milestones go too."""
    item_id, created_at = item.pk, item.created_at
    item.delete()
    milestones.item_deleted(item_id=item_id, created_at=created_at)


@transaction.atomic
def move_item(item: Item, stage: Stage, at: datetime | None = None) -> Item:
    """Moves an Item to any Stage of its Tracker, and appends a Stage change.

    The change is dated now, or at `at` but never before the Item's last change, so its
    Stage history stays in order. Moving it to the Stage it's already in changes nothing.
    """
    item = Item.objects.select_for_update().get(pk=item.pk)
    if stage.tracker_id != item.tracker_id:
        raise ValidationError({"stage": ["This Stage belongs to another Tracker."]})
    if item.closed_at is not None:
        raise ValidationError({"stage": ["A closed Item keeps its Stage. Reopen it to move it."]})
    if stage.pk == item.stage_id:
        return item
    if not StageChange.objects.filter(item=item, to_stage=stage).exists():
        milestones.stage_reached(
            user_id=item.tracker.user_id,
            tracker_id=item.tracker_id,
            item_id=item.pk,
            stage_id=stage.pk,
        )
    if at is None:
        at = timezone.now()
    elif last := StageChange.objects.filter(item=item).order_by("-at").first():
        at = max(at, last.at)
    StageChange.objects.create(item=item, from_stage_id=item.stage_id, to_stage=stage, at=at)
    item.stage = stage
    item.save(update_fields=["stage", "updated_at"])
    return item


def archive_tracker(tracker: Tracker) -> Tracker:
    """Hides a Tracker and everything in it, keeping the data. Archiving twice changes nothing."""
    if tracker.archived_at is None:
        tracker.archived_at = timezone.now()
        tracker.save(update_fields=["archived_at"])
    return tracker


def restore_tracker(tracker: Tracker) -> Tracker:
    tracker.archived_at = None
    tracker.save(update_fields=["archived_at"])
    return tracker


class Urgency(StrEnum):
    OVERDUE = "overdue"
    DUE_SOON = "due_soon"
    LATER = "later"


def due_day(task: Task, tz: ZoneInfo) -> date | None:
    """The calendar day a Task is due on, as seen in the time zone `tz`."""
    if task.due_at is not None:
        return task.due_at.astimezone(tz).date()
    return task.due_date


def urgency(task: Task, now: datetime, tz: ZoneInfo) -> Urgency | None:
    """How pressing an open, dated Task is.

    Overdue once its moment has passed, or for a date-only Task once its whole day has.
    Due soon if due by the end of tomorrow in `tz`.
    """
    day = due_day(task, tz)
    if day is None:
        return None
    today = now.astimezone(tz).date()
    passed = task.due_at < now if task.due_at is not None else day < today
    if passed:
        return Urgency.OVERDUE
    return Urgency.DUE_SOON if day <= today + timedelta(days=1) else Urgency.LATER


def upcoming_tasks(user: User, tz: ZoneInfo) -> list[Task]:
    """Open, dated Tasks across the user's Trackers that aren't archived, soonest first.

    On each day, date-only Tasks come before timed ones.
    """
    tasks = (
        Task.objects.filter(
            item__tracker__user=user,
            item__tracker__archived_at=None,
            completed_at=None,
        )
        .exclude(due_at=None, due_date=None)
        .select_related("item__tracker")
    )
    return sorted(tasks, key=lambda t: (due_day(t, tz), t.due_at is not None, t.due_at, t.pk))


@transaction.atomic
def set_task_completed(task: Task, completed: bool) -> Task:
    """Completes or reopens a Task. Completing it twice keeps the first time."""
    if completed and task.completed_at is None:
        task.completed_at = timezone.now()
        milestones.task_completed(
            user_id=task.item.tracker.user_id,
            tracker_id=task.item.tracker_id,
            item_id=task.item_id,
            task_id=task.pk,
        )
    elif not completed:
        task.completed_at = None
    task.save(update_fields=["completed_at"])
    return task


@transaction.atomic
def close_item(item: Item, outcome: Outcome) -> Item:
    """Closes an Item with one of its Tracker's Outcomes. It keeps the Stage it reached.

    Closing a closed Item again only changes its Outcome.
    """
    item = Item.objects.select_for_update().get(pk=item.pk)
    if outcome.tracker_id != item.tracker_id:
        raise ValidationError({"outcome": ["This Outcome belongs to another Tracker."]})
    item.outcome = outcome
    item.closed_at = item.closed_at or timezone.now()
    item.save(update_fields=["outcome", "closed_at", "updated_at"])
    milestones.item_closed(
        user_id=item.tracker.user_id, tracker_id=item.tracker_id, item_id=item.pk
    )
    return item


def reopen_item(item: Item) -> Item:
    """Puts a closed Item back on the Board, at the Stage it reached."""
    item.outcome = None
    item.closed_at = None
    item.save(update_fields=["outcome", "closed_at", "updated_at"])
    return item


def _check_stage_name(tracker: Tracker, name: str, stage: Stage | None = None) -> None:
    others = tracker.stages.exclude(pk=stage.pk) if stage else tracker.stages.all()
    if others.filter(name__iexact=name).exists():
        raise ValidationError({"name": ["This Tracker already has a Stage with that name."]})


@transaction.atomic
def add_stage(tracker: Tracker, name: str) -> Stage:
    """Adds a Stage at the end. A Tracker has at most MAX_STAGES visible Stages."""
    Tracker.objects.select_for_update().get(pk=tracker.pk)  # one Stage edit at a time
    stages = list(tracker.stages.all())
    if len(stages) >= MAX_STAGES:
        raise ValidationError({"name": [f"A Tracker can have at most {MAX_STAGES} Stages."]})
    _check_stage_name(tracker, name)
    position = stages[-1].position + 1 if stages else 0
    return Stage.objects.create(tracker=tracker, name=name, position=position)


def rename_stage(stage: Stage, name: str) -> Stage:
    _check_stage_name(stage.tracker, name, stage)
    stage.name = name
    stage.save(update_fields=["name"])
    return stage


def _set_positions(rows: Sequence[Stage | Field]) -> None:
    """Numbers rows 0, 1, 2… in order. Two steps, so no two rows ever share a position."""
    if not rows:
        return
    manager = type(rows[0]).objects
    offset = len(rows) + 1000
    for i, row in enumerate(rows):
        row.position = offset + i
    manager.bulk_update(rows, ["position"])  # type: ignore[arg-type]
    for i, row in enumerate(rows):
        row.position = i
    manager.bulk_update(rows, ["position"])  # type: ignore[arg-type]


@transaction.atomic
def reorder_stages(tracker: Tracker, stage_ids: list[int]) -> list[Stage]:
    """Puts a Tracker's visible Stages in the given order. Every one must be listed once."""
    Tracker.objects.select_for_update().get(pk=tracker.pk)
    stages = {s.pk: s for s in tracker.stages.all()}
    if sorted(stage_ids) != sorted(stages):
        raise ValidationError({"stages": ["List each of the Tracker's Stages exactly once."]})
    ordered = [stages[i] for i in stage_ids]
    _set_positions(ordered)
    return ordered


@transaction.atomic
def delete_stage(stage: Stage, move_to: Stage | None) -> None:
    """Hides a Stage, first moving its Items, open or closed, to `move_to`.

    Each moved Item gets a Stage change. At least one Stage must remain.
    """
    tracker = Tracker.objects.select_for_update().get(pk=stage.tracker_id)
    remaining = list(tracker.stages.exclude(pk=stage.pk))
    if not remaining:
        raise ValidationError({"stage": ["A Tracker needs at least one Stage."]})
    items = list(Item.objects.select_for_update().filter(stage=stage))
    if items:
        if move_to is None:
            raise ValidationError(
                {"move_to": ["This Stage has Items. Choose the Stage they move to."]}
            )
        if move_to.pk == stage.pk or move_to.tracker_id != tracker.pk:
            raise ValidationError({"move_to": ["Choose another Stage of this Tracker."]})
        now = timezone.now()
        StageChange.objects.bulk_create(
            StageChange(item=item, from_stage=stage, to_stage=move_to, at=now) for item in items
        )
        Item.objects.filter(pk__in=[i.pk for i in items]).update(stage=move_to, updated_at=now)
    stage.hidden_at = timezone.now()
    stage.save(update_fields=["hidden_at"])
    _set_positions(remaining)


def _check_field_name(tracker: Tracker, name: str, field: Field | None = None) -> None:
    others = tracker.fields.exclude(pk=field.pk) if field else tracker.fields.all()
    if others.filter(name__iexact=name).exists():
        raise ValidationError({"name": ["This Tracker already has a Field with that name."]})


@transaction.atomic
def add_field(tracker: Tracker, name: str, field_type: str, choices: list[str]) -> Field:
    """Adds a Field at the end. Choice Fields need at least one choice; others take none."""
    Tracker.objects.select_for_update().get(pk=tracker.pk)
    _check_field_name(tracker, name)
    if field_type in CHOICE_TYPES:
        if not choices:
            raise ValidationError({"choices": ["A choice Field needs at least one choice."]})
        if len({c.casefold() for c in choices}) != len(choices):
            raise ValidationError({"choices": ["Each choice must be different."]})
    elif choices:
        raise ValidationError({"choices": ["Only choice Fields have choices."]})
    last = tracker.fields.last()
    return Field.objects.create(
        tracker=tracker,
        name=name,
        type=field_type,
        choices=choices,
        position=last.position + 1 if last else 0,
    )


def rename_field(field: Field, name: str) -> Field:
    _check_field_name(field.tracker, name, field)
    field.name = name
    field.save(update_fields=["name"])
    return field


@transaction.atomic
def delete_field(field: Field) -> None:
    """Deletes a Field and removes its value from every Item in the Tracker."""
    tracker = Tracker.objects.select_for_update().get(pk=field.tracker_id)
    key = str(field.pk)
    items = list(Item.objects.select_for_update().filter(tracker=tracker, values__has_key=key))
    for item in items:
        del item.values[key]
    Item.objects.bulk_update(items, ["values"])
    field.delete()
    _set_positions(list(tracker.fields.all()))
