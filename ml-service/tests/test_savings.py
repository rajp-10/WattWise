"""Unit and API tests for Phase 11 counterfactual energy savings verification."""

from __future__ import annotations

import math
from statistics import NormalDist

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.data.synthetic_config import DEFAULT_ZONES, GenerationConfig
from app.data.synthetic_generator import generate_synthetic_dataset
from app.main import create_app
from app.models.predictor import ExpectedEnergyModel
from app.models.savings import SavingsConfig, compute_zone_savings
from app.models.training import TrainingConfig, train_expected_energy_models
from app.services.preprocessing import preprocess_readings
from app.services.savings_service import evaluate_savings


def _make_zone_rows(
    zone_id: str,
    n: int,
    *,
    expected_kwh: float = 10.0,
    actual_kwh: float = 10.0,
    residual_scale_kwh: float = 0.5,
    data_quality: str = "VALID",
    prediction_status: str = "OK",
) -> pd.DataFrame:
    timestamps = pd.date_range("2026-01-05T00:30:00Z", periods=n, freq="1h", tz="UTC")
    return pd.DataFrame(
        {
            "zone_id": [zone_id] * n,
            "timestamp_utc": [ts.strftime("%Y-%m-%dT%H:%M:%SZ") for ts in timestamps],
            "energy_kwh": [actual_kwh] * n,
            "data_quality": [data_quality] * n,
            "expected_kwh": [expected_kwh] * n,
            "residual_scale_kwh": [residual_scale_kwh] * n,
            "prediction_status": [prediction_status] * n,
        }
    )


def test_compute_zone_savings_statuses_and_exact_uncertainty() -> None:
    # 24 intervals per zone with expected=10.0, scale=0.5, rho=0.45, conf=0.90
    df = pd.concat(
        [
            _make_zone_rows("ZONE-A", 24, expected_kwh=10.0, actual_kwh=7.0, residual_scale_kwh=0.5),
            _make_zone_rows("ZONE-B", 24, expected_kwh=10.0, actual_kwh=9.9, residual_scale_kwh=0.5),
            _make_zone_rows("ZONE-C", 24, expected_kwh=10.0, actual_kwh=13.0, residual_scale_kwh=0.5),
            _make_zone_rows("ZONE-D", 10, expected_kwh=10.0, actual_kwh=5.0, residual_scale_kwh=0.5),
        ],
        ignore_index=True,
    )

    cfg = SavingsConfig(confidence_level=0.90, min_scoreable_intervals=24, autocorrelation_rho=0.45)
    portfolio, zones = compute_zone_savings(df, cfg)
    by_zone = {z["zone_id"]: z for z in zones}

    # Exact math verification for ZONE-A (n=24)
    mult = min((1.0 + 0.45) / (1.0 - 0.45), 24.0)
    se_sum = math.sqrt(24 * (0.5**2) * mult)
    z_crit = NormalDist().inv_cdf(0.95)
    expected_margin = z_crit * se_sum

    assert by_zone["ZONE-A"]["status"] == "VERIFIED_SAVINGS"
    assert by_zone["ZONE-A"]["savings_kwh"] == pytest.approx(72.0)
    assert by_zone["ZONE-A"]["uncertainty_kwh"] == pytest.approx(expected_margin, abs=1e-4)
    assert by_zone["ZONE-A"]["lower_bound_kwh"] > 0.0
    assert by_zone["ZONE-A"]["fractional_savings_uncertainty_pct"] == pytest.approx(
        (expected_margin / 72.0) * 100.0, abs=0.01
    )

    assert by_zone["ZONE-B"]["status"] == "INCONCLUSIVE"
    assert by_zone["ZONE-B"]["lower_bound_kwh"] <= 0.0 <= by_zone["ZONE-B"]["upper_bound_kwh"]

    assert by_zone["ZONE-C"]["status"] == "INCREASED_USAGE"
    assert by_zone["ZONE-C"]["savings_kwh"] == pytest.approx(-72.0)
    assert by_zone["ZONE-C"]["upper_bound_kwh"] < 0.0

    assert by_zone["ZONE-D"]["status"] == "INSUFFICIENT_DATA"
    assert by_zone["ZONE-D"]["scoreable_intervals"] == 10
    assert by_zone["ZONE-D"]["uncertainty_kwh"] is None
    assert by_zone["ZONE-D"]["lower_bound_kwh"] is None
    assert by_zone["ZONE-D"]["upper_bound_kwh"] is None
    assert by_zone["ZONE-D"]["fractional_savings_uncertainty_pct"] is None

    # Portfolio combines ZONE-A, ZONE-B, ZONE-C (excluding ZONE-D) via RSS uncertainty
    assert portfolio["total_zones"] == 4
    assert portfolio["scoreable_zones"] == 3
    assert portfolio["scoreable_intervals"] == 72
    assert portfolio["savings_kwh"] == pytest.approx(72.0 + 2.4 - 72.0, abs=1e-4)
    expected_rss_margin = math.sqrt(3 * (expected_margin**2))
    assert portfolio["uncertainty_kwh"] == pytest.approx(expected_rss_margin, abs=1e-3)
    assert portfolio["status"] == "INCONCLUSIVE"


def test_compute_zone_savings_filters_non_scoreable_rows_and_floors_scale() -> None:
    valid_rows = _make_zone_rows("ZONE-FILTER", 24, expected_kwh=12.0, actual_kwh=9.0, residual_scale_kwh=0.01)
    # Include ESTIMATED rows (must be kept) and SUSPECT / INVALID / bad-prediction rows (must be excluded)
    est_rows = _make_zone_rows("ZONE-FILTER", 2, expected_kwh=12.0, actual_kwh=9.0, residual_scale_kwh=0.01, data_quality="ESTIMATED")
    est_rows["timestamp_utc"] = ["2026-01-06T00:30:00Z", "2026-01-06T01:30:00Z"]
    suspect_row = _make_zone_rows("ZONE-FILTER", 1, expected_kwh=12.0, actual_kwh=0.0, data_quality="SUSPECT")
    suspect_row["timestamp_utc"] = ["2026-01-06T02:30:00Z"]
    invalid_row = _make_zone_rows("ZONE-FILTER", 1, expected_kwh=12.0, actual_kwh=0.0, data_quality="INVALID")
    invalid_row["timestamp_utc"] = ["2026-01-06T03:30:00Z"]
    bad_pred_row = _make_zone_rows("ZONE-FILTER", 1, expected_kwh=np.nan, actual_kwh=9.0, prediction_status="FEATURES_INCOMPLETE")
    bad_pred_row["timestamp_utc"] = ["2026-01-06T04:30:00Z"]

    df = pd.concat([valid_rows, est_rows, suspect_row, invalid_row, bad_pred_row], ignore_index=True)
    # Use rho=-0.5 to verify clamping to 0.0 (multiplier = 1.0)
    cfg = SavingsConfig(confidence_level=0.90, min_scoreable_intervals=24, autocorrelation_rho=-0.5)
    portfolio, zones = compute_zone_savings(df, cfg)

    assert len(zones) == 1
    z = zones[0]
    assert z["total_intervals"] == 29
    assert z["scoreable_intervals"] == 26
    assert z["excluded_intervals"] == 3
    assert z["status"] == "VERIFIED_SAVINGS"

    # Scale floored to 0.10, rho clamped to 0.0 -> mult=1.0
    z_crit = NormalDist().inv_cdf(0.95)
    expected_margin = z_crit * math.sqrt(26 * (0.10**2) * 1.0)
    assert z["uncertainty_kwh"] == pytest.approx(expected_margin, abs=1e-4)
    assert portfolio["config"]["autocorrelation_rho"] == 0.0


def test_compute_zone_savings_empty_and_config_validation() -> None:
    empty = pd.DataFrame(
        columns=[
            "zone_id",
            "timestamp_utc",
            "energy_kwh",
            "data_quality",
            "expected_kwh",
            "residual_scale_kwh",
            "prediction_status",
        ]
    )
    portfolio, zones = compute_zone_savings(empty)
    assert portfolio["status"] == "INSUFFICIENT_DATA"
    assert portfolio["total_zones"] == 0
    assert portfolio["lower_bound_kwh"] is None
    assert zones == []

    with pytest.raises(ValueError, match="confidence_level"):
        compute_zone_savings(empty, SavingsConfig(confidence_level=0.40))
    with pytest.raises(ValueError, match="confidence_level"):
        compute_zone_savings(empty, SavingsConfig(confidence_level=0.999))
    with pytest.raises(ValueError, match="min_scoreable_intervals"):
        compute_zone_savings(empty, SavingsConfig(min_scoreable_intervals=0))


def test_compute_zone_savings_zero_savings_has_null_fsu() -> None:
    df = _make_zone_rows("ZONE-ZERO", 24, expected_kwh=10.0, actual_kwh=10.0, residual_scale_kwh=0.5)
    portfolio, zones = compute_zone_savings(df)
    assert zones[0]["savings_kwh"] == 0.0
    assert zones[0]["fractional_savings_uncertainty_pct"] is None
    assert zones[0]["status"] == "INCONCLUSIVE"
    assert portfolio["fractional_savings_uncertainty_pct"] is None


@pytest.fixture(scope="module")
def savings_bundle() -> tuple[ExpectedEnergyModel, pd.DataFrame]:
    """Train a fast 2-zone model on 2025 synthetic data and generate 1 week of 2026 readings."""
    zones = tuple(z for z in DEFAULT_ZONES if z.zone_id in ("ZONE-LAB-101", "ZONE-CLS-201"))
    train_cfg_gen = GenerationConfig(
        seed=42,
        first_interval_end_utc="2024-12-31T19:30:00Z",
        last_interval_end_utc="2025-12-31T18:30:00Z",
        zones=zones,
        interventions=(),
    )
    train_ds = generate_synthetic_dataset(train_cfg_gen)
    prepared = preprocess_readings(train_ds.energy_readings, train_ds.zones_metadata)
    train_cfg = TrainingConfig(
        rf_n_estimators=15,
        rf_min_samples_leaf_grid=(5,),
        rf_max_features_grid=(1.0,),
        n_jobs=1,
    )
    trained = train_expected_energy_models(
        prepared,
        train_ds.zones_metadata,
        train_cfg,
        data_classification="SYNTHETIC_SIMULATED_DATA",
    )

    rep_cfg_gen = GenerationConfig(
        seed=99,
        first_interval_end_utc="2026-01-04T19:30:00Z",
        last_interval_end_utc="2026-01-07T18:30:00Z",
        zones=zones,
        interventions=(),
    )
    rep_ds = generate_synthetic_dataset(rep_cfg_gen)
    return trained.model, rep_ds.energy_readings


def test_evaluate_savings_service_verified_savings(
    savings_bundle: tuple[ExpectedEnergyModel, pd.DataFrame],
) -> None:
    model, readings_df = savings_bundle
    # Apply a 25% conservation intervention to ZONE-LAB-101
    modified = readings_df.copy()
    mask = modified["zone_id"] == "ZONE-LAB-101"
    modified.loc[mask, "energy_kwh"] = modified.loc[mask, "energy_kwh"] * 0.75

    result = evaluate_savings(modified, model)
    assert result["model_version"] == model.model_version
    assert result["data_classification"] == "SYNTHETIC_SIMULATED_DATA"
    assert isinstance(result["dataset_issues"], list)

    by_zone = {z["zone_id"]: z for z in result["zones"]}
    assert by_zone["ZONE-LAB-101"]["status"] == "VERIFIED_SAVINGS"
    assert by_zone["ZONE-LAB-101"]["savings_kwh"] > 0.0
    assert by_zone["ZONE-LAB-101"]["lower_bound_kwh"] > 0.0
    assert result["portfolio"]["scoreable_zones"] == 2


def test_savings_endpoint_http_200_contract_and_statuses(
    savings_bundle: tuple[ExpectedEnergyModel, pd.DataFrame],
) -> None:
    model, readings_df = savings_bundle
    app = create_app(model=model)

    with TestClient(app) as client:
        # 1. VERIFIED_SAVINGS for ZONE-LAB-101 (35% reduction) and INCREASED_USAGE for ZONE-CLS-201 (+45%)
        payload_df = readings_df.copy()
        payload_df.loc[payload_df["zone_id"] == "ZONE-LAB-101", "energy_kwh"] *= 0.65
        payload_df.loc[payload_df["zone_id"] == "ZONE-CLS-201", "energy_kwh"] *= 1.45

        records = payload_df[
            [
                "zone_id",
                "timestamp_utc",
                "interval_minutes",
                "energy_kwh",
                "occupancy_count",
                "outdoor_temp_c",
                "outdoor_humidity_pct",
                "is_holiday",
                "schedule_state",
                "hvac_mode",
                "equipment_state",
                "lighting_state",
                "indoor_temp_c",
                "setpoint_temp_c",
                "data_quality_flag",
            ]
        ].to_dict(orient="records")

        resp = client.post(
            "/savings",
            headers={"X-Request-ID": "req-savings-001"},
            json={
                "readings": records,
                "confidence_level": 0.90,
                "min_scoreable_intervals": 24,
                "autocorrelation_rho": 0.45,
            },
        )
        assert resp.status_code == 200
        assert resp.headers["X-Request-ID"] == "req-savings-001"
        body = resp.json()
        assert body["request_id"] == "req-savings-001"
        assert body["model_version"] == model.model_version
        assert body["data_classification"] == "SYNTHETIC_SIMULATED_DATA"
        assert isinstance(body["dataset_issues"], list)
        assert body["portfolio"]["scoreable_zones"] == 2

        by_zone = {z["zone_id"]: z for z in body["zones"]}
        assert by_zone["ZONE-LAB-101"]["status"] == "VERIFIED_SAVINGS"
        assert by_zone["ZONE-CLS-201"]["status"] == "INCREASED_USAGE"

        # 2. INSUFFICIENT_DATA when fewer than min_scoreable_intervals readings are submitted
        short_resp = client.post(
            "/savings",
            json={"readings": records[:5]},
        )
        assert short_resp.status_code == 200
        short_body = short_resp.json()
        assert short_body["portfolio"]["status"] == "INSUFFICIENT_DATA"
        assert short_body["zones"][0]["status"] == "INSUFFICIENT_DATA"
        assert short_body["zones"][0]["lower_bound_kwh"] is None

        # 3. Invalid confidence_level returns 422 validation envelope
        bad_resp = client.post(
            "/savings",
            json={"readings": records[:2], "confidence_level": 0.25},
        )
        assert bad_resp.status_code == 422
        assert bad_resp.json()["error"] == "validation_error"
