import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from django.db import transaction

from accounts.models import User
from tracking.models import (
    CHOICE_TYPES,
    MAX_STAGES,
    Field,
    FieldType,
    Outcome,
    OutcomeKind,
    Stage,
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
class Template:
    slug: str
    name: str
    stages: tuple[str, ...]
    fields: tuple[TemplateField, ...]
    outcomes: tuple[TemplateOutcome, ...]
    default_tasks: tuple[dict[str, str], ...]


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

    data = obj(data, "The Template", {"name", "stages", "fields", "outcomes", "default_tasks"})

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

    return Template(
        slug=slug,
        name=text(data["name"], "name"),
        stages=stages,
        fields=tuple(fields),
        outcomes=tuple(outcomes),
        default_tasks=default_tasks,
    )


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
