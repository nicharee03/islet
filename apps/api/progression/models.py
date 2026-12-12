from django.conf import settings
from django.db import models


class MilestoneKind(models.TextChoices):
    ITEM_CREATED = "item_created", "Item created"
    STAGE_REACHED = "stage_reached", "Stage reached"
    TASK_COMPLETED = "task_completed", "Task completed"
    ITEM_CLOSED = "item_closed", "Item closed"


class Milestone(models.Model):
    """A real-world step that earns Progression. Append-only.

    Sources are kept as plain IDs, not foreign keys, so a Milestone outlives the Item,
    Task or Stage that earned it. The Tracker link is cleared, not cascaded, for the same
    reason.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="milestones"
    )
    tracker = models.ForeignKey(
        "tracking.Tracker", on_delete=models.SET_NULL, null=True, related_name="milestones"
    )
    kind = models.CharField(max_length=20, choices=MilestoneKind.choices)
    item_id = models.BigIntegerField()
    stage_id = models.BigIntegerField(null=True)
    task_id = models.BigIntegerField(null=True)
    at = models.DateTimeField()

    class Meta:
        ordering = ["at", "id"]
        constraints = [
            # One Milestone per source: re-reaching a Stage or re-completing a Task earns nothing.
            models.UniqueConstraint(
                fields=["kind", "item_id", "stage_id", "task_id"],
                nulls_distinct=False,
                name="milestone_once_per_source",
            ),
        ]
        indexes = [models.Index(fields=["item_id"])]

    def __str__(self) -> str:
        return f"{self.kind} (Item {self.item_id})"

    def save(self, *args: object, **kwargs: object) -> None:
        if not self._state.adding:
            raise ValueError("Milestones are append-only.")
        super().save(*args, **kwargs)  # type: ignore[arg-type]
