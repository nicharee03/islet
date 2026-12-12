from types import SimpleNamespace
from typing import Any

from accounts.permissions import IsSignedInOwner


def allowed(obj: Any, user_id: int = 1) -> bool:
    request: Any = SimpleNamespace(user=SimpleNamespace(pk=user_id))
    return IsSignedInOwner().has_object_permission(request, view=None, obj=obj)  # type: ignore[arg-type]


def test_only_the_owner_reaches_an_object() -> None:
    assert allowed(SimpleNamespace(user_id=1))
    assert not allowed(SimpleNamespace(user_id=2))


def test_objects_without_an_owner_are_refused() -> None:
    assert not allowed(SimpleNamespace())
