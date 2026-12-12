from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import QuerySet
from rest_framework import serializers

from tracking.models import Field, Item, Note, Outcome, Stage, StageChange, Tracker
from tracking.services import clean_values, create_item, template_slugs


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
    class Meta:
        model = Tracker
        fields = ["id", "name", "template", "created_at", "archived_at"]


class TrackerDetailSerializer(serializers.ModelSerializer[Tracker]):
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
            "stages",
            "fields",
            "outcomes",
        ]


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
        fields = ["id", "tracker", "stage", "title", "values", "created_at", "updated_at"]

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
    class Meta:
        model = StageChange
        fields = ["id", "from_stage", "to_stage", "at"]
