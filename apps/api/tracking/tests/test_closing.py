from typing import Any

import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking.models import Item, Tracker
from tracking.services import create_item, create_tracker, move_item

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


@pytest.fixture
def item(tracker: Tracker) -> Item:
    return move_item(create_item(tracker, "Acme", {}), tracker.stages.get(name="Interview"))


def outcome(tracker: Tracker, label: str) -> int:
    return tracker.outcomes.get(label=label).pk


def close(api: APIClient, item: Item, outcome_id: int) -> Any:
    return api.post(f"/api/items/{item.pk}/close/", {"outcome": outcome_id}, format="json")


def titles(api: APIClient, tracker: Tracker, closed: str) -> list[str]:
    response = api.get("/api/items/", {"tracker": str(tracker.pk), "closed": closed})
    return [i["title"] for i in response.json()]


def test_closing_records_the_outcome_and_keeps_the_stage(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    response = close(api, item, outcome(tracker, "Rejected"))

    assert response.status_code == 200
    body = response.json()
    assert body["outcome"] == outcome(tracker, "Rejected")
    assert body["closed_at"]
    assert body["stage"] == tracker.stages.get(name="Interview").pk


def test_closed_items_leave_the_active_list_but_can_still_be_viewed(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    create_item(tracker, "Globex", {})
    close(api, item, outcome(tracker, "Rejected"))

    assert titles(api, tracker, "false") == ["Globex"]
    assert titles(api, tracker, "true") == ["Acme"]
    assert api.get(f"/api/items/{item.pk}/").status_code == 200
    assert len(api.get("/api/items/", {"tracker": tracker.pk}).json()) == 2


def test_closing_again_changes_only_the_outcome(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    first = close(api, item, outcome(tracker, "Rejected")).json()

    second = close(api, item, outcome(tracker, "Withdrawn")).json()

    assert second["outcome"] == outcome(tracker, "Withdrawn")
    assert second["closed_at"] == first["closed_at"]


def test_only_the_trackers_own_outcomes_are_accepted(
    api: APIClient, ada: User, grace: User, tracker: Tracker, item: Item
) -> None:
    mine = create_tracker(ada, "Other", "job-applications")
    theirs = create_tracker(grace, "Grace's", "job-applications")

    for other in (mine, theirs):
        response = close(api, item, outcome(other, "Rejected"))
        assert response.status_code == 400
        assert "outcome" in response.json()
    assert close(api, item, 999_999).status_code == 400
    item.refresh_from_db()
    assert item.closed_at is None


def test_a_closed_item_cannot_move_until_reopened(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    close(api, item, outcome(tracker, "Rejected"))
    offer = tracker.stages.get(name="Offer").pk

    moved = api.post(f"/api/items/{item.pk}/move/", {"stage": offer}, format="json")

    assert moved.status_code == 400
    assert "Reopen" in moved.json()["stage"][0]


def test_reopening_returns_the_item_to_the_board_at_its_stage(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    close(api, item, outcome(tracker, "Rejected"))

    response = api.post(f"/api/items/{item.pk}/reopen/")

    assert response.status_code == 200
    assert (response.json()["outcome"], response.json()["closed_at"]) == (None, None)
    assert response.json()["stage"] == tracker.stages.get(name="Interview").pk
    assert titles(api, tracker, "false") == ["Acme"]


def test_outcome_and_closed_at_cannot_be_set_by_editing(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    api.patch(
        f"/api/items/{item.pk}/",
        {"outcome": outcome(tracker, "Rejected"), "closed_at": "2027-01-01T00:00:00Z"},
        format="json",
    )

    item.refresh_from_db()
    assert (item.outcome, item.closed_at) == (None, None)


def test_users_cannot_close_or_reopen_anyone_elses_items(api: APIClient, grace: User) -> None:
    theirs = create_tracker(grace, "Grace's", "job-applications")
    item = create_item(theirs, "Theirs", {})

    assert close(api, item, outcome(theirs, "Rejected")).status_code == 404
    assert api.post(f"/api/items/{item.pk}/reopen/").status_code == 404
    item.refresh_from_db()
    assert item.closed_at is None


def test_closing_needs_sign_in(tracker: Tracker, item: Item) -> None:
    api = APIClient()

    assert close(api, item, outcome(tracker, "Rejected")).status_code == 403
    assert api.post(f"/api/items/{item.pk}/reopen/").status_code == 403
