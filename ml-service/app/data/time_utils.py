"""Timezone and interval-END alignment helpers for WattWise data pipelines."""

from __future__ import annotations

from datetime import datetime
from typing import overload
from zoneinfo import ZoneInfo

import pandas as pd

from app.data.synthetic_config import INTERVAL_MINUTES, TIMEZONE_NAME


@overload
def to_interval_start_local(
    ts_utc: pd.Series, tz: str = TIMEZONE_NAME
) -> pd.Series: ...


@overload
def to_interval_start_local(
    ts_utc: pd.DatetimeIndex, tz: str = TIMEZONE_NAME
) -> pd.DatetimeIndex: ...


@overload
def to_interval_start_local(
    ts_utc: str | datetime | pd.Timestamp, tz: str = TIMEZONE_NAME
) -> pd.Timestamp: ...


def to_interval_start_local(
    ts_utc: pd.Series | pd.DatetimeIndex | str | datetime | pd.Timestamp,
    tz: str = TIMEZONE_NAME,
) -> pd.Series | pd.DatetimeIndex | pd.Timestamp:
    """Convert interval-END UTC timestamp(s) to interval-START local time.

    Every ``timestamp_utc`` marks the END of its preceding ``INTERVAL_MINUTES``
    window ``(timestamp_utc - 60 min, timestamp_utc]``. Converting to ``tz``
    and subtracting ``INTERVAL_MINUTES`` yields the interval-START local time
    used for calendar attributes (``local_hour``, ``day_of_week``, holidays).
    """
    target_tz = ZoneInfo(tz)
    offset = pd.Timedelta(minutes=INTERVAL_MINUTES)

    if isinstance(ts_utc, pd.Series):
        if pd.api.types.is_datetime64_any_dtype(ts_utc):
            utc_series = (
                ts_utc.dt.tz_localize("UTC")
                if ts_utc.dt.tz is None
                else ts_utc.dt.tz_convert("UTC")
            )
        else:
            utc_series = pd.to_datetime(
                ts_utc, format="ISO8601", utc=True, errors="coerce"
            )
        return utc_series.dt.tz_convert(target_tz) - offset

    if isinstance(ts_utc, pd.DatetimeIndex):
        utc_index = (
            ts_utc.tz_localize("UTC") if ts_utc.tz is None else ts_utc.tz_convert("UTC")
        )
        return utc_index.tz_convert(target_tz) - offset

    parsed = pd.Timestamp(ts_utc)
    if pd.isna(parsed):
        return parsed
    if parsed.tzinfo is None:
        parsed = parsed.tz_localize("UTC")
    else:
        parsed = parsed.tz_convert("UTC")
    return parsed.tz_convert(target_tz) - offset
