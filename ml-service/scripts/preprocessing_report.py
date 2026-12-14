"""Dev tool: run Phase 5 preprocessing on the shared dataset and print what it did.

Shows the split sizes, how many rows may train the baseline model, and what was
excluded and why. Also saves the report as JSON in ml-service/artifacts/.

Run from ml-service:  python scripts/preprocessing_report.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import get_data_dir
from app.services.preprocessing import preprocess_readings


def main() -> None:
    data_dir = get_data_dir()
    readings = pd.read_csv(data_dir / "energy_readings.csv")
    zones = pd.read_csv(data_dir / "zones_metadata.csv")

    prepared = preprocess_readings(readings, zones)
    report = prepared.report

    print(f"Data folder: {data_dir}")
    print(f"Total rows (none deleted): {report['total_rows']:,}")
    print("\nRows by split:")
    for split, count in report["rows_by_split"].items():
        print(f"  {split:<11} {count:>8,}")
    print("\nRows by quality status:", report["rows_by_quality_status"])
    print(f"\nRows allowed to fit/tune/evaluate a model: {report['fit_eligible_rows']:,}")
    for split, count in report["fit_eligible_by_split"].items():
        print(f"  {split:<11} {count:>8,}")
    print("\nExcluded from fitting (reasons overlap):")
    for reason, count in report["excluded_from_fit"].items():
        print(f"  {reason:<48} {count:>8,}")
    print("\nDataset-level issues:", report["dataset_issues"] or "none")
    print("\nFeatures used:", ", ".join(prepared.feature_columns))

    out_dir = ROOT / "artifacts"
    out_dir.mkdir(exist_ok=True)
    out_path = out_dir / "preprocessing_report.json"
    out_path.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    print(f"\nSaved: {out_path}")


if __name__ == "__main__":
    main()
