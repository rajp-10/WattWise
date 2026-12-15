"""Convert API JSON payloads into DataFrames matching the frozen dataset schema."""

from __future__ import annotations

from typing import Any, Sequence

import numpy as np
import pandas as pd

from app.data.synthetic_config import ENERGY_READINGS_COLUMNS, INTERVAL_MINUTES


def readings_to_dataframe(records: Sequence[dict[str, Any]]) -> pd.DataFrame:
    """Turn a sequence of reading dicts into a DataFrame with exact ENERGY_READINGS_COLUMNS.

    For prediction requests where actual consumption or internal HVAC states are not
    provided by the caller, missing outcome columns receive safe defaults so
    ``validate_readings`` and ``build_features`` run cleanly without inventing energy.
    """
    if not records:
        return pd.DataFrame(columns=list(ENERGY_READINGS_COLUMNS))

    rows: list[dict[str, Any]] = []
    for raw in records:
        energy_val = raw.get("energy_kwh")
        rows.append(
            {
                "zone_id": raw.get("zone_id"),
                "timestamp_utc": raw.get("timestamp_utc"),
                "interval_minutes": raw.get("interval_minutes", INTERVAL_MINUTES),
                "energy_kwh": np.nan if energy_val is None else energy_val,
                "occupancy_count": raw.get("occupancy_count"),
                "schedule_state": raw.get("schedule_state") or "OCCUPIED_OPERATING",
                "hvac_mode": raw.get("hvac_mode") or "OFF",
                "equipment_state": raw.get("equipment_state") or "OFF",
                "lighting_state": raw.get("lighting_state") or "OFF",
                "outdoor_temp_c": raw.get("outdoor_temp_c"),
                "outdoor_humidity_pct": raw.get("outdoor_humidity_pct"),
                "indoor_temp_c": raw.get("indoor_temp_c"),
                "setpoint_temp_c": raw.get("setpoint_temp_c"),
                "is_holiday": raw.get("is_holiday", False),
                "data_quality_flag": raw.get("data_quality_flag") or "VALID",
            }
        )

    df = pd.DataFrame(rows)
    return df[list(ENERGY_READINGS_COLUMNS)]