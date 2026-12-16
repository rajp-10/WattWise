"""Service layer orchestrating validation, counterfactual prediction, and savings M&V."""

from __future__ import annotations

from typing import Any

import pandas as pd

from app.models.predictor import ExpectedEnergyModel
from app.models.savings import SavingsConfig, compute_zone_savings
from app.services.preprocessing import PreprocessingConfig, preprocess_readings


def evaluate_savings(
    readings_df: pd.DataFrame,
    bundle: ExpectedEnergyModel,
    zones_df: pd.DataFrame | None = None,
    config: SavingsConfig | None = None,
) -> dict[str, Any]:
    """Run data validation, counterfactual prediction, and uncertainty-bounded savings M&V."""
    zones_source = bundle.zones if zones_df is None else zones_df
    zones_in_request = zones_source[zones_source["zone_id"].isin(readings_df["zone_id"])]

    prepared = preprocess_readings(
        readings_df,
        zones_in_request,
        PreprocessingConfig(feature_config=bundle.feature_config),
    )
    meta, features = prepared.meta, prepared.features

    prediction = bundle.predict(features, meta)
    scale = bundle.residual_scale(meta["zone_id"], features["in_scheduled_hours"])

    scored_df = pd.DataFrame(
        {
            "zone_id": meta["zone_id"].to_numpy(),
            "timestamp_utc": meta["timestamp_utc"].to_numpy(),
            "energy_kwh": meta["energy_kwh"].to_numpy(),
            "data_quality": meta["quality_status"].to_numpy(),
            "expected_kwh": prediction["expected_kwh"].to_numpy(),
            "residual_scale_kwh": scale.to_numpy(),
            "prediction_status": prediction["prediction_status"].to_numpy(),
        },
        index=meta.index,
    )

    portfolio, zones = compute_zone_savings(scored_df, config=config)

    data_classification = (
        bundle.data_classification
        if bundle.data_classification != "UNKNOWN"
        else "SYNTHETIC_SIMULATED_DATA"
    )

    return {
        "model_version": bundle.model_version,
        "data_classification": data_classification,
        "dataset_issues": prepared.report["dataset_issues"],
        "portfolio": portfolio,
        "zones": zones,
    }
