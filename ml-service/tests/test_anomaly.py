"""Tests for app.models.anomaly (Phase 8): the detection rules, on tiny hand-made data."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.models.anomaly import (
    DIRECTION_ABOVE,
    DIRECTION_BELOW,
    STATUS_ANOMALY,
    STATUS_BELOW_EXPECTED,
    STATUS_CANDIDATE,
    STATUS_NORMAL,
    STATUS_NOT_EVALUATED,
    AnomalyConfig,
    build_evidence,
    detect_anomalies,
)

T0 = pd.Timestamp("2026-02-10 20:00")


def _frame(rows, zone="LAB"):
    """rows: list of (hour_offset, actual, expected[, scale]) for one zone."""
    out = []
    for row in rows:
        offset, actual, expected = row[:3]
        scale = row[3] if len(row) > 3 else 0.1
        out.append(
            {"zone_id": zone, "interval_start_local": T0 + pd.Timedelta(hours=offset), "actual_kwh": actual,
             "expected_kwh": expected, "residual_scale_kwh": scale, "evaluable": True}
        )
    return pd.DataFrame(out)


# ------------------------------------------------------------------ the project-document example
def test_document_example_expected_2_actual_8_is_high_severity_when_it_persists() -> None:
    config = AnomalyConfig()
    single = detect_anomalies(_frame([(0, 8.0, 2.0)]), config).iloc[0]
    assert single["residual_kwh"] == 6.0 and single["direction"] == DIRECTION_ABOVE
    assert single["anomaly_status"] == STATUS_CANDIDATE  # one hour alone is not yet an anomaly
    assert not single["anomaly_detected"]

    two_hours = detect_anomalies(_frame([(0, 8.0, 2.0), (1, 8.0, 2.0)]), config)
    assert (two_hours["anomaly_status"] == STATUS_ANOMALY).all()
    assert two_hours["anomaly_detected"].all()
    assert (two_hours["severity"] == "HIGH").all()
    assert (two_hours["persistence_intervals"] == 2).all()
    assert (two_hours["run_total_excess_kwh"] == 12.0).all()
    assert (two_hours["threshold_kwh"] == 1.0).all()  # 4 x max(0.1, 0.25 floor, 10% of 2)


# ------------------------------------------------------------------ thresholds
def test_small_deviations_are_normal() -> None:
    res = detect_anomalies(_frame([(0, 2.9, 2.0), (1, 2.9, 2.0)]))  # +0.9 < threshold 1.0
    assert (res["anomaly_status"] == STATUS_NORMAL).all() and res["direction"].isna().all()


def test_minimum_absolute_residual_blocks_tiny_loads() -> None:
    cfg = AnomalyConfig(z_threshold=0.5, min_rel_residual=0.0)
    small = detect_anomalies(_frame([(0, 0.7, 0.1)]), cfg).iloc[0]  # residual 0.6 < min_abs 0.75
    big = detect_anomalies(_frame([(0, 0.9, 0.1)]), cfg).iloc[0]  # residual 0.8 > 0.75
    assert small["anomaly_status"] == STATUS_NORMAL
    assert big["anomaly_status"] == STATUS_CANDIDATE


def test_relative_floor_scales_the_threshold_with_the_load() -> None:
    # expected 50 kWh: model error is at least 10% of the load -> threshold = max(4 x 5, 0.75, 0.2 x 50) = 20
    near = detect_anomalies(_frame([(0, 56.0, 50.0)])).iloc[0]
    far = detect_anomalies(_frame([(0, 75.0, 50.0)])).iloc[0]
    assert near["threshold_kwh"] == 20.0 and near["anomaly_status"] == STATUS_NORMAL
    assert far["anomaly_status"] == STATUS_CANDIDATE


def test_larger_zone_error_means_a_higher_threshold() -> None:
    quiet = detect_anomalies(_frame([(0, 5.0, 2.0, 0.1)])).iloc[0]  # scale floor 0.25 -> threshold 1.0
    noisy = detect_anomalies(_frame([(0, 5.0, 2.0, 1.0)])).iloc[0]  # scale 1.0 -> threshold 4.0
    assert quiet["anomaly_status"] == STATUS_CANDIDATE
    assert noisy["anomaly_status"] == STATUS_NORMAL and noisy["threshold_kwh"] == 4.0


def test_missing_scale_falls_back_to_the_floors() -> None:
    res = detect_anomalies(_frame([(0, 8.0, 2.0, np.nan)])).iloc[0]
    assert res["anomaly_status"] == STATUS_CANDIDATE and res["threshold_kwh"] == 1.0


# ------------------------------------------------------------------ severity
@pytest.mark.parametrize("residual,severity", [(1.5, "LOW"), (2.5, "MEDIUM"), (5.0, "HIGH")])
def test_severity_levels(residual, severity) -> None:
    res = detect_anomalies(_frame([(0, 2.0 + residual, 2.0)])).iloc[0]  # threshold = 1.0
    assert res["severity"] == severity


def test_run_peak_severity_is_the_worst_in_the_run() -> None:
    res = detect_anomalies(_frame([(0, 3.5, 2.0), (1, 9.0, 2.0), (2, 3.5, 2.0)]))
    assert list(res["severity"]) == ["LOW", "HIGH", "LOW"]
    assert (res["run_peak_severity"] == "HIGH").all()


# ------------------------------------------------------------------ persistence
def test_run_needs_consecutive_intervals() -> None:
    res = detect_anomalies(_frame([(0, 8, 2), (1, 8, 2), (2, 8, 2), (3, 2, 2), (4, 8, 2)]))
    assert list(res["anomaly_status"]) == [STATUS_ANOMALY] * 3 + [STATUS_NORMAL, STATUS_CANDIDATE]
    assert list(res["persistence_intervals"]) == [3, 3, 3, 0, 1]


def test_a_missing_interval_breaks_the_run() -> None:
    res = detect_anomalies(_frame([(0, 8, 2), (2, 8, 2)]))  # 20:00 and 22:00, 21:00 absent
    assert (res["anomaly_status"] == STATUS_CANDIDATE).all()


def test_persistence_setting_is_respected() -> None:
    rows = [(0, 8, 2), (1, 8, 2), (2, 8, 2)]
    assert (detect_anomalies(_frame(rows), AnomalyConfig(min_persistence_intervals=1))["anomaly_status"] == STATUS_ANOMALY).all()
    assert (detect_anomalies(_frame(rows), AnomalyConfig(min_persistence_intervals=4))["anomaly_status"] == STATUS_CANDIDATE).all()


def test_zones_never_form_a_run_together() -> None:
    a, b = _frame([(0, 8, 2)], zone="A"), _frame([(1, 8, 2)], zone="B")  # consecutive hours, different zones
    res = detect_anomalies(pd.concat([a, b], ignore_index=True))
    assert (res["anomaly_status"] == STATUS_CANDIDATE).all()


def test_row_order_does_not_matter_and_output_keeps_input_order() -> None:
    a = _frame([(0, 8, 2), (1, 8, 2)], zone="A")
    b = _frame([(0, 8, 2), (1, 8, 2)], zone="B")
    interleaved = pd.concat([a.iloc[[0]], b.iloc[[0]], a.iloc[[1]], b.iloc[[1]]], ignore_index=True)
    shuffled = detect_anomalies(interleaved.iloc[[3, 0, 2, 1]].reset_index(drop=True))
    assert (detect_anomalies(interleaved)["anomaly_status"] == STATUS_ANOMALY).all()
    assert (shuffled["anomaly_status"] == STATUS_ANOMALY).all()


def test_direction_change_breaks_the_run() -> None:
    res = detect_anomalies(_frame([(0, 8, 2), (1, 0.0, 6.0)]))  # +6 then -6
    assert list(res["direction"]) == [DIRECTION_ABOVE, DIRECTION_BELOW]
    assert list(res["anomaly_status"]) == [STATUS_CANDIDATE, STATUS_BELOW_EXPECTED]


# ------------------------------------------------------------------ below expected
def test_unusually_low_use_is_informational_by_default() -> None:
    res = detect_anomalies(_frame([(0, 0.5, 6.0), (1, 0.5, 6.0), (2, 0.5, 6.0)]))
    assert (res["anomaly_status"] == STATUS_BELOW_EXPECTED).all()
    assert not res["anomaly_detected"].any() and (res["direction"] == DIRECTION_BELOW).all()


def test_below_expected_can_be_flagged_when_asked() -> None:
    res = detect_anomalies(_frame([(0, 0.5, 6.0), (1, 0.5, 6.0)]), AnomalyConfig(flag_below_expected=True))
    assert (res["anomaly_status"] == STATUS_ANOMALY).all() and res["anomaly_detected"].all()


# ------------------------------------------------------------------ not evaluated / edge cases
def test_unusable_rows_are_not_evaluated_and_break_runs() -> None:
    frame = _frame([(0, 8, 2), (1, 8, 2), (2, 8, 2)])
    frame.loc[1, "evaluable"] = False  # e.g. invalid meter data in the middle
    res = detect_anomalies(frame)
    assert list(res["anomaly_status"]) == [STATUS_CANDIDATE, STATUS_NOT_EVALUATED, STATUS_CANDIDATE]
    assert np.isnan(res.loc[1, "residual_kwh"]) and pd.isna(res.loc[1, "severity"])


def test_missing_actual_or_expected_is_not_evaluated() -> None:
    frame = _frame([(0, np.nan, 2), (1, 8, np.nan), (2, 8, 2)])
    assert list(detect_anomalies(frame)["anomaly_status"]) == [STATUS_NOT_EVALUATED, STATUS_NOT_EVALUATED, STATUS_CANDIDATE]


def test_empty_frame_and_missing_columns() -> None:
    empty = detect_anomalies(_frame([(0, 8, 2)]).iloc[0:0])
    assert len(empty) == 0
    with pytest.raises(ValueError, match="missing required columns"):
        detect_anomalies(_frame([(0, 8, 2)]).drop(columns=["expected_kwh"]))


def test_input_not_mutated_and_index_preserved() -> None:
    frame = _frame([(0, 8, 2), (1, 8, 2)])
    frame.index = ["x", "y"]
    before = frame.copy(deep=True)
    res = detect_anomalies(frame)
    pd.testing.assert_frame_equal(frame, before)
    assert list(res.index) == ["x", "y"]


@pytest.mark.parametrize(
    "kwargs",
    [{"z_threshold": 0}, {"scale_floor_kwh": -1}, {"min_abs_residual_kwh": -0.1}, {"min_persistence_intervals": 0},
     {"medium_multiplier": 5.0, "high_multiplier": 2.0}, {"interval_minutes": 0}],
)
def test_config_validation(kwargs) -> None:
    with pytest.raises(ValueError):
        AnomalyConfig(**kwargs)


# ------------------------------------------------------------------ evidence
def _evidence(**overrides):
    base = dict(
        status=STATUS_ANOMALY, direction=DIRECTION_ABOVE, actual=8.0, expected=2.0, residual=6.0, run_length=3,
        occupancy_ratio=0.0, in_scheduled_hours=0.0, quality_status="VALID", quality_reasons=(),
        prediction_status="OK", min_persistence=2,
    )
    base.update(overrides)
    return build_evidence(**base)


def test_evidence_for_the_document_scenario() -> None:
    lines = _evidence()
    assert lines[0] == "Consumption is 8.00 kWh, 6.00 kWh (300%) above the expected 2.00 kWh."
    assert "Occupancy is zero." in lines
    assert "Operating schedule is off (outside scheduled hours or a non-working day)." in lines
    assert "The deviation persisted for 3 consecutive intervals." in lines


def test_evidence_variants() -> None:
    assert "The zone is scheduled to operate but occupancy is zero." in _evidence(in_scheduled_hours=1.0)
    assert "Occupancy is 40% of capacity." in _evidence(occupancy_ratio=0.4)
    candidate = _evidence(status=STATUS_CANDIDATE, run_length=1)
    assert any("2 consecutive intervals are needed" in line for line in candidate)
    assert any("SUSPECT" in line for line in _evidence(quality_status="SUSPECT", quality_reasons=("PEER_ENERGY_OUTLIER",)))
    assert any("ESTIMATED" in line for line in _evidence(quality_status="ESTIMATED"))
    below = _evidence(status=STATUS_BELOW_EXPECTED, direction=DIRECTION_BELOW, actual=1.0, expected=6.0, residual=-5.0)
    assert below[0].startswith("Consumption is 1.00 kWh, 5.00 kWh (83%) below the expected 6.00 kWh")
    assert not any("Occupancy" in line for line in below)  # context lines are for 'above expected' only


def test_evidence_describes_huge_ratios_in_words() -> None:
    lines = _evidence(actual=3.26, expected=0.10, residual=3.16)
    assert lines[0] == "Consumption is 3.26 kWh, 3.16 kWh (over 10 times the expected value) above the expected 0.10 kWh."


def test_evidence_for_normal_and_not_evaluated() -> None:
    assert _evidence(status=STATUS_NORMAL) == []
    invalid = _evidence(status=STATUS_NOT_EVALUATED, quality_status="INVALID", quality_reasons=("NEGATIVE_ENERGY",))
    assert invalid == ["Not evaluated: data quality is INVALID (NEGATIVE_ENERGY)."]
    assert "UNKNOWN_ZONE" in _evidence(status=STATUS_NOT_EVALUATED, prediction_status="UNKNOWN_ZONE")[0]


def test_evidence_never_claims_confirmed_waste() -> None:
    for status in (STATUS_ANOMALY, STATUS_CANDIDATE, STATUS_BELOW_EXPECTED, STATUS_NOT_EVALUATED):
        assert not any("waste" in line.lower() for line in _evidence(status=status))
