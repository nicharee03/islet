from dataclasses import replace
from typing import Any

import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking import services
from tracking.services import create_tracker

pytestmark = pytest.mark.django_db


def create(api: APIClient, **data: str) -> Any:
    body = {"name": "Job Search 2027", "template": "job-applications", **data}
    return api.post("/api/trackers/", body, format="json")


def test_templates_are_listed(api: APIClient) -> None:
    response = api.get("/api/templates/")

    assert response.json() == [{"slug": "job-applications", "name": "Job Applications"}]


def test_creating_a_tracker_copies_the_template(api: APIClient) -> None:
    response = create(api)

    assert response.status_code == 201
    tracker = response.json()
    template = services.load_template("job-applications")
    assert tracker["name"] == "Job Search 2027"
    assert [s["name"] for s in tracker["stages"]] == list(template.stages)
    assert [(f["name"], f["type"], f["choices"]) for f in tracker["fields"]] == [
        (f.name, f.type, list(f.choices)) for f in template.fields
    ]
    assert [(o["label"], o["kind"]) for o in tracker["outcomes"]] == [
        (o.label, o.kind) for o in template.outcomes
    ]


def test_changing_the_template_afterwards_leaves_trackers_alone(
    api: APIClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    tracker_id = create(api).json()["id"]
    original = services.load_template("job-applications")

    changed = replace(original, stages=("Applied", "Hired"), outcomes=original.outcomes[:1])
    monkeypatch.setattr(services, "load_template", lambda slug: changed)

    tracker = api.get(f"/api/trackers/{tracker_id}/").json()
    assert [s["name"] for s in tracker["stages"]] == list(original.stages)
    assert len(tracker["outcomes"]) == len(original.outcomes)


def test_a_user_can_have_several_trackers_listed_in_order(api: APIClient) -> None:
    create(api, name="First")
    create(api, name="Second")

    names = [t["name"] for t in api.get("/api/trackers/").json()]

    assert names == ["First", "Second"]


def test_the_list_carries_each_trackers_stages_in_order(api: APIClient) -> None:
    tracker = create(api).json()
    stages = tracker["stages"]
    api.post(
        f"/api/trackers/{tracker['id']}/stages/reorder/",
        {"stages": [s["id"] for s in reversed(stages)]},
        format="json",
    )

    listed = api.get("/api/trackers/").json()[0]["stages"]

    assert [s["name"] for s in listed] == [s["name"] for s in reversed(stages)]


def test_the_list_carries_each_trackers_fields_and_outcomes(api: APIClient) -> None:
    tracker = create(api).json()

    listed = api.get("/api/trackers/").json()[0]

    assert listed["fields"] == tracker["fields"]
    assert listed["outcomes"] == tracker["outcomes"]


def test_users_only_see_their_own_trackers(api: APIClient, grace: User) -> None:
    theirs = create_tracker(grace, "Grace's search", "job-applications")
    create(api, name="Mine")

    assert [t["name"] for t in api.get("/api/trackers/").json()] == ["Mine"]
    assert api.get(f"/api/trackers/{theirs.pk}/").status_code == 404


def test_trackers_need_sign_in() -> None:
    api = APIClient()

    assert api.get("/api/trackers/").status_code == 403
    assert (
        api.post("/api/trackers/", {"name": "x", "template": "job-applications"}).status_code == 403
    )
    assert api.get("/api/templates/").status_code == 403


@pytest.mark.parametrize(
    ("data", "field"),
    [
        ({"template": "habits"}, "template"),
        ({"name": "   "}, "name"),
        ({"name": "x" * 101}, "name"),
    ],
)
def test_creating_a_tracker_validates_input(
    api: APIClient, data: dict[str, str], field: str
) -> None:
    response = create(api, **data)

    assert response.status_code == 400
    assert field in response.json()
