"""CLI script to generate and validate the WattWise synthetic dataset."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any


_ML_SERVICE_ROOT = Path(__file__).resolve().parents[1]
_REPO_ROOT = _ML_SERVICE_ROOT.parent
if str(_ML_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_ML_SERVICE_ROOT))

import pandas as pd

from app.data.dataset_validator import validate_dataset, validate_exported_csvs
from app.data.synthetic_config import (
    DEFAULT_SEED,
    ENERGY_READINGS_COLUMNS,
    FIRST_INTERVAL_END_UTC,
    GENERATOR_VERSION,
    GenerationConfig,
    INTERVENTIONS_COLUMNS,
    INTERVENTION_START_UTC,
    INTERVAL_MINUTES,
    LAST_BASELINE_END_UTC,
    LAST_INTERVAL_END_UTC,
    SCHEMA_VERSION,
    TIMEZONE_NAME,
    ZONES_METADATA_COLUMNS,
)
from app.data.synthetic_generator import generate_synthetic_dataset


def _format_bool_column_lowercase(df: pd.DataFrame, col: str) -> pd.DataFrame:
    out = df.copy()
    out[col] = out[col].map(lambda val: "true" if bool(val) else "false")
    return out


def _build_metadata_json(seed: int, summary: dict[str, Any]) -> dict[str, Any]:
    return {
        "is_synthetic": True,
        "data_classification": "SYNTHETIC_SIMULATED_DATA",
        "disclaimer": (
            "100% synthetic simulation dataset generated for WattWise development and testing. "
            "Not measured building data and not verified real-world energy savings."
        ),
        "generator_version": GENERATOR_VERSION,
        "schema_version": SCHEMA_VERSION,
        "random_seed": seed,
        "organization_id": "ORG-DEMO-EDU",
        "building_id": "BLD-ENG-01",
        "timezone": TIMEZONE_NAME,
        "interval_minutes": INTERVAL_MINUTES,
        "timestamp_convention": "INTERVAL_END_UTC",
        "period_boundaries_utc": {
            "first_interval_end_utc": FIRST_INTERVAL_END_UTC,
            "last_baseline_end_utc": LAST_BASELINE_END_UTC,
            "intervention_start_utc": INTERVENTION_START_UTC,
            "last_interval_end_utc": LAST_INTERVAL_END_UTC,
        },
        "csv_schemas": {
            "zones_metadata.csv": list(ZONES_METADATA_COLUMNS),
            "energy_readings.csv": list(ENERGY_READINGS_COLUMNS),
            "interventions.csv": list(INTERVENTIONS_COLUMNS),
        },
        "summary_statistics": summary,
    }


def _build_data_readme(seed: int, summary: dict[str, Any]) -> str:
    return f"""# WattWise Shared Synthetic Dataset

> **SYNTHETIC DATA NOTICE:** All records in this directory are **100% synthetic simulated data** generated for platform development and verification testing. They are **not** real building meter readings or verified real-world energy savings.

## Files Included

| File | Rows | Columns | Purpose |
| :--- | ---: | ---: | :--- |
| `zones_metadata.csv` | {summary['row_counts']['zones_metadata']} | {len(ZONES_METADATA_COLUMNS)} | Static organization, building, and 6 zone metadata definitions |
| `energy_readings.csv` | {summary['row_counts']['energy_readings']} | {len(ENERGY_READINGS_COLUMNS)} | Clean hourly (`VALID`) synthetic energy readings (`2025-01-01` to `2026-03-31` IST) |
| `interventions.csv` | {summary['row_counts']['interventions']} | {len(INTERVENTIONS_COLUMNS)} | Simulated intervention scenarios (`is_simulated=true`) |
| `dataset_metadata.json` | — | — | Machine-readable synthetic provenance, seed (`{seed}`), bounds, and statistics |

## Timestamp & Measurement Conventions

- **Timezone:** Building local timezone is `{TIMEZONE_NAME}` (`UTC+05:30`); timestamps are stored in UTC.
- **Interval-END Semantics:** Every `timestamp_utc` marks the **END** of its preceding `60`-minute measurement window (e.g., `2025-02-10T04:30:00Z` covers `09:00–10:00 IST`).
- **First interval-END:** `{FIRST_INTERVAL_END_UTC}` (`2025-01-01 00:00–01:00 IST`)
- **Intervention start (reporting start):** `{INTERVENTION_START_UTC}` (`2026-01-01 00:00–01:00 IST`)
- **Last interval-END:** `{LAST_INTERVAL_END_UTC}` (`2026-03-31 23:00–24:00 IST`)
- **Energy unit:** `energy_kwh` is total energy consumed over the preceding 60-minute interval in $\\text{{kWh}}$.
- **Occupancy:** `occupancy_count` is synthetic occupant headcount (not PIR motion counts).
- **Primary dataset quality:** All rows are clean `VALID` readings with zero missing values and zero duplicates.
"""


def write_and_validate_dataset(output_dir: Path, seed: int = DEFAULT_SEED) -> dict[str, Any]:
    """Generate CSVs, companion metadata, and validate files read back from disk."""
    cfg = GenerationConfig(seed=seed)
    dataset = generate_synthetic_dataset(cfg)

    in_mem_result = validate_dataset(
        dataset.zones_metadata,
        dataset.energy_readings,
        dataset.interventions,
        require_clean_primary=True,
    )
    if not in_mem_result.is_valid:
        raise ValueError(f"Generated dataset failed validation: {in_mem_result.errors}")

    output_dir.mkdir(parents=True, exist_ok=True)

    zones_path = output_dir / "zones_metadata.csv"
    readings_path = output_dir / "energy_readings.csv"
    interventions_path = output_dir / "interventions.csv"
    metadata_path = output_dir / "dataset_metadata.json"
    readme_path = output_dir / "README.md"

    dataset.zones_metadata.to_csv(zones_path, index=False, lineterminator="\n")
    _format_bool_column_lowercase(dataset.energy_readings, "is_holiday").to_csv(
        readings_path, index=False, lineterminator="\n"
    )
    _format_bool_column_lowercase(dataset.interventions, "is_simulated").to_csv(
        interventions_path, index=False, lineterminator="\n"
    )

    disk_result = validate_exported_csvs(output_dir)
    if not disk_result.is_valid:
        raise ValueError(f"Exported CSV validation failed: {disk_result.errors}")

    metadata = _build_metadata_json(seed=seed, summary=disk_result.summary)
    metadata_path.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    readme_path.write_text(_build_data_readme(seed=seed, summary=disk_result.summary), encoding="utf-8")

    return disk_result.summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate and validate WattWise synthetic dataset.")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help="Fixed random seed (default: 42)")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=_REPO_ROOT / "data" / "synthetic",
        help="Target output directory inside the WattWise repository",
    )
    args = parser.parse_args(argv)

    summary = write_and_validate_dataset(output_dir=args.output_dir, seed=args.seed)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
