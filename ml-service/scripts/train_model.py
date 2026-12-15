"""Train the per-zone expected-energy models and save them to the model folder.

Run from ml-service:   python scripts/train_model.py

Reads the shared dataset (data/synthetic by default, or WATTWISE_DATA_DIR), trains one
model per zone on 2025 data only, and writes model.joblib + model_metadata.json to
WATTWISE_MODEL_DIR (default: ml-service/artifacts, which Git ignores).
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import get_data_dir
from app.core.settings import get_model_dir
from app.models.training import TrainingConfig, summarize_training, train_expected_energy_models
from app.services.preprocessing import preprocess_readings

pd.set_option("display.width", 220)
pd.set_option("display.max_columns", 30)


def read_data_classification(data_dir: Path) -> str | None:
    meta_path = data_dir / "dataset_metadata.json"
    if meta_path.is_file():
        return json.loads(meta_path.read_text(encoding="utf-8")).get("data_classification")
    return None


def main() -> None:
    data_dir = get_data_dir()
    model_dir = get_model_dir()
    readings = pd.read_csv(data_dir / "energy_readings.csv")
    zones = pd.read_csv(data_dir / "zones_metadata.csv")

    prepared = preprocess_readings(readings, zones)
    print(f"Data: {data_dir}  ({prepared.report['fit_eligible_rows']:,} rows allowed for fitting)")

    started = time.time()
    result = train_expected_energy_models(
        prepared, zones, TrainingConfig(), data_classification=read_data_classification(data_dir)
    )
    print(f"Trained {len(result.model.zone_ids)} zones in {time.time() - started:.0f}s. "
          f"Model version: {result.model.model_version}")

    print("\n=== Candidate comparison (MAE in kWh; lower is better) ===")
    print(summarize_training(result.metadata).round(3).to_string())
    print("\nSelection uses VALIDATION only; the test columns are reported afterwards, honestly.")

    result.model.save(model_dir)
    print(f"\nSaved model.joblib and model_metadata.json to {model_dir}")

    # Diagnostic (NOT used for selection): the control-zone check on the reporting period.
    X_rep, y_rep, meta_rep = prepared.scoring_data(["reporting"])
    expected = result.model.predict(X_rep, meta_rep)["expected_kwh"]
    diag = pd.DataFrame({"zone": meta_rep["zone_id"], "actual_kwh": y_rep, "expected_kwh": expected})
    diag = diag.groupby("zone").sum()
    diag["apparent_saving_pct"] = 100 * (diag["expected_kwh"] - diag["actual_kwh"]) / diag["expected_kwh"]
    print("\n=== DIAGNOSTIC: reporting period (Jan-Mar 2026) vs expected, final models ===")
    print(diag.round(2).to_string())
    print("Zones without an intervention should be close to 0%. This table is never used to pick a model.")
    print("The official savings method (with uncertainty) comes in Phase 11.")


if __name__ == "__main__":
    main()
