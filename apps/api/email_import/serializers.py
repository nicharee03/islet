from rest_framework import serializers

from email_import import google
from email_import.models import GmailConnection, Suggestion, SuggestionKind
from email_import.services import ImportResult, stale_reason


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
    item_title = serializers.CharField(source="item.title", allow_null=True, default=None)
    stage_name = serializers.CharField(source="stage.name", allow_null=True, default=None)
    outcome_label = serializers.CharField(source="outcome.label", allow_null=True, default=None)
    needs_item = serializers.SerializerMethodField()
    no_longer_applies = serializers.SerializerMethodField()

    class Meta:
        model = Suggestion
        fields = [
            "id",
            "tracker",
            "kind",
            "subject",
            "sender",
            "email_date",
            "title",
            "values",
            "item",
            "item_title",
            "stage",
            "stage_name",
            "outcome",
            "outcome_label",
            "due_at",
            "due_date",
            "needs_item",
            "no_longer_applies",
        ]
        read_only_fields = fields

    def get_needs_item(self, suggestion: Suggestion) -> bool:
        """A move, close or Task Claude wasn't sure about: the user picks the Item on accept."""
        return suggestion.kind != SuggestionKind.NEW_ITEM and not suggestion.matched

    def get_no_longer_applies(self, suggestion: Suggestion) -> str | None:
        """Why it can only be dismissed now, or null."""
        return stale_reason(suggestion)


class AcceptSerializer(serializers.Serializer[None]):
    """Optional edits for a new Item: a title, and Field values that replace the suggested
    ones. For a move or close Claude wasn't sure about: the Item it's about."""

    title = serializers.CharField(max_length=200, required=False)
    values = serializers.DictField(child=serializers.JSONField(allow_null=True), required=False)
    item = serializers.IntegerField(required=False)
