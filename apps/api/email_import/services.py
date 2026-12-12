import base64
import contextlib
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ValidationError
from django.utils import timezone

from accounts.models import User
from email_import import google
from email_import.models import GmailConnection


def _fernet() -> Fernet:
    # shortcut: the key is derived from SECRET_KEY, so rotating it means users reconnect;
    # give it its own secret once there's a deployment.
    digest = hashlib.sha256(f"islet-gmail-token:{settings.SECRET_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt(token: str) -> str:
    return _fernet().decrypt(token.encode()).decode()


def connection(user: User) -> GmailConnection:
    conn, _ = GmailConnection.objects.get_or_create(user=user)
    return conn


def finish_connect(user: User, code: str) -> GmailConnection:
    """Stores the refresh token from Google's redirect, encrypted."""
    tokens = google.exchange_code(code)
    refresh = tokens.get("refresh_token")
    if not refresh:
        raise google.GoogleError("Google didn't return a refresh token")
    conn = connection(user)
    conn.refresh_token = encrypt(refresh)
    conn.google_email = google.profile_email(tokens["access_token"])
    conn.connected_at = timezone.now()
    conn.needs_reconnect = False
    conn.save()
    return conn


def disconnect(user: User) -> GmailConnection:
    """Deletes the token. Revoking it at Google is best effort: it's gone here either way."""
    conn = connection(user)
    if conn.refresh_token:
        with contextlib.suppress(google.GoogleError, InvalidToken):
            google.revoke(decrypt(conn.refresh_token))
    conn.refresh_token = ""
    conn.google_email = ""
    conn.connected_at = None
    conn.needs_reconnect = False
    conn.save()
    return conn


def agree_to_notice(user: User) -> GmailConnection:
    conn = connection(user)
    if conn.notice_agreed_at is None:
        conn.notice_agreed_at = timezone.now()
        conn.save(update_fields=["notice_agreed_at"])
    return conn


def access_for_import(user: User) -> str | None:
    """The access token an import uses, or None when the user must reconnect.

    Refuses until the user has agreed to the notice and connected Gmail.
    """
    conn = connection(user)
    if conn.notice_agreed_at is None:
        raise ValidationError("Agree to the notice before importing email.")
    if not conn.connected:
        raise ValidationError("Connect Gmail before importing email.")
    try:
        return google.access_token(decrypt(conn.refresh_token))
    except (google.TokenRevoked, InvalidToken):
        conn.needs_reconnect = True
        conn.save(update_fields=["needs_reconnect"])
        return None
