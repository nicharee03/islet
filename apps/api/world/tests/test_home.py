import pytest
from rest_framework.test import APIClient

from accounts.models import User
from tracking.services import archive_tracker, create_item, create_tracker

pytestmark = pytest.mark.django_db


def test_home_counts_every_milestone_even_from_archived_and_deleted_trackers(
    api: APIClient, ada: User
) -> None:
    kept = create_tracker(ada, "Job Search 2027", "job-applications")
    archived = create_tracker(ada, "Old hunt", "job-applications")
    deleted = create_tracker(ada, "Gone", "job-applications")
    for tracker in (kept, archived, deleted):
        create_item(tracker, "Acme", {})
    archive_tracker(archived)
    deleted.delete()

    assert api.get("/api/world/home/").json() == {"milestones": 3}


def test_home_counts_only_the_users_own_milestones(api: APIClient, grace: User) -> None:
    create_item(create_tracker(grace, "Grace's search", "job-applications"), "Acme", {})

    assert api.get("/api/world/home/").json() == {"milestones": 0}


def test_signed_out_users_get_no_home() -> None:
    assert APIClient().get("/api/world/home/").status_code == 403
