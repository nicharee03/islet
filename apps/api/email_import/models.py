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


class TrackerEmailImport(models.Model):
    """Where a Tracker's next Email import starts looking from."""

    tracker = models.OneToOneField(
        "tracking.Tracker", on_delete=models.CASCADE, related_name="email_import"
    )
    since = models.DateTimeField()
    # The Gmail account it read; another account starts again from the lookback.
    account = models.EmailField(blank=True)

    def __str__(self) -> str:
        return f"Email import for Tracker {self.tracker_id}"


class HandledEmail(models.Model):
    """An email already read for a Tracker, so it's never suggested twice. No body is kept."""

    tracker = models.ForeignKey("tracking.Tracker", on_delete=models.CASCADE)
    gmail_id = models.CharField(max_length=64)
    handled_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["tracker", "gmail_id"], name="email_handled_once")
        ]

    def __str__(self) -> str:
        return self.gmail_id


class FailedEmail(models.Model):
    """An email that couldn't be read yet. It's tried again, up to a limit."""

    tracker = models.ForeignKey("tracking.Tracker", on_delete=models.CASCADE)
    gmail_id = models.CharField(max_length=64)
    attempts = models.PositiveSmallIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["tracker", "gmail_id"], name="email_failed_once")
        ]

    def __str__(self) -> str:
        return f"{self.gmail_id} ({self.attempts} attempts)"


class SuggestionKind(models.TextChoices):
    NEW_ITEM = "new_item"
    MOVE = "move"  # Move an open Item to a Stage
    CLOSE = "close"  # Close an open Item with an Outcome
    TASK = "task"  # Add a dated Task to an open Item


class Suggestion(models.Model):
    """A change Islet proposes from an email. Nothing changes until the user accepts it.

    Keeps only the email's Gmail ID, subject, sender and date, never its body.
    """

    kind = models.CharField(
        max_length=20, choices=SuggestionKind.choices, default=SuggestionKind.NEW_ITEM
    )
    # For a move or close: the open Item Claude matched. When Claude wasn't sure, `matched`
    # is False and the user picks the Item; a matched Item that's gone was deleted.
    item = models.ForeignKey(
        "tracking.Item", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    matched = models.BooleanField(default=False)
    stage = models.ForeignKey(
        "tracking.Stage", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    outcome = models.ForeignKey(
        "tracking.Outcome", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    tracker = models.ForeignKey(
        "tracking.Tracker", on_delete=models.CASCADE, related_name="suggestions"
    )
    gmail_id = models.CharField(max_length=64)
    account = models.EmailField(blank=True)  # The Gmail account the email is in, for its link
    subject = models.CharField(max_length=500, blank=True)
    sender = models.CharField(max_length=500, blank=True)
    email_date = models.DateTimeField()
    title = models.CharField(max_length=200, blank=True)  # For a new Item or a Task
    due_at = models.DateTimeField(null=True, blank=True)  # For a Task
    due_date = models.DateField(null=True, blank=True)
    values = models.JSONField(default=dict)  # For a new Item: checked values by Field ID
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["email_date", "id"]

    def __str__(self) -> str:
        return self.title

    @property
    def user_id(self) -> int:
        return self.tracker.user_id
