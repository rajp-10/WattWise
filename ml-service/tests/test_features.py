"""Tests for app.data.features (Phase 5)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.data.features import (
    OUTCOME_COLUMNS,
    FeatureConfig,
    build_features,
    get_feature_columns,
    local_interval_start,
)


def _row(clean_readings: pd.DataFrame, zone_id: str, ts: str, **overrides) -> pd.DataFrame:
    """One clean row of `zone_id`, moved to timestamp `ts`, with optional overrides."""
    row = clean_readings[clean_readings["zone_id"] == zone_id].iloc[[0]].copy()
    row["timestamp_utc"] = ts
    row["is_holiday"] = False
    for col, val in overrides.items():
        row[col] = val
    return row


def test_feature_columns_shape_and_no_missing_on_clean_data(clean_readings, zones) -> None:
    feats = build_features(clean_readings, zones)

    assert tuple(feats.columns) == get_feature_columns()
    assert len(feats) == len(clean_readings)
    assert feats.index.equals(clean_readings.index)
    assert not feats.isna().any().any()
    assert feats["occupancy_ratio"].between(0, 1).all()
    assert feats["local_hour"].between(0, 23).all()


def test_inputs_are_not_mutated(clean_readings, zones) -> None:
    readings_before, zones_before = clean_readings.copy(deep=True), zones.copy(deep=True)
    build_features(clean_readings, zones)
    pd.testing.assert_frame_equal(clean_readings, readings_before)
    pd.testing.assert_frame_equal(zones, zones_before)


# -- calendar features use the interval START in local time ------------------------------
def test_calendar_features_use_interval_start(clean_readings, zones) -> None:
    # 2025-02-10 is a Monday. 04:30Z = 10:00 IST end -> interval 09:00-10:00 -> hour 9.
    morning = _row(clean_readings, "ZONE-LAB-101", "2025-02-10T04:30:00Z")
    f = build_features(morning, zones).iloc[0]
    assert f["local_hour"] == 9
    assert f["day_of_week"] == 0
    assert f["is_weekend"] == 0
    assert f["is_working_day"] == 1


def test_midnight_ending_hour_belongs_to_previous_day(clean_readings, zones) -> None:
    # 18:30Z on Mon 10 Feb = 00:00 IST Tue 11 Feb (END) -> interval 23:00-24:00 on MONDAY.
    row = _row(clean_readings, "ZONE-LAB-101", "2025-02-10T18:30:00Z")
    f = build_features(row, zones).iloc[0]
    assert f["local_hour"] == 23
    assert f["day_of_week"] == 0  # Monday, not Tuesday


def test_weekend_and_holiday_are_not_working_days(clean_readings, zones) -> None:
    saturday = _row(clean_readings, "ZONE-LAB-101", "2025-02-15T04:30:00Z")  # Sat 09:00 IST start
    holiday = _row(clean_readings, "ZONE-LAB-101", "2025-02-10T04:30:00Z", is_holiday=True)
    fs = build_features(saturday, zones).iloc[0]
    fh = build_features(holiday, zones).iloc[0]

    assert fs["is_weekend"] == 1 and fs["is_working_day"] == 0 and fs["in_scheduled_hours"] == 0
    assert fh["is_holiday"] == 1 and fh["is_working_day"] == 0 and fh["in_scheduled_hours"] == 0


def test_in_scheduled_hours_uses_zone_open_close(clean_readings, zones) -> None:
    # ZONE-LAB-101 is scheduled 08:00-19:00. Interval START hour must be 8 <= h < 19.
    def at_local_start_hour(hour: int) -> float:
        # interval start = END - 1h; END (IST) = hour+1; UTC = IST - 5:30
        end_utc = pd.Timestamp("2025-02-10") + pd.Timedelta(hours=hour + 1) - pd.Timedelta(hours=5, minutes=30)
        ts = end_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
        row = _row(clean_readings, "ZONE-LAB-101", ts)
        return build_features(row, zones).iloc[0]["in_scheduled_hours"]

    assert at_local_start_hour(7) == 0
    assert at_local_start_hour(8) == 1
    assert at_local_start_hour(18) == 1
    assert at_local_start_hour(19) == 0  # close time is exclusive


def test_degree_features_math(clean_readings, zones) -> None:
    cfg = FeatureConfig(cooling_base_temp_c=24.0, heating_base_temp_c=18.0)
    hot = build_features(_row(clean_readings, "ZONE-LAB-101", "2025-05-10T04:30:00Z", outdoor_temp_c=40.0), zones, cfg).iloc[0]
    mild = build_features(_row(clean_readings, "ZONE-LAB-101", "2025-05-10T04:30:00Z", outdoor_temp_c=21.0), zones, cfg).iloc[0]
    cold = build_features(_row(clean_readings, "ZONE-LAB-101", "2025-05-10T04:30:00Z", outdoor_temp_c=12.0), zones, cfg).iloc[0]

    assert (hot["cooling_degree"], hot["heating_degree"]) == (16.0, 0.0)
    assert (mild["cooling_degree"], mild["heating_degree"]) == (0.0, 0.0)
    assert (cold["cooling_degree"], cold["heating_degree"]) == (0.0, 6.0)


def test_occupancy_can_be_disabled_for_buildings_without_people_counting(clean_readings, zones) -> None:
    cfg = FeatureConfig(use_occupancy=False)
    feats = build_features(clean_readings.iloc[:50], zones, cfg)
    assert "occupancy_ratio" not in feats.columns
    assert tuple(feats.columns) == get_feature_columns(cfg)


# -- the most important guard: outcomes must never leak into features ---------------------
def test_features_ignore_outcome_columns(clean_readings, zones) -> None:
    """Scrambling every outcome column must not change a single feature value.

    This guarantees the model never sees energy, indoor temperature, HVAC/equipment
    state, etc., so installed savings measures cannot leak into the expected baseline.
    """
    baseline = build_features(clean_readings, zones)

    scrambled = clean_readings.copy()
    for i, col in enumerate(OUTCOME_COLUMNS):
        scrambled[col] = scrambled[col].sample(frac=1.0, random_state=i).to_numpy()
    assert not scrambled["energy_kwh"].equals(clean_readings["energy_kwh"])  # really scrambled

    pd.testing.assert_frame_equal(build_features(scrambled, zones), baseline)


def test_no_feature_is_derived_from_the_target(clean_readings, zones) -> None:
    """Dropping energy_kwh entirely (as in real-time prediction) must still work."""
    no_target = clean_readings.copy()
    no_target["energy_kwh"] = np.nan
    pd.testing.assert_frame_equal(build_features(no_target, zones), build_features(clean_readings, zones))


# -- bad input becomes NaN, never an exception or a silent guess ---------------------------
def test_unparseable_timestamp_gives_nan_features_not_a_crash(clean_readings, zones) -> None:
    bad = clean_readings.iloc[:3].copy()
    bad.loc[bad.index[1], "timestamp_utc"] = "not-a-timestamp"

    feats = build_features(bad, zones)

    assert feats.loc[bad.index[1], ["local_hour", "day_of_week", "in_scheduled_hours"]].isna().all()
    assert not feats.loc[bad.index[0]].isna().any()


def test_missing_weather_gives_nan(clean_readings, zones) -> None:
    row = _row(clean_readings, "ZONE-LAB-101", "2025-05-10T04:30:00Z", outdoor_temp_c=np.nan)
    f = build_features(row, zones).iloc[0]
    assert np.isnan(f["outdoor_temp_c"]) and np.isnan(f["cooling_degree"]) and np.isnan(f["heating_degree"])


def test_local_interval_start_is_naive_wall_clock(clean_readings, zones) -> None:
    row = _row(clean_readings, "ZONE-LAB-101", "2025-02-10T04:30:00Z")
    start = local_interval_start(row, zones).iloc[0]
    assert start == pd.Timestamp("2025-02-10 09:00:00")


def test_features_work_on_small_payload(clean_readings, zones) -> None:
    payload = clean_readings[clean_readings["zone_id"] == "ZONE-CLS-202"].iloc[:2]
    meta = zones[zones["zone_id"] == "ZONE-CLS-202"]
    feats = build_features(payload, meta)
    assert len(feats) == 2 and not feats.isna().any().any()
