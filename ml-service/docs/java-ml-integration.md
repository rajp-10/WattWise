# WattWise Java Backend ↔ Python ML Service Integration Contract (Phase 10)

## 1. Architecture & Security Boundary
- **Call Direction:** `React (5173)` → `Spring Boot (8080)` → `Python FastAPI ML Service (8000)`
- **Authentication & RBAC:** Handled strictly by Spring Boot (JWT + roles `ADMIN`, `OPERATOR`, `ANALYST`, `VIEWER`). The Python ML service runs on the internal network (`http://localhost:8000` in dev, `http://ml-service:8000` in Docker) and does **not** verify user JWTs or trigger equipment control.
- **Input Validation:** FastAPI validates all payloads via Pydantic v2 (`422` on schema errors) and domain quality checks (`MISSING`, `INVALID`, `SUSPECT`, `ESTIMATED`, `VALID`).

## 2. Shared Conventions (Frozen)
| Rule | Specification |
| :--- | :--- |
| **Timestamp Format** | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SSZ`), **interval-END** convention (e.g., `2026-01-05T04:30:00Z` covers `09:00–10:00 Asia/Kolkata`) |
| **Interval Duration** | `60` minutes (`interval_minutes = 60`) |
| **Energy Unit** | `energy_kwh` = total kWh consumed over the preceding 60-minute interval (not instantaneous kW) |
| **Weather Units** | `outdoor_temp_c` (°C), `outdoor_humidity_pct` (0–100%) |
| **Occupancy** | `occupancy_count` (non-negative integer headcount) |
| **Correlation ID** | Spring Boot forwards `X-Request-ID`; FastAPI echoes `X-Request-ID` in response headers and JSON body (`request_id`) |

## 3. Endpoints & Recommended Spring Boot Timeouts
| Method & Path | Purpose | Recommended Java Client Timeout | Max Batch Size |
| :--- | :--- | :--- | :--- |
| `GET /health` | Readiness & loaded `model_version` check | `2s` connect / `3s` read | — |
| `GET /model/info` | Per-zone selected algorithm & residual scale metadata | `2s` connect / `3s` read | — |
| `POST /validate` | Data-quality audit before or after ingestion | `3s` connect / `10s` read | `20,000` readings |
| `POST /predict` | Counterfactual expected kWh (`expected_kwh`) | `3s` connect / `10s` read | `20,000` readings |
| `POST /anomalies` | Persistence-based anomaly detection + plain-language `evidence` | `3s` connect / `15s` read | `20,000` readings |
| `POST /savings` | Counterfactual avoided energy (`expected_kwh - actual_kwh`) with uncertainty CI | `3s` connect / `15s` read | `20,000` readings |

## 4. Standard Error Envelope (`400`, `422`, `503`)
All non-2xx responses from FastAPI return:
```json
{
  "request_id": "correlation-id-from-header",
  "error": "validation_error | bad_request | http_error",
  "detail": "..."
}
```

## 5. Counterfactual Savings Verification (`POST /savings`)

Evaluates reporting-period readings against counterfactual baseline predictions (`expected_kwh`) and computes serial-correlation-adjusted uncertainty intervals per zone and across the portfolio. Intervals are scoreable only when `data_quality` is `VALID` or `ESTIMATED`, `prediction_status == "OK"`, and both `energy_kwh` and `expected_kwh` are non-null.

### Request (`SavingsRequest`)
- `readings`: Required array of `ReadingInput` (`1` to `20,000` items).
- `confidence_level`: Optional float in `[0.50, 0.999)` (default `0.90`).
- `min_scoreable_intervals`: Optional integer `>= 1` (default `24`).
- `autocorrelation_rho`: Optional float in `[0.0, 0.90]` (default `0.45`).

```json
{
  "readings": [
    {
      "zone_id": "ZONE-LAB-101",
      "timestamp_utc": "2026-01-05T04:30:00Z",
      "interval_minutes": 60,
      "energy_kwh": 10.5,
      "occupancy_count": 32,
      "outdoor_temp_c": 22.0,
      "outdoor_humidity_pct": 55.0,
      "is_holiday": false
    }
  ],
  "confidence_level": 0.9,
  "min_scoreable_intervals": 24,
  "autocorrelation_rho": 0.45
}
```

### Response (`SavingsResponse`)
- `status` values (per zone and portfolio): `VERIFIED_SAVINGS` (`lower_bound_kwh > 0`), `INCREASED_USAGE` (`upper_bound_kwh < 0`), `INCONCLUSIVE` (`0` inside CI), or `INSUFFICIENT_DATA` (`scoreable_intervals < min_scoreable_intervals`, where bounds and uncertainty fields are `null`).

```json
{
  "request_id": "req-savings-001",
  "model_version": "1.0.0+fd346676",
  "data_classification": "SYNTHETIC_SIMULATED_DATA",
  "dataset_issues": [],
  "portfolio": {
    "total_zones": 1,
    "scoreable_zones": 1,
    "scoreable_intervals": 24,
    "actual_kwh": 240.0,
    "expected_kwh": 320.0,
    "savings_kwh": 80.0,
    "savings_pct": 25.0,
    "uncertainty_kwh": 6.69,
    "lower_bound_kwh": 73.31,
    "upper_bound_kwh": 86.69,
    "fractional_savings_uncertainty_pct": 8.36,
    "confidence_level": 0.9,
    "status": "VERIFIED_SAVINGS",
    "config": {
      "confidence_level": 0.9,
      "min_scoreable_intervals": 24,
      "autocorrelation_rho": 0.45
    }
  },
  "zones": [
    {
      "zone_id": "ZONE-LAB-101",
      "total_intervals": 24,
      "scoreable_intervals": 24,
      "excluded_intervals": 0,
      "actual_kwh": 240.0,
      "expected_kwh": 320.0,
      "savings_kwh": 80.0,
      "savings_pct": 25.0,
      "uncertainty_kwh": 6.69,
      "lower_bound_kwh": 73.31,
      "upper_bound_kwh": 86.69,
      "fractional_savings_uncertainty_pct": 8.36,
      "confidence_level": 0.9,
      "status": "VERIFIED_SAVINGS",
      "summary": "Verified savings of 80.00 kWh (25.0%), 90% CI [73.31, 86.69] kWh."
    }
  ]
}
```