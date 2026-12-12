from datetime import datetime, timedelta
from typing import Any

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from progression.models import Milestone
from tracking.models import Tracker
from tracking.services import create_item, create_tracker

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Any:
    """A controllable now(). Item.created_at and the 24-hour rule both read it."""

    class Clock:
        now = timezone.now()

        def advance(self, by: timedelta) -> None:
            self.now += by

    c = Clock()
    monkeypatch.setattr(timezone, "now", lambda: c.now)
    return c


def kinds() -> list[str]:
    return [m.kind for m in Milestone.objects.all()]


def stage_id(tracker: Tracker, name: str) -> int:
    return tracker.stages.get(name=name).pk


def move(api: APIClient, item_id: int, stage: int) -> None:
    response = api.post(f"/api/items/{item_id}/move/", {"stage": stage}, format="json")
    assert response.status_code == 200, response.json()


def new_item(api: APIClient, tracker: Tracker) -> int:
    response = api.post("/api/items/", {"tracker": tracker.pk, "title": "Acme"}, format="json")
    assert response.status_code == 201, response.json()
    item_id: int = response.json()["id"]
    return item_id


def test_creating_an_item_writes_exactly_one_milestone(api: APIClient, tracker: Tracker) -> None:
    item = new_item(api, tracker)

    milestone = Milestone.objects.get()
    assert (milestone.kind, milestone.item_id, milestone.tracker_id) == (
        "item_created",
        item,
        tracker.pk,
    )


def test_reaching_a_stage_for_the_first_time_writes_one_milestone(
    api: APIClient, tracker: Tracker
) -> None:
    item = new_item(api, tracker)
    applied, interview = stage_id(tracker, "Applied"), stage_id(tracker, "Interview")

    move(api, item, applied)
    move(api, item, interview)
    move(api, item, applied)  # back again
    move(api, item, interview)  # and forward again
    move(api, item, stage_id(tracker, "Wishlist"))  # the Stage it started in

    reached = [m.stage_id for m in Milestone.objects.filter(kind="stage_reached")]
    assert len(reached) == 2
    assert set(reached) == {applied, interview}


def test_completing_a_task_writes_one_milestone_even_if_redone(
    api: APIClient, tracker: Tracker
) -> None:
    item = new_item(api, tracker)
    task = api.post("/api/tasks/", {"item": item, "title": "Follow up"}, format="json").json()

    for completed in (True, False, True):
        api.patch(f"/api/tasks/{task['id']}/", {"completed": completed}, format="json")

    milestone = Milestone.objects.get(kind="task_completed")
    assert (milestone.task_id, milestone.item_id) == (task["id"], item)


def test_a_task_created_already_completed_earns_its_milestone(
    api: APIClient, tracker: Tracker
) -> None:
    item = new_item(api, tracker)

    api.post("/api/tasks/", {"item": item, "title": "Sent CV", "completed": True}, format="json")

    assert kinds().count("task_completed") == 1


@pytest.mark.parametrize("outcome", ["Rejected", "Offer accepted", "Withdrawn"])
def test_closing_writes_one_milestone_whatever_the_outcome(
    api: APIClient, tracker: Tracker, outcome: str
) -> None:
    item = new_item(api, tracker)
    outcome_id = tracker.outcomes.get(label=outcome).pk

    api.post(f"/api/items/{item}/close/", {"outcome": outcome_id}, format="json")
    api.post(f"/api/items/{item}/reopen/")
    api.post(f"/api/items/{item}/close/", {"outcome": outcome_id}, format="json")

    assert kinds().count("item_closed") == 1


def test_deleting_an_item_within_24_hours_reverses_its_milestones(
    api: APIClient, tracker: Tracker, clock: Any
) -> None:
    item = new_item(api, tracker)
    move(api, item, stage_id(tracker, "Applied"))
    other = new_item(api, tracker)
    clock.advance(timedelta(hours=24) - timedelta(seconds=1))

    assert api.delete(f"/api/items/{item}/").status_code == 204

    assert [m.item_id for m in Milestone.objects.all()] == [other]


def test_after_24_hours_an_items_milestones_are_permanent(
    api: APIClient, tracker: Tracker, clock: Any
) -> None:
    item = new_item(api, tracker)
    move(api, item, stage_id(tracker, "Applied"))
    clock.advance(timedelta(hours=24))

    api.delete(f"/api/items/{item}/")

    assert sorted(kinds()) == ["item_created", "stage_reached"]


def test_deleting_a_tracker_keeps_its_milestones(api: APIClient, tracker: Tracker) -> None:
    new_item(api, tracker)

    api.delete(f"/api/trackers/{tracker.pk}/")

    milestone = Milestone.objects.get()
    assert (milestone.kind, milestone.tracker_id) == ("item_created", None)


def test_milestones_are_append_only(tracker: Tracker) -> None:
    create_item(tracker, "Acme", {})
    milestone = Milestone.objects.get()
    milestone.at = datetime(2020, 1, 1, tzinfo=timezone.get_current_timezone())

    with pytest.raises(ValueError, match="append-only"):
        milestone.save()


def test_each_tracker_shows_its_own_milestone_count(
    api: APIClient, tracker: Tracker, ada: User
) -> None:
    other = create_tracker(ada, "Other", "job-applications")
    item = new_item(api, tracker)
    move(api, item, stage_id(tracker, "Applied"))
    new_item(api, other)

    listed = {t["id"]: t["milestones"] for t in api.get("/api/trackers/").json()}
    assert listed == {tracker.pk: 2, other.pk: 1}
    assert api.get(f"/api/trackers/{tracker.pk}/").json()["milestones"] == 2


def test_milestones_are_kept_per_user(api: APIClient, tracker: Tracker, grace: User) -> None:
    theirs = create_tracker(grace, "Grace's", "job-applications")
    create_item(theirs, "Theirs", {})
    new_item(api, tracker)

    assert Milestone.objects.filter(user=grace).count() == 1
    assert api.get(f"/api/trackers/{theirs.pk}/").status_code == 404
    assert api.get("/api/trackers/").json()[0]["milestones"] == 1
