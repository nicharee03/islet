"""The public functions other apps call to record and reverse Milestones."""

from datetime import datetime, timedelta

from django.utils import timezone

from progression.models import Milestone, MilestoneKind

UNDO_WINDOW = timedelta(hours=24)


def _record(
    kind: MilestoneKind, *, user_id: int, tracker_id: int, item_id: int, **source: int
) -> None:
    # ignore_conflicts makes a repeat a no-op, so callers needn't check first.
    Milestone.objects.bulk_create(
        [
            Milestone(
                kind=kind,
                user_id=user_id,
                tracker_id=tracker_id,
                item_id=item_id,
                at=timezone.now(),
                **source,
            )
        ],
        ignore_conflicts=True,
    )


def item_created(*, user_id: int, tracker_id: int, item_id: int) -> None:
    _record(MilestoneKind.ITEM_CREATED, user_id=user_id, tracker_id=tracker_id, item_id=item_id)


def stage_reached(*, user_id: int, tracker_id: int, item_id: int, stage_id: int) -> None:
    """Earned the first time an Item reaches a Stage it has never been in."""
    _record(
        MilestoneKind.STAGE_REACHED,
        user_id=user_id,
        tracker_id=tracker_id,
        item_id=item_id,
        stage_id=stage_id,
    )


def task_completed(*, user_id: int, tracker_id: int, item_id: int, task_id: int) -> None:
    _record(
        MilestoneKind.TASK_COMPLETED,
        user_id=user_id,
        tracker_id=tracker_id,
        item_id=item_id,
        task_id=task_id,
    )


def item_closed(*, user_id: int, tracker_id: int, item_id: int) -> None:
    """Earned once per Item, whatever the Outcome."""
    _record(MilestoneKind.ITEM_CLOSED, user_id=user_id, tracker_id=tracker_id, item_id=item_id)


def item_deleted(*, item_id: int, created_at: datetime) -> None:
    """Undoes a mistake: an Item deleted within 24 hours of creation loses its Milestones."""
    if timezone.now() - created_at < UNDO_WINDOW:
        Milestone.objects.filter(item_id=item_id).delete()


def count_for_tracker(tracker_id: int) -> int:
    return Milestone.objects.filter(tracker_id=tracker_id).count()


def count_for_user(user_id: int) -> int:
    """Every Milestone the user has earned, whatever became of its Tracker."""
    return Milestone.objects.filter(user_id=user_id).count()
