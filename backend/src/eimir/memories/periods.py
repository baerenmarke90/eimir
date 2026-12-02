"""Inclusive calendar periods shared by moment reads and writes."""

from datetime import date
from typing import Any

from sqlalchemy import func

from eimir.core.errors import ValidationError


def validate_period(
    start: date | None, end: date | None, code: str = "MEMORY_PERIOD_INVALID"
) -> None:
    if end is not None and (start is None or end < start):
        raise ValidationError("A period requires a start and an end on or after it.", code)


def through_date(model: Any, start: Any) -> Any:
    """SQL for the last day a moment reaches; the first day without a period."""
    last = getattr(model, "happened_until", None)
    return start if last is None else func.coalesce(last, start)


def merged_intervals(values: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """Coalesce before expanding calendar indexes, so overlapping long trips stay bounded."""
    result: list[tuple[int, int]] = []
    for first, last in sorted(values):
        if first > last:
            continue
        if result and first <= result[-1][1] + 1:
            result[-1] = (result[-1][0], max(last, result[-1][1]))
        else:
            result.append((first, last))
    return result
