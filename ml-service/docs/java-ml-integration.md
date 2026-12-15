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

## 4. Standard Error Envelope (`400`, `422`, `503`)
All non-2xx responses from FastAPI return:
```json
{
  "request_id": "correlation-id-from-header",
  "error": "validation_error | bad_request | http_error",
  "detail": "..."
}