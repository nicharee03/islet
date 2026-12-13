import json
from datetime import date

from django.core.exceptions import RequestDataTooBig
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import JsonResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response

from accounts.models import User
from portability import services


def _user(request: Request) -> User:
    return request.user  # type: ignore[return-value]  # every view here requires sign-in


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(["GET"])
def export(request: Request) -> JsonResponse:
    """All the user's data as one versioned JSON file, downloaded."""
    response = JsonResponse(services.export(_user(request)))
    name = f"islet-export-{date.today().isoformat()}.json"
    response["Content-Disposition"] = f'attachment; filename="{name}"'
    return response


# shortcut: the file is read whole, capped by Django's DATA_UPLOAD_MAX_MEMORY_SIZE (2.5 MB);
# raise that setting if real exports outgrow it.
@extend_schema(request=OpenApiTypes.OBJECT, responses={201: None})
@api_view(["POST"])
def import_file(request: Request) -> Response:
    """Restores an export into this account, if it's empty. Changes nothing if anything fails."""
    try:
        data = json.loads(request._request.body)
    except RequestDataTooBig:
        return Response(
            {"detail": ["The file is too big to import."]},
            status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        )
    except (ValueError, UnicodeDecodeError):
        return Response({"detail": ["The file isn't JSON."]}, status=status.HTTP_400_BAD_REQUEST)
    try:
        services.import_into(_user(request), data)
    except DjangoValidationError as e:
        return Response({"detail": e.messages}, status=status.HTTP_400_BAD_REQUEST)
    return Response(status=status.HTTP_201_CREATED)
