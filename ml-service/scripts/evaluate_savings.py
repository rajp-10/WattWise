"""CLI script to run Phase 11 counterfactual savings verification on reporting-period data."""

from __future__ import annotations

import json
from pathlib import Path
import sys

import pandas as pd

ML_SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ML_SERVICE_ROOT.parent
if str(ML_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_ROOT))

from app.core.config import get_data_dir
from app.core.settings import get_model_dir
from app.models.predictor import ExpectedEnergyModel, clean_for_json
from app.services.savings_service import evaluate_savings

REPORTING_START_UTC = "2026-01-01T00:00:00Z"


def _resolve_input_paths() -> tuple[Path, Path, Path]:
    data_dir = get_data_dir()
    readings_path = data_dir / "energy_readings.csv"
    if not readings_path.is_file():
        readings_path = REPO_ROOT / "data" / "energy_readings.csv"

    zones_path = data_dir / "zones_metadata.csv"
    if not zones_path.is_file():
        zones_path = data_dir / "zones.csv"
    if not zones_path.is_file():
        zones_path = REPO_ROOT / "data" / "zones.csv"

    model_dir = get_model_dir()
    return readings_path, zones_path, model_dir


def main() -> None:
    readings_path, zones_path, model_dir = _resolve_input_paths()

    readings_df = pd.read_csv(readings_path)
    zones_df = pd.read_csv(zones_path)
    bundle = ExpectedEnergyModel.load(model_dir)

    ts_utc = pd.to_datetime(readings_df["timestamp_utc"], format="ISO8601", utc=True)
    reporting_df = readings_df[ts_utc >= pd.Timestamp(REPORTING_START_UTC)].copy()

    result = evaluate_savings(reporting_df, bundle, zones_df=zones_df)
    output = clean_for_json(
        {
            "model_version": result["model_version"],
            "data_classification": result["data_classification"],
            "portfolio": result["portfolio"],
            "zones": result["zones"],
        }
    )
    print(json.dumps(output, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
