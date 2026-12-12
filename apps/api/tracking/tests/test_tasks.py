from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from tracking.models import Item, Task, Tracker
from tracking.services import create_item, create_tracker, load_template

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


@pytest.fixture
def item(tracker: Tracker) -> Item:
    return create_item(tracker, "Acme", {})


def add(api: APIClient, item: Item, **data: Any) -> Any:
    return api.post("/api/tasks/", {"item": item.pk, "title": "Take-home", **data}, format="json")


def upcoming(api: APIClient) -> list[dict[str, Any]]:
    response = api.get("/api/tasks/upcoming/")
    assert response.status_code == 200
    return response.json()  # type: ignore[no-any-return]


def test_new_items_get_the_templates_default_tasks(api: APIClient, item: Item) -> None:
    titles = [t["title"] for t in api.get("/api/tasks/", {"item": item.pk}).json()]

    assert titles == [t["title"] for t in load_template("job-applications").default_tasks]


def test_a_time_without_an_offset_is_read_and_shown_in_the_users_time_zone(
    api: APIClient, ada: User, item: Item
) -> None:
    ada.time_zone = "Asia/Bangkok"
    ada.save()

    response = add(api, item, due_at="2027-01-16T09:00")

    assert response.status_code == 201
    assert response.json()["due_at"] == "2027-01-16T09:00:00+07:00"
    assert Task.objects.get(pk=response.json()["id"]).due_at == datetime(
        2027, 1, 16, 2, 0, tzinfo=UTC
    )


def test_a_time_follows_daylight_saving_in_the_users_time_zone(
    api: APIClient, ada: User, item: Item
) -> None:
    ada.time_zone = "America/New_York"
    ada.save()

    winter = add(api, item, due_at="2027-01-15T09:00").json()["id"]
    summer = add(api, item, due_at="2027-07-15T09:00").json()["id"]

    assert Task.objects.get(pk=winter).due_at.hour == 14  # type: ignore[union-attr]
    assert Task.objects.get(pk=summer).due_at.hour == 13  # type: ignore[union-attr]


def test_a_date_stays_the_same_date_whatever_the_time_zone(
    api: APIClient, ada: User, item: Item
) -> None:
    task_id = add(api, item, due_date="2027-01-15").json()["id"]

    for zone in ("Pacific/Kiritimati", "Etc/GMT+12"):
        ada.time_zone = zone
        ada.save()
        assert api.get(f"/api/tasks/{task_id}/").json()["due_date"] == "2027-01-15"


def test_tasks_are_edited_completed_reopened_and_deleted(api: APIClient, item: Item) -> None:
    task_id = add(api, item).json()["id"]
    url = f"/api/tasks/{task_id}/"

    edited = api.patch(url, {"title": "Finish take-home", "due_date": "2027-01-15"}, format="json")
    done = api.patch(url, {"completed": True}, format="json").json()
    again = api.patch(url, {"completed": True}, format="json").json()
    reopened = api.patch(url, {"completed": False}, format="json").json()

    assert edited.json()["title"] == "Finish take-home"
    assert done["completed_at"] is not None
    assert again["completed_at"] == done["completed_at"]
    assert reopened["completed_at"] is None
    assert api.delete(url).status_code == 204
    assert not Task.objects.filter(pk=task_id).exists()


@pytest.mark.parametrize(
    ("data", "field"),
    [
        ({"due_at": "2027-01-15T09:00", "due_date": "2027-01-15"}, "non_field_errors"),
        ({"title": ""}, "title"),
        ({"due_date": "2027-02-30"}, "due_date"),
        ({"due_at": "tomorrow"}, "due_at"),
    ],
)
def test_tasks_validate_input(api: APIClient, item: Item, data: dict[str, str], field: str) -> None:
    response = add(api, item, **data)

    assert response.status_code == 400
    assert field in response.json()


def test_a_task_cannot_get_both_kinds_of_due_date_by_editing(api: APIClient, item: Item) -> None:
    task_id = add(api, item, due_date="2027-01-15").json()["id"]

    response = api.patch(f"/api/tasks/{task_id}/", {"due_at": "2027-01-15T09:00"}, format="json")

    assert response.status_code == 400


def test_upcoming_lists_open_dated_tasks_across_trackers_soonest_first(
    api: APIClient, ada: User, item: Item
) -> None:
    other = create_item(create_tracker(ada, "Side projects", "job-applications"), "Blog", {})
    archived = create_tracker(ada, "Old search", "job-applications")
    hidden = create_item(archived, "Hidden", {})
    api.post(f"/api/trackers/{archived.pk}/archive/")
    today = timezone.now().date()

    add(api, item, title="Later", due_date=str(today + timedelta(days=5)))
    add(api, other, title="Soon", due_at=(timezone.now() + timedelta(hours=1)).isoformat())
    add(api, item, title="Today, no time", due_date=str(today))
    done = add(api, item, title="Done", due_date=str(today)).json()["id"]
    api.patch(f"/api/tasks/{done}/", {"completed": True}, format="json")
    Task.objects.create(item=hidden, title="Archived", due_date=today)

    tasks = upcoming(api)

    titles = [t["title"] for t in tasks]
    assert titles[0] == "Today, no time"
    assert set(titles) == {"Today, no time", "Soon", "Later"}  # no undated, done or archived
    assert titles.index("Soon") < titles.index("Later")
    later = next(t for t in tasks if t["title"] == "Later")
    assert later["urgency"] == "later"
    assert later["day"] == str(today + timedelta(days=5))
    assert later["tracker_name"] == "Job Search 2027"
    assert later["item_title"] == "Acme"


def test_upcoming_days_and_urgency_use_the_users_time_zone(
    api: APIClient, ada: User, item: Item
) -> None:
    ada.time_zone = "Asia/Bangkok"
    ada.save()
    yesterday = datetime.now(UTC) - timedelta(days=1)
    add(api, item, title="Missed", due_at=yesterday.isoformat())

    task = upcoming(api)[0]

    assert task["urgency"] == "overdue"
    assert task["day"] == str(yesterday.astimezone(ZoneInfo("Asia/Bangkok")).date())


def test_users_cannot_see_or_change_anyone_elses_tasks(api: APIClient, grace: User) -> None:
    theirs = create_item(create_tracker(grace, "Grace's", "job-applications"), "Theirs", {})
    task = Task.objects.create(item=theirs, title="Private", due_date=date(2027, 1, 15))

    assert api.get("/api/tasks/").json() == []
    assert upcoming(api) == []
    assert api.get(f"/api/tasks/{task.pk}/").status_code == 404
    assert (
        api.patch(f"/api/tasks/{task.pk}/", {"completed": True}, format="json").status_code == 404
    )
    assert api.delete(f"/api/tasks/{task.pk}/").status_code == 404
    assert add(api, theirs).status_code == 400
    task.refresh_from_db()
    assert task.completed_at is None


def test_tasks_need_sign_in() -> None:
    api = APIClient()

    assert api.get("/api/tasks/").status_code == 403
    assert api.get("/api/tasks/upcoming/").status_code == 403
    assert api.post("/api/tasks/", {}).status_code == 403
