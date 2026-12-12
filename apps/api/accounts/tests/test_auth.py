import re

import pytest
from django.core import mail
from rest_framework.test import APIClient

from accounts.models import User
from accounts.tests.conftest import PASSWORD

pytestmark = pytest.mark.django_db


def sign_up(api: APIClient, **overrides: str) -> object:
    data = {"email": "Grace@Example.com", "password": PASSWORD, "time_zone": "Asia/Bangkok"}
    return api.post("/api/accounts/sign-up/", {**data, **overrides}, format="json")


def test_sign_up_creates_the_account_and_signs_in(api: APIClient) -> None:
    response = sign_up(api)

    assert response.status_code == 201  # type: ignore[attr-defined]
    expected = {"email": "grace@example.com", "time_zone": "Asia/Bangkok"}
    assert response.json() == expected  # type: ignore[attr-defined]
    assert api.get("/api/accounts/me/").json() == expected


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"password": "password"}, "password"),  # too common
        ({"password": "short1"}, "password"),
        ({"password": "grace@example.com"}, "password"),  # too like the email
        ({"time_zone": "Mars/Olympus_Mons"}, "time_zone"),
        ({"email": "not-an-email"}, "email"),
    ],
)
def test_sign_up_rejects_invalid_input(
    api: APIClient, overrides: dict[str, str], field: str
) -> None:
    response = sign_up(api, **overrides)

    assert response.status_code == 400  # type: ignore[attr-defined]
    assert field in response.json()  # type: ignore[attr-defined]
    assert not User.objects.exists()


@pytest.mark.parametrize("email", ["ada@example.com", "ADA@example.com"])
def test_sign_up_rejects_an_existing_email_in_any_case(
    api: APIClient, user: User, email: str
) -> None:
    response = sign_up(api, email=email)

    assert response.status_code == 400  # type: ignore[attr-defined]
    assert response.json() == {"email": ["An account with this email already exists."]}  # type: ignore[attr-defined]


def test_sign_in_ignores_email_case(api: APIClient, user: User) -> None:
    response = api.post(
        "/api/accounts/sign-in/", {"email": "ADA@Example.com", "password": PASSWORD}
    )

    assert response.status_code == 200
    assert response.json()["email"] == "ada@example.com"
    assert api.get("/api/accounts/me/").status_code == 200


def test_sign_in_rejects_a_wrong_password(api: APIClient, user: User) -> None:
    response = api.post("/api/accounts/sign-in/", {"email": user.email, "password": "wrong"})

    assert response.status_code == 400
    assert api.get("/api/accounts/me/").status_code == 403


def test_sign_out_ends_the_session(api: APIClient, user: User) -> None:
    api.force_login(user)

    assert api.post("/api/accounts/sign-out/").status_code == 204
    assert api.get("/api/accounts/me/").status_code == 403


def test_profile_needs_sign_in(api: APIClient) -> None:
    assert api.get("/api/accounts/me/").status_code == 403
    assert api.patch("/api/accounts/me/", {"time_zone": "UTC"}).status_code == 403


def test_profile_time_zone_can_be_changed_but_not_the_email(api: APIClient, user: User) -> None:
    api.force_login(user)

    response = api.patch(
        "/api/accounts/me/", {"time_zone": "America/New_York", "email": "x@example.com"}
    )

    assert response.json() == {"email": "ada@example.com", "time_zone": "America/New_York"}
    assert api.patch("/api/accounts/me/", {"time_zone": "Nowhere"}).status_code == 400


def test_changes_without_a_csrf_token_are_rejected(user: User) -> None:
    api = APIClient(enforce_csrf_checks=True)
    credentials = {"email": user.email, "password": PASSWORD}

    # Signed out: sign-in itself is protected.
    assert api.post("/api/accounts/sign-in/", credentials).status_code == 403

    # Loading the profile hands out the CSRF cookie the app then sends back.
    api.get("/api/accounts/me/")
    token = api.cookies["csrftoken"].value
    assert (
        api.post("/api/accounts/sign-in/", credentials, HTTP_X_CSRFTOKEN=token).status_code == 200
    )

    # Signed in: profile changes are protected too. Sign-in rotated the token.
    token = api.cookies["csrftoken"].value
    assert api.patch("/api/accounts/me/", {"time_zone": "UTC"}).status_code == 403
    response = api.patch("/api/accounts/me/", {"time_zone": "UTC"}, HTTP_X_CSRFTOKEN=token)
    assert response.status_code == 200


def test_password_reset_journey(api: APIClient, user: User) -> None:
    assert (
        api.post("/api/accounts/password-reset/", {"email": "ADA@example.com"}).status_code == 204
    )

    assert len(mail.outbox) == 1
    link = re.search(r"http://testserver/reset-password/(\S+)/(\S+)", str(mail.outbox[0].body))
    assert link is not None
    uid, token = link.groups()
    new_password = "another-strong-passphrase"  # noqa: S105

    confirm = {"uid": uid, "token": token, "password": new_password}
    assert api.post("/api/accounts/password-reset/confirm/", confirm).status_code == 204
    # The link only works once.
    assert api.post("/api/accounts/password-reset/confirm/", confirm).status_code == 400

    old = {"email": user.email, "password": PASSWORD}
    assert api.post("/api/accounts/sign-in/", old).status_code == 400
    new = {"email": user.email, "password": new_password}
    assert api.post("/api/accounts/sign-in/", new).status_code == 200


def test_password_reset_does_not_reveal_unknown_emails(api: APIClient) -> None:
    response = api.post("/api/accounts/password-reset/", {"email": "nobody@example.com"})

    assert response.status_code == 204
    assert mail.outbox == []


@pytest.mark.parametrize(
    ("uid", "token", "password"),
    [
        ("bm90LWFuLWlk", "bad-token", "another-strong-passphrase"),  # uid isn't a user id
        ("MQ", "bad-token", "another-strong-passphrase"),  # wrong token
    ],
)
def test_password_reset_rejects_bad_links(
    api: APIClient, user: User, uid: str, token: str, password: str
) -> None:
    data = {"uid": uid, "token": token, "password": password}
    assert api.post("/api/accounts/password-reset/confirm/", data).status_code == 400


def test_password_reset_enforces_password_strength(api: APIClient, user: User) -> None:
    api.post("/api/accounts/password-reset/", {"email": user.email})
    link = re.search(r"/reset-password/(\S+)/(\S+)", str(mail.outbox[0].body))
    assert link is not None
    uid, token = link.groups()

    data = {"uid": uid, "token": token, "password": "12345678"}
    response = api.post("/api/accounts/password-reset/confirm/", data)

    assert response.status_code == 400
    assert "password" in response.json()


def test_sign_in_is_throttled(api: APIClient, user: User) -> None:
    wrong = {"email": user.email, "password": "wrong"}
    statuses = [api.post("/api/accounts/sign-in/", wrong).status_code for _ in range(21)]

    assert statuses[:20] == [400] * 20
    assert statuses[20] == 429


def test_api_docs_are_open_in_development(api: APIClient) -> None:
    assert api.get("/api/docs/").status_code == 200
    assert api.get("/api/schema/").status_code == 200
