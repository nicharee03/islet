from typing import Any

from django.conf import settings
from django.db import models

MAX_STAGES = 8


class FieldType(models.TextChoices):
    TEXT = "text"
    LONG_TEXT = "long_text"
    NUMBER = "number"
    MONEY = "money"
    DATE = "date"
    LINK = "link"
    SINGLE_CHOICE = "single_choice"
    MULTIPLE_CHOICE = "multiple_choice"


CHOICE_TYPES = {FieldType.SINGLE_CHOICE, FieldType.MULTIPLE_CHOICE}


class OutcomeKind(models.TextChoices):
    POSITIVE = "positive"
    NEGATIVE = "negative"
    NEUTRAL = "neutral"


class Tracker(models.Model):
    """A named body of things a user is tracking. Owns its own copy of a Template."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="trackers"
    )
    name = models.CharField(max_length=100)
    template = models.CharField(max_length=50, help_text="Slug of the Template it was made from.")
    # Copied from the Template, for #14 to add to new Items.
    default_tasks = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return self.name


class VisibleStageManager(models.Manager["Stage"]):
    def get_queryset(self) -> models.QuerySet["Stage"]:
        return super().get_queryset().filter(hidden_at=None)


class Stage(models.Model):
    """A step in a Tracker's workflow. A deleted Stage is hidden, so Stage history keeps it."""

    tracker = models.ForeignKey(Tracker, on_delete=models.CASCADE, related_name="stages")
    name = models.CharField(max_length=50)
    position = models.PositiveSmallIntegerField()
    hidden_at = models.DateTimeField(null=True, blank=True)

    # The default manager, also behind `tracker.stages`, leaves hidden Stages out.
    # Following a foreign key, such as StageChange.from_stage, still finds them.
    objects: VisibleStageManager = VisibleStageManager()
    all_objects: models.Manager["Stage"] = models.Manager()

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(
                fields=["tracker", "position"],
                condition=models.Q(hidden_at=None),
                name="stage_position_unique",
            ),
            models.UniqueConstraint(
                fields=["tracker", "name"],
                condition=models.Q(hidden_at=None),
                name="stage_name_unique",
            ),
        ]

    def __str__(self) -> str:
        return self.name

    @property
    def user_id(self) -> int:
        return self.tracker.user_id


class Field(models.Model):
    tracker = models.ForeignKey(Tracker, on_delete=models.CASCADE, related_name="fields")
    name = models.CharField(max_length=50)
    type = models.CharField(max_length=20, choices=FieldType.choices)
    choices = models.JSONField(default=list, blank=True)
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["tracker", "position"], name="field_position_unique"),
            models.UniqueConstraint(fields=["tracker", "name"], name="field_name_unique"),
        ]

    def __str__(self) -> str:
        return self.name

    @property
    def user_id(self) -> int:
        return self.tracker.user_id


class Outcome(models.Model):
    tracker = models.ForeignKey(Tracker, on_delete=models.CASCADE, related_name="outcomes")
    label = models.CharField(max_length=50)
    kind = models.CharField(max_length=10, choices=OutcomeKind.choices)
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["tracker", "position"], name="outcome_position_unique"),
        ]

    def __str__(self) -> str:
        return self.label


class Item(models.Model):
    """One tracked thing inside a Tracker. Field values are keyed by Field ID (ADR-0004)."""

    tracker = models.ForeignKey(Tracker, on_delete=models.CASCADE, related_name="items")
    # RESTRICT, not PROTECT: a Stage with Items can't be deleted, but its whole Tracker can.
    stage = models.ForeignKey(Stage, on_delete=models.RESTRICT, related_name="items")
    title = models.CharField(max_length=200)
    values = models.JSONField(default=dict, blank=True)
    # A closed Item has both: how it ended, and when. It keeps the Stage it reached.
    outcome = models.ForeignKey(
        Outcome, on_delete=models.RESTRICT, null=True, blank=True, related_name="+"
    )
    closed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(outcome__isnull=True, closed_at__isnull=True)
                | models.Q(outcome__isnull=False, closed_at__isnull=False),
                name="item_closed_with_outcome",
            )
        ]

    def __str__(self) -> str:
        return self.title

    @property
    def user_id(self) -> int:
        # For IsSignedInOwner: an Item belongs to its Tracker's user.
        return self.tracker.user_id


class Note(models.Model):
    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="notes")
    text = models.TextField(max_length=10_000)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return self.text[:50]

    @property
    def user_id(self) -> int:
        return self.item.tracker.user_id


class StageChange(models.Model):
    """An Item entering a Stage. `from_stage` is empty when the Item was created there.

    Append-only: a saved Stage change is never edited.
    """

    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="stage_changes")
    # RESTRICT, as on Item.stage: the Tracker can be deleted with its history, a lone Stage can't.
    from_stage = models.ForeignKey(
        Stage, on_delete=models.RESTRICT, null=True, blank=True, related_name="+"
    )
    to_stage = models.ForeignKey(Stage, on_delete=models.RESTRICT, related_name="+")
    at = models.DateTimeField()

    class Meta:
        ordering = ["at", "id"]

    def __str__(self) -> str:
        return f"{self.item} → {self.to_stage}"

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self._state.adding:
            raise ValueError("Stage changes are append-only and can't be edited.")
        super().save(*args, **kwargs)

    @property
    def user_id(self) -> int:
        return self.item.tracker.user_id


class Task(models.Model):
    """A to-do on an Item. Due at an exact moment, on a plain date, or not at all."""

    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="tasks")
    title = models.CharField(max_length=200)
    # Stored in UTC, shown in the user's time zone.
    due_at = models.DateTimeField(null=True, blank=True)
    # A calendar date, the same in every time zone.
    due_date = models.DateField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(due_at__isnull=True) | models.Q(due_date__isnull=True),
                name="task_due_at_or_due_date",
            )
        ]

    def __str__(self) -> str:
        return self.title

    @property
    def user_id(self) -> int:
        return self.item.tracker.user_id
