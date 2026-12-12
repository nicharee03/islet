from typing import Any

import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking.models import MAX_STAGES, Item, Stage, Tracker
from tracking.services import create_item, create_tracker

pytestmark = pytest.mark.django_db


@pytest.fixture
def tracker(ada: User) -> Tracker:
    return create_tracker(ada, "Job Search 2027", "job-applications")  # 6 Stages


def names(api: APIClient, tracker: Tracker) -> list[str]:
    return [s["name"] for s in api.get(f"/api/trackers/{tracker.pk}/").json()["stages"]]


def stage(tracker: Tracker, name: str) -> Stage:
    return tracker.stages.get(name=name)


def add(api: APIClient, tracker: Tracker, name: str) -> Any:
    return api.post(f"/api/trackers/{tracker.pk}/stages/", {"name": name}, format="json")


def delete(api: APIClient, s: Stage, move_to: Stage | None = None) -> Any:
    query = f"?move_to={move_to.pk}" if move_to else ""
    return api.delete(f"/api/stages/{s.pk}/{query}")


def test_stages_are_added_at_the_end_up_to_the_cap(api: APIClient, tracker: Tracker) -> None:
    assert add(api, tracker, "Assessment").status_code == 201
    assert add(api, tracker, "Reference check").status_code == 201

    ninth = add(api, tracker, "One too many")

    assert ninth.status_code == 400
    assert str(MAX_STAGES) in ninth.json()["name"][0]
    assert names(api, tracker)[-2:] == ["Assessment", "Reference check"]
    assert len(names(api, tracker)) == MAX_STAGES


def test_stages_are_renamed_with_unique_names(api: APIClient, tracker: Tracker) -> None:
    applied = stage(tracker, "Applied")

    renamed = api.patch(f"/api/stages/{applied.pk}/", {"name": "Sent"}, format="json")
    clash = api.patch(f"/api/stages/{applied.pk}/", {"name": "offer"}, format="json")

    assert renamed.status_code == 200
    assert clash.status_code == 400
    assert add(api, tracker, "Interview").status_code == 400
    assert names(api, tracker)[1] == "Sent"


@pytest.mark.parametrize("name", ["", "x" * 51])
def test_stage_names_are_validated(api: APIClient, tracker: Tracker, name: str) -> None:
    assert add(api, tracker, name).status_code == 400


def test_stages_are_reordered(api: APIClient, tracker: Tracker) -> None:
    ids = [s.pk for s in tracker.stages.all()]
    new_order = list(reversed(ids))

    response = api.post(
        f"/api/trackers/{tracker.pk}/stages/reorder/", {"stages": new_order}, format="json"
    )

    assert response.status_code == 200
    assert [s["id"] for s in response.json()] == new_order
    assert names(api, tracker)[0] == "Offer"


@pytest.mark.parametrize("change", ["missing", "duplicate", "foreign"])
def test_a_reorder_must_list_every_stage_once(
    api: APIClient, tracker: Tracker, ada: User, change: str
) -> None:
    ids = [s.pk for s in tracker.stages.all()]
    other = create_tracker(ada, "Other", "job-applications").stages.first()
    assert other is not None
    bad = {
        "missing": ids[1:],
        "duplicate": [ids[0], *ids[:-1]],
        "foreign": [other.pk, *ids[1:]],
    }[change]

    response = api.post(
        f"/api/trackers/{tracker.pk}/stages/reorder/", {"stages": bad}, format="json"
    )

    assert response.status_code == 400
    assert names(api, tracker)[0] == "Wishlist"


def test_deleting_a_stage_with_items_needs_somewhere_to_move_them(
    api: APIClient, tracker: Tracker
) -> None:
    applied, interview = stage(tracker, "Applied"), stage(tracker, "Interview")
    item = create_item(tracker, "Acme", {}, applied)

    refused = delete(api, applied)
    assert refused.status_code == 400
    assert "move_to" in refused.json()
    assert delete(api, applied, applied).status_code == 400

    assert delete(api, applied, interview).status_code == 204
    item.refresh_from_db()
    assert item.stage == interview
    assert "Applied" not in names(api, tracker)


def test_moving_items_off_a_deleted_stage_writes_stage_changes_and_history_keeps_its_name(
    api: APIClient, tracker: Tracker
) -> None:
    applied, interview = stage(tracker, "Applied"), stage(tracker, "Interview")
    item = create_item(tracker, "Acme", {}, applied)

    delete(api, applied, interview)

    history = api.get(f"/api/items/{item.pk}/stage-changes/").json()
    assert [(c["from_stage_name"], c["to_stage_name"]) for c in history] == [
        (None, "Applied"),
        ("Applied", "Interview"),
    ]


def test_closed_items_move_too(api: APIClient, tracker: Tracker) -> None:
    applied, offer = stage(tracker, "Applied"), stage(tracker, "Offer")
    item = create_item(tracker, "Acme", {}, applied)
    api.post(
        f"/api/items/{item.pk}/close/",
        {"outcome": tracker.outcomes.get(label="Rejected").pk},
        format="json",
    )

    assert delete(api, applied, offer).status_code == 204
    item.refresh_from_db()
    assert item.stage == offer


def test_an_empty_stage_is_deleted_without_a_move_and_the_rest_close_up(
    api: APIClient, tracker: Tracker
) -> None:
    assert delete(api, stage(tracker, "Screening")).status_code == 204

    stages = api.get(f"/api/trackers/{tracker.pk}/").json()["stages"]
    assert [s["position"] for s in stages] == list(range(5))
    # The name is free again, and the cap counts only visible Stages.
    assert add(api, tracker, "Screening").status_code == 201
    assert Stage.all_objects.filter(tracker=tracker, name="Screening").count() == 2


def test_a_deleted_stage_cannot_be_used_or_changed(api: APIClient, tracker: Tracker) -> None:
    screening = stage(tracker, "Screening")
    item = create_item(tracker, "Acme", {})
    delete(api, screening)

    assert (
        api.post(f"/api/items/{item.pk}/move/", {"stage": screening.pk}, format="json").status_code
        == 400
    )
    assert (
        api.patch(f"/api/stages/{screening.pk}/", {"name": "x"}, format="json").status_code == 404
    )
    assert delete(api, screening).status_code == 404


def test_the_last_stage_cannot_be_deleted(api: APIClient, tracker: Tracker) -> None:
    *others, last = list(tracker.stages.all())
    for s in others:
        assert delete(api, s).status_code == 204

    response = delete(api, last)

    assert response.status_code == 400
    assert names(api, tracker) == [last.name]


def test_deleting_a_tracker_still_removes_hidden_stages(api: APIClient, tracker: Tracker) -> None:
    applied = stage(tracker, "Applied")
    create_item(tracker, "Acme", {}, applied)
    delete(api, applied, stage(tracker, "Offer"))

    assert api.delete(f"/api/trackers/{tracker.pk}/").status_code == 204
    assert not Stage.all_objects.exists()
    assert not Item.objects.exists()


def test_users_cannot_edit_anyone_elses_stages(api: APIClient, grace: User) -> None:
    theirs = create_tracker(grace, "Grace's", "job-applications")
    applied = theirs.stages.get(name="Applied")

    assert add(api, theirs, "x").status_code == 404
    assert (
        api.post(
            f"/api/trackers/{theirs.pk}/stages/reorder/", {"stages": [applied.pk]}, format="json"
        ).status_code
        == 404
    )
    assert api.patch(f"/api/stages/{applied.pk}/", {"name": "x"}, format="json").status_code == 404
    assert delete(api, applied).status_code == 404
    assert theirs.stages.count() == 6


def test_an_archived_trackers_stages_cannot_be_edited(api: APIClient, tracker: Tracker) -> None:
    api.post(f"/api/trackers/{tracker.pk}/archive/")

    assert add(api, tracker, "x").status_code == 400
    assert delete(api, stage(tracker, "Screening")).status_code == 404


def test_editing_stages_needs_sign_in(tracker: Tracker) -> None:
    api = APIClient()

    assert add(api, tracker, "x").status_code == 403
    assert delete(api, stage(tracker, "Screening")).status_code == 403
