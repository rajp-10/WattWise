"""Pydantic request and response schemas for the WattWise ML FastAPI service."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ReadingInput(BaseModel):
    """Single interval reading payload (interval-END UTC timestamp)."""

    model_config = ConfigDict(extra="ignore")

    zone_id: str = Field(..., min_length=1, description="Zone identifier, e.g. ZONE-LAB-101")
    timestamp_utc: str = Field(..., min_length=1, description="Interval-END ISO-8601 UTC timestamp")
    interval_minutes: int = Field(default=60, gt=0)
    energy_kwh: float | None = Field(default=None, description="Actual interval energy in kWh (optional for /predict)")
    occupancy_count: int | float | None = Field(default=0, ge=0)
    outdoor_temp_c: float | None = Field(..., description="Outdoor dry-bulb temperature in degC")
    outdoor_humidity_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    is_holiday: bool = Field(default=False)

    # Optional operational / quality fields (used when full telemetry is sent)
    schedule_state: str | None = Field(default=None)
    hvac_mode: str | None = Field(default=None)
    equipment_state: str | None = Field(default=None)
    lighting_state: str | None = Field(default=None)
    indoor_temp_c: float | None = Field(default=None)
    setpoint_temp_c: float | None = Field(default=None)
    data_quality_flag: str | None = Field(default="VALID")


class PredictRequest(BaseModel):
    readings: list[ReadingInput] = Field(..., min_length=1, max_length=20_000)


class PredictionItem(BaseModel):
    zone_id: str
    timestamp_utc: str
    expected_kwh: float | None
    residual_scale_kwh: float | None
    model_used: str
    prediction_status: str
    data_quality: str
    data_quality_reasons: list[str]


class PredictResponse(BaseModel):
    request_id: str
    model_version: str
    data_classification: str
    count: int
    predictions: list[PredictionItem]


class AnomalyOptions(BaseModel):
    """Optional runtime overrides for anomaly detection thresholds."""

    z_threshold: float = Field(default=4.0, gt=0.0)
    min_abs_residual_kwh: float = Field(default=0.75, ge=0.0)
    min_rel_residual: float = Field(default=0.20, ge=0.0)
    min_persistence_intervals: int = Field(default=2, ge=1)
    flag_below_expected: bool = Field(default=False)


class AnomalyRequest(BaseModel):
    readings: list[ReadingInput] = Field(..., min_length=1, max_length=20_000)
    config: AnomalyOptions = Field(default_factory=AnomalyOptions)
    with_evidence: bool = Field(default=True)


class AnomalyItem(BaseModel):
    zone_id: str
    timestamp_utc: str
    actual_energy_kwh: float | None
    expected_energy_kwh: float | None
    residual_kwh: float | None
    threshold_kwh: float | None
    z_score: float | None
    direction: str | None
    anomaly_status: str
    anomaly_detected: bool
    severity: str | None
    persistence_intervals: int
    data_quality: str
    data_quality_reasons: list[str]
    model_used: str
    prediction_status: str
    evidence: list[str]


class AnomalyResponse(BaseModel):
    request_id: str
    model_version: str
    data_classification: str
    summary: dict[str, Any]
    dataset_issues: list[dict[str, Any]]
    results: list[AnomalyItem]


class ValidateRequest(BaseModel):
    readings: list[ReadingInput] = Field(..., min_length=1, max_length=20_000)


class ValidateResponse(BaseModel):
    request_id: str
    is_clean: bool
    summary: dict[str, Any]
    dataset_issues: list[dict[str, Any]]


class HealthResponse(BaseModel):
    status: str
    model_loaded: bool
    model_version: str | None
    data_classification: str | None
    zones: list[str]


class ErrorResponse(BaseModel):
    request_id: str
    error: str
    detail: Any



class SavingsRequest(BaseModel):
    readings: list[ReadingInput] = Field(..., min_length=1, max_length=20_000)
    confidence_level: float = Field(default=0.90, ge=0.50, lt=0.999)
    min_scoreable_intervals: int = Field(default=24, ge=1)
    autocorrelation_rho: float = Field(default=0.45, ge=0.0, le=0.90)


class ZoneSavingsItem(BaseModel):
    zone_id: str
    total_intervals: int
    scoreable_intervals: int
    excluded_intervals: int
    actual_kwh: float
    expected_kwh: float
    savings_kwh: float
    savings_pct: float | None
    uncertainty_kwh: float | None
    lower_bound_kwh: float | None
    upper_bound_kwh: float | None
    fractional_savings_uncertainty_pct: float | None
    confidence_level: float
    status: str
    summary: str


class SavingsResponse(BaseModel):
    request_id: str
    model_version: str
    data_classification: str
    dataset_issues: list[dict[str, Any]]
    portfolio: dict[str, Any]
    zones: list[ZoneSavingsItem]
