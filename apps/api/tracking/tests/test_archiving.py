import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking.models import Field, Item, Note, Outcome, Stage, Tracker
from tracking.services import create_item, create_tracker

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


@pytest.fixture
def item(tracker: Tracker) -> Item:
    company = str(tracker.fields.get(name="Company").pk)
    item = create_item(tracker, "Acme", {company: "Acme"})
    Note.objects.create(item=item, text="Called them")
    return item


def names(api: APIClient, **params: str) -> list[str]:
    return [t["name"] for t in api.get("/api/trackers/", params).json()]


def test_archiving_hides_a_tracker_and_everything_in_it(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    response = api.post(f"/api/trackers/{tracker.pk}/archive/")

    assert response.status_code == 200
    assert response.json()["archived_at"]
    assert names(api) == []
    assert names(api, archived="true") == ["Job Search 2027"]
    assert api.get("/api/items/", {"tracker": tracker.pk}).json() == []
    assert api.get(f"/api/items/{item.pk}/").status_code == 404
    assert api.get("/api/notes/", {"item": item.pk}).json() == []
    # It can still be opened, to show that it's archived and restore it.
    assert api.get(f"/api/trackers/{tracker.pk}/").json()["archived_at"]


def test_nothing_can_be_added_to_an_archived_tracker(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    api.post(f"/api/trackers/{tracker.pk}/archive/")

    new_item = api.post("/api/items/", {"tracker": tracker.pk, "title": "x"}, format="json")
    new_note = api.post("/api/notes/", {"item": item.pk, "text": "x"}, format="json")

    assert (new_item.status_code, new_note.status_code) == (400, 400)


def test_archiving_twice_keeps_the_first_time(api: APIClient, tracker: Tracker) -> None:
    first = api.post(f"/api/trackers/{tracker.pk}/archive/").json()["archived_at"]

    assert api.post(f"/api/trackers/{tracker.pk}/archive/").json()["archived_at"] == first


def test_restoring_brings_everything_back_as_it_was(
    api: APIClient, tracker: Tracker, item: Item
) -> None:
    before = api.get(f"/api/items/{item.pk}/").json()
    api.post(f"/api/trackers/{tracker.pk}/archive/")

    response = api.post(f"/api/trackers/{tracker.pk}/restore/")

    assert response.status_code == 200
    assert response.json()["archived_at"] is None
    assert names(api) == ["Job Search 2027"]
    assert api.get(f"/api/items/{item.pk}/").json() == before
    assert [n["text"] for n in api.get("/api/notes/", {"item": item.pk}).json()] == ["Called them"]


def test_deleting_a_tracker_removes_all_of_its_data(
    api: APIClient, ada: User, tracker: Tracker, item: Item
) -> None:
    kept = create_tracker(ada, "Kept", "job-applications")
    create_item(kept, "Kept item", {})

    assert api.delete(f"/api/trackers/{tracker.pk}/").status_code == 204

    assert not Tracker.objects.filter(pk=tracker.pk).exists()
    for model in (Stage, Field, Outcome, Item):
        assert not model.objects.filter(tracker=tracker.pk).exists()
    assert not Note.objects.exists()
    assert Item.objects.filter(tracker=kept).count() == 1


def test_an_archived_tracker_can_be_deleted(api: APIClient, tracker: Tracker, item: Item) -> None:
    api.post(f"/api/trackers/{tracker.pk}/archive/")

    assert api.delete(f"/api/trackers/{tracker.pk}/").status_code == 204
    assert not Tracker.objects.exists()


def test_users_cannot_archive_restore_or_delete_anyone_elses_tracker(
    api: APIClient, grace: User
) -> None:
    theirs = create_tracker(grace, "Grace's search", "job-applications")

    assert api.post(f"/api/trackers/{theirs.pk}/archive/").status_code == 404
    assert api.post(f"/api/trackers/{theirs.pk}/restore/").status_code == 404
    assert api.delete(f"/api/trackers/{theirs.pk}/").status_code == 404
    assert names(api, archived="true") == []
    theirs.refresh_from_db()
    assert theirs.archived_at is None


def test_archiving_needs_sign_in(tracker: Tracker) -> None:
    api = APIClient()

    assert api.post(f"/api/trackers/{tracker.pk}/archive/").status_code == 403
    assert api.post(f"/api/trackers/{tracker.pk}/restore/").status_code == 403
    assert api.delete(f"/api/trackers/{tracker.pk}/").status_code == 403
