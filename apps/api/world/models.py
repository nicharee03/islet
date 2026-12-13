from django.db import models

# Positions are world units on the ground plane; this keeps a stray drag findable.
MAX_COORDINATE = 1000


class IslandPosition(models.Model):
    """Where the user has moved a Tracker's Island in their World."""

    tracker = models.OneToOneField(
        "tracking.Tracker",
        on_delete=models.CASCADE,
        primary_key=True,
        related_name="island_position",
    )
    x = models.FloatField()
    z = models.FloatField()

    def __str__(self) -> str:
        return f"Island of tracker {self.tracker_id} at ({self.x}, {self.z})"
