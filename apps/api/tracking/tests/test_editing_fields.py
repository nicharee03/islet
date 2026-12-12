from typing import Any

import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking.models import Field, Tracker
from tracking.services import create_item, create_tracker

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


def field(tracker: Tracker, name: str) -> Field:
    return tracker.fields.get(name=name)


def add(api: APIClient, tracker: Tracker, **body: Any) -> Any:
    return api.post(f"/api/trackers/{tracker.pk}/fields/", body, format="json")


def detail(api: APIClient, tracker: Tracker) -> dict[str, Any]:
    data: dict[str, Any] = api.get(f"/api/trackers/{tracker.pk}/").json()
    return data


def test_a_new_field_appears_on_the_tracker_and_takes_values(
    api: APIClient, tracker: Tracker
) -> None:
    response = add(api, tracker, name="Referral", type="single_choice", choices=["Yes", "No"])

    assert response.status_code == 201
    new = response.json()
    assert detail(api, tracker)["fields"][-1] == new
    assert new["position"] == len(detail(api, tracker)["fields"]) - 1
    item = create_item(tracker, "Acme", {})
    saved = api.patch(f"/api/items/{item.pk}/", {"values": {str(new["id"]): "Yes"}}, format="json")
    assert saved.json()["values"] == {str(new["id"]): "Yes"}


@pytest.mark.parametrize(
    ("body", "error"),
    [
        ({"name": "Company", "type": "text"}, "name"),
        ({"name": "company", "type": "text"}, "name"),
        ({"name": "", "type": "text"}, "name"),
        ({"name": "x" * 51, "type": "text"}, "name"),
        ({"name": "Size", "type": "colour"}, "type"),
        ({"name": "Size", "type": "single_choice"}, "choices"),
        ({"name": "Size", "type": "single_choice", "choices": ["S", "s"]}, "choices"),
        ({"name": "Size", "type": "multiple_choice", "choices": [""]}, "choices"),
        ({"name": "Size", "type": "number", "choices": ["S"]}, "choices"),
    ],
)
def test_new_fields_are_validated(
    api: APIClient, tracker: Tracker, body: dict[str, Any], error: str
) -> None:
    before = tracker.fields.count()

    response = add(api, tracker, **body)

    assert response.status_code == 400
    assert error in response.json()
    assert tracker.fields.count() == before


def test_fields_are_renamed_with_unique_names(api: APIClient, tracker: Tracker) -> None:
    company = field(tracker, "Company")

    renamed = api.patch(f"/api/fields/{company.pk}/", {"name": "Employer"}, format="json")
    clash = api.patch(f"/api/fields/{company.pk}/", {"name": "role"}, format="json")

    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Employer"
    assert clash.status_code == 400


@pytest.mark.parametrize("change", [{"type": "number"}, {"type": "text"}, {"choices": ["Remote"]}])
def test_a_fields_type_and_choices_cannot_change(
    api: APIClient, tracker: Tracker, change: dict[str, Any]
) -> None:
    company = field(tracker, "Company")

    response = api.patch(f"/api/fields/{company.pk}/", {"name": "Company", **change}, format="json")

    assert response.status_code == 400
    company.refresh_from_db()
    assert (company.type, company.choices) == ("text", [])


def test_deleting_a_field_removes_its_values_from_every_item(
    api: APIClient, tracker: Tracker
) -> None:
    company, role = field(tracker, "Company"), field(tracker, "Role")
    acme = create_item(tracker, "Acme", {str(company.pk): "Acme", str(role.pk): "Dev"})
    globex = create_item(tracker, "Globex", {str(company.pk): "Globex"})
    empty = create_item(tracker, "Initech", {})

    assert api.delete(f"/api/fields/{company.pk}/").status_code == 204

    for item in (acme, globex, empty):
        item.refresh_from_db()
    assert acme.values == {str(role.pk): "Dev"}
    assert globex.values == {}
    assert empty.values == {}
    fields = detail(api, tracker)["fields"]
    assert "Company" not in [f["name"] for f in fields]
    assert [f["position"] for f in fields] == list(range(len(fields)))


def test_deleting_a_field_leaves_other_trackers_alone(
    api: APIClient, tracker: Tracker, ada: User
) -> None:
    other = create_tracker(ada, "Other", "job-applications")
    other_company = field(other, "Company")
    kept = create_item(other, "Acme", {str(other_company.pk): "Acme"})

    api.delete(f"/api/fields/{field(tracker, 'Company').pk}/")

    kept.refresh_from_db()
    assert kept.values == {str(other_company.pk): "Acme"}


def test_users_cannot_edit_anyone_elses_fields(api: APIClient, grace: User) -> None:
    theirs = create_tracker(grace, "Grace's", "job-applications")
    company = field(theirs, "Company")

    assert add(api, theirs, name="x", type="text").status_code == 404
    assert api.patch(f"/api/fields/{company.pk}/", {"name": "x"}, format="json").status_code == 404
    assert api.delete(f"/api/fields/{company.pk}/").status_code == 404
    assert theirs.fields.filter(name="Company").exists()


def test_an_archived_trackers_fields_cannot_be_edited(api: APIClient, tracker: Tracker) -> None:
    api.post(f"/api/trackers/{tracker.pk}/archive/")

    assert add(api, tracker, name="x", type="text").status_code == 400
    assert api.delete(f"/api/fields/{field(tracker, 'Company').pk}/").status_code == 404


def test_editing_fields_needs_sign_in(tracker: Tracker) -> None:
    api = APIClient()

    assert add(api, tracker, name="x", type="text").status_code == 403
    assert api.delete(f"/api/fields/{field(tracker, 'Company').pk}/").status_code == 403
