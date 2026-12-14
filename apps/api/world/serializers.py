from rest_framework import serializers

from world.models import MAX_COORDINATE, IslandPosition


class HomeSerializer(serializers.Serializer[dict[str, int]]):
    milestones = serializers.IntegerField(
        help_text="Every Milestone the user has earned, deleted Trackers' included."
    )


class IslandPositionSerializer(serializers.ModelSerializer[IslandPosition]):
    tracker = serializers.IntegerField(source="tracker_id", read_only=True)
    x = serializers.FloatField(min_value=-MAX_COORDINATE, max_value=MAX_COORDINATE)
    z = serializers.FloatField(min_value=-MAX_COORDINATE, max_value=MAX_COORDINATE)

    class Meta:
        model = IslandPosition
        fields = ["tracker", "x", "z"]
