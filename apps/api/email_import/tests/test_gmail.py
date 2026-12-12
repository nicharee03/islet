from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from accounts.models import User
from email_import import google, services
from email_import.models import GmailConnection

pytestmark = [
    pytest.mark.django_db,
    pytest.mark.usefixtures("google_app"),
]


@pytest.fixture
def google_app() -> Any:
    with override_settings(GOOGLE_CLIENT_ID="client-id", GOOGLE_CLIENT_SECRET="client-secret"):  # noqa: S106
        yield


@pytest.fixture
def fake_google(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """Google, mocked: records calls, and can be told the token is revoked."""
    state: dict[str, Any] = {"revoked": False, "revoked_tokens": []}

    def exchange_code(code: str) -> dict[str, str]:
        if code != "good-code":
            raise google.GoogleError("bad code")
        return {"access_token": "access-1", "refresh_token": "refresh-secret"}

    def access_token(refresh: str) -> str:
        if state["revoked"]:
            raise google.TokenRevoked
        assert refresh == "refresh-secret"
        return "access-2"

    monkeypatch.setattr(google, "exchange_code", exchange_code)
    monkeypatch.setattr(google, "access_token", access_token)
    monkeypatch.setattr(google, "profile_email", lambda token: "ada@gmail.example")
    monkeypatch.setattr(google, "revoke", lambda token: state["revoked_tokens"].append(token))
    return state


def connect(api: APIClient, code: str = "good-code") -> Any:
    url = api.post("/api/email/gmail/connect/").json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    return api.get("/api/email/gmail/callback/", {"state": state, "code": code})


def status(api: APIClient) -> dict[str, Any]:
    data: dict[str, Any] = api.get("/api/email/gmail/").json()
    return data


def test_connecting_sends_the_user_to_google_for_read_only_gmail(api: APIClient) -> None:
    url = urlparse(api.post("/api/email/gmail/connect/").json()["url"])
    query = parse_qs(url.query)

    assert url.netloc == "accounts.google.com"
    assert query["scope"] == ["https://www.googleapis.com/auth/gmail.readonly"]
    assert query["access_type"] == ["offline"]
    assert query["client_id"] == ["client-id"]
    assert len(query["state"][0]) > 30


def test_a_user_connects_and_the_token_is_stored_encrypted(
    api: APIClient, ada: User, fake_google: dict[str, Any]
) -> None:
    response = connect(api)

    assert response.status_code == 302
    assert response["Location"] == "/profile?gmail=connected"
    conn = GmailConnection.objects.get(user=ada)
    assert conn.refresh_token
    assert "refresh-secret" not in conn.refresh_token
    assert services.decrypt(conn.refresh_token) == "refresh-secret"
    shown = status(api)
    assert shown["connected"] is True
    assert shown["google_email"] == "ada@gmail.example"
    assert "refresh_token" not in shown


@pytest.mark.parametrize("problem", ["wrong state", "no state", "bad code", "no code"])
def test_a_failed_connection_redirects_back_without_an_error_page(
    api: APIClient, ada: User, fake_google: dict[str, Any], problem: str
) -> None:
    url = api.post("/api/email/gmail/connect/").json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    params = {
        "wrong state": {"state": "forged", "code": "good-code"},
        "no state": {"code": "good-code"},
        "bad code": {"state": state, "code": "bad-code"},
        "no code": {"state": state, "error": "access_denied"},
    }[problem]

    response = api.get("/api/email/gmail/callback/", params)

    assert response.status_code == 302
    assert response["Location"] == "/profile?gmail=failed"
    assert status(api)["connected"] is False


def test_the_state_works_only_once(api: APIClient, fake_google: dict[str, Any]) -> None:
    url = api.post("/api/email/gmail/connect/").json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    api.get("/api/email/gmail/callback/", {"state": state, "code": "good-code"})
    api.post("/api/email/gmail/disconnect/")

    replay = api.get("/api/email/gmail/callback/", {"state": state, "code": "good-code"})

    assert replay["Location"] == "/profile?gmail=failed"


def test_disconnecting_deletes_the_token_and_revokes_it(
    api: APIClient, ada: User, fake_google: dict[str, Any]
) -> None:
    connect(api)

    response = api.post("/api/email/gmail/disconnect/")

    assert response.status_code == 200
    assert response.json()["connected"] is False
    conn = GmailConnection.objects.get(user=ada)
    assert (conn.refresh_token, conn.google_email) == ("", "")
    assert fake_google["revoked_tokens"] == ["refresh-secret"]


def test_disconnecting_still_deletes_the_token_if_google_fails(
    api: APIClient, ada: User, fake_google: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    connect(api)

    def down(token: str) -> None:
        raise google.GoogleError("down")

    monkeypatch.setattr(google, "revoke", down)

    api.post("/api/email/gmail/disconnect/")

    assert GmailConnection.objects.get(user=ada).refresh_token == ""


def test_import_is_blocked_until_the_notice_is_agreed(
    api: APIClient, fake_google: dict[str, Any]
) -> None:
    connect(api)

    blocked = api.post("/api/email/gmail/check/")
    assert blocked.status_code == 400
    assert "notice" in blocked.json()["detail"][0]

    agreed = api.post("/api/email/notice/agree/").json()
    assert agreed["notice_agreed_at"] is not None
    assert api.post("/api/email/gmail/check/").status_code == 200


def test_agreeing_is_remembered_with_its_first_date_across_disconnecting(
    api: APIClient, fake_google: dict[str, Any]
) -> None:
    first = api.post("/api/email/notice/agree/").json()["notice_agreed_at"]
    connect(api)
    api.post("/api/email/gmail/disconnect/")

    assert api.post("/api/email/notice/agree/").json()["notice_agreed_at"] == first


def test_import_needs_gmail_connected(api: APIClient) -> None:
    api.post("/api/email/notice/agree/")

    response = api.post("/api/email/gmail/check/")

    assert response.status_code == 400
    assert "Connect Gmail" in response.json()["detail"][0]


def test_an_expired_token_asks_the_user_to_reconnect(
    api: APIClient, fake_google: dict[str, Any]
) -> None:
    api.post("/api/email/notice/agree/")
    connect(api)
    fake_google["revoked"] = True

    response = api.post("/api/email/gmail/check/")

    assert response.status_code == 200
    assert response.json()["needs_reconnect"] is True
    fake_google["revoked"] = False
    connect(api)
    assert status(api)["needs_reconnect"] is False


def test_status_says_when_gmail_isnt_set_up(api: APIClient) -> None:
    with override_settings(GOOGLE_CLIENT_ID=""):
        assert status(api)["configured"] is False
        assert api.post("/api/email/gmail/connect/").status_code == 400


def test_users_only_see_and_use_their_own_connection(
    api: APIClient, grace: User, fake_google: dict[str, Any]
) -> None:
    theirs = APIClient()
    theirs.force_login(grace)
    theirs.post("/api/email/notice/agree/")
    connect(theirs)

    assert status(api)["connected"] is False
    assert status(api)["notice_agreed_at"] is None
    api.post("/api/email/gmail/disconnect/")
    assert GmailConnection.objects.get(user=grace).connected


def test_a_state_from_another_users_session_is_refused(
    api: APIClient, grace: User, fake_google: dict[str, Any]
) -> None:
    theirs = APIClient()
    theirs.force_login(grace)
    url = theirs.post("/api/email/gmail/connect/").json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]

    response = api.get("/api/email/gmail/callback/", {"state": state, "code": "good-code"})

    assert response["Location"] == "/profile?gmail=failed"
    assert status(api)["connected"] is False


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/api/email/gmail/"),
        ("post", "/api/email/gmail/connect/"),
        ("get", "/api/email/gmail/callback/"),
        ("post", "/api/email/gmail/disconnect/"),
        ("post", "/api/email/gmail/check/"),
        ("post", "/api/email/notice/agree/"),
    ],
)
def test_everything_needs_sign_in(method: str, path: str) -> None:
    assert getattr(APIClient(), method)(path).status_code == 403
