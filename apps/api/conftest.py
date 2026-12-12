import pytest
from rest_framework.test import APIClient

from accounts.models import User


@pytest.fixture
def ada() -> User:
    return User.objects.create_user("ada@example.com", "a-strong-test-passphrase")


@pytest.fixture
def grace() -> User:
    return User.objects.create_user("grace@example.com", "a-strong-test-passphrase")


@pytest.fixture
def api(ada: User) -> APIClient:
    client = APIClient()
    client.force_login(ada)
    return client
