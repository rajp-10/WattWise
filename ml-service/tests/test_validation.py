"""Tests for app.data.validation and app.data.time_utils."""

from __future__ import annotations

import pandas as pd
import pytest

from app.data.time_utils import to_interval_start_local
from app.data.validation import (
    STATUS_ESTIMATED,
    STATUS_INVALID,
    STATUS_MISSING,
    STATUS_SUSPECT,
    STATUS_VALID,
    ValidationThresholds,
    validate_readings,
)
from tests.fixtures.builders import FIXTURE_BUILDERS


# ----------------------------------------------------------------------------
# (a) clean data
# ----------------------------------------------------------------------------
def test_clean_dataset_is_fully_clean(clean_readings, zones) -> None:
    report = validate_readings(clean_readings, zones)

    counts = report.summary["counts_by_status"]
    assert report.is_clean
    assert report.dataset_issues == []
    assert counts[STATUS_VALID] == len(clean_readings) == 65520
    assert counts[STATUS_MISSING] == counts[STATUS_INVALID] == counts[STATUS_SUSPECT] == 0
    assert counts[STATUS_ESTIMATED] == 0
    assert (report.row_quality["quality_reasons"].map(len) == 0).all()


def test_clean_dataset_peer_outlier_margin(clean_readings, zones) -> None:
    """Guard against the peer-outlier threshold drifting too close to clean data."""
    report = validate_readings(clean_readings, zones)
    diag = report.summary["peer_outlier_diagnostics"]
    assert diag["max_robust_z"] is not None
    assert diag["max_robust_z"] < diag["peer_z_threshold"]


# ----------------------------------------------------------------------------
# (b) every fixture flags exactly its injected rows, nothing else
# ----------------------------------------------------------------------------
@pytest.mark.parametrize("name", sorted(FIXTURE_BUILDERS))
def test_fixture_flags_exactly_injected_rows(name, clean_readings, zones) -> None:
    case = FIXTURE_BUILDERS[name](clean_readings, zones)
    report = validate_readings(case.readings, zones)
    quality = report.row_quality

    # Injected rows: expected status AND expected reason.
    for label, exp in case.expected_rows.items():
        status = quality.loc[label, "quality_status"]
        reasons = quality.loc[label, "quality_reasons"]
        assert status == exp.status, f"[{name}] row {label}: status {status}, expected {exp.status} ({reasons})"
        assert exp.reason in reasons, f"[{name}] row {label}: reason {exp.reason} not in {reasons}"

    # No collateral damage: every other row is still VALID with no reasons.
    others = quality.drop(index=list(case.expected_rows))
    collateral = others[others["quality_status"] != STATUS_VALID]
    assert collateral.empty, (
        f"[{name}] {len(collateral)} unexpected rows flagged, e.g.\n{collateral.head()}"
    )

    # Dataset-level issues must match exactly.
    issue_codes = {issue["code"] for issue in report.dataset_issues}
    assert issue_codes == set(case.expected_dataset_issue_codes), f"[{name}] dataset issues: {issue_codes}"


def test_genuine_anomaly_is_suspect_not_invalid_and_preserved(clean_readings, zones) -> None:
    case = FIXTURE_BUILDERS["genuine_anomaly_night_spike"](clean_readings, zones)
    report = validate_readings(case.readings, zones)

    assert len(case.readings) == len(clean_readings)  # nothing dropped
    for label in case.expected_rows:
        assert report.row_quality.loc[label, "quality_status"] == STATUS_SUSPECT
        assert case.readings.loc[label, "energy_kwh"] > 20  # the spike value survived
    assert report.summary["counts_by_status"][STATUS_INVALID] == 0


def test_dropped_intervals_never_imputed(clean_readings, zones) -> None:
    case = FIXTURE_BUILDERS["dropped_intervals"](clean_readings, zones)
    report = validate_readings(case.readings, zones)
    assert len(report.row_quality) == len(case.readings) == len(clean_readings) - 5


# ----------------------------------------------------------------------------
# (c) no mutation, index preserved
# ----------------------------------------------------------------------------
def test_inputs_are_not_mutated(clean_readings, zones) -> None:
    case = FIXTURE_BUILDERS["negative_energy"](clean_readings, zones)
    readings_before = case.readings.copy(deep=True)
    zones_before = zones.copy(deep=True)

    validate_readings(case.readings, zones)

    pd.testing.assert_frame_equal(case.readings, readings_before)
    pd.testing.assert_frame_equal(zones, zones_before)


def test_row_quality_keeps_input_length_and_custom_index(clean_readings, zones) -> None:
    subset = clean_readings.iloc[::97].copy()
    subset.index = [f"row-{i}" for i in range(len(subset))]

    report = validate_readings(subset, zones)

    assert len(report.row_quality) == len(subset)
    assert report.row_quality.index.equals(subset.index)
    assert list(report.row_quality.columns) == ["quality_status", "quality_reasons"]


# ----------------------------------------------------------------------------
# (d) small API-style payloads
# ----------------------------------------------------------------------------
def test_three_row_payload_validates_without_full_dataset(clean_readings, zones) -> None:
    zone_id = "ZONE-LAB-101"
    payload = clean_readings[clean_readings["zone_id"] == zone_id].iloc[100:103]
    zone_meta = zones[zones["zone_id"] == zone_id]  # pass only the zone being validated

    report = validate_readings(payload, zone_meta)

    assert len(report.row_quality) == 3
    assert (report.row_quality["quality_status"] == STATUS_VALID).all()
    assert report.dataset_issues == []
    assert report.is_clean
    # Peer check needs >= peer_min_group_size rows, so it is skipped for tiny payloads.
    assert report.summary["peer_outlier_diagnostics"]["max_robust_z"] is None


def test_zones_without_readings_are_reported_as_dataset_issue(clean_readings, zones) -> None:
    payload = clean_readings[clean_readings["zone_id"] == "ZONE-LAB-101"].iloc[:3]

    report = validate_readings(payload, zones)  # all 6 zones passed, only 1 has readings

    codes = [issue["code"] for issue in report.dataset_issues]
    assert codes.count("ZONE_NO_READINGS") == 5
    assert not report.is_clean


def test_empty_readings_report(clean_readings, zones) -> None:
    report = validate_readings(clean_readings.iloc[0:0], zones)
    assert len(report.row_quality) == 0
    assert report.dataset_issues[0]["code"] == "EMPTY_READINGS"
    assert not report.is_clean


def test_missing_required_columns_raises(clean_readings, zones) -> None:
    with pytest.raises(ValueError, match="missing required columns"):
        validate_readings(clean_readings.drop(columns=["energy_kwh"]), zones)


# ----------------------------------------------------------------------------
# (e) precedence MISSING > INVALID > SUSPECT > ESTIMATED > VALID
# ----------------------------------------------------------------------------
def _one_row(clean_readings: pd.DataFrame, mask_fn) -> pd.DataFrame:
    row = clean_readings[mask_fn(clean_readings)].iloc[[0]].copy()
    return row


def test_precedence_missing_beats_invalid(clean_readings, zones) -> None:
    row = _one_row(clean_readings, lambda d: d["zone_id"] == "ZONE-CLS-201")
    row["energy_kwh"] = float("nan")
    row["indoor_temp_c"] = 80.0  # also INVALID (hard bound)

    q = validate_readings(row, zones[zones["zone_id"] == "ZONE-CLS-201"]).row_quality.iloc[0]

    assert q["quality_status"] == STATUS_MISSING
    assert "MISSING_ENERGY_KWH" in q["quality_reasons"]
    assert "INDOOR_TEMP_HARD_BOUNDS" in q["quality_reasons"]


def test_precedence_invalid_beats_suspect(clean_readings, zones) -> None:
    row = _one_row(
        clean_readings,
        lambda d: (d["zone_id"] == "ZONE-CLS-201") & (d["schedule_state"] == "OCCUPIED_OPERATING"),
    )
    row["energy_kwh"] = -1.0  # INVALID
    row["is_holiday"] = True  # also SUSPECT (holiday conflict)

    q = validate_readings(row, zones[zones["zone_id"] == "ZONE-CLS-201"]).row_quality.iloc[0]

    assert q["quality_status"] == STATUS_INVALID
    assert "NEGATIVE_ENERGY" in q["quality_reasons"]
    assert "HOLIDAY_STATE_CONFLICT" in q["quality_reasons"]


def test_precedence_suspect_beats_estimated(clean_readings, zones) -> None:
    row = _one_row(clean_readings, lambda d: d["zone_id"] == "ZONE-CLS-201")
    row["energy_kwh"] = 0.0  # SUSPECT
    row["data_quality_flag"] = "ESTIMATED"  # ESTIMATED

    q = validate_readings(row, zones[zones["zone_id"] == "ZONE-CLS-201"]).row_quality.iloc[0]

    assert q["quality_status"] == STATUS_SUSPECT
    assert "ZERO_ENERGY_UNCONFIRMED" in q["quality_reasons"]
    assert "ESTIMATED_INPUT_FLAG" in q["quality_reasons"]


def test_custom_thresholds_are_respected(clean_readings, zones) -> None:
    row = _one_row(clean_readings, lambda d: d["zone_id"] == "ZONE-CLS-201")
    row["indoor_temp_c"] = 30.0
    zone_meta = zones[zones["zone_id"] == "ZONE-CLS-201"]

    default_q = validate_readings(row, zone_meta).row_quality.iloc[0]
    strict_q = validate_readings(
        row, zone_meta, ValidationThresholds(indoor_temp_plausible_max_c=25.0)
    ).row_quality.iloc[0]

    assert default_q["quality_status"] == STATUS_VALID
    assert strict_q["quality_status"] == STATUS_SUSPECT
    assert "INDOOR_TEMP_IMPLAUSIBLE" in strict_q["quality_reasons"]


# ----------------------------------------------------------------------------
# (f) time_utils: interval-END -> interval-START (docs/DATASET_GENERATION.md section 2)
# ----------------------------------------------------------------------------
def test_to_interval_start_local_scalar_examples() -> None:
    # 04:30Z = 10:00 IST end -> window 09:00-10:00 IST -> start 09:00
    start = to_interval_start_local("2025-02-10T04:30:00Z")
    assert start.isoformat() == "2025-02-10T09:00:00+05:30"

    # 05:30Z = 11:00 IST end -> window 10:00-11:00 IST -> start 10:00
    start = to_interval_start_local("2025-02-10T05:30:00Z")
    assert start.isoformat() == "2025-02-10T10:00:00+05:30"


def test_to_interval_start_local_midnight_ending_hour_maps_to_previous_day() -> None:
    # 18:30Z = 00:00 IST (next day) end -> window 23:00-24:00 IST -> start 23:00 on Feb 10
    start = to_interval_start_local("2025-02-10T18:30:00Z")
    assert start.isoformat() == "2025-02-10T23:00:00+05:30"
    assert start.hour == 23
    assert start.day == 10


def test_to_interval_start_local_series_and_index() -> None:
    ts = pd.Series(["2025-02-10T04:30:00Z", "2025-02-10T18:30:00Z"])
    out = to_interval_start_local(ts)
    assert list(out.dt.hour) == [9, 23]
    assert list(out.dt.day) == [10, 10]

    idx_out = to_interval_start_local(pd.DatetimeIndex(pd.to_datetime(ts, utc=True)))
    assert list(idx_out.hour) == [9, 23]


# ----------------------------------------------------------------------------
# (g) robustness: a different seed must also be fully clean
# ----------------------------------------------------------------------------
def test_clean_dataset_from_different_seed_is_also_clean() -> None:
    from app.data.synthetic_config import GenerationConfig
    from app.data.synthetic_generator import generate_synthetic_dataset

    ds = generate_synthetic_dataset(GenerationConfig(seed=99))
    report = validate_readings(ds.energy_readings, ds.zones_metadata)

    diag = report.summary["peer_outlier_diagnostics"]
    print(
        f"\n[seed=99] max robust z = {diag['max_robust_z']} "
        f"(threshold {diag['peer_z_threshold']}), "
        f"rows within 20% of threshold = {diag['rows_within_20pct_of_threshold']}"
    )
    flagged = report.row_quality[report.row_quality["quality_status"] != STATUS_VALID]
    assert report.is_clean, (
        "seed=99 clean dataset was flagged. Do NOT silently change the threshold; "
        f"report this. flagged rows={len(flagged)}, closest rows={diag['closest_rows']}"
    )
