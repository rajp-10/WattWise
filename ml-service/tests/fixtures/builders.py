"""Seeded builders that turn the clean readings into single-problem corrupted datasets.

Each builder isolates exactly ONE problem and returns a ``FixtureCase`` describing
which rows were corrupted and what ``validate_readings`` must say about them.
No corrupted CSV files are stored in the repo; they are rebuilt from clean data
on every test run.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

import numpy as np
import pandas as pd

from app.data.time_utils import to_interval_start_local
from app.data.validation import (
    STATUS_ESTIMATED,
    STATUS_INVALID,
    STATUS_MISSING,
    STATUS_SUSPECT,
)

FIXTURE_SEED = 42
N_INJECT = 5  # rows corrupted per fixture


@dataclass(frozen=True)
class RowExpectation:
    """What validate_readings must report for one corrupted row."""

    status: str
    reason: str  # must appear in the row's quality_reasons


@dataclass(frozen=True)
class FixtureCase:
    """A corrupted readings DataFrame plus the expected validation outcome."""

    name: str
    readings: pd.DataFrame
    expected_rows: dict = field(default_factory=dict)  # index label -> RowExpectation
    expected_dataset_issue_codes: frozenset = frozenset()
    description: str = ""


# ----------------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------------
def _rng() -> np.random.Generator:
    return np.random.default_rng(FIXTURE_SEED)


def _pick(df: pd.DataFrame, mask, n: int = N_INJECT) -> list:
    """Deterministically pick ``n`` index labels where ``mask`` is True."""
    candidates = df.index[np.asarray(mask, dtype=bool)]
    if len(candidates) < n:
        raise ValueError(f"Need {n} candidate rows, found only {len(candidates)}.")
    chosen = _rng().choice(candidates.to_numpy(), size=n, replace=False)
    return sorted(chosen.tolist())


def _expect(labels: list, status: str, reason: str) -> dict:
    return {label: RowExpectation(status, reason) for label in labels}


def _total_rated_kw(zones: pd.DataFrame) -> pd.Series:
    z = zones.set_index("zone_id")
    return z["rated_hvac_kw"] + z["rated_lighting_kw"] + z["rated_equipment_kw"]


def _local_hour(df: pd.DataFrame) -> pd.Series:
    return to_interval_start_local(df["timestamp_utc"]).dt.hour


# ----------------------------------------------------------------------------
# MISSING
# ----------------------------------------------------------------------------
def build_missing_energy_flagged(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "energy_kwh"] = np.nan
    df.loc[labels, "data_quality_flag"] = "MISSING_METER_READ"
    return FixtureCase(
        "missing_energy_flagged", df,
        _expect(labels, STATUS_MISSING, "MISSING_METER_READ"),
        description="Null energy with MISSING_METER_READ flag (never treated as zero).",
    )


def build_missing_energy_unflagged(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "energy_kwh"] = np.nan  # flag stays VALID
    return FixtureCase(
        "missing_energy_unflagged", df,
        _expect(labels, STATUS_MISSING, "MISSING_ENERGY_KWH"),
        description="Null energy while the flag still says VALID.",
    )


# ----------------------------------------------------------------------------
# INVALID
# ----------------------------------------------------------------------------
def build_flag_value_conflict(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "data_quality_flag"] = "MISSING_METER_READ"  # energy stays non-null
    return FixtureCase(
        "flag_value_conflict", df,
        _expect(labels, STATUS_INVALID, "FLAG_VALUE_CONFLICT"),
        description="MISSING_METER_READ flag but energy value present.",
    )


def build_duplicate_rows(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    labels = _pick(clean, np.ones(len(clean), dtype=bool))
    dupes = clean.loc[labels]
    df = pd.concat([clean, dupes], ignore_index=True)
    new_labels = list(range(len(clean), len(clean) + len(labels)))
    return FixtureCase(
        "duplicate_rows", df,
        _expect(new_labels, STATUS_INVALID, "DUPLICATE_TIMESTAMP"),
        description="Exact copies of existing rows appended at the end.",
    )


def build_misaligned_timestamp(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    # Interval-END timestamps must end with ':30:00Z' (IST). Shift to ':00:00Z'.
    df.loc[labels, "timestamp_utc"] = (
        df.loc[labels, "timestamp_utc"].str.replace(":30:00Z", ":00:00Z", regex=False)
    )
    return FixtureCase(
        "misaligned_timestamp", df,
        _expect(labels, STATUS_INVALID, "TIMESTAMP_NOT_HALF_HOUR_UTC"),
        expected_dataset_issue_codes=frozenset({"MISSING_INTERVALS", "NON_STANDARD_INTERVAL_SPACING"}),
        description="Timestamps moved off the :30 UTC interval-END grid.",
    )


def build_negative_energy(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "energy_kwh"] = -1.5
    return FixtureCase(
        "negative_energy", df,
        _expect(labels, STATUS_INVALID, "NEGATIVE_ENERGY"),
    )


def build_energy_above_rated_capacity(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    rated = df.loc[labels, "zone_id"].map(_total_rated_kw(zones))
    df.loc[labels, "energy_kwh"] = (rated * 1.5).round(4)
    return FixtureCase(
        "energy_above_rated_capacity", df,
        _expect(labels, STATUS_INVALID, "ENERGY_ABOVE_RATED_CAPACITY"),
    )


def build_occupancy_above_max(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    max_occ = df.loc[labels, "zone_id"].map(zones.set_index("zone_id")["max_occupancy"])
    df.loc[labels, "occupancy_count"] = (max_occ + 5).astype(df["occupancy_count"].dtype)
    return FixtureCase(
        "occupancy_above_max", df,
        _expect(labels, STATUS_INVALID, "OCCUPANCY_ABOVE_MAX"),
    )


def build_negative_occupancy(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "occupancy_count"] = -3
    return FixtureCase(
        "negative_occupancy", df,
        _expect(labels, STATUS_INVALID, "NEGATIVE_OCCUPANCY"),
    )


def build_sensor_fault(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "data_quality_flag"] = "SENSOR_FAULT"
    return FixtureCase(
        "sensor_fault", df,
        _expect(labels, STATUS_INVALID, "SENSOR_FAULT"),
    )


def build_indoor_temp_hard_bounds(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "indoor_temp_c"] = 80.0
    return FixtureCase(
        "indoor_temp_hard_bounds", df,
        _expect(labels, STATUS_INVALID, "INDOOR_TEMP_HARD_BOUNDS"),
    )


def build_outdoor_temp_hard_bounds(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "outdoor_temp_c"] = 70.0
    return FixtureCase(
        "outdoor_temp_hard_bounds", df,
        _expect(labels, STATUS_INVALID, "OUTDOOR_TEMP_HARD_BOUNDS"),
    )


# ----------------------------------------------------------------------------
# SUSPECT
# ----------------------------------------------------------------------------
def build_indoor_temp_implausible(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "indoor_temp_c"] = 48.0  # inside hard bounds, above plausible band
    return FixtureCase(
        "indoor_temp_implausible", df,
        _expect(labels, STATUS_SUSPECT, "INDOOR_TEMP_IMPLAUSIBLE"),
    )


def build_outdoor_temp_implausible(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "outdoor_temp_c"] = 48.0  # inside hard bounds, above plausible band
    return FixtureCase(
        "outdoor_temp_implausible", df,
        _expect(labels, STATUS_SUSPECT, "OUTDOOR_TEMP_IMPLAUSIBLE"),
    )


def build_holiday_state_conflict(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    mask = (~df["is_holiday"].astype(bool)) & (df["schedule_state"] == "OCCUPIED_OPERATING")
    labels = _pick(df, mask)
    df.loc[labels, "is_holiday"] = True  # but schedule_state stays OCCUPIED_OPERATING
    return FixtureCase(
        "holiday_state_conflict", df,
        _expect(labels, STATUS_SUSPECT, "HOLIDAY_STATE_CONFLICT"),
    )


def build_occupied_zero_occupancy(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    mask = (df["schedule_state"] == "OCCUPIED_OPERATING") & (df["occupancy_count"] > 0)
    labels = _pick(df, mask)
    df.loc[labels, "occupancy_count"] = 0
    return FixtureCase(
        "occupied_zero_occupancy", df,
        _expect(labels, STATUS_SUSPECT, "OCCUPIED_ZERO_OCCUPANCY"),
    )


def build_zero_energy(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "energy_kwh"] = 0.0
    return FixtureCase(
        "zero_energy", df,
        _expect(labels, STATUS_SUSPECT, "ZERO_ENERGY_UNCONFIRMED"),
        description="A genuine zero is never assumed; it stays SUSPECT until confirmed.",
    )


def build_genuine_anomaly_night_spike(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    """Night-time, unoccupied spike in ZONE-LAB-101 at ~60% of total rated kW.

    This is the kind of event the later anomaly-detection phase must catch, so the
    validator must keep the row and mark it SUSPECT (never INVALID).
    """
    df = clean.copy()
    mask = (
        (df["zone_id"] == "ZONE-LAB-101")
        & (df["schedule_state"] == "UNOCCUPIED_SETBACK")
        & (df["occupancy_count"] == 0)
        & (_local_hour(df).isin([1, 2, 3, 4]))
    )
    labels = _pick(df, mask, n=3)
    spike_kwh = round(0.60 * float(_total_rated_kw(zones)["ZONE-LAB-101"]), 4)
    df.loc[labels, "energy_kwh"] = spike_kwh
    return FixtureCase(
        "genuine_anomaly_night_spike", df,
        _expect(labels, STATUS_SUSPECT, "PEER_ENERGY_OUTLIER"),
        description="Unoccupied night spike below rated cap: must stay SUSPECT and preserved.",
    )


# ----------------------------------------------------------------------------
# ESTIMATED
# ----------------------------------------------------------------------------
def build_estimated_flag(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    df = clean.copy()
    labels = _pick(df, np.ones(len(df), dtype=bool))
    df.loc[labels, "data_quality_flag"] = "ESTIMATED"
    return FixtureCase(
        "estimated_flag", df,
        _expect(labels, STATUS_ESTIMATED, "ESTIMATED_INPUT_FLAG"),
        description="ESTIMATED input flag is passed through, not upgraded to VALID.",
    )


# ----------------------------------------------------------------------------
# DATASET-LEVEL (no row-level flags expected)
# ----------------------------------------------------------------------------
def build_dropped_intervals(clean: pd.DataFrame, zones: pd.DataFrame) -> FixtureCase:
    labels = _pick(clean, np.ones(len(clean), dtype=bool))
    df = clean.drop(index=labels)
    return FixtureCase(
        "dropped_intervals", df, {},
        expected_dataset_issue_codes=frozenset({"MISSING_INTERVALS"}),
        description="Rows removed entirely: reported as dataset issues, not row flags.",
    )


FIXTURE_BUILDERS: dict[str, Callable[[pd.DataFrame, pd.DataFrame], FixtureCase]] = {
    "missing_energy_flagged": build_missing_energy_flagged,
    "missing_energy_unflagged": build_missing_energy_unflagged,
    "flag_value_conflict": build_flag_value_conflict,
    "duplicate_rows": build_duplicate_rows,
    "misaligned_timestamp": build_misaligned_timestamp,
    "negative_energy": build_negative_energy,
    "energy_above_rated_capacity": build_energy_above_rated_capacity,
    "occupancy_above_max": build_occupancy_above_max,
    "negative_occupancy": build_negative_occupancy,
    "sensor_fault": build_sensor_fault,
    "indoor_temp_hard_bounds": build_indoor_temp_hard_bounds,
    "outdoor_temp_hard_bounds": build_outdoor_temp_hard_bounds,
    "indoor_temp_implausible": build_indoor_temp_implausible,
    "outdoor_temp_implausible": build_outdoor_temp_implausible,
    "holiday_state_conflict": build_holiday_state_conflict,
    "occupied_zero_occupancy": build_occupied_zero_occupancy,
    "zero_energy": build_zero_energy,
    "genuine_anomaly_night_spike": build_genuine_anomaly_night_spike,
    "estimated_flag": build_estimated_flag,
    "dropped_intervals": build_dropped_intervals,
}
