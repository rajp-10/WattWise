"""HTTP endpoints for health checks, model metadata, validation, prediction, and anomalies."""

from __future__ import annotations

import math
from typing import Any

import pandas as pd
from fastapi import APIRouter, Depends, Request

from app.api.deps import get_loaded_model
from app.api.schemas import (
    AnomalyItem,
    AnomalyRequest,
    AnomalyResponse,
    HealthResponse,
    PredictionItem,
    PredictRequest,
    PredictResponse,
    ValidateRequest,
    ValidateResponse,
)
from app.data.validation import validate_readings
from app.models.anomaly import AnomalyConfig
from app.models.predictor import ExpectedEnergyModel, clean_for_json
from app.services.anomaly_service import analyze_readings
from app.services.payload import readings_to_dataframe
from app.services.preprocessing import PreprocessingConfig, preprocess_readings

router = APIRouter()


def _opt_float(val: Any) -> float | None:
    if val is None or pd.isna(val):
        return None
    fval = float(val)
    return fval if math.isfinite(fval) else None


@router.get("/health", response_model=HealthResponse, tags=["system"])
def health(request: Request) -> HealthResponse:
    model: ExpectedEnergyModel | None = getattr(request.app.state, "model", None)
    if model is None:
        return HealthResponse(
            status="degraded",
            model_loaded=False,
            model_version=None,
            data_classification=None,
            zones=[],
        )
    return HealthResponse(
        status="ok",
        model_loaded=True,
        model_version=model.model_version,
        data_classification=model.data_classification,
        zones=model.zone_ids,
    )


@router.get("/model/info", tags=["system"])
def model_info(request: Request, model: ExpectedEnergyModel = Depends(get_loaded_model)) -> dict[str, Any]:
    zones_summary = {
        zone: {
            "selected_method": info.get("selected_method"),
            "test_mae_improvement_over_baseline_pct": info.get("test_mae_improvement_over_baseline_pct"),
            "residual_scale_kwh": (info.get("residual_stats") or {}).get("scale_kwh"),
            "scale_by_regime": (info.get("residual_stats") or {}).get("scale_by_regime"),
        }
        for zone, info in model.metadata.get("zones", {}).items()
    }
    return clean_for_json(
        {
            "request_id": request.state.request_id,
            "model_version": model.model_version,
            "data_classification": model.data_classification,
            "trained_at_utc": model.metadata.get("trained_at_utc"),
            "feature_columns": model.metadata.get("feature_columns", []),
            "zones": zones_summary,
        }
    )


@router.post("/validate", response_model=ValidateResponse, tags=["pipeline"])
def validate_endpoint(
    body: ValidateRequest,
    request: Request,
    model: ExpectedEnergyModel = Depends(get_loaded_model),
) -> ValidateResponse:
    readings_df = readings_to_dataframe([r.model_dump() for r in body.readings])
    zones_in_request = model.zones[model.zones["zone_id"].isin(readings_df["zone_id"])]
    report = validate_readings(readings_df, model.zones)
    return ValidateResponse(
        request_id=request.state.request_id,
        is_clean=report.is_clean,
        summary=clean_for_json(report.summary),
        dataset_issues=clean_for_json(report.dataset_issues),
    )


@router.post("/predict", response_model=PredictResponse, tags=["inference"])
def predict_endpoint(
    body: PredictRequest,
    request: Request,
    model: ExpectedEnergyModel = Depends(get_loaded_model),
) -> PredictResponse:
    readings_df = readings_to_dataframe([r.model_dump() for r in body.readings])
    zones_in_request = model.zones[model.zones["zone_id"].isin(readings_df["zone_id"])]
    prepared = preprocess_readings(
        readings_df,
        model.zones,
        PreprocessingConfig(feature_config=model.feature_config),
    )
    preds = model.predict(prepared.features, prepared.meta)
    scales = model.residual_scale(prepared.meta["zone_id"], prepared.features["in_scheduled_hours"])

    items: list[PredictionItem] = []
    for i in range(len(readings_df)):
        items.append(
            PredictionItem(
                zone_id=str(prepared.meta["zone_id"].iloc[i]),
                timestamp_utc=str(prepared.meta["timestamp_utc"].iloc[i]),
                expected_kwh=_opt_float(preds["expected_kwh"].iloc[i]),
                residual_scale_kwh=_opt_float(scales.iloc[i]),
                model_used=str(preds["model_used"].iloc[i]),
                prediction_status=str(preds["prediction_status"].iloc[i]),
                data_quality=str(prepared.meta["quality_status"].iloc[i]),
                data_quality_reasons=list(prepared.meta["quality_reasons"].iloc[i]),
            )
        )

    return PredictResponse(
        request_id=request.state.request_id,
        model_version=model.model_version,
        data_classification=model.data_classification,
        count=len(items),
        predictions=items,
    )


@router.post("/anomalies", response_model=AnomalyResponse, tags=["inference"])
def anomalies_endpoint(
    body: AnomalyRequest,
    request: Request,
    model: ExpectedEnergyModel = Depends(get_loaded_model),
) -> AnomalyResponse:
    readings_df = readings_to_dataframe([r.model_dump() for r in body.readings])
    cfg = AnomalyConfig(
        z_threshold=body.config.z_threshold,
        min_abs_residual_kwh=body.config.min_abs_residual_kwh,
        min_rel_residual=body.config.min_rel_residual,
        min_persistence_intervals=body.config.min_persistence_intervals,
        flag_below_expected=body.config.flag_below_expected,
    )
    analysis = analyze_readings(
        readings_df,
        model,
        cfg,
        with_evidence=body.with_evidence,
    )

    items: list[AnomalyItem] = []
    res = analysis.results
    for i in range(len(res)):
        row = res.iloc[i]
        items.append(
            AnomalyItem(
                zone_id=str(row["zone_id"]),
                timestamp_utc=str(row["timestamp_utc"]),
                actual_energy_kwh=_opt_float(row["actual_energy_kwh"]),
                expected_energy_kwh=_opt_float(row["expected_energy_kwh"]),
                residual_kwh=_opt_float(row["residual_kwh"]),
                threshold_kwh=_opt_float(row["threshold_kwh"]),
                z_score=_opt_float(row["z_score"]),
                direction=None if pd.isna(row["direction"]) else str(row["direction"]),
                anomaly_status=str(row["anomaly_status"]),
                anomaly_detected=bool(row["anomaly_detected"]),
                severity=None if pd.isna(row["severity"]) else str(row["severity"]),
                persistence_intervals=int(row["persistence_intervals"]),
                data_quality=str(row["data_quality"]),
                data_quality_reasons=list(row["data_quality_reasons"]),
                model_used=str(row["model_used"]),
                prediction_status=str(row["prediction_status"]),
                evidence=list(row["evidence"]),
            )
        )

    return AnomalyResponse(
        request_id=request.state.request_id,
        model_version=analysis.model_version,
        data_classification=model.data_classification,
        summary=clean_for_json(analysis.summary),
        dataset_issues=clean_for_json(analysis.dataset_issues),
        results=items,
    )



from app.api.schemas import SavingsRequest, SavingsResponse, ZoneSavingsItem  # noqa: E402
from app.models.savings import SavingsConfig  # noqa: E402
from app.services.savings_service import evaluate_savings  # noqa: E402


@router.post("/savings", response_model=SavingsResponse, tags=["inference"])
def savings_endpoint(
    body: SavingsRequest,
    request: Request,
    model: ExpectedEnergyModel = Depends(get_loaded_model),
) -> SavingsResponse:
    readings_df = readings_to_dataframe([r.model_dump() for r in body.readings])
    cfg = SavingsConfig(
        confidence_level=body.confidence_level,
        min_scoreable_intervals=body.min_scoreable_intervals,
        autocorrelation_rho=body.autocorrelation_rho,
    )
    result = evaluate_savings(readings_df, model, config=cfg)
    cleaned = clean_for_json(result)
    return SavingsResponse(
        request_id=request.state.request_id,
        model_version=cleaned["model_version"],
        data_classification=cleaned["data_classification"],
        dataset_issues=cleaned["dataset_issues"],
        portfolio=cleaned["portfolio"],
        zones=[ZoneSavingsItem(**zone) for zone in cleaned["zones"]],
    )
