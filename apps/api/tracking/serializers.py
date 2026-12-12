from rest_framework import serializers

from tracking.models import Field, Outcome, Stage, Tracker
from tracking.services import template_slugs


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
        fields = ["id", "name", "template", "created_at"]


class TrackerDetailSerializer(serializers.ModelSerializer[Tracker]):
    stages = StageSerializer(many=True, read_only=True)
    fields = FieldSerializer(many=True, read_only=True)  # type: ignore[assignment]
    outcomes = OutcomeSerializer(many=True, read_only=True)

    class Meta:
        model = Tracker
        fields = ["id", "name", "template", "created_at", "stages", "fields", "outcomes"]


class TrackerCreateSerializer(serializers.Serializer[None]):
    name = serializers.CharField(max_length=100)
    template = serializers.CharField()

    def validate_template(self, value: str) -> str:
        if value not in template_slugs():
            raise serializers.ValidationError(f"There is no Template called {value!r}.")
        return value
