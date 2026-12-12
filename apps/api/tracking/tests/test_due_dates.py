from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from tracking.models import Task
from tracking.services import Urgency, due_day, urgency

BANGKOK = ZoneInfo("Asia/Bangkok")  # UTC+7, no daylight saving
NEW_YORK = ZoneInfo("America/New_York")
ZONES = [ZoneInfo("UTC"), BANGKOK, NEW_YORK, ZoneInfo("Pacific/Kiritimati"), ZoneInfo("Etc/GMT+12")]


def on(day: date) -> Task:
    return Task(title="t", due_date=day)


def at(moment: datetime) -> Task:
    return Task(title="t", due_at=moment)


def utc(year: int, month: int, day: int, hour: int, minute: int, second: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, second, tzinfo=UTC)


@pytest.mark.parametrize("tz", ZONES)
def test_a_date_only_task_is_due_on_the_same_day_in_every_time_zone(tz: ZoneInfo) -> None:
    assert due_day(on(date(2027, 1, 15)), tz) == date(2027, 1, 15)


def test_a_timed_task_falls_on_the_day_it_is_in_the_time_zone() -> None:
    task = at(utc(2027, 1, 15, 20, 0))  # 03:00 on the 16th in Bangkok

    assert due_day(task, ZoneInfo("UTC")) == date(2027, 1, 15)
    assert due_day(task, BANGKOK) == date(2027, 1, 16)


@pytest.mark.parametrize(
    ("moment", "day"),
    [
        (utc(2027, 3, 14, 4, 59), date(2027, 3, 13)),  # 23:59 EST, the night before the change
        (utc(2027, 3, 14, 6, 30), date(2027, 3, 14)),  # 01:30 EST, just before clocks go forward
        (utc(2027, 3, 14, 7, 30), date(2027, 3, 14)),  # 03:30 EDT, just after
        (utc(2027, 3, 15, 3, 59), date(2027, 3, 14)),  # 23:59 EDT
        (utc(2027, 3, 15, 4, 0), date(2027, 3, 15)),  # midnight EDT, an hour earlier in UTC
        (utc(2027, 11, 7, 5, 30), date(2027, 11, 7)),  # 01:30 EDT, the first of two 01:30s
        (utc(2027, 11, 7, 6, 30), date(2027, 11, 7)),  # 01:30 EST, the second
    ],
)
def test_days_follow_daylight_saving_changes(moment: datetime, day: date) -> None:
    assert due_day(at(moment), NEW_YORK) == day


def test_a_task_with_no_due_date_has_no_day_or_urgency() -> None:
    task = Task(title="t")

    assert due_day(task, BANGKOK) is None
    assert urgency(task, utc(2027, 1, 15, 0, 0), BANGKOK) is None


# Bangkok midnight between the 15th and 16th of January is 17:00 UTC on the 15th.
JUST_BEFORE_MIDNIGHT = utc(2027, 1, 15, 16, 59, 59)
MIDNIGHT = utc(2027, 1, 15, 17, 0, 0)


@pytest.mark.parametrize(
    ("task", "now", "expected"),
    [
        # A date-only Task is overdue only once its whole day has ended.
        (on(date(2027, 1, 15)), JUST_BEFORE_MIDNIGHT, Urgency.DUE_SOON),
        (on(date(2027, 1, 15)), MIDNIGHT, Urgency.OVERDUE),
        # Due soon means due by the end of tomorrow.
        (on(date(2027, 1, 16)), JUST_BEFORE_MIDNIGHT, Urgency.DUE_SOON),
        (on(date(2027, 1, 17)), JUST_BEFORE_MIDNIGHT, Urgency.LATER),
        (on(date(2027, 1, 17)), MIDNIGHT, Urgency.DUE_SOON),
        # A timed Task is overdue the moment it passes.
        (at(MIDNIGHT), JUST_BEFORE_MIDNIGHT, Urgency.DUE_SOON),
        (at(MIDNIGHT), MIDNIGHT, Urgency.DUE_SOON),
        (at(MIDNIGHT), MIDNIGHT + timedelta(seconds=1), Urgency.OVERDUE),
        # 23:00 on the 17th in Bangkok: the end of "tomorrow" only after midnight.
        (at(utc(2027, 1, 17, 16, 0)), JUST_BEFORE_MIDNIGHT, Urgency.LATER),
        (at(utc(2027, 1, 17, 16, 0)), MIDNIGHT, Urgency.DUE_SOON),
    ],
)
def test_overdue_and_due_soon_turn_over_at_midnight_in_the_users_time_zone(
    task: Task, now: datetime, expected: Urgency
) -> None:
    assert urgency(task, now, BANGKOK) == expected


def test_the_same_moment_can_be_due_soon_in_one_zone_and_later_in_another() -> None:
    task = on(date(2027, 1, 17))
    now = utc(2027, 1, 15, 20, 0)  # still the 15th in UTC, already the 16th in Bangkok

    assert urgency(task, now, ZoneInfo("UTC")) == Urgency.LATER
    assert urgency(task, now, BANGKOK) == Urgency.DUE_SOON
