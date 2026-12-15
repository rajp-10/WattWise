"""Train the per-zone expected-energy models (Phase 7).

For EVERY zone, independently:

1. Fit three candidates on the TRAIN split only: the Phase 6 statistical baseline,
   a Linear Regression and a Random Forest (its few settings are tuned on VALIDATION).
2. Choose ONE method using VALIDATION error only. A machine-learning model must beat the
   baseline's validation MAE by ``min_improvement_over_baseline`` (default 5%) to be chosen:
   ML has to earn its place.
3. Only now look at TEST: report the honest out-of-sample error of every candidate.
   (Test results are never used to choose anything.)
4. Measure the chosen model's out-of-sample residuals on validation+test. They become the
   "normal error size" used later for anomaly thresholds (Phase 8) and savings
   uncertainty (Phase 11). In-sample residuals would be far too small, so they are not used.
5. Refit the chosen method on all 2025 rows (train+validation+test) for the final model.

The reporting period (2026) is never touched: ``PreprocessedData.fit_data`` refuses it.
"""

from __future__ import annotations

import hashlib
import json
import platform
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any

import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from app.models.baseline import HistoricalMedianBaseline
from app.models.evaluation import regression_metrics
from app.models.predictor import (
    BUNDLE_FORMAT_VERSION,
    METHOD_BASELINE,
    METHOD_LINEAR,
    METHOD_RANDOM_FOREST,
    ExpectedEnergyModel,
    ZoneModel,
    clean_for_json,
)
from app.services.preprocessing import (
    FIT_SPLITS,
    SPLIT_TEST,
    SPLIT_TRAIN,
    SPLIT_VALIDATION,
    PreprocessedData,
)

_MAD_TO_SIGMA = 1.4826
_INTERVALS_PER_DAY = 24
_MIN_REGIME_SAMPLES = 30
HOUR_DAYTYPE = "hour_daytype"


@dataclass(frozen=True)
class TrainingConfig:
    """Everything that influences training. Saved in the model metadata."""

    model_version_base: str = "1.0.0"
    random_state: int = 42
    rf_n_estimators: int = 200
    rf_min_samples_leaf_grid: tuple[int, ...] = (3, 5, 10)
    rf_max_features_grid: tuple[float, ...] = (0.6, 1.0)
    # An ML model replaces the baseline only if its validation MAE is at least this much lower.
    min_improvement_over_baseline: float = 0.05
    min_train_rows: int = 24 * 14
    min_validation_rows: int = 24 * 7
    n_jobs: int = -1

    def __post_init__(self) -> None:
        if not self.rf_min_samples_leaf_grid or not self.rf_max_features_grid:
            raise ValueError("Random Forest grids must not be empty.")
        if self.rf_n_estimators < 1:
            raise ValueError("rf_n_estimators must be >= 1.")
        if not 0.0 <= self.min_improvement_over_baseline < 1.0:
            raise ValueError("min_improvement_over_baseline must be in [0, 1).")

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class TrainingResult:
    model: ExpectedEnergyModel
    metadata: dict[str, Any]


# --------------------------------------------------------------------------- estimators
def _linear_columns(feature_columns: list[str]) -> list[str]:
    return list(feature_columns)


def _forest_columns(feature_columns: list[str]) -> list[str]:
    return [c for c in feature_columns if c != HOUR_DAYTYPE]


def make_linear(columns: list[str]) -> Pipeline:
    """Linear Regression with a separate daily profile for working / non-working days."""
    rest = [c for c in columns if c != HOUR_DAYTYPE]
    encode = ColumnTransformer(
        [
            (HOUR_DAYTYPE, OneHotEncoder(handle_unknown="ignore", sparse_output=False), [HOUR_DAYTYPE]),
            ("rest", "passthrough", rest),
        ]
    )
    return Pipeline([("prepare", encode), ("model", LinearRegression())])


def make_forest(config: TrainingConfig, min_samples_leaf: int, max_features: float) -> RandomForestRegressor:
    return RandomForestRegressor(
        n_estimators=config.rf_n_estimators,
        min_samples_leaf=min_samples_leaf,
        max_features=max_features,
        random_state=config.random_state,
        n_jobs=config.n_jobs,
    )


def _predict_clipped(estimator: Any, X: pd.DataFrame) -> pd.Series:
    return pd.Series(np.maximum(estimator.predict(X), 0.0), index=X.index)


# --------------------------------------------------------------------------- residuals
def compute_residual_stats(
    y: pd.Series, expected: pd.Series, in_scheduled: pd.Series, meta: pd.DataFrame
) -> dict[str, Any]:
    """How wrong is the model on data it has never seen? (robust, in kWh)

    residual = actual - expected. ``scale_kwh`` is 1.4826 x MAD (a robust standard deviation).
    ``daily_residuals`` are the summed residuals of complete days, used to estimate the
    uncertainty of period totals (Phase 11).
    """
    residual = (y.to_numpy(dtype="float64") - expected.to_numpy(dtype="float64"))
    ok = ~np.isnan(residual)
    residual_ok = residual[ok]
    if residual_ok.size == 0:
        return {"n": 0, "scale_kwh": None, "scale_by_regime": {}, "daily_residuals": []}

    def robust_scale(values: np.ndarray) -> float | None:
        if values.size < _MIN_REGIME_SAMPLES:
            return None
        return float(_MAD_TO_SIGMA * np.median(np.abs(values - np.median(values))))

    sched = in_scheduled.to_numpy(dtype="float64")[ok]
    dates = pd.to_datetime(meta["interval_start_local"]).dt.normalize().to_numpy()[ok]
    daily = (
        pd.DataFrame({"date": dates, "residual": residual_ok})
        .groupby("date")["residual"]
        .agg(["sum", "count"])
        .reset_index()
    )
    daily = daily[daily["count"] == _INTERVALS_PER_DAY]
    return {
        "n": int(residual_ok.size),
        "bias_kwh": float(np.mean(residual_ok)),  # actual - expected (negative = model over-predicts)
        "mae_kwh": float(np.mean(np.abs(residual_ok))),
        "scale_kwh": robust_scale(residual_ok),
        "scale_by_regime": {
            "scheduled": robust_scale(residual_ok[sched == 1.0]),
            "unscheduled": robust_scale(residual_ok[sched == 0.0]),
        },
        "p99_abs_kwh": float(np.percentile(np.abs(residual_ok), 99)),
        "daily_residuals": [
            {"date": pd.Timestamp(row.date).strftime("%Y-%m-%d"), "residual_kwh": float(row["sum"])}
            for _, row in daily.iterrows()
        ],
    }


# --------------------------------------------------------------------------- training
def _split_for_zone(prepared: PreprocessedData, splits: list[str], zone: str):
    X, y, meta = prepared.fit_data(splits)
    mask = (meta["zone_id"] == zone).to_numpy()
    return X[mask], y[mask], meta[mask]


def train_expected_energy_models(
    prepared: PreprocessedData,
    zones_df: pd.DataFrame,
    config: TrainingConfig = TrainingConfig(),
    *,
    data_classification: str | None = None,
) -> TrainingResult:
    """Train, select and refit one model per zone. Returns the bundle and its metadata."""
    feature_columns = list(prepared.feature_columns)
    linear_cols = _linear_columns(feature_columns)
    forest_cols = _forest_columns(feature_columns)
    zone_ids = sorted(str(z) for z in prepared.meta["zone_id"].dropna().unique())

    zone_models: dict[str, ZoneModel] = {}
    zone_reports: dict[str, Any] = {}
    skipped: dict[str, str] = {}
    fingerprint_zones: dict[str, Any] = {}

    for zone in zone_ids:
        X_tr, y_tr, m_tr = _split_for_zone(prepared, [SPLIT_TRAIN], zone)
        X_va, y_va, m_va = _split_for_zone(prepared, [SPLIT_VALIDATION], zone)
        X_te, y_te, m_te = _split_for_zone(prepared, [SPLIT_TEST], zone)
        if len(X_tr) < config.min_train_rows or len(X_va) < config.min_validation_rows:
            skipped[zone] = (
                f"not enough usable rows (train={len(X_tr)}, validation={len(X_va)}; "
                f"need >= {config.min_train_rows} and >= {config.min_validation_rows})"
            )
            continue

        # ---- 1. fit candidates on TRAIN, score on VALIDATION --------------------------
        baseline = HistoricalMedianBaseline().fit(X_tr, y_tr, m_tr)
        base_va = baseline.predict(X_va, m_va, require_out_of_sample=True)["expected_kwh"]
        val_metrics = {METHOD_BASELINE: regression_metrics(y_va, base_va)}

        linear = make_linear(linear_cols).fit(X_tr[linear_cols], y_tr)
        val_metrics[METHOD_LINEAR] = regression_metrics(y_va, _predict_clipped(linear, X_va[linear_cols]))

        grid_results: list[dict[str, Any]] = []
        best_forest, best_params, best_mae = None, None, np.inf
        for leaf in config.rf_min_samples_leaf_grid:
            for max_features in config.rf_max_features_grid:
                forest = make_forest(config, leaf, max_features).fit(X_tr[forest_cols], y_tr)
                metrics = regression_metrics(y_va, _predict_clipped(forest, X_va[forest_cols]))
                grid_results.append(
                    {"min_samples_leaf": leaf, "max_features": max_features, "validation_mae_kwh": metrics["mae_kwh"]}
                )
                if metrics["mae_kwh"] < best_mae:
                    best_forest, best_params, best_mae = forest, {"min_samples_leaf": leaf, "max_features": max_features}, metrics["mae_kwh"]
                    val_metrics[METHOD_RANDOM_FOREST] = metrics

        # ---- 2. choose using VALIDATION only ------------------------------------------
        ml_methods = [METHOD_LINEAR, METHOD_RANDOM_FOREST]
        best_ml = min(ml_methods, key=lambda m: val_metrics[m]["mae_kwh"])
        base_mae = val_metrics[METHOD_BASELINE]["mae_kwh"]
        ml_mae = val_metrics[best_ml]["mae_kwh"]
        improvement = (base_mae - ml_mae) / base_mae if base_mae > 0 else 0.0
        if improvement >= config.min_improvement_over_baseline:
            selected = best_ml
            reason = (
                f"{best_ml} validation MAE {ml_mae:.3f} kWh is {100 * improvement:.1f}% lower than the "
                f"baseline's {base_mae:.3f} kWh (required: >= {100 * config.min_improvement_over_baseline:.0f}%)."
            )
        else:
            selected = METHOD_BASELINE
            reason = (
                f"No ML model beat the baseline by the required {100 * config.min_improvement_over_baseline:.0f}% "
                f"(best ML {best_ml}: {ml_mae:.3f} kWh vs baseline {base_mae:.3f} kWh); baseline kept."
            )

        # ---- 3. only now: honest TEST scores of every train-only candidate -------------
        test_pred = {
            METHOD_BASELINE: baseline.predict(X_te, m_te, require_out_of_sample=True)["expected_kwh"],
            METHOD_LINEAR: _predict_clipped(linear, X_te[linear_cols]),
            METHOD_RANDOM_FOREST: _predict_clipped(best_forest, X_te[forest_cols]),
        }
        test_metrics = {m: regression_metrics(y_te, p) for m, p in test_pred.items()}

        # ---- 4. out-of-sample residuals of the CHOSEN model (validation + test) --------
        val_pred_all = {
            METHOD_BASELINE: base_va,
            METHOD_LINEAR: _predict_clipped(linear, X_va[linear_cols]),
            METHOD_RANDOM_FOREST: _predict_clipped(best_forest, X_va[forest_cols]),
        }
        oos_y = pd.concat([y_va, y_te])
        oos_expected = pd.concat([val_pred_all[selected], test_pred[selected]])
        oos_sched = pd.concat([X_va["in_scheduled_hours"], X_te["in_scheduled_hours"]])
        oos_meta = pd.concat([m_va, m_te])
        residual_stats = compute_residual_stats(oos_y, oos_expected, oos_sched, oos_meta)

        # ---- 5. refit the chosen method on ALL 2025 rows ---------------------------------
        X_all, y_all, m_all = _split_for_zone(prepared, list(FIT_SPLITS), zone)
        if selected == METHOD_BASELINE:
            zone_model = ZoneModel(zone, METHOD_BASELINE, feature_columns, baseline=HistoricalMedianBaseline().fit(X_all, y_all, m_all))
        elif selected == METHOD_LINEAR:
            zone_model = ZoneModel(zone, METHOD_LINEAR, linear_cols, estimator=make_linear(linear_cols).fit(X_all[linear_cols], y_all))
        else:
            final = make_forest(config, best_params["min_samples_leaf"], best_params["max_features"]).fit(X_all[forest_cols], y_all)
            zone_model = ZoneModel(zone, METHOD_RANDOM_FOREST, forest_cols, estimator=final)
        zone_models[zone] = zone_model

        selected_test_mae = test_metrics[selected]["mae_kwh"]
        baseline_test_mae = test_metrics[METHOD_BASELINE]["mae_kwh"]
        zone_reports[zone] = {
            "selected_method": selected,
            "selection_split": SPLIT_VALIDATION,
            "selection_reason": reason,
            "random_forest_params": best_params,
            "candidates": {
                m: {"validation": val_metrics[m], "test": test_metrics[m]}
                for m in (METHOD_BASELINE, METHOD_LINEAR, METHOD_RANDOM_FOREST)
            },
            "random_forest_grid": grid_results,
            "test_mae_improvement_over_baseline_pct": (
                100.0 * (baseline_test_mae - selected_test_mae) / baseline_test_mae if baseline_test_mae > 0 else None
            ),
            "residual_stats": residual_stats,
            "rows": {"train": len(X_tr), "validation": len(X_va), "test": len(X_te), "final_fit": len(X_all)},
        }
        fingerprint_zones[zone] = {
            "selected": selected,
            "params": best_params,
            "final_rows": len(X_all),
            "final_energy_sum": round(float(y_all.sum()), 3),
        }

    if not zone_models:
        raise ValueError(f"No zone could be trained. Skipped: {skipped}")

    split_spans = (
        prepared.meta[prepared.meta["fit_eligible"]]
        .groupby("split")["interval_start_local"].agg(["min", "max"])
    )
    data_periods = {
        split: {"start_local": split_spans.loc[split, "min"], "end_local": split_spans.loc[split, "max"]}
        for split in FIT_SPLITS
        if split in split_spans.index
    }

    version_material = json.dumps(
        {
            "training": config.to_dict(),
            "preprocessing": prepared.config.to_dict(),
            "zones": fingerprint_zones,
            "format": BUNDLE_FORMAT_VERSION,
        },
        sort_keys=True,
        default=str,
    )
    fingerprint = hashlib.sha256(version_material.encode("utf-8")).hexdigest()[:8]
    model_version = f"{config.model_version_base}+{fingerprint}"

    metadata: dict[str, Any] = clean_for_json(
        {
            "model_version": model_version,
            "bundle_format_version": BUNDLE_FORMAT_VERSION,
            "trained_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "data_classification": data_classification,
            "training_config": config.to_dict(),
            "feature_config": prepared.config.feature_config.to_dict(),
            "preprocessing_config": prepared.config.to_dict(),
            "feature_columns": feature_columns,
            "data_periods": data_periods,
            "reporting_period_used_for_training": False,
            "selection_rule": (
                "Per zone, lowest VALIDATION MAE among {baseline, linear_regression, random_forest}; "
                f"ML must beat the baseline by >= {100 * config.min_improvement_over_baseline:.0f}%. "
                "Test results are reported but never used for selection."
            ),
            "zones": zone_reports,
            "skipped_zones": skipped,
            "libraries": {
                "python": platform.python_version(),
                "numpy": np.__version__,
                "pandas": pd.__version__,
                "scikit_learn": sklearn.__version__,
            },
        }
    )
    model = ExpectedEnergyModel(zone_models, zones_df, metadata)
    return TrainingResult(model=model, metadata=metadata)


def summarize_training(metadata: dict[str, Any]) -> pd.DataFrame:
    """One row per zone: validation MAE of each candidate, the choice and honest test MAE."""
    rows = []
    for zone, rep in metadata["zones"].items():
        cand = rep["candidates"]
        rows.append(
            {
                "zone": zone,
                "val_MAE_baseline": cand[METHOD_BASELINE]["validation"]["mae_kwh"],
                "val_MAE_linear": cand[METHOD_LINEAR]["validation"]["mae_kwh"],
                "val_MAE_forest": cand[METHOD_RANDOM_FOREST]["validation"]["mae_kwh"],
                "selected": rep["selected_method"],
                "test_MAE_baseline": cand[METHOD_BASELINE]["test"]["mae_kwh"],
                "test_MAE_selected": cand[rep["selected_method"]]["test"]["mae_kwh"],
                "test_bias_selected": cand[rep["selected_method"]]["test"]["bias_kwh"],
                "test_WAPE_%": cand[rep["selected_method"]]["test"]["wape_pct"],
            }
        )
    return pd.DataFrame(rows).set_index("zone")
