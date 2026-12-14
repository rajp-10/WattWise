"""Driver features for the expected-energy models (Phase 5).

Design rules (these are what make the model usable on REAL data and for savings):

1. DRIVERS ONLY. A feature may describe *conditions* (time, calendar, weather,
   occupancy, the building's scheduled hours) but never *outcomes* (energy,
   indoor temperature, HVAC / equipment / lighting state, setpoint,
   schedule_state). Outcome columns can change when an energy-saving measure is
   installed; if they were model inputs, the model would "see" the saving and
   the baseline would shrink along with the actual consumption, hiding the
   savings we want to measure.
2. NO TARGET LAGS. Nothing is derived from ``energy_kwh`` of any hour. A lagged
   target would let the model learn "it was high a minute ago, so it is
   expected to stay high", which hides exactly the anomalies Phase 8 must catch.
3. REAL-DATA FRIENDLY. Every feature can be built from a plain meter export plus
   a holiday calendar, a weather feed and zone metadata (open/close hours).
   Occupancy is optional (``FeatureConfig.use_occupancy=False``) for buildings
   without people-counting sensors.
4. INTERVAL-END AWARE. Calendar features come from the interval START in local
   time (see ``app.data.time_utils``), so the 23:00-24:00 hour belongs to the
   correct day.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from app.data.synthetic_config import TIMEZONE_NAME
from app.data.time_utils import to_interval_start_local

# Columns describing outcomes (or unverified operating states). They must never
# influence a feature. tests/test_features.py enforces this by scrambling them.
OUTCOME_COLUMNS: tuple[str, ...] = (
    "energy_kwh",
    "indoor_temp_c",
    "setpoint_temp_c",
    "hvac_mode",
    "equipment_state",
    "lighting_state",
    "schedule_state",
    "data_quality_flag",
)

_ALL_FEATURE_COLUMNS: tuple[str, ...] = (
    "local_hour",
    "day_of_week",
    "is_weekend",
    "is_holiday",
    "is_working_day",
    "in_scheduled_hours",
    "hour_daytype",
    "occupancy_ratio",
    "outdoor_temp_c",
    "outdoor_humidity_pct",
    "cooling_degree",
    "heating_degree",
)


@dataclass(frozen=True)
class FeatureConfig:
    """Feature-building options. Saved with every trained model (Phase 7)."""

    feature_set_version: str = "1.0.0"
    use_occupancy: bool = True
    # Degree-day style base temperatures (degC). Documented assumptions: re-fit
    # or adjust them when real data is available.
    cooling_base_temp_c: float = 24.0
    heating_base_temp_c: float = 18.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "feature_set_version": self.feature_set_version,
            "use_occupancy": self.use_occupancy,
            "cooling_base_temp_c": self.cooling_base_temp_c,
            "heating_base_temp_c": self.heating_base_temp_c,
        }


def get_feature_columns(config: FeatureConfig = FeatureConfig()) -> tuple[str, ...]:
    """Ordered feature column names for a config."""
    if config.use_occupancy:
        return _ALL_FEATURE_COLUMNS
    return tuple(c for c in _ALL_FEATURE_COLUMNS if c != "occupancy_ratio")


def _to_float_bool(series: pd.Series) -> pd.Series:
    """True/False/'true'/'false' -> 1.0/0.0, anything else -> NaN."""
    if pd.api.types.is_bool_dtype(series):
        return series.astype("float64")

    def conv(val: Any) -> float:
        if isinstance(val, (bool, np.bool_)):
            return 1.0 if bool(val) else 0.0
        if val is None or (isinstance(val, float) and np.isnan(val)):
            return np.nan
        text = str(val).strip().lower()
        return {"true": 1.0, "false": 0.0}.get(text, np.nan)

    return series.map(conv).astype("float64")


def _hhmm_to_hours(value: Any) -> float:
    """'08:30' -> 8.5. Unparseable -> NaN."""
    try:
        hh, mm = str(value).strip().split(":")
        return int(hh) + int(mm) / 60.0
    except (ValueError, AttributeError):
        return np.nan


def local_interval_start(readings_df: pd.DataFrame, zones_df: pd.DataFrame) -> pd.Series:
    """Naive local wall-clock START of each reading's interval (NaT if unparseable).

    ``timestamp_utc`` is the interval END, so start = converted time - 60 min.
    Each zone uses its own timezone from ``zones_df`` (fallback: building TZ).
    """
    n = len(readings_df)
    ts = pd.to_datetime(readings_df["timestamp_utc"], format="ISO8601", utc=True, errors="coerce")
    tz_by_zone = zones_df.drop_duplicates(subset=["zone_id"]).set_index("zone_id")["timezone"]
    row_tz = readings_df["zone_id"].map(tz_by_zone).fillna(TIMEZONE_NAME).astype(str).to_numpy()

    out = np.full(n, np.datetime64("NaT", "ns"), dtype="datetime64[ns]")
    for tz_name in np.unique(row_tz):
        mask = row_tz == tz_name
        local = to_interval_start_local(ts[mask], tz=str(tz_name)).dt.tz_localize(None)
        out[mask] = local.to_numpy(dtype="datetime64[ns]")
    return pd.Series(out, index=readings_df.index, name="interval_start_local")


def build_features(
    readings_df: pd.DataFrame,
    zones_df: pd.DataFrame,
    config: FeatureConfig = FeatureConfig(),
) -> pd.DataFrame:
    """Build driver features. Pure function: input frames are never modified.

    The result has the same index/length as ``readings_df``. Rows that cannot be
    featurised (unparseable timestamp, missing weather, ...) get NaN in the
    affected columns; the preprocessing layer flags them instead of dropping them.
    """
    local = local_interval_start(readings_df, zones_df)
    hour = local.dt.hour.astype("float64")
    dow = local.dt.day_of_week.astype("float64")
    is_weekend = (dow >= 5).astype("float64").where(dow.notna())

    holiday = _to_float_bool(readings_df["is_holiday"])
    is_working_day = ((is_weekend == 0.0) & (holiday == 0.0)).astype("float64")
    is_working_day = is_working_day.where(is_weekend.notna() & holiday.notna())

    zone_meta = zones_df.drop_duplicates(subset=["zone_id"]).set_index("zone_id")
    open_h = readings_df["zone_id"].map(zone_meta["scheduled_open_local"].map(_hhmm_to_hours))
    close_h = readings_df["zone_id"].map(zone_meta["scheduled_close_local"].map(_hhmm_to_hours))
    sched_inputs_ok = hour.notna() & open_h.notna() & close_h.notna() & is_working_day.notna()
    in_scheduled = ((hour >= open_h) & (hour < close_h) & (is_working_day == 1.0)).astype("float64")
    in_scheduled = in_scheduled.where(sched_inputs_ok)

    # One category per (hour, working/non-working day): lets a linear model learn a
    # separate daily profile for working days and for weekends/holidays.
    hour_daytype = (hour + 24.0 * is_working_day).astype("float64")

    outdoor_temp = pd.to_numeric(readings_df["outdoor_temp_c"], errors="coerce")
    humidity = pd.to_numeric(readings_df["outdoor_humidity_pct"], errors="coerce")
    cooling_degree = (outdoor_temp - config.cooling_base_temp_c).clip(lower=0.0)
    heating_degree = (config.heating_base_temp_c - outdoor_temp).clip(lower=0.0)

    features = pd.DataFrame(
        {
            "local_hour": hour,
            "day_of_week": dow,
            "is_weekend": is_weekend,
            "is_holiday": holiday,
            "is_working_day": is_working_day,
            "in_scheduled_hours": in_scheduled,
            "hour_daytype": hour_daytype,
            "outdoor_temp_c": outdoor_temp.astype("float64"),
            "outdoor_humidity_pct": humidity.astype("float64"),
            "cooling_degree": cooling_degree.astype("float64"),
            "heating_degree": heating_degree.astype("float64"),
        },
        index=readings_df.index,
    )

    if config.use_occupancy:
        occ = pd.to_numeric(readings_df["occupancy_count"], errors="coerce")
        max_occ = pd.to_numeric(readings_df["zone_id"].map(zone_meta["max_occupancy"]), errors="coerce")
        features["occupancy_ratio"] = (occ / max_occ).where(max_occ > 0).astype("float64")

    return features[list(get_feature_columns(config))]
