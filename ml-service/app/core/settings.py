"""Runtime settings read from environment variables (no secrets live here).

Keeping every path in one place means the same code works on a laptop, in the
tests and inside Docker: only the environment variable changes.
"""

from __future__ import annotations

import os
from pathlib import Path

ML_SERVICE_ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR_ENV = "WATTWISE_MODEL_DIR"


def get_model_dir() -> Path:
    """Folder holding ``model.joblib`` and ``model_metadata.json``.

    ``WATTWISE_MODEL_DIR`` if set and non-empty, otherwise ``<ml-service>/artifacts``.
    """
    env = os.environ.get(MODEL_DIR_ENV, "").strip()
    if env:
        return Path(env).expanduser().resolve()
    return ML_SERVICE_ROOT / "artifacts"
