from typing import Any

import pytest
from django.core.exceptions import ValidationError

from tracking.models import Field, FieldType
from tracking.services import LINK_MAX, TEXT_MAX, clean_values

CHOICES = ["On-site", "Hybrid", "Remote"]


def field(type: FieldType) -> Field:
    choices = CHOICES if type in {FieldType.SINGLE_CHOICE, FieldType.MULTIPLE_CHOICE} else []
    return Field(pk=1, name="F", type=type, choices=choices, position=0)


def clean(type: FieldType, value: Any) -> Any:
    return clean_values([field(type)], {"1": value}).get("1")


@pytest.mark.parametrize(
    ("type", "value", "expected"),
    [
        (FieldType.TEXT, "  Acme  ", "Acme"),
        (FieldType.TEXT, "x" * TEXT_MAX, "x" * TEXT_MAX),
        (FieldType.LONG_TEXT, "line one\nline two", "line one\nline two"),
        (FieldType.NUMBER, 3, 3),
        (FieldType.NUMBER, 2.5, 2.5),
        (FieldType.NUMBER, 0, 0),
        (
            FieldType.MONEY,
            {"amount": "85000", "currency": "GBP"},
            {"amount": "85000", "currency": "GBP"},
        ),
        (
            FieldType.MONEY,
            {"amount": "0.10", "currency": "EUR"},
            {"amount": "0.10", "currency": "EUR"},
        ),
        (FieldType.DATE, "2027-02-28", "2027-02-28"),
        (FieldType.DATE, "2028-02-29", "2028-02-29"),
        (FieldType.LINK, "https://example.com/jobs/1?ref=x", "https://example.com/jobs/1?ref=x"),
        (FieldType.SINGLE_CHOICE, "Remote", "Remote"),
        (FieldType.MULTIPLE_CHOICE, ["Remote", "Hybrid"], ["Remote", "Hybrid"]),
    ],
)
def test_valid_values_are_kept(type: FieldType, value: Any, expected: Any) -> None:
    assert clean(type, value) == expected


@pytest.mark.parametrize(
    ("type", "value"),
    [
        (FieldType.TEXT, "   "),
        (FieldType.LINK, ""),
        (FieldType.MULTIPLE_CHOICE, []),
        *((t, None) for t in FieldType),
    ],
)
def test_empty_values_are_dropped(type: FieldType, value: Any) -> None:
    assert clean_values([field(type)], {"1": value}) == {}


@pytest.mark.parametrize(
    ("type", "value"),
    [
        (FieldType.TEXT, 42),
        (FieldType.TEXT, "x" * (TEXT_MAX + 1)),
        (FieldType.LONG_TEXT, ["not", "text"]),
        (FieldType.NUMBER, "3"),
        (FieldType.NUMBER, True),
        (FieldType.NUMBER, float("nan")),
        (FieldType.NUMBER, float("inf")),
        (FieldType.MONEY, "85000"),
        (FieldType.MONEY, {"amount": "85000"}),
        (FieldType.MONEY, {"amount": "85000", "currency": "GBP", "extra": 1}),
        (FieldType.MONEY, {"amount": 85000.5, "currency": "GBP"}),
        (FieldType.MONEY, {"amount": "0.001", "currency": "GBP"}),
        (FieldType.MONEY, {"amount": "-1", "currency": "GBP"}),
        (FieldType.MONEY, {"amount": "NaN", "currency": "GBP"}),
        (FieldType.MONEY, {"amount": "Infinity", "currency": "GBP"}),
        (FieldType.MONEY, {"amount": "lots", "currency": "GBP"}),
        (FieldType.MONEY, {"amount": "1" * 16, "currency": "GBP"}),
        (FieldType.MONEY, {"amount": "1", "currency": "gbp"}),
        (FieldType.MONEY, {"amount": "1", "currency": "POUNDS"}),
        (FieldType.DATE, "2027-02-30"),
        (FieldType.DATE, "20270228"),
        (FieldType.DATE, "28/02/2027"),
        (FieldType.DATE, 20270228),
        (FieldType.LINK, "example.com"),
        (FieldType.LINK, "javascript:alert(1)"),
        (FieldType.LINK, "ftp://example.com/file"),
        (FieldType.LINK, "https://example.com/" + "x" * LINK_MAX),
        (FieldType.SINGLE_CHOICE, "Office"),
        (FieldType.SINGLE_CHOICE, ["Remote"]),
        (FieldType.MULTIPLE_CHOICE, "Remote"),
        (FieldType.MULTIPLE_CHOICE, ["Remote", "Office"]),
        (FieldType.MULTIPLE_CHOICE, ["Remote", "Remote"]),
    ],
)
def test_invalid_values_are_rejected_under_their_field(type: FieldType, value: Any) -> None:
    with pytest.raises(ValidationError) as e:
        clean(type, value)

    assert list(e.value.message_dict) == ["1"]


def test_unknown_fields_are_rejected() -> None:
    with pytest.raises(ValidationError) as e:
        clean_values([field(FieldType.TEXT)], {"1": "ok", "99": "x"})

    assert e.value.message_dict == {"99": ["There is no such Field on this Tracker."]}


def test_every_field_type_is_handled() -> None:
    for type in FieldType:
        clean(type, None)
        with pytest.raises(ValidationError):
            clean(type, object())
