"""Gmail messages and Claude replies parsed without the network."""

import base64
import json
import urllib.request
from collections.abc import Iterator
from datetime import UTC, date, datetime
from types import SimpleNamespace
from typing import Any

import anthropic
import httpx2
import pytest
from django.test import override_settings

from accounts.models import User
from email_import import claude, google
from tracking.services import create_tracker


def b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def test_a_gmail_message_parses_to_its_headers_date_and_plain_text() -> None:
    message = {
        "id": "m1",
        "internalDate": "1764581400000",
        "snippet": "Thanks &amp; welcome",
        "payload": {
            "mimeType": "multipart/alternative",
            "headers": [
                {"name": "Subject", "value": "Thanks for applying"},
                {"name": "From", "value": "Acme <jobs@acme.example>"},
            ],
            "parts": [
                {"mimeType": "text/html", "body": {"data": b64("<p>html</p>")}},
                {"mimeType": "text/plain", "body": {"data": b64("Hello\n\n  Ada")}},
            ],
        },
    }

    email = google.parse_message(message)

    assert (email.subject, email.sender) == ("Thanks for applying", "Acme <jobs@acme.example>")
    assert email.date.isoformat() == "2025-12-01T09:30:00+00:00"
    assert (email.snippet, email.body) == ("Thanks & welcome", "Hello Ada")


def test_an_html_only_message_falls_back_to_its_text() -> None:
    markup = "<head><style>p{color:red}</style></head><!-- x --><b>Hi</b> &amp; bye"
    message = {
        "id": "m1",
        "internalDate": "0",
        "payload": {"mimeType": "text/html", "body": {"data": b64(markup)}},
    }

    assert google.parse_message(message).body == "Hi & bye"


@pytest.fixture
def reply(monkeypatch: pytest.MonkeyPatch) -> Iterator[dict[str, Any]]:
    """The Claude client, mocked to return one reply and record the request."""
    state: dict[str, Any] = {}

    def create(**kwargs: Any) -> Any:
        state["request"] = kwargs
        return SimpleNamespace(
            stop_reason=state.get("stop_reason", "end_turn"),
            content=[SimpleNamespace(type="text", text=json.dumps(state["data"]))],
        )

    client = SimpleNamespace(messages=SimpleNamespace(create=create))
    monkeypatch.setattr(anthropic, "Anthropic", lambda api_key: client)
    with override_settings(ANTHROPIC_API_KEY="test-key"):
        yield state


@pytest.mark.django_db
def test_claude_reads_a_new_item_keyed_by_field_id(ada: User, reply: dict[str, Any]) -> None:
    fields = list(create_tracker(ada, "Jobs", "job-applications").fields.all())
    company, mode = fields[0], next(f for f in fields if f.name == "Work mode")
    reply["data"] = {
        "kind": "new_item",
        "title": " Acme - SRE ",
        "values": {f"field_{company.pk}": "Acme", f"field_{mode.pk}": None},
    }
    email = google.Email("m1", "Thanks", "jobs@acme.example", datetime.now(), "s", "b")

    reading = claude.read(email, claude.Context(fields, [], []))

    assert reading == claude.Reading(title="Acme - SRE", values={str(company.pk): "Acme"})
    assert reply["request"]["model"] == "claude-haiku-5-5"
    assert "fallbacks" not in reply["request"]  # Haiku has no server-side refusal fallback
    schema = reply["request"]["output_config"]["format"]["schema"]
    assert schema["properties"]["values"]["properties"][f"field_{mode.pk}"]["anyOf"][0] == {
        "type": "string",
        "enum": ["On-site", "Hybrid", "Remote"],
    }


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("data", "stop_reason"),
    [
        ({"kind": "existing_item", "title": "Acme", "values": {}}, "end_turn"),
        ({"kind": "not_relevant", "title": "", "values": {}}, "end_turn"),
        ({"kind": "new_item", "title": "Acme", "values": {}}, "refusal"),
    ],
)
def test_claude_suggests_nothing_for_other_emails(
    reply: dict[str, Any], data: dict[str, Any], stop_reason: str
) -> None:
    reply["data"], reply["stop_reason"] = data, stop_reason
    email = google.Email("m1", "Hi", "x@example.com", datetime.now(), "s", "b")

    assert claude.read(email, claude.Context([], [], [])) is None


def test_claude_stopping_early_is_an_error_to_retry(reply: dict[str, Any]) -> None:
    reply["data"], reply["stop_reason"] = {}, "max_tokens"
    email = google.Email("m1", "Hi", "x@example.com", datetime.now(), "s", "b")

    with pytest.raises(claude.ClaudeError):
        claude.read(email, claude.Context([], [], []))


def test_a_reply_without_text_is_an_error_to_retry(
    reply: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    def create(**kwargs: Any) -> Any:
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="thinking")])

    client = SimpleNamespace(messages=SimpleNamespace(create=create))
    monkeypatch.setattr(anthropic, "Anthropic", lambda api_key: client)
    email = google.Email("m1", "Hi", "x@example.com", datetime.now(), "s", "b")

    with pytest.raises(claude.ClaudeError):
        claude.read(email, claude.Context([], [], []))


def test_a_dropped_connection_to_google_is_a_google_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def reset(*args: Any, **kwargs: Any) -> Any:
        raise ConnectionResetError

    monkeypatch.setattr(urllib.request, "urlopen", reset)

    with pytest.raises(google.GoogleError):
        google.message("access", "m1")


def _api_error(cls: type[anthropic.APIStatusError], status: int, message: str) -> Exception:
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    return cls(message, response=httpx2.Response(status, request=request), body=None)


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (
            _api_error(anthropic.BadRequestError, 400, "Your credit balance is too low"),
            claude.ClaudeUnavailable,
        ),
        (
            _api_error(anthropic.AuthenticationError, 401, "invalid x-api-key"),
            claude.ClaudeUnavailable,
        ),
        (_api_error(anthropic.RateLimitError, 429, "rate limited"), claude.ClaudeUnavailable),
        (_api_error(anthropic.InternalServerError, 529, "overloaded"), claude.ClaudeUnavailable),
        (_api_error(anthropic.BadRequestError, 400, "prompt is too long"), claude.ClaudeError),
    ],
)
def test_account_and_service_errors_are_not_blamed_on_the_email(
    reply: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
    error: Exception,
    expected: type[Exception],
) -> None:
    def create(**kwargs: Any) -> Any:
        raise error

    client = SimpleNamespace(messages=SimpleNamespace(create=create))
    monkeypatch.setattr(anthropic, "Anthropic", lambda api_key: client)
    email = google.Email("m1", "Hi", "x@example.com", datetime.now(), "s", "b")

    with pytest.raises(expected) as raised:
        claude.read(email, claude.Context([], [], []))
    assert type(raised.value) is expected


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("data", "expected"),
    [
        ({"kind": "move", "item": 2, "stage": "Interview"}, ("move", 102, "stage")),
        ({"kind": "move", "item": None, "stage": "Interview"}, ("move", None, "stage")),
        ({"kind": "move", "item": 9, "stage": "Interview"}, ("move", None, "stage")),
        ({"kind": "close", "item": 1, "outcome": "Rejected"}, ("close", 101, "outcome")),
        ({"kind": "move", "item": 1, "stage": None}, None),
        ({"kind": "no_change", "item": 1}, None),
    ],
)
def test_claude_reads_moves_and_closes_of_open_items(
    ada: User, reply: dict[str, Any], data: dict[str, Any], expected: Any
) -> None:
    tracker = create_tracker(ada, "Jobs", "job-applications")
    interview = tracker.stages.get(name="Interview")
    rejected = tracker.outcomes.get(label="Rejected")
    context = claude.Context(
        [],
        [{"number": 1}, {"number": 2}],
        [101, 102],
        [("an interview", interview)],
        [("a rejection", rejected)],
    )
    reply["data"] = {"title": "", "values": {}, "stage": None, "outcome": None} | data
    email = google.Email("m1", "Hi", "x@example.com", datetime.now(), "s", "b")

    reading = claude.read(email, context)

    if expected is None:
        assert reading is None
    else:
        kind, item_id, target = expected
        assert reading is not None
        assert (reading.kind, reading.item_id) == (kind, item_id)
        assert (reading.stage_id if target == "stage" else reading.outcome_id) == (
            interview.pk if target == "stage" else rejected.pk
        )
    schema = reply["request"]["output_config"]["format"]["schema"]["properties"]
    assert schema["stage"]["anyOf"][0]["enum"] == ["Interview"]


@pytest.mark.parametrize(
    ("due_date", "due_time", "zone", "expected"),
    [
        # A plain date stays a date.
        ("2026-12-15", None, None, (None, date(2026, 12, 15))),
        # A time is read in the user's zone (Bangkok, UTC+7)...
        ("2026-12-15", "15:00", None, (datetime(2026, 12, 15, 8, 0, tzinfo=UTC), None)),
        # ...unless the email names another zone.
        ("2026-12-15", "15:00", "Europe/London", (datetime(2026, 12, 15, 15, 0, tzinfo=UTC), None)),
        # London in summer is UTC+1, across the daylight saving change.
        ("2027-04-01", "09:30", "Europe/London", (datetime(2027, 4, 1, 8, 30, tzinfo=UTC), None)),
        # A UTC offset the email names.
        ("2026-12-15", "15:00", "+02:00", (datetime(2026, 12, 15, 13, 0, tzinfo=UTC), None)),
        # A zone Islet can't read gives no Task rather than a wrong time.
        ("2026-12-15", "15:00", "BST", None),
        ("2026-12-15", "15:00", "+2 hours", None),
        # No clear date: no Task.
        (None, "15:00", None, None),
        ("next week", None, None, None),
        ("2026-12-15", "3ish", None, None),
    ],
)
def test_task_due_is_read_in_the_right_time_zone(
    due_date: str | None, due_time: str | None, zone: str | None, expected: Any
) -> None:
    assert claude.task_due(due_date, due_time, zone, "Asia/Bangkok") == expected


@pytest.mark.django_db
def test_claude_reads_a_task_in_the_users_time_zone(ada: User, reply: dict[str, Any]) -> None:
    context = claude.Context([], [{"number": 1}], [101], time_zone="Asia/Bangkok")
    reply["data"] = {
        "kind": "task",
        "item": 1,
        "title": "Interview",
        "due_date": "2026-12-15",
        "due_time": "15:00",
        "time_zone": None,
        "stage": None,
        "outcome": None,
        "values": {},
    }
    email = google.Email("m1", "Hi", "x@example.com", datetime.now(), "s", "b")

    reading = claude.read(email, context)

    assert reading == claude.Reading(
        kind="task", title="Interview", item_id=101, due_at=datetime(2026, 12, 15, 8, tzinfo=UTC)
    )
    reply["data"] |= {"due_date": None}
    assert claude.read(email, context) is None


@pytest.mark.django_db
def test_claude_gets_the_emails_date_in_the_users_zone_and_a_task_with_a_move(
    ada: User, reply: dict[str, Any]
) -> None:
    tracker = create_tracker(ada, "Jobs", "job-applications")
    interview = tracker.stages.get(name="Interview")
    context = claude.Context(
        [], [{"number": 1}], [101], [("an interview", interview)], time_zone="Asia/Bangkok"
    )
    reply["data"] = {
        "kind": "move",
        "item": 1,
        "stage": "Interview",
        "outcome": None,
        "title": "Interview",
        "due_date": "2026-12-16",
        "due_time": None,
        "time_zone": None,
        "utc_offset": None,
        "values": {},
    }
    # Monday 23:00 in UTC is already Tuesday 06:00 in Bangkok.
    sent = datetime(2026, 12, 14, 23, 0, tzinfo=UTC)
    email = google.Email("m1", "Hi", "x@example.com", sent, "s", "b")

    reading = claude.read(email, context)

    prompt = json.loads(reply["request"]["messages"][0]["content"])
    assert prompt["email"]["date"] == "Tuesday 2026-12-15 06:00"
    assert reading is not None and reading.kind == "move"
    assert reading.task == claude.Reading(
        kind="task", title="Interview", item_id=101, due_date=date(2026, 12, 16)
    )
