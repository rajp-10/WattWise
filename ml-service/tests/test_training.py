"""Tests for app.models.training and app.models.predictor (Phase 7)."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from app.models.baseline import HistoricalMedianBaseline
from app.models.predictor import (
    METADATA_FILE,
    METHOD_BASELINE,
    METHOD_LINEAR,
    METHOD_RANDOM_FOREST,
    MODEL_FILE,
    STATUS_FEATURES_INCOMPLETE,
    STATUS_OK,
    STATUS_UNKNOWN_ZONE,
    ExpectedEnergyModel,
    ZoneModel,
    clean_for_json,
)
from app.models.training import TrainingConfig, compute_residual_stats, summarize_training, train_expected_energy_models
from app.services.preprocessing import SPLIT_REPORTING, SPLIT_TEST, preprocess_readings

ZONES = ["ZONE-CLS-201", "ZONE-CLS-202", "ZONE-LAB-101", "ZONE-LAB-102", "ZONE-OFF-301", "ZONE-OFF-302"]
CONTROL_ZONES = ["ZONE-CLS-202", "ZONE-LAB-102", "ZONE-OFF-301", "ZONE-OFF-302"]
TREATED_ZONES = ["ZONE-LAB-101", "ZONE-CLS-201"]


def _train_subset(readings, zones, config, zone_ids, mutate=None):
    """Train on a subset of zones; `mutate(prepared, df)` may tamper with some rows first."""
    sub = readings[readings["zone_id"].isin(zone_ids)].copy()
    prepared = preprocess_readings(sub, zones[zones["zone_id"].isin(zone_ids)])
    if mutate is not None:
        sub = mutate(prepared, sub)
        prepared = preprocess_readings(sub, zones[zones["zone_id"].isin(zone_ids)])
    return prepared, train_expected_energy_models(prepared, zones[zones["zone_id"].isin(zone_ids)], config)


# ------------------------------------------------------------------ what was trained
def test_one_model_per_zone_with_a_valid_method(trained) -> None:
    assert trained.model.zone_ids == ZONES
    for zone, zm in trained.model.zone_models.items():
        assert zm.method in (METHOD_BASELINE, METHOD_LINEAR, METHOD_RANDOM_FOREST)
    assert trained.metadata["skipped_zones"] == {}
    assert trained.metadata["reporting_period_used_for_training"] is False
    assert trained.metadata["data_classification"] == "SYNTHETIC_SIMULATED_DATA"


def test_metadata_is_complete_and_json_safe(trained) -> None:
    meta = trained.metadata
    for key in ("model_version", "trained_at_utc", "training_config", "feature_config", "feature_columns",
                "data_periods", "selection_rule", "zones", "libraries"):
        assert key in meta, key
    assert meta["model_version"].startswith("1.0.0+")
    assert set(meta["data_periods"]) == {"train", "validation", "test"}
    json.dumps(meta, allow_nan=False)  # raises on NaN / numpy types


def test_selection_rule_is_followed_and_uses_validation_only(trained) -> None:
    cfg = trained.metadata["training_config"]
    for zone, rep in trained.metadata["zones"].items():
        assert rep["selection_split"] == "validation"
        cand = rep["candidates"]
        base = cand[METHOD_BASELINE]["validation"]["mae_kwh"]
        best_ml = min((METHOD_LINEAR, METHOD_RANDOM_FOREST), key=lambda m: cand[m]["validation"]["mae_kwh"])
        gain = (base - cand[best_ml]["validation"]["mae_kwh"]) / base
        expected = best_ml if gain >= cfg["min_improvement_over_baseline"] else METHOD_BASELINE
        assert rep["selected_method"] == expected, zone


def test_ml_models_beat_the_baseline_on_the_untouched_test_split(trained) -> None:
    for zone, rep in trained.metadata["zones"].items():
        if rep["selected_method"] != METHOD_BASELINE:
            test = rep["candidates"]
            assert test[rep["selected_method"]]["test"]["mae_kwh"] < test[METHOD_BASELINE]["test"]["mae_kwh"], zone
            assert rep["test_mae_improvement_over_baseline_pct"] > 0


def _assert_metrics_close(a: dict, b: dict) -> None:
    """Same numbers up to float round-off (RandomForest runs on several threads)."""
    assert a.keys() == b.keys()
    for key in a:
        if a[key] is None or b[key] is None:
            assert a[key] == b[key]
        else:
            assert a[key] == pytest.approx(b[key], rel=1e-9, abs=1e-12)


def test_selection_ignores_test_split_labels(clean_readings, zones, fast_training_config) -> None:
    pair = ["ZONE-LAB-102", "ZONE-OFF-302"]

    def scramble_test_period(prepared, df):
        df = df.copy()
        test_rows = prepared.meta.index[prepared.meta["split"] == SPLIT_TEST]
        df.loc[test_rows, "energy_kwh"] = np.random.default_rng(0).permutation(df.loc[test_rows, "energy_kwh"].to_numpy())
        return df

    _, normal = _train_subset(clean_readings, zones, fast_training_config, pair)
    _, scrambled = _train_subset(clean_readings, zones, fast_training_config, pair, mutate=scramble_test_period)

    for zone in pair:
        a, b = normal.metadata["zones"][zone], scrambled.metadata["zones"][zone]
        assert a["selected_method"] == b["selected_method"]
        _assert_metrics_close(a["candidates"][METHOD_BASELINE]["validation"], b["candidates"][METHOD_BASELINE]["validation"])
        _assert_metrics_close(a["candidates"][METHOD_RANDOM_FOREST]["validation"], b["candidates"][METHOD_RANDOM_FOREST]["validation"])
        assert a["candidates"][METHOD_RANDOM_FOREST]["test"] != b["candidates"][METHOD_RANDOM_FOREST]["test"]


def test_reporting_period_actuals_cannot_influence_the_model(clean_readings, zones, fast_training_config) -> None:
    pair = ["ZONE-LAB-101", "ZONE-CLS-202"]

    def wreck_reporting_period(prepared, df):
        df = df.copy()
        rows = prepared.meta.index[prepared.meta["split"] == SPLIT_REPORTING]
        df.loc[rows, "energy_kwh"] = 1.0
        return df

    prep_a, normal = _train_subset(clean_readings, zones, fast_training_config, pair)
    prep_b, wrecked = _train_subset(clean_readings, zones, fast_training_config, pair, mutate=wreck_reporting_period)

    assert normal.metadata["model_version"] == wrecked.metadata["model_version"]
    X, _, meta = prep_a.scoring_data([SPLIT_REPORTING])
    pd.testing.assert_series_equal(
        normal.model.predict(X, meta)["expected_kwh"], wrecked.model.predict(X, meta)["expected_kwh"]
    )


def test_training_is_reproducible(clean_readings, zones, fast_training_config) -> None:
    pair = ["ZONE-LAB-102", "ZONE-OFF-302"]
    prep, first = _train_subset(clean_readings, zones, fast_training_config, pair)
    _, second = _train_subset(clean_readings, zones, fast_training_config, pair)
    assert first.metadata["model_version"] == second.metadata["model_version"]
    X, _, meta = prep.scoring_data(["reporting"])
    pd.testing.assert_frame_equal(first.model.predict(X, meta), second.model.predict(X, meta))


# ------------------------------------------------------------------ residual statistics
def test_residual_stats_come_from_out_of_sample_validation_and_test(trained) -> None:
    for zone, rep in trained.metadata["zones"].items():
        stats = rep["residual_stats"]
        assert stats["n"] == 1464 * 2  # validation + test rows
        assert stats["scale_kwh"] > 0
        assert len(stats["daily_residuals"]) == 61 + 61  # complete days: Sep-Oct + Nov-Dec
        assert set(stats["scale_by_regime"]) == {"scheduled", "unscheduled"}
        dates = [d["date"] for d in stats["daily_residuals"]]
        assert min(dates) == "2025-09-01" and max(dates) == "2025-12-31"


def test_residual_stats_unit() -> None:
    meta = pd.DataFrame({"interval_start_local": pd.date_range("2025-01-01", periods=48, freq="h")})
    y = pd.Series(np.full(48, 5.0))
    expected = pd.Series(np.full(48, 4.0))
    sched = pd.Series(np.tile([1.0, 0.0], 24))
    stats = compute_residual_stats(y, expected, sched, meta)
    assert stats["n"] == 48 and stats["bias_kwh"] == pytest.approx(1.0) and stats["scale_kwh"] == 0.0
    assert [d["residual_kwh"] for d in stats["daily_residuals"]] == [24.0, 24.0]
    assert compute_residual_stats(pd.Series([np.nan]), pd.Series([1.0]), pd.Series([1.0]),
                                  meta.iloc[:1])["n"] == 0


# ------------------------------------------------------------------ predicting
def test_predictions_are_finite_nonnegative_and_aligned(trained, prepared_all) -> None:
    X, y, meta = prepared_all.scoring_data(["reporting"])
    pred = trained.model.predict(X, meta)
    assert pred.index.equals(X.index)
    assert (pred["prediction_status"] == STATUS_OK).all()
    assert np.isfinite(pred["expected_kwh"]).all() and (pred["expected_kwh"] >= 0).all()
    assert set(pred["model_used"]) <= {METHOD_BASELINE, METHOD_LINEAR, METHOD_RANDOM_FOREST}


def test_unknown_zone_and_incomplete_features_give_nan_not_zero(trained, prepared_all) -> None:
    X, _, meta = prepared_all.scoring_data(["reporting"])
    X, meta = X.iloc[:6].copy(), meta.iloc[:6].copy()
    meta.iloc[0, meta.columns.get_loc("zone_id")] = "ZONE-DOES-NOT-EXIST"
    X.iloc[1, X.columns.get_loc("outdoor_temp_c")] = np.nan

    pred = trained.model.predict(X, meta)

    assert np.isnan(pred["expected_kwh"].iloc[0]) and pred["prediction_status"].iloc[0] == STATUS_UNKNOWN_ZONE
    first_zone_method = trained.model.zone_models[meta["zone_id"].iloc[1]].method
    if first_zone_method != METHOD_BASELINE:  # baseline never reads weather, so it can still answer
        assert np.isnan(pred["expected_kwh"].iloc[1])
        assert pred["prediction_status"].iloc[1] == STATUS_FEATURES_INCOMPLETE
    assert pred["expected_kwh"].iloc[2:].notna().all()


def test_predict_checks_lengths(trained, prepared_all) -> None:
    X, _, meta = prepared_all.scoring_data(["reporting"])
    with pytest.raises(ValueError, match="same length"):
        trained.model.predict(X.iloc[:5], meta.iloc[:7])


def test_predict_does_not_modify_inputs(trained, prepared_all) -> None:
    X, _, meta = prepared_all.scoring_data(["reporting"])
    X, meta = X.iloc[:200].copy(), meta.iloc[:200].copy()
    X0, m0 = X.copy(deep=True), meta.copy(deep=True)
    trained.model.predict(X, meta)
    pd.testing.assert_frame_equal(X, X0)
    pd.testing.assert_frame_equal(meta, m0)


def test_residual_scale_lookup(trained, prepared_all) -> None:
    X, _, meta = prepared_all.scoring_data(["reporting"])
    scale = trained.model.residual_scale(meta["zone_id"], X["in_scheduled_hours"])
    assert scale.notna().all() and (scale > 0).all()
    unknown = trained.model.residual_scale(pd.Series(["NOPE", "ZONE-LAB-101"]), pd.Series([1.0, np.nan]))
    assert np.isnan(unknown.iloc[0]) and unknown.iloc[1] > 0  # NaN regime -> overall zone scale


# ------------------------------------------------------------------ save / load
def test_save_and_load_round_trip(trained, prepared_all, tmp_path) -> None:
    trained.model.save(tmp_path)
    assert (tmp_path / MODEL_FILE).is_file() and (tmp_path / METADATA_FILE).is_file()
    loaded = ExpectedEnergyModel.load(tmp_path)

    X, _, meta = prepared_all.scoring_data(["reporting"])
    pd.testing.assert_frame_equal(trained.model.predict(X, meta), loaded.predict(X, meta))
    assert loaded.model_version == trained.model.model_version
    assert loaded.zone_ids == trained.model.zone_ids
    assert loaded.feature_config == trained.model.feature_config
    assert json.loads((tmp_path / METADATA_FILE).read_text())["model_version"] == loaded.model_version


def test_load_errors_are_clear(trained, tmp_path) -> None:
    with pytest.raises(FileNotFoundError, match="train_model.py"):
        ExpectedEnergyModel.load(tmp_path)

    trained.model.save(tmp_path)
    meta_path = tmp_path / METADATA_FILE
    meta = json.loads(meta_path.read_text())
    meta["model_version"] = "9.9.9+tampered"
    meta_path.write_text(json.dumps(meta))
    with pytest.raises(ValueError, match="different model versions"):
        ExpectedEnergyModel.load(tmp_path)


def test_zone_model_validation() -> None:
    with pytest.raises(ValueError, match="Unknown method"):
        ZoneModel("Z", "magic", [])
    with pytest.raises(ValueError, match="fitted baseline"):
        ZoneModel("Z", METHOD_BASELINE, [])
    with pytest.raises(ValueError, match="fitted estimator"):
        ZoneModel("Z", METHOD_RANDOM_FOREST, [])


def test_baseline_zone_models_work_end_to_end(trained, prepared_all, tmp_path) -> None:
    """A zone for which the baseline is selected must save, load and predict like any other."""
    X_tr, y_tr, m_tr = prepared_all.fit_data(["train"])
    mask = (m_tr["zone_id"] == "ZONE-LAB-101").to_numpy()
    baseline = HistoricalMedianBaseline().fit(X_tr[mask], y_tr[mask], m_tr[mask])
    zm = ZoneModel("ZONE-LAB-101", METHOD_BASELINE, list(prepared_all.feature_columns), baseline=baseline)
    model = ExpectedEnergyModel({"ZONE-LAB-101": zm}, trained.model.zones, trained.metadata)

    model.save(tmp_path)
    loaded = ExpectedEnergyModel.load(tmp_path)
    X, _, meta = prepared_all.scoring_data(["reporting"])
    only = (meta["zone_id"] == "ZONE-LAB-101").to_numpy()
    pred = loaded.predict(X[only], meta[only])
    assert (pred["model_used"] == METHOD_BASELINE).all() and (pred["prediction_status"] == STATUS_OK).all()
    assert pred["expected_kwh"].notna().all()


# ------------------------------------------------------------------ validity check
def test_control_zones_show_no_fake_savings_and_treated_zones_do(trained, prepared_all) -> None:
    """The key validity test: the baseline-adjusted 'saving' of untouched zones must be ~0%."""
    X, y, meta = prepared_all.scoring_data(["reporting"])
    expected = trained.model.predict(X, meta)["expected_kwh"]
    totals = pd.DataFrame({"zone": meta["zone_id"], "actual": y, "expected": expected}).groupby("zone").sum()
    saving_pct = 100 * (totals["expected"] - totals["actual"]) / totals["expected"]

    for zone in CONTROL_ZONES:
        assert abs(saving_pct[zone]) < 3.0, (zone, saving_pct[zone])
    for zone in TREATED_ZONES:
        assert saving_pct[zone] > 5.0, (zone, saving_pct[zone])


# ------------------------------------------------------------------ config & helpers
def test_training_config_validation() -> None:
    with pytest.raises(ValueError, match="grids"):
        TrainingConfig(rf_min_samples_leaf_grid=())
    with pytest.raises(ValueError, match="rf_n_estimators"):
        TrainingConfig(rf_n_estimators=0)
    with pytest.raises(ValueError, match="min_improvement"):
        TrainingConfig(min_improvement_over_baseline=1.5)


def test_too_little_data_skips_zone_and_all_skipped_raises(clean_readings, zones, fast_training_config) -> None:
    tiny = clean_readings[clean_readings["zone_id"] == "ZONE-LAB-101"].iloc[:300]
    prepared = preprocess_readings(tiny, zones[zones["zone_id"] == "ZONE-LAB-101"])
    with pytest.raises(ValueError, match="No zone could be trained"):
        train_expected_energy_models(prepared, zones, fast_training_config)


def test_baseline_is_kept_when_ml_does_not_earn_its_place(clean_readings, zones) -> None:
    impossible = TrainingConfig(
        rf_n_estimators=10, rf_min_samples_leaf_grid=(5,), rf_max_features_grid=(1.0,),
        min_improvement_over_baseline=0.999,
    )
    _, result = _train_subset(clean_readings, zones, impossible, ["ZONE-OFF-302"])
    assert result.metadata["zones"]["ZONE-OFF-302"]["selected_method"] == METHOD_BASELINE
    assert "baseline kept" in result.metadata["zones"]["ZONE-OFF-302"]["selection_reason"]


def test_summary_table_and_clean_for_json(trained) -> None:
    table = summarize_training(trained.metadata)
    assert list(table.index) == ZONES
    assert {"val_MAE_baseline", "selected", "test_MAE_selected"} <= set(table.columns)

    cleaned = clean_for_json({"a": np.float64("nan"), "b": np.int64(3), "c": [np.float32(1.5)], "d": pd.Timestamp("2025-01-01")})
    assert cleaned == {"a": None, "b": 3, "c": [1.5], "d": "2025-01-01T00:00:00"}
