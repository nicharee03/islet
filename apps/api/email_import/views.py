import secrets

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import HttpRequest, HttpResponseRedirect
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from accounts.models import User
from email_import import google, services
from email_import.serializers import ConnectUrlSerializer, GmailStatusSerializer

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
