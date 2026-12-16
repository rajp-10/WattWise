"""The trained "expected energy" model bundle: one fitted model per zone, plus metadata.

``ExpectedEnergyModel.predict`` answers one question for every reading:
"how much energy SHOULD this zone have used in this hour, given the conditions?"
It never looks at the actual energy, so the answer is the same whether the zone
wasted energy that hour or not.

Saved as two files:
* ``model.joblib``         - the fitted estimators (binary; load only files you trust)
* ``model_metadata.json``  - human-readable: version, training periods, per-zone metrics,
                             residual statistics (used for anomaly thresholds and savings
                             uncertainty), library versions.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from app.data.features import FeatureConfig
from app.models.baseline import HistoricalMedianBaseline

BUNDLE_FORMAT_VERSION = 1
MODEL_FILE = "model.joblib"
METADATA_FILE = "model_metadata.json"

METHOD_BASELINE = "baseline"
METHOD_LINEAR = "linear_regression"
METHOD_RANDOM_FOREST = "random_forest"
VALID_METHODS = (METHOD_BASELINE, METHOD_LINEAR, METHOD_RANDOM_FOREST)

STATUS_OK = "OK"
STATUS_UNKNOWN_ZONE = "UNKNOWN_ZONE"
STATUS_FEATURES_INCOMPLETE = "FEATURES_INCOMPLETE"
STATUS_NO_BASELINE_HISTORY = "NO_BASELINE_HISTORY"


@dataclass
class ZoneModel:
    """The model chosen for one zone."""

    zone_id: str
    method: str
    feature_columns: list[str]
    estimator: Any | None = None  # fitted sklearn estimator (None for the baseline)
    baseline: HistoricalMedianBaseline | None = None

    def __post_init__(self) -> None:
        if self.method not in VALID_METHODS:
            raise ValueError(f"Unknown method {self.method!r}; expected one of {VALID_METHODS}.")
        if self.method == METHOD_BASELINE and self.baseline is None:
            raise ValueError("A baseline ZoneModel needs a fitted baseline.")
        if self.method != METHOD_BASELINE and self.estimator is None:
            raise ValueError(f"A {self.method} ZoneModel needs a fitted estimator.")


def clean_for_json(obj: Any) -> Any:
    """Recursively make an object JSON-safe (numpy -> python, NaN/inf -> None)."""
    if isinstance(obj, dict):
        return {str(k): clean_for_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean_for_json(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return clean_for_json(obj.tolist())
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        value = float(obj)
        return value if math.isfinite(value) else None
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (pd.Timestamp,)):
        return obj.isoformat()
    return obj


class ExpectedEnergyModel:
    """Per-zone expected-consumption models + zone metadata + training metadata."""

    def __init__(
        self,
        zone_models: dict[str, ZoneModel],
        zones: pd.DataFrame,
        metadata: dict[str, Any],
    ) -> None:
        self.zone_models = zone_models
        self.zones = zones.reset_index(drop=True)
        self.metadata = metadata

    # ------------------------------------------------------------- info
    @property
    def model_version(self) -> str:
        return str(self.metadata["model_version"])

    @property
    def zone_ids(self) -> list[str]:
        return sorted(self.zone_models)

    @property
    def data_classification(self) -> str:
        return str(self.metadata.get("data_classification") or "UNKNOWN")

    @property
    def feature_config(self) -> FeatureConfig:
        """The feature settings this model was trained with (must be reused at prediction time)."""
        raw = dict(self.metadata["feature_config"])
        return FeatureConfig(**raw)

    # ---------------------------------------------------------- predict
    def predict(self, features: pd.DataFrame, meta: pd.DataFrame) -> pd.DataFrame:
        """Expected kWh for each row.

        ``features`` and ``meta`` come from ``preprocess_readings`` (same index/length).
        Columns returned: ``expected_kwh`` (NaN when it cannot be computed, never 0),
        ``model_used`` and ``prediction_status`` (OK / UNKNOWN_ZONE / FEATURES_INCOMPLETE /
        NO_BASELINE_HISTORY). Predictions are never negative.
        """
        if len(features) != len(meta):
            raise ValueError("features and meta must have the same length.")
        n = len(features)
        expected = np.full(n, np.nan)
        model_used = np.full(n, "", dtype=object)
        status = np.full(n, STATUS_UNKNOWN_ZONE, dtype=object)

        zone_values = meta["zone_id"].to_numpy(dtype=object)
        for zone in pd.unique(zone_values):
            zone_model = self.zone_models.get(zone) if isinstance(zone, str) else None
            if zone_model is None:
                continue
            mask = zone_values == zone
            X_zone = features[mask]
            model_used[mask] = zone_model.method

            if zone_model.method == METHOD_BASELINE:
                result = zone_model.baseline.predict(X_zone, meta[mask])
                values = result["expected_kwh"].to_numpy(dtype="float64")
                ok = ~np.isnan(values)
                expected[np.flatnonzero(mask)[ok]] = values[ok]
                status[np.flatnonzero(mask)] = np.where(ok, STATUS_OK, STATUS_NO_BASELINE_HISTORY)
            else:
                X_model = X_zone[zone_model.feature_columns]
                complete = X_model.notna().all(axis=1).to_numpy()
                positions = np.flatnonzero(mask)
                if complete.any():
                    values = zone_model.estimator.predict(X_model[complete])
                    expected[positions[complete]] = np.asarray(values, dtype="float64")
                status[positions] = np.where(complete, STATUS_OK, STATUS_FEATURES_INCOMPLETE)

        expected = np.where(np.isnan(expected), np.nan, np.maximum(expected, 0.0))
        return pd.DataFrame(
            {"expected_kwh": expected, "model_used": model_used, "prediction_status": status},
            index=features.index,
        )

    def residual_scale(self, zone_ids: pd.Series, in_scheduled: pd.Series | None = None) -> pd.Series:
        """Typical (robust) size of the model's out-of-sample error, per row, in kWh.

        Taken from validation+test residuals of the train-only fit, split into
        "scheduled hours" and "outside schedule" (errors are larger when the zone is busy).
        NaN for zones without statistics.
        """
        n = len(zone_ids)
        scale = np.full(n, np.nan)
        zone_arr = zone_ids.to_numpy(dtype=object)
        sched = (
            in_scheduled.to_numpy(dtype="float64") if in_scheduled is not None else np.full(n, np.nan)
        )
        for zone, info in self.metadata.get("zones", {}).items():
            stats = (info or {}).get("residual_stats") or {}
            by_regime = stats.get("scale_by_regime") or {}
            overall = stats.get("scale_kwh")
            mask = zone_arr == zone
            if not mask.any():
                continue
            scale[mask] = overall if overall is not None else np.nan
            if by_regime.get("scheduled") is not None:
                scale[mask & (sched == 1.0)] = by_regime["scheduled"]
            if by_regime.get("unscheduled") is not None:
                scale[mask & (sched == 0.0)] = by_regime["unscheduled"]
        return pd.Series(scale, index=zone_ids.index, name="residual_scale_kwh")

    # ------------------------------------------------------ persistence
    def save(self, directory: str | Path) -> Path:
        """Write ``model.joblib`` and ``model_metadata.json`` into ``directory``."""
        directory = Path(directory)
        directory.mkdir(parents=True, exist_ok=True)
        payload = {
            "format_version": BUNDLE_FORMAT_VERSION,
            "model_version": self.model_version,
            "zones": self.zones.to_dict(orient="records"),
            "zone_models": {
                zone: {
                    "method": zm.method,
                    "feature_columns": list(zm.feature_columns),
                    "estimator": zm.estimator,
                    "baseline": zm.baseline.to_dict() if zm.baseline is not None else None,
                }
                for zone, zm in self.zone_models.items()
            },
        }
        joblib.dump(payload, directory / MODEL_FILE, compress=3)
        (directory / METADATA_FILE).write_text(
            json.dumps(clean_for_json(self.metadata), indent=2, allow_nan=False), encoding="utf-8"
        )
        return directory

    @classmethod
    def load(cls, directory: str | Path) -> "ExpectedEnergyModel":
        """Load a saved bundle. Only load model files you created or trust (joblib = pickle)."""
        directory = Path(directory)
        model_path, meta_path = directory / MODEL_FILE, directory / METADATA_FILE
        for path in (model_path, meta_path):
            if not path.is_file():
                raise FileNotFoundError(f"Model file not found: {path}. Run scripts/train_model.py first.")
        payload = joblib.load(model_path)
        metadata = json.loads(meta_path.read_text(encoding="utf-8"))
        if payload.get("format_version") != BUNDLE_FORMAT_VERSION:
            raise ValueError(
                f"Unsupported model format {payload.get('format_version')!r}; expected {BUNDLE_FORMAT_VERSION}."
            )
        if payload.get("model_version") != metadata.get("model_version"):
            raise ValueError(
                "model.joblib and model_metadata.json belong to different model versions "
                f"({payload.get('model_version')!r} vs {metadata.get('model_version')!r})."
            )
        zone_models = {}
        for zone, entry in payload["zone_models"].items():
            baseline = (
                HistoricalMedianBaseline.from_dict(entry["baseline"]) if entry["baseline"] is not None else None
            )
            zone_models[zone] = ZoneModel(
                zone_id=zone,
                method=entry["method"],
                feature_columns=list(entry["feature_columns"]),
                estimator=entry["estimator"],
                baseline=baseline,
            )
        return cls(zone_models, pd.DataFrame(payload["zones"]), metadata)
