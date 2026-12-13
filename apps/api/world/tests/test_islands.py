import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking.services import archive_tracker, create_tracker

pytestmark = pytest.mark.django_db


def test_a_moved_island_is_saved_and_listed(api: APIClient, ada: User) -> None:
    tracker = create_tracker(ada, "Job Search 2027", "job-applications")
    assert api.get("/api/world/islands/").json() == []

    moved = api.put(f"/api/world/islands/{tracker.id}/", {"x": 12.5, "z": -3}, format="json")
    api.put(f"/api/world/islands/{tracker.id}/", {"x": 4, "z": 8}, format="json")

    assert moved.status_code == 200
    assert api.get("/api/world/islands/").json() == [{"tracker": tracker.id, "x": 4, "z": 8}]


def test_an_archived_trackers_island_can_be_moved(api: APIClient, ada: User) -> None:
    tracker = create_tracker(ada, "Old hunt", "job-applications")
    archive_tracker(tracker)

    response = api.put(f"/api/world/islands/{tracker.id}/", {"x": 1, "z": 2}, format="json")

    assert response.status_code == 200


@pytest.mark.parametrize("body", [{"x": 1}, {"x": "far", "z": 0}, {"x": 1001, "z": 0}])
def test_bad_positions_are_refused(api: APIClient, ada: User, body: dict[str, object]) -> None:
    tracker = create_tracker(ada, "Job Search 2027", "job-applications")

    response = api.put(f"/api/world/islands/{tracker.id}/", body, format="json")

    assert response.status_code == 400


def test_users_only_see_and_move_their_own_islands(api: APIClient, grace: User) -> None:
    theirs = create_tracker(grace, "Grace's search", "job-applications")
    grace_api = APIClient()
    grace_api.force_login(grace)
    grace_api.put(f"/api/world/islands/{theirs.id}/", {"x": 1, "z": 1}, format="json")

    moved = api.put(f"/api/world/islands/{theirs.id}/", {"x": 9, "z": 9}, format="json")

    assert moved.status_code == 404
    assert api.get("/api/world/islands/").json() == []
    assert grace_api.get("/api/world/islands/").json() == [{"tracker": theirs.id, "x": 1, "z": 1}]


def test_signed_out_users_get_nothing() -> None:
    assert APIClient().get("/api/world/islands/").status_code == 403
    assert APIClient().put("/api/world/islands/1/", {"x": 0, "z": 0}).status_code == 403
