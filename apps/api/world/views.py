from drf_spectacular.utils import extend_schema
from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response

from accounts.models import User
from world import services
from world.serializers import IslandPositionSerializer


def _user(request: Request) -> User:
    return request.user  # type: ignore[return-value]  # every view here requires sign-in


@extend_schema(responses=IslandPositionSerializer(many=True))
@api_view(["GET"])
def islands(request: Request) -> Response:
    """Where the user has moved their Islands. Islands never moved aren't listed."""
    return Response(IslandPositionSerializer(services.positions(_user(request)), many=True).data)


@extend_schema(request=IslandPositionSerializer, responses=IslandPositionSerializer)
@api_view(["PUT"])
def island(request: Request, tracker_id: int) -> Response:
    """Saves where a Tracker's Island was moved to."""
    serializer = IslandPositionSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    position = services.move_island(_user(request), tracker_id, **serializer.validated_data)
    return Response(IslandPositionSerializer(position).data)
