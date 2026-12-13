from django.db.models import QuerySet
from django.shortcuts import get_object_or_404

from accounts.models import User
from tracking.models import Tracker
from world.models import IslandPosition


def positions(user: User) -> QuerySet[IslandPosition]:
    """The user's moved Islands, archived Trackers' included."""
    return IslandPosition.objects.filter(tracker__user=user).order_by("tracker_id")


def move_island(user: User, tracker_id: int, x: float, z: float) -> IslandPosition:
    """Saves where the user moved an Island. Someone else's Tracker is simply not found."""
    tracker = get_object_or_404(Tracker, pk=tracker_id, user=user)
    position, _ = IslandPosition.objects.update_or_create(
        tracker=tracker, defaults={"x": x, "z": z}
    )
    return position
