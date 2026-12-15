# WattWise ML Service

FastAPI microservice for expected building-energy prediction, data-quality validation, persistence-based anomaly detection, and counterfactual energy savings verification with uncertainty quantification.

## 1. Overview & Synthetic Data Disclosure

All pre-trained artifacts and evaluation datasets bundled in this repository carry `data_classification = "SYNTHETIC_SIMULATED_DATA"`. The synthetic 6-zone campus dataset (`data/synthetic/`) models realistic hourly load profiles, weather sensitivity, occupancy schedules, and controlled conservation interventions for development and testing—it does not represent measurements from a live physical building.

Time and modeling conventions:
- **Timestamps:** ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SSZ`) using **interval-END** semantics (e.g. `2026-01-05T04:30:00Z` covers `09:00–10:00 Asia/Kolkata`).
- **Resolution:** Hourly (`interval_minutes = 60`), with `energy_kwh` representing total kWh consumed over the preceding interval.
- **Chronological Split:** 2025 is partitioned into train (`Jan–Aug`), validation (`Sep–Oct`), and test (`Nov–Dec`); `2026+` is reserved exclusively for reporting-period anomaly evaluation and savings verification.

## 2. Architecture & Directory Structure

```text
WattWise/
├── contracts/
│   └── ml-api.yaml                  # Exported OpenAPI 3.1 contract (synced with FastAPI)
├── data/
│   └── synthetic/                   # Synthetic CSV readings, zones metadata, interventions
└── ml-service/
    ├── Dockerfile                   # python:3.11-slim non-root container image
    ├── docker-compose.yml           # Single-service local/internal deployment (port 8000)
    ├── .dockerignore
    ├── requirements.txt
    ├── app/
    │   ├── main.py                  # FastAPI app factory, lifespan model loader, error handlers
    │   ├── api/
    │   │   ├── deps.py              # Model dependency injection (503 when unloaded)
    │   │   ├── routes.py            # HTTP endpoints (/health, /model/info, /validate, /predict, /anomalies, /savings)
    │   │   └── schemas.py           # Pydantic v2 request/response schemas
    │   ├── core/
    │   │   ├── config.py            # Dataset path resolution (WATTWISE_DATA_DIR)
    │   │   └── settings.py          # Model artifact path resolution (WATTWISE_MODEL_DIR)
    │   ├── data/                    # Synthetic generator, validation rules, time utils, feature engineering
    │   ├── models/                  # Baseline, training, predictor bundle, anomaly detection, savings M&V
    │   └── services/                # Payload conversion, preprocessing, anomaly & savings orchestration
    ├── artifacts/                   # Trained ExpectedEnergyModel bundle (model.joblib, model_metadata.json)
    ├── docs/
    │   ├── DATASET_GENERATION.md
    │   └── java-ml-integration.md   # Spring Boot <-> FastAPI integration contract
    ├── scripts/                     # Training, evaluation, and OpenAPI export CLIs
    └── tests/                       # Unit, service, API, and contract tests (pytest)
```

## 3. Implemented Endpoints

| Method & Path | Tag | Purpose |
| :--- | :--- | :--- |
| `GET /health` | `system` | Service readiness, loaded `model_version`, `data_classification`, and available zones |
| `GET /model/info` | `system` | Per-zone selected algorithm, test MAE improvement, and regime residual scales |
| `POST /validate` | `pipeline` | Non-mutating row-level (`VALID`, `ESTIMATED`, `SUSPECT`, `INVALID`, `MISSING`) and dataset validation |
| `POST /predict` | `inference` | Counterfactual `expected_kwh` and `residual_scale_kwh` per interval (actual `energy_kwh` optional) |
| `POST /anomalies` | `inference` | Persistence-filtered residual anomaly detection with plain-language `evidence` |
| `POST /savings` | `inference` | IPMVP-style avoided energy (`expected_kwh - actual_kwh`) with autocorrelation-adjusted CI bounds |

All requests accept an optional `X-Request-ID` header (echoed in response headers and JSON `request_id`), and errors return a uniform envelope (`request_id`, `error`, `detail`).

## 4. Local Development Setup

Run commands from `ml-service/`:

```bash
# 1. Create and activate virtual environment
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. (Optional) Train / refresh model artifacts
python scripts/train_model.py

# 4. Run counterfactual savings verification on the reporting period
python scripts/evaluate_savings.py

# 5. Start the FastAPI server
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Interactive OpenAPI docs are available at `http://127.0.0.1:8000/docs` while running locally.

### Environment Variables
- `WATTWISE_MODEL_DIR`: Directory containing `model.joblib` and `model_metadata.json` (defaults to `ml-service/artifacts`).
- `WATTWISE_DATA_DIR`: Directory containing synthetic CSVs for offline scripts/tests (defaults to `data/synthetic`).

## 5. Docker Deployment

Build and run via Docker Compose from `ml-service/`:

```bash
docker compose up --build
```

Or build and run directly with Docker:

```bash
docker build -t wattwise-ml:latest .
docker run --rm -p 8000:8000 --name wattwise-ml wattwise-ml:latest
```

The container runs as non-root user `wattwise`, exposes port `8000`, sets `WATTWISE_ARTIFACT_DIR=/app/artifacts` and `WATTWISE_MODEL_DIR=/app/artifacts`, and defines a built-in Python `HEALTHCHECK` against `http://127.0.0.1:8000/health`.

## 6. Testing & OpenAPI Contract Verification

Run the full test suite (including FastAPI `TestClient` and OpenAPI contract sync checks) from `ml-service/`:

```bash
python -m pytest -q
```

If API schemas or routes change, regenerate `contracts/ml-api.yaml` and re-run `tests/test_contract.py`:

```bash
python scripts/export_openapi.py
python -m pytest tests/test_contract.py -q
```
