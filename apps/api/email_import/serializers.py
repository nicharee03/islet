from rest_framework import serializers

from email_import import google
from email_import.models import GmailConnection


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
