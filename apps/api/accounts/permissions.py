from typing import TYPE_CHECKING, Any

from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request

if TYPE_CHECKING:  # importing views at runtime is circular: views load the default permissions
    from rest_framework.views import APIView


class IsSignedInOwner(IsAuthenticated):
    """The default permission for every endpoint: signed in, and only your own objects.

    An object is yours if its `user_id` is your id. An object without `user_id` is refused,
    so a model owned some other way must give its endpoint its own permission.
    """

    def has_object_permission(self, request: Request, view: "APIView", obj: Any) -> bool:
        return getattr(obj, "user_id", None) == request.user.pk
