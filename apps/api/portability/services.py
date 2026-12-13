"""Export all of a user's data as one file, and import such a file into an empty account."""

import json
import secrets
from collections.abc import Iterable
from datetime import datetime
from itertools import count
from typing import Any

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts.models import User
from portability.serializers import FORMAT, VERSION, ExportSerializer
from progression.models import Milestone
from tracking.models import (
    MAX_STAGES,
    Field,
    Item,
    Note,
    Outcome,
    Stage,
    StageChange,
    Task,
    Tracker,
)
from tracking.services import clean_values
from world.models import IslandPosition


class Refs:
    """Numbers rows 1, 2, 3… in the order first seen, so a file never holds database IDs."""

    def __init__(self) -> None:
        self._refs: dict[int, int] = {}
        self._next = count(1)

    def __call__(self, pk: int | None) -> int | None:
        if pk is None:
            return None
        if pk not in self._refs:
            self._refs[pk] = next(self._next)
        return self._refs[pk]


def _at(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def export(user: User) -> dict[str, Any]:
    """Everything the user tracks, Archived Trackers and hidden Stages included."""
    tracker_ref, stage_ref, field_ref, outcome_ref, item_ref, task_ref = (Refs() for _ in "123456")
    trackers = []
    for tracker in Tracker.objects.filter(user=user).order_by("created_at", "id"):
        island = IslandPosition.objects.filter(tracker=tracker).first()
        stages = Stage.all_objects.filter(tracker=tracker).order_by("position", "id")
        fields = list(tracker.fields.order_by("position", "id"))
        field_ids = {f.pk for f in fields}
        items = tracker.items.order_by("created_at", "id").prefetch_related(
            "notes", "tasks", "stage_changes"
        )
        trackers.append(
            {
                "ref": tracker_ref(tracker.pk),
                "name": tracker.name,
                "template": tracker.template,
                "default_tasks": tracker.default_tasks,
                "created_at": _at(tracker.created_at),
                "archived_at": _at(tracker.archived_at),
                "stages": [
                    {
                        "ref": stage_ref(s.pk),
                        "name": s.name,
                        "position": s.position,
                        "hidden_at": _at(s.hidden_at),
                    }
                    for s in stages
                ],
                "fields": [
                    {
                        "ref": field_ref(f.pk),
                        "name": f.name,
                        "type": f.type,
                        "choices": f.choices,
                        "position": f.position,
                    }
                    for f in fields
                ],
                "outcomes": [
                    {
                        "ref": outcome_ref(o.pk),
                        "label": o.label,
                        "kind": o.kind,
                        "position": o.position,
                    }
                    for o in tracker.outcomes.order_by("position", "id")
                ],
                "items": [
                    {
                        "ref": item_ref(item.pk),
                        "stage": stage_ref(item.stage_id),
                        "title": item.title,
                        "values": {
                            str(field_ref(int(k))): v
                            for k, v in item.values.items()
                            if int(k) in field_ids
                        },
                        "outcome": outcome_ref(item.outcome_id),
                        "closed_at": _at(item.closed_at),
                        "created_at": _at(item.created_at),
                        "updated_at": _at(item.updated_at),
                        "notes": [
                            {
                                "text": n.text,
                                "created_at": _at(n.created_at),
                                "updated_at": _at(n.updated_at),
                            }
                            for n in sorted(item.notes.all(), key=lambda n: (n.created_at, n.pk))
                        ],
                        "tasks": [
                            {
                                "ref": task_ref(t.pk),
                                "title": t.title,
                                "due_at": _at(t.due_at),
                                "due_date": t.due_date.isoformat() if t.due_date else None,
                                "completed_at": _at(t.completed_at),
                                "created_at": _at(t.created_at),
                            }
                            for t in sorted(item.tasks.all(), key=lambda t: (t.created_at, t.pk))
                        ],
                        "stage_changes": [
                            {
                                "from_stage": stage_ref(c.from_stage_id),
                                "to_stage": stage_ref(c.to_stage_id),
                                "at": _at(c.at),
                            }
                            for c in sorted(item.stage_changes.all(), key=lambda c: (c.at, c.pk))
                        ],
                    }
                    for item in items
                ],
                "island": {"x": island.x, "z": island.z} if island else None,
            }
        )
    # A Milestone outlives the Item, Task or Tracker that earned it, so its sources may be
    # gone: they get refs of their own, which an import keeps apart.
    milestones = [
        {
            "kind": m.kind,
            "tracker": tracker_ref(m.tracker_id),
            "item": item_ref(m.item_id),
            "stage": stage_ref(m.stage_id),
            "task": task_ref(m.task_id),
            "at": _at(m.at),
        }
        for m in Milestone.objects.filter(user=user).order_by("at", "id")
    ]
    return {
        "format": FORMAT,
        "version": VERSION,
        "exported_at": _at(timezone.now()),
        "trackers": trackers,
        "milestones": milestones,
    }


def _unique(refs: Iterable[int], what: str) -> None:
    seen: set[int] = set()
    for ref in refs:
        if ref in seen:
            raise ValidationError(f"Two {what} share the ref {ref}.")
        seen.add(ref)


def _lookup(refs: dict[int, Any], ref: int | None, what: str) -> Any:
    if ref is None:
        return None
    if ref not in refs:
        raise ValidationError(f"The file points to {what} {ref}, which isn't in it.")
    return refs[ref]


def import_into(user: User, data: Any) -> None:
    """Restores an export into the user's account. All or nothing; only into an empty account.

    The file is untrusted: it's checked against the format, every ref is resolved within the
    file only, and every row is created for this user.
    """
    serializer = ExportSerializer(data=data)
    if not serializer.is_valid():
        raise ValidationError(f"This isn't a valid Islet export: {json.dumps(serializer.errors)}")
    file = serializer.validated_data
    trackers_in = file["trackers"]
    _unique((t["ref"] for t in trackers_in), "Trackers")
    _unique((s["ref"] for t in trackers_in for s in t["stages"]), "Stages")
    _unique((f["ref"] for t in trackers_in for f in t["fields"]), "Fields")
    _unique((o["ref"] for t in trackers_in for o in t["outcomes"]), "Outcomes")
    _unique((i["ref"] for t in trackers_in for i in t["items"]), "Items")
    _unique((k["ref"] for t in trackers_in for i in t["items"] for k in i["tasks"]), "Tasks")

    try:
        with transaction.atomic():
            # Locks the user, so two imports at once can't both find the account empty.
            User.objects.select_for_update().get(pk=user.pk)
            if (
                Tracker.objects.filter(user=user).exists()
                or Milestone.objects.filter(user=user).exists()
            ):
                raise ValidationError("Import only works into an empty account.")
            _restore(user, file)
    except IntegrityError as e:
        raise ValidationError("The file's data doesn't fit together.") from e


def _restore(user: User, file: dict[str, Any]) -> None:
    trackers: dict[int, Tracker] = {}
    items: dict[int, Item] = {}
    tasks: dict[int, Task] = {}
    stages_all: dict[int, Stage] = {}
    for t in file["trackers"]:
        tracker = Tracker.objects.create(
            user=user, name=t["name"], template=t["template"], default_tasks=t["default_tasks"]
        )
        # Timestamps the model sets itself are put back afterwards.
        Tracker.objects.filter(pk=tracker.pk).update(
            created_at=t["created_at"], archived_at=t["archived_at"]
        )
        trackers[t["ref"]] = tracker
        stages = {
            s["ref"]: Stage.all_objects.create(
                tracker=tracker, name=s["name"], position=s["position"], hidden_at=s["hidden_at"]
            )
            for s in t["stages"]
        }
        stages_all |= stages
        if sum(s["hidden_at"] is None for s in t["stages"]) > MAX_STAGES:
            raise ValidationError(f"A Tracker can have at most {MAX_STAGES} Stages.")
        fields = {
            f["ref"]: Field.objects.create(
                tracker=tracker,
                name=f["name"],
                type=f["type"],
                choices=f["choices"],
                position=f["position"],
            )
            for f in t["fields"]
        }
        outcomes = {
            o["ref"]: Outcome.objects.create(
                tracker=tracker, label=o["label"], kind=o["kind"], position=o["position"]
            )
            for o in t["outcomes"]
        }
        for i in t["items"]:
            values = {
                str(_lookup(fields, int(k), "Field").pk) if k.isdigit() else k: v
                for k, v in i["values"].items()
            }
            item = Item.objects.create(
                tracker=tracker,
                stage=_lookup(stages, i["stage"], "Stage"),
                title=i["title"],
                values=clean_values(fields.values(), values),
                outcome=_lookup(outcomes, i["outcome"], "Outcome"),
                closed_at=i["closed_at"],
            )
            Item.objects.filter(pk=item.pk).update(
                created_at=i["created_at"], updated_at=i["updated_at"]
            )
            items[i["ref"]] = item
            for n in i["notes"]:
                note = Note.objects.create(item=item, text=n["text"])
                Note.objects.filter(pk=note.pk).update(
                    created_at=n["created_at"], updated_at=n["updated_at"]
                )
            for k in i["tasks"]:
                task = Task.objects.create(
                    item=item,
                    title=k["title"],
                    due_at=k["due_at"],
                    due_date=k["due_date"],
                    completed_at=k["completed_at"],
                )
                Task.objects.filter(pk=task.pk).update(created_at=k["created_at"])
                tasks[k["ref"]] = task
            for c in i["stage_changes"]:
                StageChange.objects.create(
                    item=item,
                    from_stage=_lookup(stages, c["from_stage"], "Stage"),
                    to_stage=_lookup(stages, c["to_stage"], "Stage"),
                    at=c["at"],
                )
        if t["island"]:
            IslandPosition.objects.create(tracker=tracker, **t["island"])

    # Sources a Milestone outlived have no row to point to. Each gets a random negative ID,
    # the same one for the same ref, which no real row has and no other import will draw.
    gone: dict[tuple[str, int], int] = {}

    def source(rows: dict[int, Any], ref: int, what: str) -> int:
        if ref in rows:
            return int(rows[ref].pk)
        return gone.setdefault((what, ref), -secrets.randbits(62) - 1)

    Milestone.objects.bulk_create(
        Milestone(
            user=user,
            tracker=_lookup(trackers, m["tracker"], "Tracker"),
            kind=m["kind"],
            item_id=source(items, m["item"], "item"),
            stage_id=None if m["stage"] is None else source(stages_all, m["stage"], "stage"),
            task_id=None if m["task"] is None else source(tasks, m["task"], "task"),
            at=m["at"],
        )
        for m in file["milestones"]
    )
