from typing import Any

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from rest_framework.test import APIClient

from accounts.models import User
from tracking.models import Item, StageChange, Tracker
from tracking.services import create_item, create_tracker, move_item

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


def stage(tracker: Tracker, name: str) -> int:
    return tracker.stages.get(name=name).pk


def move(api: APIClient, item: Item, stage_id: int) -> Any:
    return api.post(f"/api/items/{item.pk}/move/", {"stage": stage_id}, format="json")


def history(api: APIClient, item: Item) -> list[tuple[int | None, int]]:
    changes = api.get(f"/api/items/{item.pk}/stage-changes/").json()
    return [(c["from_stage"], c["to_stage"]) for c in changes]


def test_a_new_item_starts_its_history_in_its_first_stage(api: APIClient, tracker: Tracker) -> None:
    item_id = api.post(
        "/api/items/",
        {"tracker": tracker.pk, "title": "Acme", "stage": stage(tracker, "Applied")},
        format="json",
    ).json()["id"]

    assert history(api, Item.objects.get(pk=item_id)) == [(None, stage(tracker, "Applied"))]


def test_items_move_forwards_backwards_and_skip_stages_with_history_in_order(
    api: APIClient, tracker: Tracker
) -> None:
    item = create_item(tracker, "Acme", {})
    wishlist, interview, applied = (stage(tracker, n) for n in ("Wishlist", "Interview", "Applied"))

    assert move(api, item, interview).json()["stage"] == interview
    assert move(api, item, applied).json()["stage"] == applied

    assert history(api, item) == [(None, wishlist), (wishlist, interview), (interview, applied)]
    item.refresh_from_db()
    assert item.stage_id == applied


def test_moving_to_the_current_stage_records_nothing(api: APIClient, tracker: Tracker) -> None:
    item = create_item(tracker, "Acme", {})

    assert move(api, item, item.stage_id).status_code == 200
    assert len(history(api, item)) == 1


def test_an_item_cannot_move_to_a_stage_of_another_tracker(
    api: APIClient, ada: User, tracker: Tracker, grace: User
) -> None:
    item = create_item(tracker, "Acme", {})
    mine = create_tracker(ada, "Other", "job-applications")
    theirs = create_tracker(grace, "Grace's", "job-applications")

    for other in (mine, theirs):
        response = move(api, item, stage(other, "Applied"))
        assert response.status_code == 400
        assert "stage" in response.json()
    assert move(api, item, 999_999).status_code == 400
    item.refresh_from_db()
    assert item.stage.name == "Wishlist"
    assert len(history(api, item)) == 1


def test_stage_changes_are_append_only(api: APIClient, tracker: Tracker) -> None:
    item = move_item(create_item(tracker, "Acme", {}), tracker.stages.get(name="Applied"))
    change = item.stage_changes.last()
    assert change is not None

    change.to_stage = tracker.stages.get(name="Offer")
    with pytest.raises(ValueError, match="append-only"):
        change.save()
    url = f"/api/items/{item.pk}/stage-changes/"
    assert api.post(url, {}).status_code == 405
    assert api.delete(url).status_code == 405


def test_users_cannot_move_or_see_the_history_of_anyone_elses_items(
    api: APIClient, grace: User
) -> None:
    theirs = create_tracker(grace, "Grace's", "job-applications")
    item = create_item(theirs, "Theirs", {})

    assert move(api, item, stage(theirs, "Applied")).status_code == 404
    assert api.get(f"/api/items/{item.pk}/stage-changes/").status_code == 404
    item.refresh_from_db()
    assert item.stage.name == "Wishlist"


def test_items_of_an_archived_tracker_cannot_move(api: APIClient, tracker: Tracker) -> None:
    item = create_item(tracker, "Acme", {})
    api.post(f"/api/trackers/{tracker.pk}/archive/")

    assert move(api, item, stage(tracker, "Applied")).status_code == 404


def test_moving_needs_sign_in(tracker: Tracker) -> None:
    item = create_item(tracker, "Acme", {})
    api = APIClient()

    assert move(api, item, stage(tracker, "Applied")).status_code == 403
    assert api.get(f"/api/items/{item.pk}/stage-changes/").status_code == 403


def test_deleting_a_tracker_deletes_its_stage_history(api: APIClient, tracker: Tracker) -> None:
    move_item(create_item(tracker, "Acme", {}), tracker.stages.get(name="Applied"))

    assert api.delete(f"/api/trackers/{tracker.pk}/").status_code == 204
    assert not StageChange.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_existing_items_get_a_first_stage_change_when_history_is_added() -> None:
    executor = MigrationExecutor(connection)
    executor.migrate([("tracking", "0004_stage_changes")])
    apps = executor.loader.project_state([("tracking", "0004_stage_changes")]).apps
    user = apps.get_model("accounts", "User").objects.create(email="old@example.com")
    old_tracker = apps.get_model("tracking", "Tracker").objects.create(
        user=user, name="Old", template="job-applications"
    )
    applied = apps.get_model("tracking", "Stage").objects.create(
        tracker=old_tracker, name="Applied", position=0
    )
    old_item = apps.get_model("tracking", "Item").objects.create(
        tracker=old_tracker, stage=applied, title="Old item"
    )

    executor = MigrationExecutor(connection)
    executor.migrate(executor.loader.graph.leaf_nodes())

    change = StageChange.objects.get(item_id=old_item.pk)
    assert (change.from_stage_id, change.to_stage_id) == (None, applied.pk)
    assert change.at == old_item.created_at
