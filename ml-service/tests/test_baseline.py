"""Tests for app.models.baseline (Phase 6)."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from app.models.baseline import (
    LEVEL_NONE,
    LEVEL_ZONE,
    LEVEL_ZONE_HOUR,
    LEVEL_ZONE_HOUR_DAYTYPE,
    BaselineConfig,
    HistoricalMedianBaseline,
)
from app.services.preprocessing import preprocess_readings


# ----------------------------------------------------------------------------------------
# tiny hand-made datasets (one reading per day so timestamps strictly increase)
# ----------------------------------------------------------------------------------------
def _block(zone: str, hour: float, working: float, values: list[float], start: str = "2025-01-01"):
    n = len(values)
    X = pd.DataFrame({"local_hour": [hour] * n, "is_working_day": [working] * n})
    meta = pd.DataFrame(
        {"zone_id": [zone] * n, "interval_start_local": pd.date_range(start, periods=n, freq="D")}
    )
    return X, pd.Series(values, dtype="float64"), meta


def _stack(*blocks):
    X = pd.concat([b[0] for b in blocks], ignore_index=True)
    y = pd.concat([b[1] for b in blocks], ignore_index=True)
    meta = pd.concat([b[2] for b in blocks], ignore_index=True)
    return X, y, meta


def _query(zone: str, hour: float, working: float, when: str = "2030-01-01"):
    X = pd.DataFrame({"local_hour": [hour], "is_working_day": [working]})
    meta = pd.DataFrame({"zone_id": [zone], "interval_start_local": pd.to_datetime([when])})
    return X, meta


# ----------------------------------------------------------------------------------------
# the worked example from the project document
# ----------------------------------------------------------------------------------------
def test_document_example_median_is_11_and_residual_is_7() -> None:
    history = _block("LAB", 9, 1, [10, 11, 10, 12, 11, 10, 11])  # 7 weekday 9 AM readings
    model = HistoricalMedianBaseline(BaselineConfig(min_samples=7)).fit(*history)

    pred = model.predict(*_query("LAB", 9, 1)).iloc[0]

    assert pred["expected_kwh"] == 11.0
    assert pred["n_samples"] == 7
    assert pred["fallback_level"] == LEVEL_ZONE_HOUR_DAYTYPE
    assert pred["scale_kwh"] == pytest.approx(1.4826)  # MAD = 1 -> 1.4826
    assert 18.0 - pred["expected_kwh"] == 7.0  # today's 18 kWh is +7 kWh above expected


# ----------------------------------------------------------------------------------------
# groups never mix
# ----------------------------------------------------------------------------------------
def test_zones_hours_and_day_types_are_kept_apart() -> None:
    X, y, meta = _stack(
        _block("A", 9, 1, [10] * 12),
        _block("A", 9, 0, [2] * 12),  # same zone/hour, weekend
        _block("A", 14, 1, [20] * 12),  # same zone/day type, other hour
        _block("B", 9, 1, [50] * 12),  # other zone
    )
    model = HistoricalMedianBaseline().fit(X, y, meta)

    expected = lambda *q: model.predict(*_query(*q)).iloc[0]["expected_kwh"]
    assert expected("A", 9, 1) == 10
    assert expected("A", 9, 0) == 2
    assert expected("A", 14, 1) == 20
    assert expected("B", 9, 1) == 50


# ----------------------------------------------------------------------------------------
# not enough history -> coarser group, never a made-up number
# ----------------------------------------------------------------------------------------
def test_fallback_levels_and_unseen_zone() -> None:
    X, y, meta = _stack(
        _block("A", 9, 1, [10] * 12),  # plenty of weekday 9 AM history
        _block("A", 9, 0, [2] * 3),  # only 3 weekend 9 AM readings (< min_samples)
    )
    model = HistoricalMedianBaseline(BaselineConfig(min_samples=10)).fit(X, y, meta)

    exact = model.predict(*_query("A", 9, 1)).iloc[0]
    assert exact["fallback_level"] == LEVEL_ZONE_HOUR_DAYTYPE and exact["expected_kwh"] == 10

    # weekend 9 AM has too little history -> use zone+hour (15 readings: twelve 10s, three 2s)
    hour_level = model.predict(*_query("A", 9, 0)).iloc[0]
    assert hour_level["fallback_level"] == LEVEL_ZONE_HOUR
    assert hour_level["expected_kwh"] == 10 and hour_level["n_samples"] == 15

    # an hour never seen for this zone -> zone-level median
    zone_level = model.predict(*_query("A", 3, 1)).iloc[0]
    assert zone_level["fallback_level"] == LEVEL_ZONE and zone_level["n_samples"] == 15

    # a zone never seen -> NaN (never 0), clearly labelled
    unseen = model.predict(*_query("NEW-ZONE", 9, 1)).iloc[0]
    assert np.isnan(unseen["expected_kwh"]) and unseen["fallback_level"] == LEVEL_NONE
    assert unseen["n_samples"] == 0


def test_missing_features_fall_back_instead_of_crashing() -> None:
    history = _block("A", 9, 1, [10] * 12)
    model = HistoricalMedianBaseline().fit(*history)

    no_hour = model.predict(*_query("A", np.nan, 1)).iloc[0]
    assert no_hour["fallback_level"] == LEVEL_ZONE and no_hour["expected_kwh"] == 10

    no_zone = model.predict(*_query(None, 9, 1)).iloc[0]
    assert np.isnan(no_zone["expected_kwh"]) and no_zone["fallback_level"] == LEVEL_NONE


# ----------------------------------------------------------------------------------------
# history only, no future data
# ----------------------------------------------------------------------------------------
def test_as_of_uses_only_rows_strictly_before_cutoff() -> None:
    X, y, meta = _block("A", 9, 1, list(range(1, 21)))  # day 1..20, values 1..20
    cutoff = "2025-01-11"  # strictly before => first 10 days (values 1..10)

    limited = HistoricalMedianBaseline(BaselineConfig(min_samples=5)).fit(X, y, meta, as_of=cutoff)
    first_ten = HistoricalMedianBaseline(BaselineConfig(min_samples=5)).fit(X.iloc[:10], y.iloc[:10], meta.iloc[:10])

    q = _query("A", 9, 1)
    assert limited.predict(*q).iloc[0]["expected_kwh"] == 5.5  # median of 1..10
    assert limited.predict(*q).equals(first_ten.predict(*q))
    assert limited.fit_summary_["rows_skipped_after_as_of"] == 10
    assert limited.history_end_local_ == pd.Timestamp("2025-01-10")


def test_values_after_the_cutoff_cannot_change_predictions() -> None:
    X, y, meta = _block("A", 9, 1, list(range(1, 21)))
    y_future_changed = y.copy()
    y_future_changed.iloc[10:] = 9999.0  # rewrite everything after the cutoff

    cfg = BaselineConfig(min_samples=5)
    a = HistoricalMedianBaseline(cfg).fit(X, y, meta, as_of="2025-01-11")
    b = HistoricalMedianBaseline(cfg).fit(X, y_future_changed, meta, as_of="2025-01-11")

    q = _query("A", 9, 1)
    assert a.predict(*q).equals(b.predict(*q))


def test_require_out_of_sample_blocks_predicting_the_past() -> None:
    X, y, meta = _block("A", 9, 1, [10] * 12)  # history: 2025-01-01 .. 2025-01-12
    model = HistoricalMedianBaseline().fit(X, y, meta)

    past = _query("A", 9, 1, when="2025-01-05")
    boundary = _query("A", 9, 1, when="2025-01-12")  # equals end of history -> still in-sample
    future = _query("A", 9, 1, when="2025-01-13")

    assert bool(model.predict(*past).iloc[0]["out_of_sample"]) is False
    with pytest.raises(ValueError, match="future data"):
        model.predict(*past, require_out_of_sample=True)
    with pytest.raises(ValueError, match="future data"):
        model.predict(*boundary, require_out_of_sample=True)

    ok = model.predict(*future, require_out_of_sample=True)
    assert bool(ok.iloc[0]["out_of_sample"]) is True


def test_row_order_does_not_matter() -> None:
    X, y, meta = _stack(_block("A", 9, 1, [3, 9, 4, 7, 5, 8, 6, 2, 10, 1, 11, 12]), _block("B", 9, 1, [5] * 12))
    shuffled = np.random.default_rng(0).permutation(len(y))

    a = HistoricalMedianBaseline().fit(X, y, meta)
    b = HistoricalMedianBaseline().fit(X.iloc[shuffled], y.iloc[shuffled], meta.iloc[shuffled])

    for q in (_query("A", 9, 1), _query("B", 9, 1)):
        assert a.predict(*q).equals(b.predict(*q))


def test_only_zone_hour_and_day_type_matter() -> None:
    X, y, meta = _block("A", 9, 1, [10] * 12)
    noisy = X.copy()
    noisy["occupancy_ratio"] = np.random.default_rng(1).random(len(noisy))
    noisy["outdoor_temp_c"] = np.random.default_rng(2).random(len(noisy)) * 40

    plain = HistoricalMedianBaseline().fit(X, y, meta)
    with_extras = HistoricalMedianBaseline().fit(noisy, y, meta)

    q = _query("A", 9, 1)
    assert plain.predict(*q).equals(with_extras.predict(*q))


# ----------------------------------------------------------------------------------------
# missing is not zero
# ----------------------------------------------------------------------------------------
def test_missing_targets_are_skipped_and_counted_not_treated_as_zero() -> None:
    X, y, meta = _block("A", 9, 1, [10, 10, 10, np.nan, np.nan, 10, 10, 10, 10, 10, 10, 10])
    model = HistoricalMedianBaseline(BaselineConfig(min_samples=10)).fit(X, y, meta)

    pred = model.predict(*_query("A", 9, 1)).iloc[0]
    assert pred["expected_kwh"] == 10  # zeros would have pulled it down
    assert pred["n_samples"] == 10
    assert model.fit_summary_["rows_skipped_missing_target"] == 2


# ----------------------------------------------------------------------------------------
# guard rails and persistence
# ----------------------------------------------------------------------------------------
def test_errors_for_bad_usage() -> None:
    X, y, meta = _block("A", 9, 1, [10] * 12)
    with pytest.raises(RuntimeError, match="not fitted"):
        HistoricalMedianBaseline().predict(*_query("A", 9, 1))
    with pytest.raises(ValueError, match="min_samples"):
        BaselineConfig(min_samples=0)
    with pytest.raises(ValueError, match="local_hour"):
        HistoricalMedianBaseline().fit(X.drop(columns=["local_hour"]), y, meta)
    with pytest.raises(ValueError, match="zone_id"):
        HistoricalMedianBaseline().fit(X, y, meta.drop(columns=["zone_id"]))
    with pytest.raises(ValueError, match="same length"):
        HistoricalMedianBaseline().fit(X, y.iloc[:5], meta)
    with pytest.raises(ValueError, match="No usable history"):
        HistoricalMedianBaseline().fit(X, y, meta, as_of="2000-01-01")


def test_to_dict_is_json_and_round_trips() -> None:
    X, y, meta = _stack(_block("A", 9, 1, [10, 11, 10, 12, 11, 10, 11, 9, 10, 11, 12, 10]), _block("B", 5, 0, [4] * 12))
    model = HistoricalMedianBaseline(BaselineConfig(min_samples=5, baseline_version="9.9.9")).fit(X, y, meta)

    payload = json.loads(json.dumps(model.to_dict()))  # must be plain JSON
    restored = HistoricalMedianBaseline.from_dict(payload)

    assert payload["baseline_version"] == "9.9.9" and payload["model_type"] == "historical_median"
    assert restored.config == model.config
    assert restored.history_end_local_ == model.history_end_local_
    for q in (_query("A", 9, 1), _query("B", 5, 0), _query("A", 1, 1), _query("C", 1, 1)):
        pd.testing.assert_frame_equal(model.predict(*q), restored.predict(*q))

    with pytest.raises(ValueError, match="historical_median"):
        HistoricalMedianBaseline.from_dict({"model_type": "something_else"})


# ----------------------------------------------------------------------------------------
# on the real (synthetic) dataset
# ----------------------------------------------------------------------------------------
@pytest.fixture()
def prepared(clean_readings, zones):
    return preprocess_readings(clean_readings, zones)


def test_fit_on_train_predicts_validation_and_test_out_of_sample(prepared) -> None:
    X_tr, y_tr, m_tr = prepared.fit_data(["train"])
    model = HistoricalMedianBaseline().fit(X_tr, y_tr, m_tr)

    assert model.fit_summary_["rows_used"] == 34_992
    assert model.fit_summary_["groups_with_enough_history"] == {
        LEVEL_ZONE_HOUR_DAYTYPE: 6 * 24 * 2, LEVEL_ZONE_HOUR: 6 * 24, LEVEL_ZONE: 6,
    }
    for split in ("validation", "test"):
        X, y, meta = prepared.fit_data([split])
        pred = model.predict(X, meta, require_out_of_sample=True)
        assert pred["expected_kwh"].notna().all()
        assert (pred["fallback_level"] == LEVEL_ZONE_HOUR_DAYTYPE).all()
        assert pred["out_of_sample"].all()


def test_in_sample_rows_are_refused_when_out_of_sample_required(prepared) -> None:
    X_tr, y_tr, m_tr = prepared.fit_data(["train"])
    model = HistoricalMedianBaseline().fit(X_tr, y_tr, m_tr)
    with pytest.raises(ValueError, match="future data"):
        model.predict(X_tr, m_tr, require_out_of_sample=True)


def test_baseline_captures_daily_pattern_better_than_a_flat_zone_median(prepared) -> None:
    X_tr, y_tr, m_tr = prepared.fit_data(["train"])
    model = HistoricalMedianBaseline().fit(X_tr, y_tr, m_tr)
    flat = y_tr.groupby(m_tr["zone_id"]).median()

    X, y, meta = prepared.fit_data(["validation"])
    baseline_pred = model.predict(X, meta)["expected_kwh"]
    flat_pred = meta["zone_id"].map(flat)

    for zone in sorted(meta["zone_id"].unique()):
        rows = (meta["zone_id"] == zone).to_numpy()
        mae_baseline = (y[rows] - baseline_pred[rows]).abs().mean()
        mae_flat = (y[rows] - flat_pred[rows]).abs().mean()
        assert mae_baseline < mae_flat, zone


def test_fitting_on_reporting_period_is_impossible_through_preprocessing(prepared) -> None:
    with pytest.raises(ValueError, match="reserved for savings verification"):
        prepared.fit_data(["train", "reporting"])
