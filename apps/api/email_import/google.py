"""The few Google OAuth and Gmail calls Islet makes, with the standard library."""

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from django.conf import settings

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105 (a URL, not a secret)
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
PROFILE_URL = "https://gmail.googleapis.com/gmail/v1/users/me/profile"
SCOPE = "https://www.googleapis.com/auth/gmail.readonly"


class GoogleError(Exception):
    """Google refused or couldn't be reached."""


class TokenRevoked(GoogleError):
    """The refresh token expired or was revoked, so the user must reconnect."""


def configured() -> bool:
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)


def auth_url(state: str) -> str:
    query = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": settings.GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": SCOPE,
        "access_type": "offline",
        "prompt": "consent",  # so Google always returns a refresh token
        "include_granted_scopes": "false",
        "state": state,
    }
    return f"{AUTH_URL}?{urllib.parse.urlencode(query)}"


def _request(url: str, form: dict[str, str] | None = None, token: str = "") -> dict[str, Any]:
    if not url.startswith("https://"):
        raise ValueError(f"Only https URLs are allowed, not {url!r}")
    data = urllib.parse.urlencode(form).encode() if form is not None else None
    request = urllib.request.Request(url, data=data)  # noqa: S310 (https only, checked above)
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=10) as response:  # noqa: S310
            body: dict[str, Any] = json.loads(response.read() or b"{}")
            return body
    except urllib.error.HTTPError as e:
        try:
            error = json.loads(e.read()).get("error")
        except ValueError:
            error = None
        if error == "invalid_grant":
            raise TokenRevoked from e
        raise GoogleError(f"Google answered {e.code}") from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise GoogleError("Google couldn't be reached") from e


def exchange_code(code: str) -> dict[str, Any]:
    """Swaps the code from Google's redirect for tokens."""
    return _request(
        TOKEN_URL,
        {
            "code": code,
            "client_id": settings.GOOGLE_CLIENT_ID,
            "client_secret": settings.GOOGLE_CLIENT_SECRET,
            "redirect_uri": settings.GOOGLE_REDIRECT_URI,
            "grant_type": "authorization_code",
        },
    )


def access_token(refresh_token: str) -> str:
    """A short-lived access token. Raises TokenRevoked if the user must reconnect."""
    body = _request(
        TOKEN_URL,
        {
            "refresh_token": refresh_token,
            "client_id": settings.GOOGLE_CLIENT_ID,
            "client_secret": settings.GOOGLE_CLIENT_SECRET,
            "grant_type": "refresh_token",
        },
    )
    token: str = body["access_token"]
    return token


def profile_email(token: str) -> str:
    email: str = _request(PROFILE_URL, token=token)["emailAddress"]
    return email


def revoke(token: str) -> None:
    _request(REVOKE_URL, {"token": token})
