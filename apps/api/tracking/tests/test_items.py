from typing import Any

import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking.models import Item, Note, Tracker
from tracking.services import create_item, create_tracker

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


def field_id(tracker: Tracker, name: str) -> str:
    return str(tracker.fields.get(name=name).pk)


def add(api: APIClient, tracker: Tracker, **data: Any) -> Any:
    return api.post("/api/items/", {"tracker": tracker.pk, "title": "Acme", **data}, format="json")


def test_a_new_item_starts_in_the_first_stage_with_its_values(
    api: APIClient, tracker: Tracker
) -> None:
    company, salary = field_id(tracker, "Company"), field_id(tracker, "Salary")

    response = add(
        api,
        tracker,
        values={company: " Acme ", salary: {"amount": "85000.00", "currency": "GBP"}},
    )

    assert response.status_code == 201
    item = response.json()
    assert item["stage"] == tracker.stages.get(position=0).pk
    assert item["values"] == {
        company: "Acme",
        salary: {"amount": "85000.00", "currency": "GBP"},
    }


def test_a_new_item_can_start_in_another_stage(api: APIClient, tracker: Tracker) -> None:
    applied = tracker.stages.get(name="Applied")

    assert add(api, tracker, stage=applied.pk).json()["stage"] == applied.pk


def test_invalid_values_are_rejected_with_messages_per_field(
    api: APIClient, tracker: Tracker
) -> None:
    link, mode = field_id(tracker, "Job posting"), field_id(tracker, "Work mode")

    response = add(api, tracker, values={link: "not a link", mode: "Office"})

    assert response.status_code == 400
    errors = response.json()["values"]
    assert set(errors) == {link, mode}
    assert "http" in errors[link][0]
    assert not Item.objects.exists()


@pytest.mark.parametrize(
    "data",
    [{"title": ""}, {"title": "x" * 201}, {"values": ["not", "an", "object"]}],
)
def test_creating_an_item_validates_input(
    api: APIClient, tracker: Tracker, data: dict[str, Any]
) -> None:
    response = add(api, tracker, **data)

    assert response.status_code == 400
    assert set(response.json()) == set(data)


def test_a_stage_of_another_tracker_is_rejected(
    api: APIClient, ada: User, tracker: Tracker
) -> None:
    other = create_tracker(ada, "Other", "job-applications")

    response = add(api, tracker, stage=other.stages.first().pk)  # type: ignore[union-attr]

    assert response.status_code == 400
    assert "stage" in response.json()


def test_items_are_listed_per_tracker_in_order(api: APIClient, ada: User, tracker: Tracker) -> None:
    other = create_tracker(ada, "Other", "job-applications")
    create_item(tracker, "First", {})
    create_item(other, "Elsewhere", {})
    create_item(tracker, "Second", {})

    response = api.get("/api/items/", {"tracker": tracker.pk})

    assert [i["title"] for i in response.json()] == ["First", "Second"]
    assert api.get("/api/items/", {"tracker": "x"}).status_code == 400


def test_editing_an_item_replaces_its_title_and_values(api: APIClient, tracker: Tracker) -> None:
    company, role = field_id(tracker, "Company"), field_id(tracker, "Role")
    item = create_item(tracker, "Acme", {company: "Acme"})
    applied = tracker.stages.get(name="Applied")

    response = api.patch(
        f"/api/items/{item.pk}/",
        {"title": "Acme backend", "values": {role: "Backend"}, "stage": applied.pk},
        format="json",
    )

    assert response.status_code == 200
    item.refresh_from_db()
    assert (item.title, item.values) == ("Acme backend", {role: "Backend"})
    assert item.stage.position == 0  # moving Stages is #13's job, so it's ignored here


def test_editing_an_item_validates_values(api: APIClient, tracker: Tracker) -> None:
    item = create_item(tracker, "Acme", {})
    salary = field_id(tracker, "Salary")

    response = api.patch(
        f"/api/items/{item.pk}/",
        {"values": {salary: {"amount": "1.234", "currency": "GBP"}}},
        format="json",
    )

    assert response.status_code == 400
    assert list(response.json()["values"]) == [salary]


def test_deleting_an_item_removes_it_and_its_notes(api: APIClient, tracker: Tracker) -> None:
    item = create_item(tracker, "Acme", {})
    Note.objects.create(item=item, text="Called them")

    assert api.delete(f"/api/items/{item.pk}/").status_code == 204
    assert not Item.objects.exists()
    assert not Note.objects.exists()


def test_notes_are_added_edited_listed_in_time_order_and_deleted(
    api: APIClient, tracker: Tracker
) -> None:
    item = create_item(tracker, "Acme", {})

    first = api.post("/api/notes/", {"item": item.pk, "text": "Applied online"}, format="json")
    api.post("/api/notes/", {"item": item.pk, "text": "Recruiter called"}, format="json")
    note_id = first.json()["id"]
    edited = api.patch(f"/api/notes/{note_id}/", {"text": "Applied on their site"}, format="json")

    assert first.status_code == 201
    assert first.json()["created_at"]
    assert edited.json()["text"] == "Applied on their site"
    notes = api.get("/api/notes/", {"item": item.pk}).json()
    assert [n["text"] for n in notes] == ["Applied on their site", "Recruiter called"]
    assert api.delete(f"/api/notes/{note_id}/").status_code == 204
    assert [n["text"] for n in api.get("/api/notes/", {"item": item.pk}).json()] == [
        "Recruiter called"
    ]


@pytest.mark.parametrize("text", ["", "x" * 10_001])
def test_notes_validate_their_text(api: APIClient, tracker: Tracker, text: str) -> None:
    item = create_item(tracker, "Acme", {})

    response = api.post("/api/notes/", {"item": item.pk, "text": text}, format="json")

    assert response.status_code == 400
    assert "text" in response.json()


def test_users_cannot_read_or_change_anyone_elses_items_or_notes(
    api: APIClient, grace: User
) -> None:
    theirs = create_tracker(grace, "Grace's search", "job-applications")
    item = create_item(theirs, "Grace's item", {})
    note = Note.objects.create(item=item, text="private")

    assert api.get("/api/items/").json() == []
    assert api.get("/api/items/", {"tracker": theirs.pk}).json() == []
    assert api.get(f"/api/items/{item.pk}/").status_code == 404
    assert api.patch(f"/api/items/{item.pk}/", {"title": "x"}, format="json").status_code == 404
    assert api.delete(f"/api/items/{item.pk}/").status_code == 404
    assert add(api, theirs).status_code == 400  # their Tracker isn't a valid choice

    assert api.get("/api/notes/").json() == []
    assert api.get(f"/api/notes/{note.pk}/").status_code == 404
    assert api.patch(f"/api/notes/{note.pk}/", {"text": "x"}, format="json").status_code == 404
    assert api.delete(f"/api/notes/{note.pk}/").status_code == 404
    assert api.post("/api/notes/", {"item": item.pk, "text": "x"}).status_code == 400

    item.refresh_from_db()
    note.refresh_from_db()
    assert (item.title, note.text) == ("Grace's item", "private")


def test_items_and_notes_need_sign_in() -> None:
    api = APIClient()

    assert api.get("/api/items/").status_code == 403
    assert api.post("/api/items/", {}).status_code == 403
    assert api.get("/api/notes/").status_code == 403
    assert api.post("/api/notes/", {}).status_code == 403


def test_a_note_cannot_be_moved_to_another_item(api: APIClient, tracker: Tracker) -> None:
    item, other = create_item(tracker, "Acme", {}), create_item(tracker, "Globex", {})
    note = Note.objects.create(item=item, text="Called them")

    api.patch(f"/api/notes/{note.pk}/", {"item": other.pk}, format="json")

    note.refresh_from_db()
    assert note.item == item


def test_null_clears_a_value(api: APIClient, tracker: Tracker) -> None:
    company, role = field_id(tracker, "Company"), field_id(tracker, "Role")
    item = create_item(tracker, "Acme", {company: "Acme", role: "Backend"})

    response = api.patch(
        f"/api/items/{item.pk}/", {"values": {company: "Acme", role: None}}, format="json"
    )

    assert response.status_code == 200
    assert response.json()["values"] == {company: "Acme"}
