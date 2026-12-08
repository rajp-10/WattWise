"""Standalone validator and summary calculator for WattWise synthetic datasets."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from app.data.synthetic_config import (
    ENERGY_READINGS_COLUMNS,
    EXPECTED_HOURS_PER_ZONE,
    EXPECTED_TOTAL_READINGS,
    EXPECTED_ZONE_COUNT,
    FIRST_INTERVAL_END_UTC,
    INTERVENTIONS_COLUMNS,
    INTERVENTION_START_UTC,
    INTERVAL_MINUTES,
    LAST_INTERVAL_END_UTC,
    TIMEZONE_NAME,
    VALID_DATA_QUALITY_FLAGS,
    VALID_EQUIPMENT_STATES,
    VALID_HVAC_MODES,
    VALID_LIGHTING_STATES,
    VALID_SCHEDULE_STATES,
    VALID_ZONE_TYPES,
    ZONES_METADATA_COLUMNS,
)


_IST_INTERVAL_END_UTC_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:30:00Z$")


@dataclass(frozen=True)
class ValidationResult:
    """Result of validating all three dataset tables."""

    is_valid: bool
    errors: tuple[str, ...]
    summary: dict[str, Any]


def _normalize_bool_series(series: pd.Series) -> pd.Series:
    if pd.api.types.is_bool_dtype(series):
        return series
    mapped = series.astype(str).str.strip().str.lower().map({"true": True, "false": False})
    return mapped


def validate_dataset(
    zones_df: pd.DataFrame,
    readings_df: pd.DataFrame,
    interventions_df: pd.DataFrame,
    *,
    require_clean_primary: bool = True,
    expected_total_readings: int | None = EXPECTED_TOTAL_READINGS,
    expected_hours_per_zone: int | None = EXPECTED_HOURS_PER_ZONE,
    expected_first_utc: str = FIRST_INTERVAL_END_UTC,
    expected_last_utc: str = LAST_INTERVAL_END_UTC,
    expected_timezone: str = TIMEZONE_NAME,
) -> ValidationResult:
    """Validate schemas, constraints, interval-END alignment, continuity, and quality rules."""
    errors: list[str] = []

    # 1. Exact column names and order.
    if tuple(zones_df.columns) != ZONES_METADATA_COLUMNS:
        errors.append(
            f"zones_metadata columns mismatch: expected {ZONES_METADATA_COLUMNS}, got {tuple(zones_df.columns)}"
        )
    if tuple(readings_df.columns) != ENERGY_READINGS_COLUMNS:
        errors.append(
            f"energy_readings columns mismatch: expected {ENERGY_READINGS_COLUMNS}, got {tuple(readings_df.columns)}"
        )
    if tuple(interventions_df.columns) != INTERVENTIONS_COLUMNS:
        errors.append(
            f"interventions columns mismatch: expected {INTERVENTIONS_COLUMNS}, got {tuple(interventions_df.columns)}"
        )
    if errors:
        return ValidationResult(is_valid=False, errors=tuple(errors), summary={})

    # 2. zones_metadata validation.
    if len(zones_df) == 0:
        errors.append("zones_metadata has 0 rows.")
    if expected_total_readings is not None and len(zones_df) != EXPECTED_ZONE_COUNT:
        errors.append(f"Expected {EXPECTED_ZONE_COUNT} zones, got {len(zones_df)}.")
    if zones_df.isna().any().any():
        errors.append("zones_metadata contains missing values.")
    if zones_df["zone_id"].duplicated().any():
        errors.append("Duplicate zone_id found in zones_metadata.")
    if not zones_df["zone_type"].isin(VALID_ZONE_TYPES).all():
        errors.append("Invalid zone_type values in zones_metadata.")
    if not (zones_df["timezone"] == expected_timezone).all():
        errors.append(f"All zones must use timezone {expected_timezone!r}.")
    if (zones_df["floor_area_sqm"] <= 0).any():
        errors.append("zones_metadata.floor_area_sqm must be > 0.")
    if (zones_df["max_occupancy"] < 0).any():
        errors.append("zones_metadata.max_occupancy must be >= 0.")
    for cap_col in ("rated_hvac_kw", "rated_lighting_kw", "rated_equipment_kw"):
        if (zones_df[cap_col] < 0).any():
            errors.append(f"zones_metadata.{cap_col} must be >= 0.")

    # 3. Missing values and quality flag rules on energy_readings.
    missing_per_col = {col: int(readings_df[col].isna().sum()) for col in readings_df.columns}
    if not readings_df["data_quality_flag"].isin(VALID_DATA_QUALITY_FLAGS).all():
        errors.append("Invalid data_quality_flag value in energy_readings.")

    if require_clean_primary:
        total_missing = sum(missing_per_col.values())
        if total_missing > 0:
            errors.append(f"Primary clean dataset must have 0 missing values, found {missing_per_col}.")
        if not (readings_df["data_quality_flag"] == "VALID").all():
            errors.append("Primary clean dataset must contain only VALID readings.")
    else:
        # Phase 2 data quality rules for future fixtures.
        missing_meter_mask = readings_df["data_quality_flag"] == "MISSING_METER_READ"
        if missing_meter_mask.any() and readings_df.loc[missing_meter_mask, "energy_kwh"].notna().any():
            errors.append("MISSING_METER_READ rows must have NULL energy_kwh.")
        valid_or_est_mask = readings_df["data_quality_flag"].isin(["VALID", "ESTIMATED"])
        for req_col in ("energy_kwh", "occupancy_count", "outdoor_temp_c"):
            if readings_df.loc[valid_or_est_mask, req_col].isna().any():
                errors.append(f"VALID/ESTIMATED rows cannot have NULL {req_col}.")

    # 4. Row counts & duplicates.
    if expected_total_readings is not None and len(readings_df) != expected_total_readings:
        errors.append(
            f"Expected {expected_total_readings} total readings, got {len(readings_df)}."
        )
    duplicate_count = int(readings_df.duplicated(subset=["zone_id", "timestamp_utc"]).sum())
    if duplicate_count > 0:
        errors.append(f"Found {duplicate_count} duplicate (zone_id, timestamp_utc) rows.")

    # 5. Foreign keys and categorical enums.
    valid_zones = set(zones_df["zone_id"])
    if not readings_df["zone_id"].isin(valid_zones).all():
        errors.append("energy_readings contains unknown zone_id values.")
    if not (readings_df["interval_minutes"] == INTERVAL_MINUTES).all():
        errors.append(f"All readings must have interval_minutes == {INTERVAL_MINUTES}.")
    if not readings_df["schedule_state"].isin(VALID_SCHEDULE_STATES).all():
        errors.append("Invalid schedule_state values in energy_readings.")
    if not readings_df["hvac_mode"].isin(VALID_HVAC_MODES).all():
        errors.append("Invalid hvac_mode values in energy_readings.")
    if not readings_df["equipment_state"].isin(VALID_EQUIPMENT_STATES).all():
        errors.append("Invalid equipment_state values in energy_readings.")
    if not readings_df["lighting_state"].dropna().isin(VALID_LIGHTING_STATES).all():
        errors.append("Invalid lighting_state values in energy_readings.")

    is_holiday_norm = _normalize_bool_series(readings_df["is_holiday"])
    if is_holiday_norm.isna().any():
        errors.append("Invalid boolean values in energy_readings.is_holiday.")

    # 6. Timestamp format, interval-END alignment, range, and continuity per zone.
    ts_str = readings_df["timestamp_utc"].astype(str)
    if expected_timezone == "Asia/Kolkata":
        bad_format = ~ts_str.str.match(_IST_INTERVAL_END_UTC_RE)
        if bad_format.any():
            errors.append("All Asia/Kolkata interval-END UTC timestamps must end with ':30:00Z'.")

    ts_parsed = pd.to_datetime(ts_str, format="%Y-%m-%dT%H:%M:%SZ", utc=True, errors="coerce")
    if ts_parsed.isna().any():
        errors.append("Failed to parse some timestamp_utc values as ISO-8601 UTC.")
    else:
        min_ts_str = ts_parsed.min().strftime("%Y-%m-%dT%H:%M:%SZ")
        max_ts_str = ts_parsed.max().strftime("%Y-%m-%dT%H:%M:%SZ")
        if min_ts_str != expected_first_utc:
            errors.append(f"Expected min timestamp_utc {expected_first_utc}, got {min_ts_str}.")
        if max_ts_str != expected_last_utc:
            errors.append(f"Expected max timestamp_utc {expected_last_utc}, got {max_ts_str}.")

        # Verify timezone conversion aligns to exact local hourly boundaries (:00:00+05:30).
        local_end = ts_parsed.dt.tz_convert(ZoneInfo(expected_timezone))
        if ((local_end.dt.minute != 0) | (local_end.dt.second != 0)).any():
            errors.append(f"Interval-END timestamps do not align to exact local hours in {expected_timezone}.")

        # Per-zone continuity & count check.
        tmp = pd.DataFrame({"zone_id": readings_df["zone_id"], "ts": ts_parsed})
        for zid, grp in tmp.groupby("zone_id", sort=True):
            if expected_hours_per_zone is not None and len(grp) != expected_hours_per_zone:
                errors.append(
                    f"Zone {zid} has {len(grp)} rows; expected {expected_hours_per_zone}."
                )
            sorted_ts = grp["ts"].sort_values()
            diffs = sorted_ts.diff().dropna()
            if not (diffs == pd.Timedelta(minutes=INTERVAL_MINUTES)).all():
                errors.append(f"Timestamp continuity gap or non-60-min spacing in zone {zid}.")

    # 7. Numeric bounds: occupancy, energy vs rated capacity, humidity.
    zone_limits = zones_df.set_index("zone_id")
    max_occ_map = readings_df["zone_id"].map(zone_limits["max_occupancy"])
    total_rated_map = readings_df["zone_id"].map(
        zone_limits["rated_hvac_kw"] + zone_limits["rated_lighting_kw"] + zone_limits["rated_equipment_kw"]
    )

    occ_valid = readings_df["occupancy_count"].dropna()
    if (occ_valid < 0).any() or (occ_valid % 1 != 0).any():
        errors.append("occupancy_count must be a non-negative integer.")
    if (readings_df["occupancy_count"] > max_occ_map).any():
        errors.append("occupancy_count exceeds zone max_occupancy.")

    energy_valid = readings_df["energy_kwh"].dropna()
    if (energy_valid < 0).any():
        errors.append("energy_kwh must be >= 0.")
    max_energy_map = total_rated_map * (readings_df["interval_minutes"] / 60.0)
    if (readings_df["energy_kwh"] > max_energy_map + 1e-6).any():
        errors.append("energy_kwh exceeds total rated zone capacity for the interval.")

    hum_valid = readings_df["outdoor_humidity_pct"].dropna()
    if ((hum_valid < 0) | (hum_valid > 100)).any():
        errors.append("outdoor_humidity_pct must be within [0, 100].")

    # 8. Interventions validation.
    if len(interventions_df) > 0:
        if not interventions_df["zone_id"].isin(valid_zones).all():
            errors.append("interventions contains unknown zone_id values.")
        if interventions_df["intervention_id"].duplicated().any():
            errors.append("Duplicate intervention_id in interventions.")
        is_sim_norm = _normalize_bool_series(interventions_df["is_simulated"])
        if is_sim_norm.isna().any() or not is_sim_norm.all():
            errors.append("All interventions must have is_simulated == true.")
        iv_starts = pd.to_datetime(
            interventions_df["start_timestamp_utc"], format="%Y-%m-%dT%H:%M:%SZ", utc=True, errors="coerce"
        )
        if iv_starts.isna().any():
            errors.append("Invalid start_timestamp_utc in interventions.")
        elif not (interventions_df["start_timestamp_utc"] == INTERVENTION_START_UTC).all():
            # Allow custom configs if needed, but flag non-aligned format.
            if not interventions_df["start_timestamp_utc"].astype(str).str.match(_IST_INTERVAL_END_UTC_RE).all():
                errors.append("Intervention start_timestamp_utc must match interval-END UTC format.")

    summary = compute_dataset_summary(zones_df, readings_df, interventions_df)
    return ValidationResult(is_valid=len(errors) == 0, errors=tuple(errors), summary=summary)


def compute_dataset_summary(
    zones_df: pd.DataFrame,
    readings_df: pd.DataFrame,
    interventions_df: pd.DataFrame,
) -> dict[str, Any]:
    """Compute actual summary statistics directly from the dataset DataFrames."""
    ts_parsed = pd.to_datetime(readings_df["timestamp_utc"], format="%Y-%m-%dT%H:%M:%SZ", utc=True)
    missing_per_col = {col: int(readings_df[col].isna().sum()) for col in readings_df.columns}
    duplicate_count = int(readings_df.duplicated(subset=["zone_id", "timestamp_utc"]).sum())

    energy = readings_df["energy_kwh"]
    occ = readings_df["occupancy_count"]

    zone_stats: dict[str, dict[str, Any]] = {}
    for zid, grp in readings_df.groupby("zone_id", sort=True):
        base_grp = grp[grp["timestamp_utc"] < INTERVENTION_START_UTC]
        rep_grp = grp[grp["timestamp_utc"] >= INTERVENTION_START_UTC]
        zone_stats[str(zid)] = {
            "row_count": int(len(grp)),
            "total_kwh": round(float(grp["energy_kwh"].sum()), 4),
            "min_kwh": round(float(grp["energy_kwh"].min()), 4),
            "max_kwh": round(float(grp["energy_kwh"].max()), 4),
            "mean_kwh": round(float(grp["energy_kwh"].mean()), 4),
            "median_kwh": round(float(grp["energy_kwh"].median()), 4),
            "baseline_mean_kwh": round(float(base_grp["energy_kwh"].mean()), 4) if len(base_grp) else None,
            "reporting_mean_kwh": round(float(rep_grp["energy_kwh"].mean()), 4) if len(rep_grp) else None,
            "mean_occupancy": round(float(grp["occupancy_count"].mean()), 2),
            "max_occupancy_observed": int(grp["occupancy_count"].max()),
        }

    return {
        "row_counts": {
            "zones_metadata": int(len(zones_df)),
            "energy_readings": int(len(readings_df)),
            "interventions": int(len(interventions_df)),
        },
        "zone_count": int(zones_df["zone_id"].nunique()),
        "date_range_utc": {
            "first_interval_end_utc": ts_parsed.min().strftime("%Y-%m-%dT%H:%M:%SZ"),
            "last_interval_end_utc": ts_parsed.max().strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "missing_values_per_column": missing_per_col,
        "total_missing_values": int(sum(missing_per_col.values())),
        "duplicate_readings": duplicate_count,
        "energy_kwh_stats": {
            "min": round(float(energy.min()), 4),
            "max": round(float(energy.max()), 4),
            "mean": round(float(energy.mean()), 4),
            "median": round(float(energy.median()), 4),
            "std": round(float(energy.std()), 4),
            "total_kwh": round(float(energy.sum()), 4),
        },
        "occupancy_stats": {
            "min": int(occ.min()),
            "max": int(occ.max()),
            "mean": round(float(occ.mean()), 2),
            "median": float(occ.median()),
            "zero_occupancy_rows": int((occ == 0).sum()),
            "nonzero_occupancy_rows": int((occ > 0).sum()),
            "p95": float(np.percentile(occ, 95)),
        },
        "zone_wise_stats": zone_stats,
    }


def validate_exported_csvs(output_dir: Path) -> ValidationResult:
    """Read exported CSV files from disk and validate them against the frozen contract."""
    zones_path = output_dir / "zones_metadata.csv"
    readings_path = output_dir / "energy_readings.csv"
    interventions_path = output_dir / "interventions.csv"

    zones_df = pd.read_csv(zones_path, keep_default_na=True)
    readings_df = pd.read_csv(readings_path, keep_default_na=True)
    interventions_df = pd.read_csv(interventions_path, keep_default_na=True)

    return validate_dataset(zones_df, readings_df, interventions_df, require_clean_primary=True)
