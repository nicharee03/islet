from rest_framework import serializers

from email_import import google
from email_import.models import GmailConnection, Suggestion
from email_import.services import ImportResult


class GmailStatusSerializer(serializers.ModelSerializer[GmailConnection]):
    configured = serializers.SerializerMethodField()

    class Meta:
        model = GmailConnection
        fields = [
            "configured",
            "connected",
            "google_email",
            "connected_at",
            "needs_reconnect",
            "notice_agreed_at",
        ]
        read_only_fields = fields

    def get_configured(self, conn: GmailConnection) -> bool:
        return google.configured()


class ConnectUrlSerializer(serializers.Serializer[None]):
    url = serializers.URLField()


class ImportResultSerializer(serializers.Serializer[ImportResult]):
    suggested = serializers.IntegerField()
    failed = serializers.IntegerField()
    remaining = serializers.IntegerField()
    needs_reconnect = serializers.BooleanField()


class SuggestionSerializer(serializers.ModelSerializer[Suggestion]):
    values = serializers.DictField(child=serializers.JSONField(), read_only=True)

    class Meta:
        model = Suggestion
        fields = ["id", "tracker", "subject", "sender", "email_date", "title", "values"]
        read_only_fields = fields


class AcceptSerializer(serializers.Serializer[None]):
    """Optional edits: a new title, and Field values that replace the suggested ones."""

    title = serializers.CharField(max_length=200, required=False)
    values = serializers.DictField(child=serializers.JSONField(allow_null=True), required=False)
