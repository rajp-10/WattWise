"""Export the FastAPI OpenAPI specification to contracts/ml-api.yaml (Phase 10)."""

from __future__ import annotations

import json
from pathlib import Path
import sys

ML_SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ML_SERVICE_ROOT.parent
if str(ML_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(ML_SERVICE_ROOT))

from app.main import create_app


def main() -> None:
    app = create_app(load_on_startup=False)
    schema = app.openapi()
    schema["servers"] = [
        {
            "url": "http://localhost:8000",
            "description": "Local Python ML service (internal network only; called by Spring Boot)",
        }
    ]

    contracts_dir = REPO_ROOT / "contracts"
    contracts_dir.mkdir(parents=True, exist_ok=True)

    yaml_path = contracts_dir / "ml-api.yaml"
    try:
        import yaml  # type: ignore

        yaml_path.write_text(
            yaml.safe_dump(schema, sort_keys=False, allow_unicode=True),
            encoding="utf-8",
        )
        print(f"Exported OpenAPI YAML contract to {yaml_path}")
    except ImportError:
        yaml_path.write_text(json.dumps(schema, indent=2), encoding="utf-8")
        print(f"Exported OpenAPI contract (JSON-compatible YAML) to {yaml_path}")


if __name__ == "__main__":
    main()