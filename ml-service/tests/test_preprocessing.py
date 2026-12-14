"""Tests for app.services.preprocessing (Phase 5)."""

from __future__ import annotations

import pandas as pd
import pytest

from app.data.features import FeatureConfig
from app.data.synthetic_config import INTERVENTION_START_UTC
from app.services.preprocessing import (
    FIT_SPLITS,
    SPLIT_REPORTING,
    SPLIT_TEST,
    SPLIT_TRAIN,
    SPLIT_VALIDATION,
    PreprocessingConfig,
    preprocess_readings,
)
from tests.fixtures.builders import FIXTURE_BUILDERS


@pytest.fixture()
def prepared(clean_readings, zones):
    return preprocess_readings(clean_readings, zones)


# -- split correctness -----------------------------------------------------------------
def test_split_row_counts(prepared) -> None:
    by_split = prepared.report["rows_by_split"]
    assert by_split[SPLIT_TRAIN] == 34_992  # Jan-Aug 2025: 243 days x 24h x 6 zones
    assert by_split[SPLIT_VALIDATION] == 8_784  # Sep-Oct 2025: 61 days
    assert by_split[SPLIT_TEST] == 8_784  # Nov-Dec 2025: 61 days
    assert by_split[SPLIT_REPORTING] == 12_960  # Jan-Mar 2026
    assert by_split["unassigned"] == 0
    assert sum(by_split.values()) == 65_520


def test_every_zone_has_identical_split_sizes(prepared) -> None:
    sizes = prepared.meta.groupby(["zone_id", "split"]).size().unstack()
    assert (sizes[SPLIT_TRAIN] == 5_832).all()
    assert (sizes[SPLIT_VALIDATION] == 1_464).all()
    assert (sizes[SPLIT_TEST] == 1_464).all()
    assert (sizes[SPLIT_REPORTING] == 2_160).all()


def test_splits_are_chronological_and_do_not_overlap(prepared) -> None:
    span = prepared.meta.groupby("split")["interval_start_local"].agg(["min", "max"])
    assert span.loc[SPLIT_TRAIN, "max"] < span.loc[SPLIT_VALIDATION, "min"]
    assert span.loc[SPLIT_VALIDATION, "max"] < span.loc[SPLIT_TEST, "min"]
    assert span.loc[SPLIT_TEST, "max"] < span.loc[SPLIT_REPORTING, "min"]


def test_split_boundaries_fall_on_local_midnight(prepared) -> None:
    span = prepared.meta.groupby("split")["interval_start_local"].agg(["min", "max"])
    assert span.loc[SPLIT_TRAIN, "min"] == pd.Timestamp("2025-01-01 00:00")
    assert span.loc[SPLIT_TRAIN, "max"] == pd.Timestamp("2025-08-31 23:00")  # 23:00-24:00 stays in Aug
    assert span.loc[SPLIT_VALIDATION, "min"] == pd.Timestamp("2025-09-01 00:00")
    assert span.loc[SPLIT_REPORTING, "min"] == pd.Timestamp("2026-01-01 00:00")


def test_reporting_split_matches_generator_intervention_boundary(prepared) -> None:
    """'reporting' must be exactly the post-intervention period defined by the dataset."""
    meta = prepared.meta
    reporting = meta["split"] == SPLIT_REPORTING
    assert (meta.loc[reporting, "timestamp_utc"] >= INTERVENTION_START_UTC).all()
    assert (meta.loc[~reporting, "timestamp_utc"] < INTERVENTION_START_UTC).all()


# -- nothing deleted, nothing imputed -----------------------------------------------------------
def test_no_rows_are_deleted_and_index_is_preserved(clean_readings, zones, prepared) -> None:
    assert len(prepared.meta) == len(prepared.features) == len(clean_readings)
    assert prepared.meta.index.equals(clean_readings.index)
    assert prepared.features.index.equals(clean_readings.index)


def test_inputs_are_not_mutated(clean_readings, zones) -> None:
    readings_before, zones_before = clean_readings.copy(deep=True), zones.copy(deep=True)
    preprocess_readings(clean_readings, zones)
    pd.testing.assert_frame_equal(clean_readings, readings_before)
    pd.testing.assert_frame_equal(zones, zones_before)


def test_clean_data_fit_eligibility(prepared) -> None:
    assert prepared.report["fit_eligible_rows"] == 52_560
    assert prepared.report["scoreable_rows"] == 65_520
    assert prepared.report["excluded_from_fit"]["quality_status_not_allowed"] == 0
    assert prepared.report["excluded_from_fit"]["incomplete_features"] == 0
    assert prepared.report["excluded_from_fit"]["missing_target"] == 0
    assert set(prepared.report["fit_eligible_by_zone"].values()) == {8_760}


# -- the reporting period must never reach model fitting --------------------------------------
def test_fit_data_refuses_reporting_period(prepared) -> None:
    with pytest.raises(ValueError, match="reserved for savings verification"):
        prepared.fit_data([SPLIT_TRAIN, SPLIT_REPORTING])
    with pytest.raises(ValueError):
        prepared.fit_data(["unassigned"])


def test_fit_data_never_contains_reporting_rows(prepared) -> None:
    X, y, meta = prepared.fit_data(FIT_SPLITS)
    assert len(X) == len(y) == len(meta) == 52_560
    assert (meta["timestamp_utc"] < INTERVENTION_START_UTC).all()
    assert list(X.columns) == list(prepared.feature_columns)
    assert not X.isna().any().any() and not y.isna().any()


def test_scoring_data_can_serve_reporting_period(prepared) -> None:
    X, y, meta = prepared.scoring_data([SPLIT_REPORTING])
    assert len(X) == 12_960
    assert (meta["split"] == SPLIT_REPORTING).all()


# -- outcomes (e.g. the HVAC intervention) must not change features or splits ----------------
def test_outcome_columns_do_not_change_features_or_splits(clean_readings, zones, prepared) -> None:
    tampered = clean_readings.copy()
    tampered["hvac_mode"] = "OFF"
    tampered["equipment_state"] = "OFF"
    tampered["indoor_temp_c"] = 21.0
    tampered["setpoint_temp_c"] = 24.0

    other = preprocess_readings(tampered, zones)

    pd.testing.assert_frame_equal(other.features, prepared.features)
    assert other.meta["split"].equals(prepared.meta["split"])


# -- data-quality handling uses the Phase 4 validator ------------------------------------------
def _case(name, clean_readings, zones, **cfg):
    case = FIXTURE_BUILDERS[name](clean_readings, zones)
    return case, preprocess_readings(case.readings, zones, PreprocessingConfig(**cfg))


@pytest.mark.parametrize(
    "name",
    ["missing_energy_flagged", "missing_energy_unflagged", "negative_energy", "sensor_fault",
     "duplicate_rows", "occupancy_above_max", "energy_above_rated_capacity"],
)
def test_bad_rows_are_kept_but_excluded_from_fit(name, clean_readings, zones) -> None:
    case, prep = _case(name, clean_readings, zones)
    labels = list(case.expected_rows)

    assert len(prep.meta) == len(case.readings)  # nothing deleted
    assert not prep.meta.loc[labels, "fit_eligible"].any()
    assert not prep.meta.loc[labels, "scoreable"].any()
    # everything else is untouched
    others = prep.meta.drop(index=labels)
    in_fit_split = others["split"].isin(FIT_SPLITS)
    assert others.loc[in_fit_split, "fit_eligible"].all()


def test_suspect_rows_are_kept_for_scoring_but_not_fitted_by_default(clean_readings, zones) -> None:
    case, prep = _case("genuine_anomaly_night_spike", clean_readings, zones)
    labels = list(case.expected_rows)

    assert (prep.meta.loc[labels, "quality_status"] == "SUSPECT").all()
    assert not prep.meta.loc[labels, "fit_eligible"].any()  # baseline must not learn the anomaly
    assert prep.meta.loc[labels, "scoreable"].all()  # but the anomaly stage can still see it
    assert prep.meta.loc[labels, "energy_kwh"].gt(20).all()  # value preserved, not clipped


def test_suspect_rows_can_be_allowed_into_fit(clean_readings, zones) -> None:
    case, prep = _case("genuine_anomaly_night_spike", clean_readings, zones, fit_statuses=("VALID", "SUSPECT"))
    labels = list(case.expected_rows)
    in_fit = prep.meta.loc[labels, "split"].isin(FIT_SPLITS)
    assert prep.meta.loc[labels, "fit_eligible"].equals(in_fit)


def test_missing_target_is_reported_not_imputed(clean_readings, zones) -> None:
    case, prep = _case("missing_energy_unflagged", clean_readings, zones)
    labels = list(case.expected_rows)
    assert prep.meta.loc[labels, "energy_kwh"].isna().all()  # still NaN, never filled with 0
    assert prep.report["rows_by_quality_status"]["MISSING"] == len(labels)


def test_excluded_rows_are_counted_in_report(clean_readings, zones) -> None:
    case, prep = _case("negative_energy", clean_readings, zones)
    n_bad_in_fit_splits = int(prep.meta.loc[list(case.expected_rows), "split"].isin(FIT_SPLITS).sum())
    assert prep.report["excluded_from_fit"]["quality_status_not_allowed"] == n_bad_in_fit_splits
    assert prep.report["fit_eligible_rows"] == 52_560 - n_bad_in_fit_splits


def test_dropped_intervals_are_reported_as_dataset_issue(clean_readings, zones) -> None:
    case, prep = _case("dropped_intervals", clean_readings, zones)
    assert {i["code"] for i in prep.report["dataset_issues"]} == {"MISSING_INTERVALS"}
    assert len(prep.meta) == len(clean_readings) - 5


# -- config ---------------------------------------------------------------------------------
def test_invalid_split_boundaries_raise() -> None:
    with pytest.raises(ValueError, match="train_end < validation_end < reporting_start"):
        PreprocessingConfig(train_end_local="2025-11-01", validation_end_local="2025-09-01")
    with pytest.raises(ValueError, match="fit_statuses"):
        PreprocessingConfig(fit_statuses=())


def test_config_is_saved_in_report(prepared) -> None:
    cfg = prepared.report["config"]
    assert cfg["fit_statuses"] == ["VALID"]
    assert cfg["feature_config"]["feature_set_version"] == "1.0.0"


def test_occupancy_free_pipeline(clean_readings, zones) -> None:
    prep = preprocess_readings(
        clean_readings, zones, PreprocessingConfig(feature_config=FeatureConfig(use_occupancy=False))
    )
    assert "occupancy_ratio" not in prep.features.columns
    assert prep.report["fit_eligible_rows"] == 52_560


def test_small_payload_preprocessing(clean_readings, zones) -> None:
    payload = clean_readings[clean_readings["zone_id"] == "ZONE-LAB-101"].iloc[5000:5003]
    prep = preprocess_readings(payload, zones[zones["zone_id"] == "ZONE-LAB-101"])
    assert len(prep.meta) == 3 and prep.meta["scoreable"].all()
