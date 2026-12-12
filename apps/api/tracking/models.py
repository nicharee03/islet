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

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return self.name


class Stage(models.Model):
    tracker = models.ForeignKey(Tracker, on_delete=models.CASCADE, related_name="stages")
    name = models.CharField(max_length=50)
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["tracker", "position"], name="stage_position_unique"),
            models.UniqueConstraint(fields=["tracker", "name"], name="stage_name_unique"),
        ]

    def __str__(self) -> str:
        return self.name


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
