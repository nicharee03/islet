"""The few Google OAuth and Gmail calls Islet makes, with the standard library."""

import base64
import html
import http.client
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from django.conf import settings

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105 (a URL, not a secret)
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GMAIL_URL = "https://gmail.googleapis.com/gmail/v1/users/me"
PROFILE_URL = f"{GMAIL_URL}/profile"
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
    except (OSError, http.client.HTTPException) as e:  # URLError and timeouts are OSErrors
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


# shortcut: past this many matches the oldest are never listed; page by date if a
# Template's search ever matches that many in one window.
MAX_LISTED = 2000


@dataclass(frozen=True)
class Email:
    """One email, read for an import. Its body lives only in memory."""

    gmail_id: str
    subject: str
    sender: str
    date: datetime
    snippet: str
    body: str


def message_ids(token: str, query: str) -> list[str]:
    """IDs of the emails matching a Gmail search, newest first."""
    ids: list[str] = []
    page = ""
    while len(ids) < MAX_LISTED:
        params = {"q": query, "maxResults": "500"} | ({"pageToken": page} if page else {})
        body = _request(f"{GMAIL_URL}/messages?{urllib.parse.urlencode(params)}", token=token)
        ids += [m["id"] for m in body.get("messages", [])]
        page = body.get("nextPageToken", "")
        if not page:
            break
    return ids[:MAX_LISTED]


def _decode(data: str) -> str:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", "replace")


def _text(part: dict[str, Any], mime: str) -> str:
    """The first body part of a type, searching nested parts."""
    if part.get("mimeType") == mime and part.get("body", {}).get("data"):
        return _decode(part["body"]["data"])
    for child in part.get("parts", []):
        if found := _text(child, mime):
            return found
    return ""


def parse_message(message: dict[str, Any]) -> Email:
    payload = message.get("payload", {})
    headers = {h["name"].lower(): h["value"] for h in payload.get("headers", [])}
    body = _text(payload, "text/plain")
    if not body and (markup := _text(payload, "text/html")):
        markup = re.sub(r"(?is)<(style|script|head)\b.*?</\1>|<!--.*?-->", " ", markup)
        body = html.unescape(re.sub(r"<[^>]+>", " ", markup))
    return Email(
        gmail_id=message["id"],
        subject=headers.get("subject", "")[:500],
        sender=headers.get("from", "")[:500],
        date=datetime.fromtimestamp(int(message["internalDate"]) / 1000, tz=UTC),
        snippet=html.unescape(message.get("snippet", "")),
        body=re.sub(r"\s+", " ", body).strip(),
    )


def message(token: str, gmail_id: str) -> Email:
    quoted = urllib.parse.quote(gmail_id, safe="")
    return parse_message(_request(f"{GMAIL_URL}/messages/{quoted}?format=full", token=token))
