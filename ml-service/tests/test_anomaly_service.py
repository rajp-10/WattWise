"""Tests for app.services.anomaly_service (Phase 8): full pipeline on the real (synthetic) data."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.data.features import local_interval_start
from app.data.synthetic_config import INTERVENTION_START_UTC
from app.models.anomaly import (
    STATUS_ANOMALY,
    STATUS_BELOW_EXPECTED,
    STATUS_CANDIDATE,
    STATUS_NORMAL,
    STATUS_NOT_EVALUATED,
    AnomalyConfig,
)
from app.services.anomaly_service import AnomalyAnalysis, analyze_readings

LAB = "ZONE-LAB-102"  # an untouched (control) lab, so expected == typical actual
CONTROL_ZONES = ["ZONE-CLS-202", "ZONE-LAB-102", "ZONE-OFF-301", "ZONE-OFF-302"]
TREATED_ZONES = ["ZONE-LAB-101", "ZONE-CLS-201"]


@pytest.fixture()
def night(clean_readings, zones):
    """A quiet weekday evening in the reporting period for ZONE-LAB-101: local hours 19:00-23:00.

    Returns (window_df, row labels for 20:00, 21:00, 22:00, 23:00).
    """
    df = clean_readings[(clean_readings["zone_id"] == LAB) & (clean_readings["timestamp_utc"] >= INTERVENTION_START_UTC)]
    start = local_interval_start(df, zones)
    for day in pd.date_range("2026-02-02", periods=40, freq="D"):
        if day.day_of_week >= 5:
            continue
        window = df[(start >= day + pd.Timedelta(hours=19)) & (start <= day + pd.Timedelta(hours=23))]
        if len(window) == 5 and (window["occupancy_count"] == 0).all() and not window["is_holiday"].any():
            return window.copy(), list(window.index[1:])  # 20:00, 21:00, 22:00, 23:00
    pytest.skip("no quiet evening found")


def _inject(window, labels, extra_kwh):
    out = window.copy()
    out.loc[labels, "energy_kwh"] = out.loc[labels, "energy_kwh"] + extra_kwh
    return out


# ------------------------------------------------------------------ the scenario from the project document
def test_equipment_left_on_in_an_empty_lab_is_an_anomaly(night, trained) -> None:
    window, (h20, h21, h22, h23) = night
    analysis = analyze_readings(_inject(window, [h21, h22], 12.0), trained.model)  # +12 kWh: PCs and AC left on
    res = analysis.results

    assert isinstance(analysis, AnomalyAnalysis) and analysis.model_version == trained.model.model_version
    for label in (h21, h22):
        row = res.loc[label]
        assert row["anomaly_status"] == STATUS_ANOMALY and row["anomaly_detected"]
        assert row["severity"] == "HIGH"
        assert row["residual_kwh"] == pytest.approx(12.0, abs=1.5)
        assert row["persistence_intervals"] == 2
        assert "Occupancy is zero." in row["evidence"]
        assert "Operating schedule is off (outside scheduled hours or a non-working day)." in row["evidence"]
    assert res.loc[[h20, h23], "anomaly_status"].eq(STATUS_NORMAL).all()

    (event,) = analysis.summary["events"]
    assert event["zone_id"] == LAB and event["intervals"] == 2 and event["peak_severity"] == "HIGH"
    assert event["total_excess_kwh"] == pytest.approx(24.0, abs=3.0)
    assert analysis.summary["anomalies_detected"] == 2


def test_a_smaller_gap_is_still_flagged_but_with_lower_severity(night, trained) -> None:
    window, (h20, h21, h22, h23) = night
    res = analyze_readings(_inject(window, [h21, h22], 6.0), trained.model).results
    assert res.loc[[h21, h22], "anomaly_status"].eq(STATUS_ANOMALY).all()
    assert set(res.loc[[h21, h22], "severity"]) <= {"MEDIUM", "HIGH"}
    big = analyze_readings(_inject(window, [h21, h22], 12.0), trained.model).results
    assert (big.loc[[h21, h22], "z_score"] > res.loc[[h21, h22], "z_score"]).all()


def test_a_single_hour_is_only_a_candidate(night, trained) -> None:
    window, (h20, h21, h22, h23) = night
    res = analyze_readings(_inject(window, [h21], 6.0), trained.model).results
    assert res.loc[h21, "anomaly_status"] == STATUS_CANDIDATE and not res.loc[h21, "anomaly_detected"]
    assert any("consecutive intervals are needed" in line for line in res.loc[h21, "evidence"])


def test_a_missing_hour_between_two_spikes_breaks_persistence(night, trained) -> None:
    window, (h20, h21, h22, h23) = night
    gapped = _inject(window, [h21, h23], 6.0).drop(index=h22)
    res = analyze_readings(gapped, trained.model).results
    assert res.loc[[h21, h23], "anomaly_status"].eq(STATUS_CANDIDATE).all()


def test_the_same_spike_during_a_busy_day_is_judged_against_a_higher_load(clean_readings, zones, trained) -> None:
    """Context matters: a +6 kWh gap on top of a large expected load is a smaller relative event."""
    df = clean_readings[(clean_readings["zone_id"] == LAB) & (clean_readings["timestamp_utc"] >= INTERVENTION_START_UTC)]
    start = local_interval_start(df, zones)
    busy = df[(start >= pd.Timestamp("2026-02-10 10:00")) & (start <= pd.Timestamp("2026-02-10 12:00"))].copy()
    res = analyze_readings(busy, trained.model).results
    assert (res["expected_energy_kwh"] > 10).all()
    assert (res["threshold_kwh"] > 2.0).all()


# ------------------------------------------------------------------ data quality gates the judgement
@pytest.mark.parametrize(
    "mutation,expected_quality",
    [
        (lambda df, i: df.__setitem__((i, "energy_kwh"), -3.0), "INVALID"),
        (lambda df, i: df.__setitem__((i, "energy_kwh"), np.nan), "MISSING"),
        (lambda df, i: df.__setitem__((i, "data_quality_flag"), "SENSOR_FAULT"), "INVALID"),
        (lambda df, i: df.__setitem__((i, "zone_id"), "ZONE-DOES-NOT-EXIST"), "INVALID"),
    ],
)
def test_bad_data_is_not_evaluated_never_called_an_anomaly(night, trained, mutation, expected_quality) -> None:
    window, (h20, h21, h22, h23) = night
    bad = _inject(window, [h21, h22], 6.0)
    mutation(bad.loc, h21)
    res = analyze_readings(bad, trained.model).results

    row = res.loc[h21]
    assert row["anomaly_status"] == STATUS_NOT_EVALUATED and not row["anomaly_detected"]
    assert row["data_quality"] == expected_quality
    assert row["evidence"][0].startswith("Not evaluated")
    assert np.isnan(row["residual_kwh"])
    # the next hour is still only a candidate: the bad hour cannot count towards persistence
    assert res.loc[h22, "anomaly_status"] == STATUS_CANDIDATE


def test_weather_missing_means_no_expected_value_and_no_judgement(night, trained) -> None:
    window, (h20, h21, h22, h23) = night
    broken = _inject(window, [h21, h22], 6.0)
    broken.loc[h21, "outdoor_temp_c"] = np.nan
    res = analyze_readings(broken, trained.model).results
    assert res.loc[h21, "anomaly_status"] == STATUS_NOT_EVALUATED


# ------------------------------------------------------------------ false alarms on normal operation
def test_no_false_anomalies_on_untouched_zones_in_the_reporting_period(clean_readings, trained) -> None:
    """Out-of-sample, no intervention, no injected event -> zero confirmed anomalies."""
    rep = clean_readings[
        clean_readings["zone_id"].isin(CONTROL_ZONES) & (clean_readings["timestamp_utc"] >= INTERVENTION_START_UTC)
    ]
    analysis = analyze_readings(rep, trained.model, with_evidence=False)
    counts = analysis.summary["counts_by_status"]

    assert len(rep) == 4 * 2160
    assert counts[STATUS_ANOMALY] == 0
    assert counts[STATUS_NOT_EVALUATED] == 0
    assert counts[STATUS_CANDIDATE] / len(rep) < 0.01  # lone single-hour exceedances stay rare
    assert analysis.dataset_issues == []


def test_installed_savings_show_up_as_below_expected_not_as_anomalies(clean_readings, trained) -> None:
    rep = clean_readings[
        clean_readings["zone_id"].isin(TREATED_ZONES) & (clean_readings["timestamp_utc"] >= INTERVENTION_START_UTC)
    ]
    counts = analyze_readings(rep, trained.model, with_evidence=False).summary["counts_by_status"]
    assert counts[STATUS_BELOW_EXPECTED] > 0 and counts[STATUS_ANOMALY] == 0


# ------------------------------------------------------------------ output shape and hygiene
def test_result_columns_and_alignment(night, trained) -> None:
    window, labels = night
    analysis = analyze_readings(window, trained.model)
    res = analysis.results

    assert res.index.equals(window.index)
    assert {"zone_id", "timestamp_utc", "actual_energy_kwh", "expected_energy_kwh", "residual_kwh", "threshold_kwh",
            "anomaly_status", "anomaly_detected", "severity", "persistence_intervals", "evidence", "data_quality",
            "data_quality_reasons", "model_used", "prediction_status"} <= set(res.columns)
    assert (res["data_quality"] == "VALID").all() and (res["prediction_status"] == "OK").all()
    assert all(isinstance(e, list) for e in res["evidence"])
    assert set(analysis.summary["counts_by_status"]) == {"ANOMALY", "CANDIDATE", "BELOW_EXPECTED", "NORMAL", "NOT_EVALUATED"}
    assert not any("waste" in line.lower() for lines in res["evidence"] for line in lines)


def test_inputs_are_not_modified_and_results_are_deterministic(night, trained) -> None:
    window, (h20, h21, h22, h23) = night
    spiked = _inject(window, [h21, h22], 6.0)
    before = spiked.copy(deep=True)

    first = analyze_readings(spiked, trained.model).results
    second = analyze_readings(spiked, trained.model).results

    pd.testing.assert_frame_equal(spiked, before)
    pd.testing.assert_frame_equal(first, second)


def test_evidence_can_be_switched_off(night, trained) -> None:
    window, labels = night
    res = analyze_readings(_inject(window, labels[1:3], 6.0), trained.model, with_evidence=False).results
    assert all(e == [] for e in res["evidence"])


def test_custom_config_changes_the_outcome(night, trained) -> None:
    window, (h20, h21, h22, h23) = night
    spiked = _inject(window, [h21], 6.0)
    relaxed = analyze_readings(spiked, trained.model, AnomalyConfig(min_persistence_intervals=1)).results
    assert relaxed.loc[h21, "anomaly_status"] == STATUS_ANOMALY
    strict = analyze_readings(spiked, trained.model, AnomalyConfig(z_threshold=100.0, min_abs_residual_kwh=50.0)).results
    assert strict.loc[h21, "anomaly_status"] == STATUS_NORMAL
