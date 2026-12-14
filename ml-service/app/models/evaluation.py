"""Model-agnostic evaluation helpers (shared by the baseline and the ML models).

Every model is scored with the same metrics on the same rows so the comparison is fair.

* MAE   - average absolute error, in kWh ("typically off by this much").
* RMSE  - like MAE but punishes big misses more, in kWh.
* bias  - average (predicted - actual). Positive = over-predicts, negative = under-predicts.
* WAPE  - total absolute error as a % of total actual energy (safe when some hours are near
          zero, unlike MAPE).
* R2    - reported for completeness only. It is NOT "accuracy": an R2 of 0.95 does not mean
          "95% accurate". Judge models by MAE/RMSE/WAPE in kWh.

Rows where the prediction or the actual value is missing are skipped and COUNTED
(``n_total`` vs ``n_scored``/``coverage``), never silently treated as zero.
"""

from __future__ import annotations

from typing import Mapping

import numpy as np
import pandas as pd

METRIC_COLUMNS = ("n_total", "n_scored", "coverage", "mae_kwh", "rmse_kwh", "bias_kwh", "wape_pct", "r2")


def regression_metrics(y_true, y_pred) -> dict[str, float]:
    """Metrics for one set of predictions (NaN pairs skipped and counted)."""
    actual = pd.to_numeric(pd.Series(np.asarray(y_true).ravel()), errors="coerce").to_numpy(dtype="float64")
    predicted = pd.to_numeric(pd.Series(np.asarray(y_pred).ravel()), errors="coerce").to_numpy(dtype="float64")
    if actual.shape != predicted.shape:
        raise ValueError(f"y_true and y_pred must have the same length ({actual.size} vs {predicted.size}).")

    n_total = int(actual.size)
    ok = ~(np.isnan(actual) | np.isnan(predicted))
    n_scored = int(ok.sum())
    out = {
        "n_total": n_total,
        "n_scored": n_scored,
        "coverage": (n_scored / n_total) if n_total else np.nan,
        "mae_kwh": np.nan, "rmse_kwh": np.nan, "bias_kwh": np.nan, "wape_pct": np.nan, "r2": np.nan,
    }
    if n_scored == 0:
        return out

    a, p = actual[ok], predicted[ok]
    err = p - a
    out["mae_kwh"] = float(np.mean(np.abs(err)))
    out["rmse_kwh"] = float(np.sqrt(np.mean(err**2)))
    out["bias_kwh"] = float(np.mean(err))
    total_actual = float(np.sum(np.abs(a)))
    out["wape_pct"] = float(100.0 * np.sum(np.abs(err)) / total_actual) if total_actual > 0 else np.nan
    ss_tot = float(np.sum((a - a.mean()) ** 2))
    out["r2"] = float(1.0 - np.sum(err**2) / ss_tot) if ss_tot > 0 else np.nan
    return out


def evaluate_predictions(y_true: pd.Series, y_pred: pd.Series, groups: pd.Series | None = None) -> pd.DataFrame:
    """One row per group (e.g. zone) plus an ``ALL`` row. Predictions align to y_true by index."""
    y_pred = pd.Series(y_pred).reindex(y_true.index)
    rows = []
    if groups is not None:
        groups = pd.Series(groups).reindex(y_true.index)
        for name in sorted(groups.dropna().unique(), key=str):
            mask = (groups == name).to_numpy()
            rows.append({"group": str(name), **regression_metrics(y_true[mask], y_pred[mask])})
    rows.append({"group": "ALL", **regression_metrics(y_true, y_pred)})
    return pd.DataFrame(rows).set_index("group")[list(METRIC_COLUMNS)]


def compare_models(
    y_true: pd.Series,
    predictions: Mapping[str, pd.Series],
    groups: pd.Series | None = None,
) -> pd.DataFrame:
    """Side-by-side metrics for several models on the SAME rows (index = model, group)."""
    frames = []
    for model_name, preds in predictions.items():
        table = evaluate_predictions(y_true, preds, groups)
        table.insert(0, "model", model_name)
        frames.append(table.reset_index())
    return pd.concat(frames, ignore_index=True).set_index(["model", "group"])
