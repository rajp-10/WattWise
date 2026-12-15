"""API tests for the WattWise ML FastAPI service (Phase 9)."""

from __future__ import annotations

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.data.synthetic_config import DEFAULT_ZONES, GenerationConfig
from app.data.synthetic_generator import generate_synthetic_dataset
from app.main import create_app
from app.models.predictor import ExpectedEnergyModel
from app.models.training import TrainingConfig, train_expected_energy_models
from app.services.preprocessing import preprocess_readings


@pytest.fixture(scope="module")
def trained_bundle() -> ExpectedEnergyModel:
    """Train a fast 2-zone model on 2025 synthetic data for API testing."""
    zones = tuple(z for z in DEFAULT_ZONES if z.zone_id in ("ZONE-LAB-101", "ZONE-CLS-201"))
    cfg = GenerationConfig(
        seed=42,
        first_interval_end_utc="2024-12-31T19:30:00Z",
        last_interval_end_utc="2025-12-31T18:30:00Z",
        zones=zones,
        interventions=(),
    )
    ds = generate_synthetic_dataset(cfg)
    prepared = preprocess_readings(ds.energy_readings, ds.zones_metadata)
    train_cfg = TrainingConfig(
        rf_n_estimators=15,
        rf_min_samples_leaf_grid=(5,),
        rf_max_features_grid=(1.0,),
        n_jobs=1,
    )
    result = train_expected_energy_models(
        prepared,
        ds.zones_metadata,
        train_cfg,
        data_classification="SYNTHETIC_SIMULATED_DATA",
    )
    return result.model


@pytest.fixture()
def client(trained_bundle: ExpectedEnergyModel):
    app = create_app(model=trained_bundle)
    with TestClient(app) as c:
        yield c


def _sample_readings() -> list[dict]:
    # 3 consecutive weekday morning hours in Jan 2026 (09:00-12:00 IST -> 04:30, 05:30, 06:30 UTC)
    return [
        {
            "zone_id": "ZONE-LAB-101",
            "timestamp_utc": "2026-01-05T04:30:00Z",
            "energy_kwh": 14.2,
            "occupancy_count": 32,
            "outdoor_temp_c": 22.0,
            "outdoor_humidity_pct": 55.0,
            "is_holiday": False,
        },
        {
            "zone_id": "ZONE-LAB-101",
            "timestamp_utc": "2026-01-05T05:30:00Z",
            "energy_kwh": 15.1,
            "occupancy_count": 38,
            "outdoor_temp_c": 23.5,
            "outdoor_humidity_pct": 52.0,
            "is_holiday": False,
        },
        {
            "zone_id": "ZONE-LAB-101",
            "timestamp_utc": "2026-01-05T06:30:00Z",
            "energy_kwh": 14.8,
            "occupancy_count": 35,
            "outdoor_temp_c": 24.5,
            "outdoor_humidity_pct": 50.0,
            "is_holiday": False,
        },
    ]


def test_health_and_request_id_propagation(client: TestClient) -> None:
    resp = client.get("/health", headers={"X-Request-ID": "req-test-123"})
    assert resp.status_code == 200
    assert resp.headers["X-Request-ID"] == "req-test-123"
    data = resp.json()
    assert data["status"] == "ok"
    assert data["model_loaded"] is True
    assert data["data_classification"] == "SYNTHETIC_SIMULATED_DATA"
    assert "ZONE-LAB-101" in data["zones"]


def test_model_info_endpoint(client: TestClient) -> None:
    resp = client.get("/model/info")
    assert resp.status_code == 200
    data = resp.json()
    assert "ZONE-LAB-101" in data["zones"]
    assert data["zones"]["ZONE-LAB-101"]["selected_method"] in (
        "random_forest",
        "linear_regression",
        "baseline",
    )


def test_predict_without_actual_energy(client: TestClient) -> None:
    payload = _sample_readings()
    for row in payload:
        row.pop("energy_kwh")

    resp = client.post("/predict", json={"readings": payload})
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] == 3
    for item in data["predictions"]:
        assert item["prediction_status"] == "OK"
        assert item["expected_kwh"] is not None
        assert item["expected_kwh"] > 0.0
        assert item["residual_scale_kwh"] is not None


def test_predict_unknown_zone_returns_null_expected_not_zero(client: TestClient) -> None:
    payload = [
        {
            "zone_id": "ZONE-DOES-NOT-EXIST",
            "timestamp_utc": "2026-01-05T04:30:00Z",
            "occupancy_count": 5,
            "outdoor_temp_c": 22.0,
        }
    ]
    resp = client.post("/predict", json={"readings": payload})
    assert resp.status_code == 200
    item = resp.json()["predictions"][0]
    assert item["prediction_status"] == "UNKNOWN_ZONE"
    assert item["expected_kwh"] is None


def test_anomalies_detects_persistent_spike_with_evidence(client: TestClient) -> None:
    payload = _sample_readings()
    # Inject a massive persistent spike across 3 consecutive intervals (rated max = 42.8 kWh)
    for row in payload:
        row["energy_kwh"] = 41.0

    resp = client.post("/anomalies", json={"readings": payload})
    assert resp.status_code == 200
    data = resp.json()
    assert data["summary"]["anomalies_detected"] == 3
    assert len(data["summary"]["events"]) == 1
    assert data["summary"]["events"][0]["zone_id"] == "ZONE-LAB-101"
    for item in data["results"]:
        assert item["anomaly_status"] == "ANOMALY"
        assert item["anomaly_detected"] is True
        assert item["persistence_intervals"] == 3
        assert len(item["evidence"]) > 0
        # Ensure wording never claims confirmed waste
        assert all("waste" not in line.lower() for line in item["evidence"])


def test_anomalies_single_hour_spike_is_candidate_not_anomaly(client: TestClient) -> None:
    payload = _sample_readings()
    payload[1]["energy_kwh"] = 41.0  # only middle hour spikes

    resp = client.post("/anomalies", json={"readings": payload})
    assert resp.status_code == 200
    statuses = [r["anomaly_status"] for r in resp.json()["results"]]
    assert statuses[1] == "CANDIDATE"
    assert resp.json()["summary"]["anomalies_detected"] == 0


def test_validate_endpoint_flags_invalid_row(client: TestClient) -> None:
    payload = _sample_readings()
    payload[0]["energy_kwh"] = -5.0  # impossible negative energy

    resp = client.post("/validate", json={"readings": payload})
    assert resp.status_code == 200
    data = resp.json()
    assert data["is_clean"] is False
    assert data["summary"]["counts_by_status"]["INVALID"] == 1


def test_empty_readings_returns_422_with_request_id(client: TestClient) -> None:
    resp = client.post("/predict", json={"readings": []})
    assert resp.status_code == 422
    data = resp.json()
    assert data["error"] == "validation_error"
    assert "request_id" in data


def test_service_unavailable_when_model_dir_empty(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("WATTWISE_MODEL_DIR", str(tmp_path))
    app = create_app()
    with TestClient(app) as c:
        health_resp = c.get("/health")
        assert health_resp.status_code == 200
        assert health_resp.json()["model_loaded"] is False

        pred_resp = c.post("/predict", json={"readings": _sample_readings()})
        assert pred_resp.status_code == 503
        assert pred_resp.json()["error"] == "http_error"


def test_disk_roundtrip_via_wattwise_model_dir(
    trained_bundle: ExpectedEnergyModel, tmp_path, monkeypatch: pytest.MonkeyPatch
) -> None:
    trained_bundle.save(tmp_path)
    monkeypatch.setenv("WATTWISE_MODEL_DIR", str(tmp_path))
    app = create_app()
    with TestClient(app) as c:
        resp = c.post("/predict", json={"readings": _sample_readings()})
        assert resp.status_code == 200
        assert resp.json()["model_version"] == trained_bundle.model_version