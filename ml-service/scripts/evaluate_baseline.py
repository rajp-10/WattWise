"""Dev tool: fit the Phase 6 statistical baseline and report how good it is.

1. Fit on the TRAIN split (Jan-Aug 2025) and score VALIDATION and TEST per zone.
2. Save the fitted baseline + metrics as JSON in ml-service/artifacts/ (git-ignored).
3. Print a clearly labelled DIAGNOSTIC on the reporting period, to show why a
   weather-blind baseline must not be used as the savings method (Phase 11 will).

Run from ml-service:  python scripts/evaluate_baseline.py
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
from app.models.baseline import HistoricalMedianBaseline
from app.models.evaluation import evaluate_predictions
from app.services.preprocessing import FIT_SPLITS, preprocess_readings

pd.set_option("display.width", 200)
pd.set_option("display.max_columns", 20)


def main() -> None:
    data_dir = get_data_dir()
    readings = pd.read_csv(data_dir / "energy_readings.csv")
    zones = pd.read_csv(data_dir / "zones_metadata.csv")
    prepared = preprocess_readings(readings, zones)

    X_train, y_train, meta_train = prepared.fit_data(["train"])
    baseline = HistoricalMedianBaseline().fit(X_train, y_train, meta_train)
    print(f"Baseline fitted on {baseline.fit_summary_['rows_used']:,} train rows "
          f"({baseline.history_start_local_:%Y-%m-%d} to {baseline.history_end_local_:%Y-%m-%d}).")
    print("Groups with enough history:", baseline.fit_summary_["groups_with_enough_history"])

    metrics: dict[str, dict] = {}
    for split in ("validation", "test"):
        X, y, meta = prepared.fit_data([split])
        pred = baseline.predict(X, meta, require_out_of_sample=True)
        table = evaluate_predictions(y, pred["expected_kwh"], meta["zone_id"])
        print(f"\n=== {split.upper()} ===  levels used: {pred['fallback_level'].value_counts().to_dict()}")
        print(table.round(3).to_string())
        metrics[split] = json.loads(table.to_json(orient="index"))

    # Diagnostic only: refit on all 2025 and look at the reporting period.
    X_all, y_all, meta_all = prepared.fit_data(list(FIT_SPLITS))
    final = HistoricalMedianBaseline().fit(X_all, y_all, meta_all)
    X_rep, y_rep, meta_rep = prepared.scoring_data(["reporting"])
    pred_rep = final.predict(X_rep, meta_rep, require_out_of_sample=True)
    diag = pd.DataFrame({"zone_id": meta_rep["zone_id"], "actual_kwh": y_rep, "expected_kwh": pred_rep["expected_kwh"]})
    diag = diag.groupby("zone_id").sum()
    diag["apparent_saving_pct"] = 100 * (diag["expected_kwh"] - diag["actual_kwh"]) / diag["expected_kwh"]
    print("\n=== DIAGNOSTIC ONLY: reporting period (Jan-Mar 2026) vs the simple baseline ===")
    print(diag.round(2).to_string())
    print("Control zones should show ~0%. Large values there mean the baseline ignores weather/season,")
    print("so it is a benchmark to beat, NOT the savings method.")

    out_dir = ROOT / "artifacts"
    out_dir.mkdir(exist_ok=True)
    (out_dir / "baseline.json").write_text(json.dumps(baseline.to_dict(), indent=2), encoding="utf-8")
    (out_dir / "baseline_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"\nSaved: {out_dir / 'baseline.json'} and {out_dir / 'baseline_metrics.json'}")


if __name__ == "__main__":
    main()
