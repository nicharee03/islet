import json
from typing import Any

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from accounts.models import User
from progression.models import Milestone
from tracking.models import Note, Task, Tracker
from tracking.services import (
    archive_tracker,
    close_item,
    create_item,
    create_tracker,
    delete_item,
    delete_stage,
    move_item,
    set_task_completed,
)
from world.models import IslandPosition

pytestmark = pytest.mark.django_db


def fill(user: User) -> None:
    """An account with a bit of everything, including rows a Milestone outlived."""
    search = create_tracker(user, "Job Search 2027", "job-applications")
    company = str(search.fields.get(name="Company").pk)
    stages = list(search.stages.all())
    acme = create_item(search, "Acme", {company: "Acme"})
    move_item(acme, stages[1])
    Note.objects.create(item=acme, text="Met the team")
    task = acme.tasks.first() or Task.objects.create(item=acme, title="Send CV")
    set_task_completed(task, True)
    globex = create_item(search, "Globex", {})
    close_item(globex, search.outcomes.get(label="Rejected"))
    gone = create_item(search, "Initech", {})
    move_item(gone, stages[2])
    delete_item(gone)
    delete_stage(stages[-1], None)  # Hidden, kept for history
    IslandPosition.objects.create(tracker=search, x=12.5, z=-4)
    old = create_tracker(user, "Old hunt", "job-applications")
    create_item(old, "Umbrella", {})
    archive_tracker(old)


def client(user: User) -> APIClient:
    c = APIClient()
    c.force_login(user)
    return c


def exported(c: APIClient) -> dict[str, Any]:
    response = c.get("/api/portability/export/")
    assert response.status_code == 200
    assert "attachment" in response["Content-Disposition"]
    data: dict[str, Any] = json.loads(response.content)
    data.pop("exported_at")
    return data


def test_export_then_import_into_a_new_account_gives_the_same_data(ada: User, grace: User) -> None:
    fill(ada)
    first = exported(client(ada))

    response = client(grace).post("/api/portability/import/", first, format="json")

    assert response.status_code == 201, response.content
    assert exported(client(grace)) == first
    assert len(first["trackers"]) == 2
    assert (
        Milestone.objects.filter(user=grace).count() == Milestone.objects.filter(user=ada).count()
    )


def test_import_only_works_into_an_empty_account(ada: User, grace: User) -> None:
    fill(ada)
    create_tracker(grace, "Mine", "job-applications")

    response = client(grace).post("/api/portability/import/", exported(client(ada)), format="json")

    assert response.status_code == 400
    assert Tracker.objects.filter(user=grace).count() == 1


@pytest.mark.parametrize(
    "tamper",
    [
        lambda d: d.update(version=99),
        lambda d: d["trackers"][0]["items"][0].update(stage=9999),  # Points outside the file
        lambda d: d["trackers"][0]["items"][0]["values"].update({"9999": "x"}),
        lambda d: d["trackers"][1]["items"][0].update(outcome=None, closed_at="2026-01-01T00:00Z"),
        lambda d: d["trackers"][0]["stages"].append(dict(d["trackers"][0]["stages"][0])),
        lambda d: d["milestones"][0].update(tracker=9999),
    ],
)
def test_a_tampered_file_is_refused_and_nothing_is_written(
    ada: User, grace: User, tamper: Any
) -> None:
    fill(ada)
    data = exported(client(ada))
    tamper(data)
    data["exported_at"] = "2026-12-13T00:00:00Z"

    response = client(grace).post("/api/portability/import/", data, format="json")

    assert response.status_code == 400
    assert not Tracker.objects.filter(user=grace).exists()
    assert not Milestone.objects.filter(user=grace).exists()


def test_a_file_that_isnt_json_is_refused(ada: User) -> None:
    response = client(ada).post(
        "/api/portability/import/", "not json", content_type="application/json"
    )

    assert response.status_code == 400


@override_settings(DATA_UPLOAD_MAX_MEMORY_SIZE=100)
def test_a_file_that_is_too_big_is_refused(ada: User) -> None:
    response = client(ada).post("/api/portability/import/", {"x": "y" * 200}, format="json")

    assert response.status_code == 413


def test_import_only_ever_writes_to_the_signed_in_user(ada: User, grace: User) -> None:
    fill(grace)
    graces = Tracker.objects.filter(user=grace).first()
    assert graces is not None
    data = exported(client(grace))
    data["exported_at"] = "2026-12-13T00:00:00Z"
    # A ref matching Grace's database ID still only means a row in the file
    data["trackers"][0]["ref"] = graces.pk
    data["milestones"] = [m | {"tracker": None} for m in data["milestones"]]

    assert client(ada).post("/api/portability/import/", data, format="json").status_code == 201

    assert Tracker.objects.filter(user=grace).count() == 2
    assert Tracker.objects.filter(user=ada).count() == 2
    assert (
        not Tracker.objects.filter(user=grace, name="Job Search 2027")
        .exclude(pk=graces.pk)
        .exists()
    )


def test_export_holds_only_the_users_own_data(ada: User, grace: User) -> None:
    fill(grace)

    assert exported(client(ada)) == {
        "format": "islet",
        "version": 1,
        "trackers": [],
        "milestones": [],
    }


def test_signed_out_users_can_neither_export_nor_import() -> None:
    assert APIClient().get("/api/portability/export/").status_code == 403
    assert APIClient().post("/api/portability/import/", {}, format="json").status_code == 403
