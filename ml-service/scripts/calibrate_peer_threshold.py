"""Dev tool: calibrate the peer-outlier threshold across several random seeds.

Runs the generator for each seed, validates the CLEAN dataset with flagging
switched off, and reports the worst robust z-score seen. The default
`peer_z_threshold` in ValidationThresholds should sit comfortably above it.

Run from ml-service:  python scripts/calibrate_peer_threshold.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.data.synthetic_config import GenerationConfig
from app.data.synthetic_generator import generate_synthetic_dataset
from app.data.validation import ValidationThresholds, validate_readings

SEEDS = [1, 7, 13, 42, 99, 123, 2024, 31415]
MARGIN = 1.3  # keep 30% headroom above the worst clean row seen
NEVER_FLAG = ValidationThresholds(peer_z_threshold=1e9)  # measure only, flag nothing


def main() -> None:
    worst = 0.0
    for seed in SEEDS:
        ds = generate_synthetic_dataset(GenerationConfig(seed=seed))
        report = validate_readings(ds.energy_readings, ds.zones_metadata, NEVER_FLAG)
        z = report.summary["peer_outlier_diagnostics"]["max_robust_z"]
        worst = max(worst, z)
        print(f"seed={seed:>6}  max robust z = {z:.4f}")

    suggested = math.ceil(worst * MARGIN * 2) / 2  # round up to nearest 0.5
    print(f"\nWorst clean z across {len(SEEDS)} seeds: {worst:.4f}")
    print(f"Suggested peer_z_threshold (x{MARGIN} margin): {suggested}")


if __name__ == "__main__":
    main()