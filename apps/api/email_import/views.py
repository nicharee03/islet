import secrets

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404, HttpRequest, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from accounts.models import User
from email_import import claude, google, services
from email_import.models import Suggestion, SuggestionKind
from email_import.serializers import (
    AcceptSerializer,
    ConnectUrlSerializer,
    GmailStatusSerializer,
    ImportResultSerializer,
    SuggestionSerializer,
)
from tracking.models import Item, Tracker
from tracking.serializers import ItemSerializer

STATE_KEY = "gmail_oauth_state"
SETTINGS_PAGE = "/profile"


def _user(request: Request) -> User:
    return request.user  # type: ignore[return-value]  # every view here requires sign-in


def _status(request: Request) -> Response:
    return Response(GmailStatusSerializer(services.connection(_user(request))).data)


@extend_schema(responses=GmailStatusSerializer)
@api_view(["GET"])
def gmail_status(request: Request) -> Response:
    """Whether Gmail is connected, needs reconnecting, and the notice was agreed to."""
    return _status(request)


@extend_schema(request=None, responses=ConnectUrlSerializer)
@api_view(["POST"])
def gmail_connect(request: Request) -> Response:
    """Starts connecting: returns Google's consent page to send the browser to."""
    if not google.configured():
        raise ValidationError({"detail": ["Gmail isn't set up on this server."]})
    state = secrets.token_urlsafe(32)
    request.session[STATE_KEY] = state
    return Response({"url": google.auth_url(state)})


@extend_schema(exclude=True)
@api_view(["GET"])
def gmail_callback(request: Request) -> HttpResponseRedirect:
    """Google sends the browser here. Always redirects back to the app, never an error page."""
    django_request: HttpRequest = request._request
    expected = django_request.session.pop(STATE_KEY, None)
    state, code = request.query_params.get("state"), request.query_params.get("code")
    if not expected or not state or not secrets.compare_digest(state, expected) or not code:
        return HttpResponseRedirect(f"{SETTINGS_PAGE}?gmail=failed")
    try:
        services.finish_connect(_user(request), code)
    except (google.GoogleError, KeyError):
        return HttpResponseRedirect(f"{SETTINGS_PAGE}?gmail=failed")
    return HttpResponseRedirect(f"{SETTINGS_PAGE}?gmail=connected")


@extend_schema(request=None, responses=GmailStatusSerializer)
@api_view(["POST"])
def gmail_disconnect(request: Request) -> Response:
    """Disconnects Gmail and deletes its token."""
    services.disconnect(_user(request))
    return _status(request)


@extend_schema(request=None, responses=GmailStatusSerializer)
@api_view(["POST"])
def agree_to_notice(request: Request) -> Response:
    """Records that the user agreed matching email text may go to Anthropic's API."""
    services.agree_to_notice(_user(request))
    return _status(request)


@extend_schema(request=None, responses={200: GmailStatusSerializer})
@api_view(["POST"])
def gmail_check(request: Request) -> Response:
    """Checks Islet can read Gmail now, as an import would. Marks it for reconnecting if not."""
    try:
        services.access_for_import(_user(request))
    except DjangoValidationError as e:
        raise ValidationError({"detail": e.messages}) from e
    except google.GoogleError as e:
        return Response({"detail": [str(e)]}, status=status.HTTP_502_BAD_GATEWAY)
    return _status(request)


def _tracker(request: Request, tracker_id: int) -> Tracker:
    return get_object_or_404(Tracker, pk=tracker_id, user=request.user.pk, archived_at=None)


def _suggestion(request: Request, suggestion_id: int) -> Suggestion:
    return get_object_or_404(
        Suggestion.objects.select_related("tracker__user", "item__stage", "stage", "outcome"),
        pk=suggestion_id,
        tracker__user=request.user.pk,
        tracker__archived_at=None,
    )


@extend_schema(request=None, responses=ImportResultSerializer)
@api_view(["POST"])
def check_email(request: Request, tracker_id: int) -> Response:
    """Reads the Tracker's new matching emails and makes Suggestions from them."""
    tracker = _tracker(request, tracker_id)
    try:
        result = services.check_email(tracker)
    except DjangoValidationError as e:
        raise ValidationError({"detail": e.messages}) from e
    except (google.GoogleError, claude.ClaudeUnavailable) as e:
        return Response({"detail": [str(e)]}, status=status.HTTP_502_BAD_GATEWAY)
    return Response(ImportResultSerializer(result).data)


@extend_schema(responses=SuggestionSerializer(many=True))
@api_view(["GET"])
def suggestions(request: Request, tracker_id: int) -> Response:
    """The Tracker's pending Suggestions, oldest email first."""
    tracker = _tracker(request, tracker_id)
    suggestions = tracker.suggestions.select_related("item__stage", "stage", "outcome")
    return Response(SuggestionSerializer(suggestions, many=True).data)


@extend_schema(request=AcceptSerializer, responses={201: ItemSerializer})
@api_view(["POST"])
def accept_suggestion(request: Request, suggestion_id: int) -> Response:
    """Creates the suggested Item, with any edits, and a Note linking to the email."""
    suggestion = _suggestion(request, suggestion_id)
    edits = AcceptSerializer(data=request.data)
    edits.is_valid(raise_exception=True)
    picked = edits.validated_data.get("item")
    item = None
    if picked is not None:
        item = Item.objects.filter(pk=picked, tracker__user=request.user.pk).first()
        if item is None:
            raise ValidationError({"item": ["There is no such Item."]})
    try:
        item = services.accept(
            suggestion,
            edits.validated_data.get("title"),
            edits.validated_data.get("values"),
            item,
        )
    except Suggestion.DoesNotExist as e:
        raise Http404 from e  # Accepted or rejected by another request meanwhile
    except DjangoValidationError as e:
        if suggestion.kind == SuggestionKind.NEW_ITEM:
            raise ValidationError({"values": e.message_dict}) from e
        raise ValidationError(e.message_dict) from e
    return Response(ItemSerializer(item).data, status=status.HTTP_201_CREATED)


@extend_schema(responses={204: None})
@api_view(["DELETE"])
def reject_suggestion(request: Request, suggestion_id: int) -> Response:
    """Rejects a Suggestion for good."""
    services.reject(_suggestion(request, suggestion_id))
    return Response(status=status.HTTP_204_NO_CONTENT)
