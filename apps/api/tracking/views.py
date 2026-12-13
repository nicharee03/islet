from collections.abc import Callable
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

from tracking.models import Field, Item, Note, Stage, Task, Tracker
from tracking.serializers import (
    FieldCreateSerializer,
    FieldRenameSerializer,
    FieldSerializer,
    ItemCloseSerializer,
    ItemMoveSerializer,
    ItemSerializer,
    ItemUpdateSerializer,
    NoteSerializer,
    NoteUpdateSerializer,
    StageChangeSerializer,
    StageReorderSerializer,
    StageSerializer,
    StageWriteSerializer,
    TaskSerializer,
    TaskUpdateSerializer,
    TemplateSerializer,
    TrackerCreateSerializer,
    TrackerDetailSerializer,
    TrackerSerializer,
    UpcomingTaskSerializer,
)
from tracking.services import (
    add_field,
    add_stage,
    archive_tracker,
    close_item,
    create_tracker,
    delete_field,
    delete_item,
    delete_stage,
    load_template,
    move_item,
    rename_field,
    rename_stage,
    reopen_item,
    reorder_stages,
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
            return trackers.filter(archived_at__isnull=not archived).prefetch_related(
                "stages", "fields", "outcomes"
            )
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

    @extend_schema(request=StageWriteSerializer, responses={201: StageSerializer})
    @action(detail=True, methods=["post"])
    def stages(self, request: Request, pk: str) -> Response:
        """Adds a Stage at the end of the Tracker's Stages."""
        tracker = self._active_tracker()
        serializer = StageWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stage = _domain(lambda: add_stage(tracker, serializer.validated_data["name"]))
        return Response(StageSerializer(stage).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=StageReorderSerializer, responses=StageSerializer(many=True))
    @action(detail=True, methods=["post"], url_path="stages/reorder")
    def reorder_stages(self, request: Request, pk: str) -> Response:
        """Puts the Tracker's Stages in the order given by their IDs."""
        tracker = self._active_tracker()
        serializer = StageReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stages = _domain(lambda: reorder_stages(tracker, serializer.validated_data["stages"]))
        return Response(StageSerializer(stages, many=True).data)

    @extend_schema(request=FieldCreateSerializer, responses={201: FieldSerializer})
    @action(detail=True, methods=["post"])
    def fields(self, request: Request, pk: str) -> Response:
        """Adds a Field at the end of the Tracker's Fields."""
        tracker = self._active_tracker()
        serializer = FieldCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        field = _domain(lambda: add_field(tracker, data["name"], data["type"], data["choices"]))
        return Response(FieldSerializer(field).data, status=status.HTTP_201_CREATED)

    def _active_tracker(self) -> Tracker:
        tracker = self.get_object()
        if tracker.archived_at is not None:
            raise ValidationError({"detail": ["Restore this Tracker to change it."]})
        return tracker


def _domain[T](run: Callable[[], T]) -> T:
    """Runs a service, turning its domain errors into a 400 response."""
    try:
        return run()
    except DjangoValidationError as e:
        raise ValidationError(e.message_dict) from e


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

    def perform_destroy(self, instance: Item) -> None:
        delete_item(instance)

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


@extend_schema_view(
    destroy=extend_schema(
        description="Deletes (hides) a Stage. If it holds Items, `move_to` says where they go.",
        parameters=[OpenApiParameter("move_to", int, description="The Stage its Items move to.")],
    )
)
class StageViewSet(
    mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet[Stage]
):
    http_method_names = ["patch", "delete"]
    serializer_class = StageSerializer

    def get_queryset(self) -> QuerySet[Stage]:
        return Stage.objects.filter(
            tracker__user=self.request.user.pk, tracker__archived_at=None
        ).select_related("tracker")

    @extend_schema(request=StageWriteSerializer, responses=StageSerializer)
    def partial_update(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        """Renames a Stage."""
        stage = self.get_object()
        serializer = StageWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stage = _domain(lambda: rename_stage(stage, serializer.validated_data["name"]))
        return Response(StageSerializer(stage).data)

    def destroy(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        stage = self.get_object()
        raw = request.query_params.get("move_to")
        if raw is not None and not raw.isdigit():
            raise ValidationError({"move_to": ["Must be an ID."]})
        move_to = Stage.objects.filter(pk=int(raw), tracker=stage.tracker).first() if raw else None
        if raw and move_to is None:
            raise ValidationError({"move_to": ["Choose another Stage of this Tracker."]})
        _domain(lambda: delete_stage(stage, move_to))
        return Response(status=status.HTTP_204_NO_CONTENT)


class FieldViewSet(
    mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet[Field]
):
    """Rename or delete a Field. Deleting removes its value from every Item."""

    http_method_names = ["patch", "delete"]
    serializer_class = FieldSerializer

    def get_queryset(self) -> QuerySet[Field]:
        return Field.objects.filter(
            tracker__user=self.request.user.pk, tracker__archived_at=None
        ).select_related("tracker")

    @extend_schema(request=FieldRenameSerializer, responses=FieldSerializer)
    def partial_update(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        """Renames a Field. Its type and choices can't change."""
        field = self.get_object()
        serializer = FieldRenameSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        field = _domain(lambda: rename_field(field, serializer.validated_data["name"]))
        return Response(FieldSerializer(field).data)

    def destroy(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        delete_field(self.get_object())
        return Response(status=status.HTTP_204_NO_CONTENT)
