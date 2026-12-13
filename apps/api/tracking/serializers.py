from datetime import date
from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import QuerySet
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from progression import services as milestones
from tracking.models import (
    Field,
    FieldType,
    Item,
    Note,
    Outcome,
    Stage,
    StageChange,
    Task,
    Tracker,
)
from tracking.services import (
    Urgency,
    clean_values,
    create_item,
    due_day,
    email_hints,
    set_task_completed,
    template_slugs,
    urgency,
)


class TemplateSerializer(serializers.Serializer[None]):
    slug = serializers.CharField()
    name = serializers.CharField()


class StageSerializer(serializers.ModelSerializer[Stage]):
    class Meta:
        model = Stage
        fields = ["id", "name", "position"]


class FieldSerializer(serializers.ModelSerializer[Field]):
    choices = serializers.ListField(child=serializers.CharField())

    class Meta:
        model = Field
        fields = ["id", "name", "type", "choices", "position"]


class OutcomeSerializer(serializers.ModelSerializer[Outcome]):
    class Meta:
        model = Outcome
        fields = ["id", "label", "kind", "position"]


class TrackerSerializer(serializers.ModelSerializer[Tracker]):
    milestones = serializers.SerializerMethodField()
    # The World draws every Tracker's Stages, sums up Items by their Fields and turns closed
    # Items into features by their Outcome, so the list carries all three.
    stages = StageSerializer(many=True, read_only=True)
    fields = FieldSerializer(many=True, read_only=True)  # type: ignore[assignment]
    outcomes = OutcomeSerializer(many=True, read_only=True)

    class Meta:
        model = Tracker
        fields = [
            "id",
            "name",
            "template",
            "created_at",
            "archived_at",
            "milestones",
            "stages",
            "fields",
            "outcomes",
        ]

    def get_milestones(self, tracker: Tracker) -> int:
        # shortcut: one count query per Tracker, fine for a handful; batch it if lists grow.
        return milestones.count_for_tracker(tracker.pk)


class TrackerDetailSerializer(serializers.ModelSerializer[Tracker]):
    milestones = serializers.SerializerMethodField()
    stages = StageSerializer(many=True, read_only=True)
    fields = FieldSerializer(many=True, read_only=True)  # type: ignore[assignment]
    outcomes = OutcomeSerializer(many=True, read_only=True)
    email_import = serializers.SerializerMethodField()

    class Meta:
        model = Tracker
        fields = [
            "id",
            "name",
            "template",
            "created_at",
            "archived_at",
            "milestones",
            "stages",
            "fields",
            "outcomes",
            "email_import",
        ]

    def get_milestones(self, tracker: Tracker) -> int:
        return milestones.count_for_tracker(tracker.pk)

    def get_email_import(self, tracker: Tracker) -> bool:
        """Whether its Template says how to read email, so it can check email."""
        return email_hints(tracker) is not None


class TrackerCreateSerializer(serializers.Serializer[None]):
    name = serializers.CharField(max_length=100)
    template = serializers.CharField()

    def validate_template(self, value: str) -> str:
        if value not in template_slugs():
            raise serializers.ValidationError(f"There is no Template called {value!r}.")
        return value


class _OwnTrackerField(serializers.PrimaryKeyRelatedField):  # type: ignore[type-arg]
    def get_queryset(self) -> QuerySet[Tracker]:
        return Tracker.objects.filter(user=self.context["request"].user.pk, archived_at=None)


class _OwnItemField(serializers.PrimaryKeyRelatedField):  # type: ignore[type-arg]
    def get_queryset(self) -> QuerySet[Item]:
        return Item.objects.filter(
            tracker__user=self.context["request"].user.pk, tracker__archived_at=None
        )


def _domain_errors(e: DjangoValidationError, key: str | None = None) -> serializers.ValidationError:
    return serializers.ValidationError({key: e.message_dict} if key else e.message_dict)


class ItemSerializer(serializers.ModelSerializer[Item]):
    """An Item. When creating one, its Stage is optional: it starts in the first by default."""

    tracker = _OwnTrackerField()
    stage = serializers.PrimaryKeyRelatedField(queryset=Stage.objects.all(), required=False)
    values = serializers.DictField(child=serializers.JSONField(allow_null=True), required=False)

    class Meta:
        model = Item
        fields = [
            "id",
            "tracker",
            "stage",
            "title",
            "values",
            "outcome",
            "closed_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["outcome", "closed_at"]

    def create(self, validated_data: dict[str, Any]) -> Item:
        tracker = validated_data["tracker"]
        try:
            return create_item(
                tracker,
                validated_data["title"],
                validated_data.get("values", {}),
                validated_data.get("stage"),
            )
        except DjangoValidationError as e:
            raise _domain_errors(e, None if "stage" in e.message_dict else "values") from e


class ItemUpdateSerializer(ItemSerializer):
    """Editing an Item's title and values. Moving it between Stages is a separate action."""

    tracker = serializers.PrimaryKeyRelatedField(read_only=True)  # type: ignore[assignment,var-annotated]
    stage = serializers.PrimaryKeyRelatedField(read_only=True)

    def update(self, instance: Item, validated_data: dict[str, Any]) -> Item:
        if "values" in validated_data:
            try:
                validated_data["values"] = clean_values(
                    instance.tracker.fields.all(), validated_data["values"]
                )
            except DjangoValidationError as e:
                raise _domain_errors(e, "values") from e
        return super().update(instance, validated_data)


class NoteSerializer(serializers.ModelSerializer[Note]):
    item = _OwnItemField()

    class Meta:
        model = Note
        fields = ["id", "item", "text", "created_at", "updated_at"]


class NoteUpdateSerializer(NoteSerializer):
    item = serializers.PrimaryKeyRelatedField(read_only=True)  # type: ignore[assignment,var-annotated]


class ItemMoveSerializer(serializers.Serializer[None]):
    stage = serializers.PrimaryKeyRelatedField(queryset=Stage.objects.all())


class StageChangeSerializer(serializers.ModelSerializer[StageChange]):
    # Names too, so history still reads well after a Stage is deleted and hidden.
    from_stage_name = serializers.CharField(source="from_stage.name", allow_null=True)
    to_stage_name = serializers.CharField(source="to_stage.name")

    class Meta:
        model = StageChange
        fields = ["id", "from_stage", "from_stage_name", "to_stage", "to_stage_name", "at"]


class StageWriteSerializer(serializers.Serializer[None]):
    name = serializers.CharField(max_length=50)


class FieldCreateSerializer(serializers.Serializer[None]):
    name = serializers.CharField(max_length=50)
    type = serializers.ChoiceField(choices=FieldType.choices)
    choices = serializers.ListField(
        child=serializers.CharField(max_length=50), required=False, default=list, max_length=50
    )


class FieldRenameSerializer(serializers.Serializer[None]):
    name = serializers.CharField(max_length=50)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if {"type", "choices"} & self.initial_data.keys():
            raise serializers.ValidationError(
                {"type": ["A Field's type and choices can't change. Delete it and add a new one."]}
            )
        return attrs


class StageReorderSerializer(serializers.Serializer[None]):
    stages = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)


class TaskSerializer(serializers.ModelSerializer[Task]):
    """A Task. Give `due_at` (a moment) or `due_date` (a calendar date), not both.

    A `due_at` without an offset is read in the user's time zone, and is shown in it.
    """

    item = _OwnItemField()
    completed = serializers.BooleanField(required=False, write_only=True)

    class Meta:
        model = Task
        fields = [
            "id",
            "item",
            "title",
            "due_at",
            "due_date",
            "completed",
            "completed_at",
            "created_at",
        ]
        read_only_fields = ["completed_at"]

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        due_at = attrs.get("due_at", getattr(self.instance, "due_at", None))
        due_date = attrs.get("due_date", getattr(self.instance, "due_date", None))
        if due_at is not None and due_date is not None:
            raise serializers.ValidationError("A Task is due at a time or on a date, not both.")
        return attrs

    def create(self, validated_data: dict[str, Any]) -> Task:
        completed = validated_data.pop("completed", False)
        task = super().create(validated_data)
        return set_task_completed(task, completed) if completed else task

    def update(self, instance: Task, validated_data: dict[str, Any]) -> Task:
        completed = validated_data.pop("completed", None)
        task = super().update(instance, validated_data)
        return task if completed is None else set_task_completed(task, completed)


class TaskUpdateSerializer(TaskSerializer):
    item = serializers.PrimaryKeyRelatedField(read_only=True)  # type: ignore[assignment,var-annotated]


class UpcomingTaskSerializer(serializers.ModelSerializer[Task]):
    """An open, dated Task in Upcoming, with the day it falls on in the user's time zone."""

    item_title = serializers.CharField(source="item.title")
    tracker = serializers.IntegerField(source="item.tracker_id")
    tracker_name = serializers.CharField(source="item.tracker.name")
    day = serializers.SerializerMethodField()
    urgency = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = [
            "id",
            "item",
            "item_title",
            "tracker",
            "tracker_name",
            "title",
            "due_at",
            "due_date",
            "day",
            "urgency",
        ]

    # Upcoming only holds dated Tasks, so neither is ever None there.
    @extend_schema_field(serializers.DateField())
    def get_day(self, task: Task) -> date | None:
        return due_day(task, self.context["tz"])

    @extend_schema_field(serializers.ChoiceField(choices=[u.value for u in Urgency]))
    def get_urgency(self, task: Task) -> Urgency | None:
        return urgency(task, self.context["now"], self.context["tz"])


class ItemCloseSerializer(serializers.Serializer[None]):
    outcome = serializers.PrimaryKeyRelatedField(queryset=Outcome.objects.all())
