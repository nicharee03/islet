from typing import Any
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import QuerySet
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.serializers import BaseSerializer

from tracking.models import Item, Note, Task, Tracker
from tracking.serializers import (
    ItemCloseSerializer,
    ItemMoveSerializer,
    ItemSerializer,
    ItemUpdateSerializer,
    NoteSerializer,
    NoteUpdateSerializer,
    StageChangeSerializer,
    TaskSerializer,
    TaskUpdateSerializer,
    TemplateSerializer,
    TrackerCreateSerializer,
    TrackerDetailSerializer,
    TrackerSerializer,
    UpcomingTaskSerializer,
)
from tracking.services import (
    archive_tracker,
    close_item,
    create_tracker,
    load_template,
    move_item,
    reopen_item,
    restore_tracker,
    template_slugs,
    upcoming_tasks,
)


@extend_schema(responses=TemplateSerializer(many=True))
@api_view(["GET"])
def templates(request: Request) -> Response:
    """The Templates a Tracker can be created from."""
    data = [{"slug": slug, "name": load_template(slug).name} for slug in template_slugs()]
    return Response(data)


@extend_schema_view(
    list=extend_schema(
        parameters=[
            OpenApiParameter(
                "archived", bool, description="List Archived Trackers instead of active ones."
            )
        ]
    ),
    destroy=extend_schema(description="Permanently deletes a Tracker and all of its data."),
)
class TrackerViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet[Tracker],
):
    def get_queryset(self) -> QuerySet[Tracker]:
        trackers = Tracker.objects.filter(user=self.request.user.pk)
        if self.action == "list":
            archived = self.request.query_params.get("archived") == "true"
            return trackers.filter(archived_at__isnull=not archived)
        # Retrieve still finds an Archived Tracker, so it can be shown as archived and restored.
        return trackers.prefetch_related("stages", "fields", "outcomes")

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

    @extend_schema(request=None, responses=TrackerDetailSerializer)
    @action(detail=True, methods=["post"])
    def archive(self, request: Request, pk: str) -> Response:
        return Response(TrackerDetailSerializer(archive_tracker(self.get_object())).data)

    @extend_schema(request=None, responses=TrackerDetailSerializer)
    @action(detail=True, methods=["post"])
    def restore(self, request: Request, pk: str) -> Response:
        return Response(TrackerDetailSerializer(restore_tracker(self.get_object())).data)


def _id_param(name: str, about: str) -> OpenApiParameter:
    return OpenApiParameter(name, int, description=f"Only the {about} with this ID.")


def _filter_by_id(queryset: QuerySet[Any], request: Request, name: str) -> QuerySet[Any]:
    value = request.query_params.get(name)
    if value is None:
        return queryset
    if not value.isdigit():
        raise ValidationError({name: ["Must be an ID."]})
    return queryset.filter(**{f"{name}_id": int(value)})


@extend_schema_view(
    list=extend_schema(
        parameters=[
            _id_param("tracker", "Items of the Tracker"),
            OpenApiParameter(
                "closed", bool, description="Only closed Items (true) or open ones (false)."
            ),
        ]
    )
)
class ItemViewSet(viewsets.ModelViewSet[Item]):
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self) -> QuerySet[Item]:
        items = Item.objects.filter(
            tracker__user=self.request.user.pk, tracker__archived_at=None
        ).select_related("tracker")
        closed = self.request.query_params.get("closed")
        if closed in ("true", "false"):
            items = items.filter(closed_at__isnull=closed == "false")
        return _filter_by_id(items, self.request, "tracker")

    def get_serializer_class(self) -> type[BaseSerializer[Item]]:
        return ItemUpdateSerializer if self.action == "partial_update" else ItemSerializer

    @extend_schema(request=ItemMoveSerializer, responses=ItemSerializer)
    @action(detail=True, methods=["post"])
    def move(self, request: Request, pk: str) -> Response:
        """Moves the Item to another Stage of its Tracker, recording a Stage change."""
        item = self.get_object()
        serializer = ItemMoveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            item = move_item(item, serializer.validated_data["stage"])
        except DjangoValidationError as e:
            raise ValidationError(e.message_dict) from e
        return Response(ItemSerializer(item).data)

    @extend_schema(request=ItemCloseSerializer, responses=ItemSerializer)
    @action(detail=True, methods=["post"])
    def close(self, request: Request, pk: str) -> Response:
        """Closes the Item with one of its Tracker's Outcomes. It keeps its Stage."""
        item = self.get_object()
        serializer = ItemCloseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            item = close_item(item, serializer.validated_data["outcome"])
        except DjangoValidationError as e:
            raise ValidationError(e.message_dict) from e
        return Response(ItemSerializer(item).data)

    @extend_schema(request=None, responses=ItemSerializer)
    @action(detail=True, methods=["post"])
    def reopen(self, request: Request, pk: str) -> Response:
        """Puts a closed Item back on the Board at the Stage it reached."""
        return Response(ItemSerializer(reopen_item(self.get_object())).data)

    @extend_schema(responses=StageChangeSerializer(many=True))
    @action(detail=True, methods=["get"], url_path="stage-changes")
    def stage_changes(self, request: Request, pk: str) -> Response:
        """The Item's Stage history, oldest first."""
        changes = self.get_object().stage_changes.all()
        return Response(StageChangeSerializer(changes, many=True).data)


@extend_schema_view(list=extend_schema(parameters=[_id_param("item", "Notes on the Item")]))
class NoteViewSet(viewsets.ModelViewSet[Note]):
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self) -> QuerySet[Note]:
        notes = Note.objects.filter(
            item__tracker__user=self.request.user.pk, item__tracker__archived_at=None
        ).select_related("item__tracker")
        return _filter_by_id(notes, self.request, "item")

    def get_serializer_class(self) -> type[BaseSerializer[Note]]:
        return NoteUpdateSerializer if self.action == "partial_update" else NoteSerializer


@extend_schema_view(list=extend_schema(parameters=[_id_param("item", "Tasks on the Item")]))
class TaskViewSet(viewsets.ModelViewSet[Task]):
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self) -> QuerySet[Task]:
        tasks = Task.objects.filter(
            item__tracker__user=self.request.user.pk, item__tracker__archived_at=None
        ).select_related("item__tracker")
        return _filter_by_id(tasks, self.request, "item")

    def get_serializer_class(self) -> type[BaseSerializer[Task]]:
        return TaskUpdateSerializer if self.action == "partial_update" else TaskSerializer

    @extend_schema(responses=UpcomingTaskSerializer(many=True))
    @action(detail=False, methods=["get"])
    def upcoming(self, request: Request) -> Response:
        """Open, dated Tasks across all Trackers that aren't archived, soonest first.

        Each has the day it falls on and how urgent it is, in the user's time zone.
        """
        tz = ZoneInfo(request.user.time_zone)  # type: ignore[union-attr]
        tasks = upcoming_tasks(request.user, tz)  # type: ignore[arg-type]
        context = {"tz": tz, "now": timezone.now()}
        return Response(UpcomingTaskSerializer(tasks, many=True, context=context).data)
