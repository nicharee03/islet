from django.conf import settings
from django.db import models


class GmailConnection(models.Model):
    """A user's link to their Gmail, separate from signing in to Islet.

    Disconnecting clears the token but keeps the row, so agreeing to the notice is
    remembered.
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="gmail"
    )
    # Encrypted with Fernet; never sent to the browser.
    refresh_token = models.TextField(blank=True)
    google_email = models.EmailField(blank=True)
    connected_at = models.DateTimeField(null=True, blank=True)
    needs_reconnect = models.BooleanField(default=False)
    notice_agreed_at = models.DateTimeField(null=True, blank=True)

    def __str__(self) -> str:
        return f"Gmail for user {self.user_id}"

    @property
    def connected(self) -> bool:
        return bool(self.refresh_token)
