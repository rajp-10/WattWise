"""Tests for app.models.evaluation (Phase 6)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.models.evaluation import METRIC_COLUMNS, compare_models, evaluate_predictions, regression_metrics


def test_hand_computed_metrics() -> None:
    m = regression_metrics([1, 2, 3], [1, 2, 4])  # errors: 0, 0, +1
    assert m["n_total"] == m["n_scored"] == 3 and m["coverage"] == 1.0
    assert m["mae_kwh"] == pytest.approx(1 / 3)
    assert m["rmse_kwh"] == pytest.approx(np.sqrt(1 / 3))
    assert m["bias_kwh"] == pytest.approx(1 / 3)  # over-predicts
    assert m["wape_pct"] == pytest.approx(100 * 1 / 6)
    assert m["r2"] == pytest.approx(1 - 1 / 2)


def test_bias_sign_means_over_or_under_prediction() -> None:
    assert regression_metrics([10, 10], [12, 12])["bias_kwh"] == 2  # predicted > actual
    assert regression_metrics([10, 10], [7, 7])["bias_kwh"] == -3  # predicted < actual


def test_perfect_predictions() -> None:
    m = regression_metrics([1.0, 2.0, 5.0], [1.0, 2.0, 5.0])
    assert m["mae_kwh"] == m["rmse_kwh"] == m["bias_kwh"] == m["wape_pct"] == 0
    assert m["r2"] == 1.0


def test_rmse_punishes_large_errors_more_than_mae() -> None:
    small_spread = regression_metrics([0, 0, 0, 0], [1, 1, 1, 1])
    one_big_miss = regression_metrics([0, 0, 0, 0], [0, 0, 0, 4])
    assert small_spread["mae_kwh"] == one_big_miss["mae_kwh"] == 1
    assert one_big_miss["rmse_kwh"] > small_spread["rmse_kwh"]


def test_missing_pairs_are_skipped_and_counted_not_treated_as_zero() -> None:
    m = regression_metrics([1, 2, np.nan, 4], [1, np.nan, 3, 4])
    assert m["n_total"] == 4 and m["n_scored"] == 2 and m["coverage"] == 0.5
    assert m["mae_kwh"] == 0  # only the two perfect pairs were scored


def test_degenerate_inputs_give_nan_not_errors() -> None:
    empty = regression_metrics([], [])
    assert empty["n_total"] == 0 and np.isnan(empty["mae_kwh"]) and np.isnan(empty["coverage"])

    all_missing = regression_metrics([1, 2], [np.nan, np.nan])
    assert all_missing["n_scored"] == 0 and np.isnan(all_missing["rmse_kwh"])

    constant_actual = regression_metrics([5, 5, 5], [4, 5, 6])
    assert np.isnan(constant_actual["r2"])  # variance of actual is zero

    all_zero_actual = regression_metrics([0, 0], [1, 1])
    assert np.isnan(all_zero_actual["wape_pct"])


def test_length_mismatch_raises() -> None:
    with pytest.raises(ValueError, match="same length"):
        regression_metrics([1, 2, 3], [1, 2])


def test_evaluate_predictions_by_group_has_all_row() -> None:
    idx = [10, 11, 12, 13]
    y = pd.Series([1.0, 1.0, 10.0, 10.0], index=idx)
    pred = pd.Series([2.0, 2.0, 10.0, 10.0], index=idx)
    zone = pd.Series(["A", "A", "B", "B"], index=idx)

    table = evaluate_predictions(y, pred, zone)

    assert list(table.index) == ["A", "B", "ALL"]
    assert list(table.columns) == list(METRIC_COLUMNS)
    assert table.loc["A", "mae_kwh"] == 1 and table.loc["B", "mae_kwh"] == 0
    assert table.loc["ALL", "mae_kwh"] == 0.5 and table.loc["ALL", "n_total"] == 4


def test_predictions_are_aligned_by_index_not_position() -> None:
    y = pd.Series([1.0, 2.0, 3.0], index=[0, 1, 2])
    pred_shuffled = pd.Series([3.0, 1.0, 2.0], index=[2, 0, 1])  # same values per label
    assert evaluate_predictions(y, pred_shuffled).loc["ALL", "mae_kwh"] == 0


def test_compare_models_gives_side_by_side_table() -> None:
    y = pd.Series([1.0, 2.0, 3.0, 4.0])
    zone = pd.Series(["A", "A", "B", "B"])
    good = pd.Series([1.0, 2.0, 3.0, 4.0])
    bad = pd.Series([2.0, 3.0, 4.0, 5.0])

    table = compare_models(y, {"baseline": bad, "random_forest": good}, zone)

    assert set(table.index.get_level_values("model")) == {"baseline", "random_forest"}
    assert table.loc[("random_forest", "ALL"), "mae_kwh"] == 0
    assert table.loc[("baseline", "ALL"), "mae_kwh"] == 1
