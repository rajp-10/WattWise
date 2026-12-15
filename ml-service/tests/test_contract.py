"""Verify that contracts/ml-api.yaml stays synchronized with the FastAPI OpenAPI schema."""

from __future__ import annotations

import json
from pathlib import Path

from app.main import app

REPO_ROOT = Path(__file__).resolve().parents[2]
CONTRACT_PATH = REPO_ROOT / "contracts" / "ml-api.yaml"


def test_ml_api_contract_exists_and_matches_fastapi_routes() -> None:
    assert CONTRACT_PATH.is_file(), "Run scripts/export_openapi.py to generate contracts/ml-api.yaml"
    raw = CONTRACT_PATH.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore

        loaded = yaml.safe_load(raw)
    except ImportError:
        loaded = json.loads(raw)

    
    live = app.openapi()
    assert set(loaded["paths"].keys()) == set(live["paths"].keys())
    for required_path in ("/health", "/model/info", "/validate", "/predict", "/anomalies"):
        assert required_path in loaded["paths"]
