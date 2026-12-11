"""Core configuration helpers for the WattWise ML service."""

from __future__ import annotations

import os
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[3]


def get_data_dir() -> Path:
    """Return the synthetic data directory from WATTWISE_DATA_DIR or repo default."""
    env_dir = os.environ.get("WATTWISE_DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    return _REPO_ROOT / "data" / "synthetic"
