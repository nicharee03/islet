"""The export file's shape. Every import is checked against it before anything is written."""

from typing import Any

from rest_framework import serializers

from progression.models import MilestoneKind
from tracking.models import FieldType, OutcomeKind

FORMAT = "islet"
VERSION = 1


class Ref(serializers.IntegerField):
    """A number standing for a row within one file. Never a database ID."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(min_value=1, **kwargs)


class StageSerializer(serializers.Serializer[Any]):
    ref = Ref()
    name = serializers.CharField(max_length=50)
    position = serializers.IntegerField(min_value=0, max_value=32767)
    hidden_at = serializers.DateTimeField(allow_null=True)


class FieldSerializer(serializers.Serializer[Any]):
    ref = Ref()
    name = serializers.CharField(max_length=50)
    type = serializers.ChoiceField(choices=FieldType.choices)
    choices = serializers.ListField(child=serializers.CharField(max_length=100), max_length=50)
    position = serializers.IntegerField(min_value=0, max_value=32767)


class OutcomeSerializer(serializers.Serializer[Any]):
    ref = Ref()
    label = serializers.CharField(max_length=50)  # type: ignore[assignment]  # DRF pops declared fields
    kind = serializers.ChoiceField(choices=OutcomeKind.choices)
    position = serializers.IntegerField(min_value=0, max_value=32767)


class NoteSerializer(serializers.Serializer[Any]):
    text = serializers.CharField(max_length=10_000)
    created_at = serializers.DateTimeField()
    updated_at = serializers.DateTimeField()


class TaskSerializer(serializers.Serializer[Any]):
    ref = Ref()
    title = serializers.CharField(max_length=200)
    due_at = serializers.DateTimeField(allow_null=True)
    due_date = serializers.DateField(allow_null=True)
    completed_at = serializers.DateTimeField(allow_null=True)
    created_at = serializers.DateTimeField()


class StageChangeSerializer(serializers.Serializer[Any]):
    from_stage = Ref(allow_null=True)
    to_stage = Ref()
    at = serializers.DateTimeField()


class ItemSerializer(serializers.Serializer[Any]):
    ref = Ref()
    stage = Ref()
    title = serializers.CharField(max_length=200)
    values = serializers.DictField(child=serializers.JSONField())
    outcome = Ref(allow_null=True)
    closed_at = serializers.DateTimeField(allow_null=True)
    created_at = serializers.DateTimeField()
    updated_at = serializers.DateTimeField()
    notes = NoteSerializer(many=True)
    tasks = TaskSerializer(many=True)
    stage_changes = StageChangeSerializer(many=True)


class IslandSerializer(serializers.Serializer[Any]):
    x = serializers.FloatField(min_value=-1000, max_value=1000)
    z = serializers.FloatField(min_value=-1000, max_value=1000)


class TrackerSerializer(serializers.Serializer[Any]):
    ref = Ref()
    name = serializers.CharField(max_length=100)
    template = serializers.CharField(max_length=50)
    default_tasks = serializers.JSONField()
    created_at = serializers.DateTimeField()
    archived_at = serializers.DateTimeField(allow_null=True)
    stages = StageSerializer(many=True)
    fields = FieldSerializer(many=True)  # type: ignore[assignment]  # DRF pops declared fields
    outcomes = OutcomeSerializer(many=True)
    items = ItemSerializer(many=True)
    island = IslandSerializer(allow_null=True)


class MilestoneSerializer(serializers.Serializer[Any]):
    kind = serializers.ChoiceField(choices=MilestoneKind.choices)
    tracker = Ref(allow_null=True)
    item = Ref()
    stage = Ref(allow_null=True)
    task = Ref(allow_null=True)
    at = serializers.DateTimeField()


class ExportSerializer(serializers.Serializer[Any]):
    format = serializers.ChoiceField(choices=[FORMAT])
    version = serializers.ChoiceField(choices=[VERSION])
    exported_at = serializers.DateTimeField(required=False)
    trackers = TrackerSerializer(many=True)
    milestones = MilestoneSerializer(many=True)
