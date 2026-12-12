from django.db.models import QuerySet
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.serializers import BaseSerializer

from tracking.models import Tracker
from tracking.serializers import (
    TemplateSerializer,
    TrackerCreateSerializer,
    TrackerDetailSerializer,
    TrackerSerializer,
)
from tracking.services import create_tracker, load_template, template_slugs


@extend_schema(responses=TemplateSerializer(many=True))
@api_view(["GET"])
def templates(request: Request) -> Response:
    """The Templates a Tracker can be created from."""
    data = [{"slug": slug, "name": load_template(slug).name} for slug in template_slugs()]
    return Response(data)


class TrackerViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet[Tracker],
):
    def get_queryset(self) -> QuerySet[Tracker]:
        trackers = Tracker.objects.filter(user=self.request.user.pk)
        if self.action == "retrieve":
            return trackers.prefetch_related("stages", "fields", "outcomes")
        return trackers

    def get_serializer_class(self) -> type[BaseSerializer[Tracker]]:
        return {
            "list": TrackerSerializer,
            "create": TrackerCreateSerializer,
        }.get(self.action, TrackerDetailSerializer)  # type: ignore[return-value]

    @extend_schema(request=TrackerCreateSerializer, responses={201: TrackerDetailSerializer})
    def create(self, request: Request) -> Response:
        serializer = TrackerCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        tracker = create_tracker(
            request.user,  # type: ignore[arg-type]
            serializer.validated_data["name"],
            serializer.validated_data["template"],
        )
        return Response(TrackerDetailSerializer(tracker).data, status=status.HTTP_201_CREATED)
