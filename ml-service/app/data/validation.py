"""Pure DataFrame-in / report-out quality validation for WattWise energy readings."""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any

import numpy as np
import pandas as pd

from app.data.synthetic_config import (
    ENERGY_READINGS_COLUMNS,
    INTERVAL_MINUTES,
    TIMEZONE_NAME,
    VALID_DATA_QUALITY_FLAGS,
    VALID_EQUIPMENT_STATES,
    VALID_HVAC_MODES,
    VALID_LIGHTING_STATES,
    VALID_SCHEDULE_STATES,
    ZONES_METADATA_COLUMNS,
)
from app.data.time_utils import to_interval_start_local


STATUS_MISSING = "MISSING"
STATUS_INVALID = "INVALID"
STATUS_SUSPECT = "SUSPECT"
STATUS_ESTIMATED = "ESTIMATED"
STATUS_VALID = "VALID"

STATUS_PRECEDENCE: tuple[str, ...] = (
    STATUS_MISSING,
    STATUS_INVALID,
    STATUS_SUSPECT,
    STATUS_ESTIMATED,
    STATUS_VALID,
)

_STATUS_RANK: dict[str, int] = {
    status: rank for rank, status in enumerate(STATUS_PRECEDENCE)
}

_IST_HALF_HOUR_UTC_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:30:00Z$")
_ROBUST_Z_MAD_SCALE = 1.4826


@dataclass(frozen=True)
class ValidationThresholds:
    """Hard physical bounds, plausible bands, and peer-outlier parameters."""

    indoor_temp_hard_min_c: float = 0.0
    indoor_temp_hard_max_c: float = 55.0
    indoor_temp_plausible_min_c: float = 10.0
    indoor_temp_plausible_max_c: float = 45.0

    outdoor_temp_hard_min_c: float = -10.0
    outdoor_temp_hard_max_c: float = 55.0
    outdoor_temp_plausible_min_c: float = 5.0
    outdoor_temp_plausible_max_c: float = 46.0

    setpoint_temp_hard_min_c: float = 10.0
    setpoint_temp_hard_max_c: float = 35.0

    humidity_hard_min_pct: float = 0.0
    humidity_hard_max_pct: float = 100.0

    peer_z_threshold: float = 9.5
    peer_scale_floor_kwh: float = 0.5
    peer_min_group_size: int = 10


@dataclass(frozen=True)
class ReadingsValidationReport:
    """Non-mutating validation report for energy readings."""

    row_quality: pd.DataFrame
    dataset_issues: list[dict[str, Any]]
    summary: dict[str, Any]
    is_clean: bool


def _normalize_bool_series(series: pd.Series) -> pd.Series:
    if pd.api.types.is_bool_dtype(series):
        return series.astype("boolean")
    normalized = series.map(
        lambda val: (
            bool(val)
            if isinstance(val, (bool, np.bool_))
            else (
                {"true": True, "false": False}.get(str(val).strip().lower(), pd.NA)
                if pd.notna(val)
                else pd.NA
            )
        )
    )
    return normalized.astype("boolean")


def _parse_utc_timestamps(series: pd.Series) -> tuple[pd.Series, pd.Series]:
    """Return (parsed_utc_timestamps, on_half_hour_utc_mask)."""
    if pd.api.types.is_datetime64_any_dtype(series):
        parsed = (
            series.dt.tz_localize("UTC")
            if series.dt.tz is None
            else series.dt.tz_convert("UTC")
        )
        on_half_hour = (
            parsed.notna()
            & (parsed.dt.minute == 30)
            & (parsed.dt.second == 0)
            & (parsed.dt.microsecond == 0)
        )
        return parsed, on_half_hour

    ts_str = series.where(series.notna(), "").astype(str).str.strip()
    parsed = pd.to_datetime(ts_str.replace("", pd.NA), format="ISO8601", utc=True, errors="coerce")
    on_half_hour = parsed.notna() & ts_str.str.match(_IST_HALF_HOUR_UTC_RE)
    return parsed, on_half_hour


def _compute_local_hours(
    readings_df: pd.DataFrame,
    ts_parsed: pd.Series,
    zones_df: pd.DataFrame,
) -> pd.Series:
    """Compute interval-START local hour per row using time_utils."""
    zone_tz_map = zones_df.set_index("zone_id")["timezone"].to_dict()
    row_tz = readings_df["zone_id"].map(zone_tz_map).fillna(TIMEZONE_NAME)
    unique_tzs = row_tz.dropna().unique()

    local_hours = np.full(len(readings_df), np.nan, dtype="float64")
    if len(unique_tzs) == 1:
        local_start = to_interval_start_local(ts_parsed, tz=str(unique_tzs[0]))
        return pd.Series(
            local_start.dt.hour.to_numpy(dtype="float64", na_value=np.nan),
            index=readings_df.index,
        )

    row_tz_arr = row_tz.to_numpy()
    for tz_name in unique_tzs:
        mask = row_tz_arr == tz_name
        local_start = to_interval_start_local(ts_parsed.iloc[mask], tz=str(tz_name))
        local_hours[mask] = local_start.dt.hour.to_numpy(dtype="float64", na_value=np.nan)
    return pd.Series(local_hours, index=readings_df.index)


def _collect_dataset_issues(
    readings_df: pd.DataFrame,
    zones_df: pd.DataFrame,
    ts_parsed: pd.Series,
    valid_zone_ids: set[Any],
) -> list[dict[str, Any]]:
    """Collect dataset-level continuity and coverage issues."""
    issues: list[dict[str, Any]] = []
    if len(readings_df) == 0:
        issues.append(
            {
                "code": "EMPTY_READINGS",
                "zone_id": None,
                "detail": "readings_df contains 0 rows.",
            }
        )
        return issues

    expected_delta = pd.Timedelta(minutes=INTERVAL_MINUTES)
    expected_seconds = INTERVAL_MINUTES * 60

    observed_zones = set(readings_df["zone_id"].dropna().unique())
    for zid in sorted(str(z) for z in valid_zone_ids if z not in observed_zones):
        issues.append(
            {
                "code": "ZONE_NO_READINGS",
                "zone_id": zid,
                "detail": f"Zone {zid} in zones_df has 0 rows in readings_df.",
            }
        )

    valid_ts_df = pd.DataFrame(
        {"zone_id": readings_df["zone_id"], "ts_utc": ts_parsed},
        index=readings_df.index,
    )
    valid_ts_df = valid_ts_df[
        valid_ts_df["zone_id"].isin(valid_zone_ids) & valid_ts_df["ts_utc"].notna()
    ]

    for zid, grp in valid_ts_df.groupby("zone_id", sort=True):
        sorted_ts = grp["ts_utc"].drop_duplicates().sort_values()
        if len(sorted_ts) <= 1:
            continue
        diffs = sorted_ts.diff().dropna()
        gap_diffs = diffs[diffs > expected_delta]
        if not gap_diffs.empty:
            exact_gap_hours = 0
            non_multiple_gaps = 0
            for delta in gap_diffs:
                total_sec = delta.total_seconds()
                if total_sec % expected_seconds == 0:
                    exact_gap_hours += int(total_sec // expected_seconds) - 1
                else:
                    non_multiple_gaps += 1
            first_idx = gap_diffs.index[0]
            pos = sorted_ts.index.get_loc(first_idx)
            prev_ts = sorted_ts.iloc[pos - 1].strftime("%Y-%m-%dT%H:%M:%SZ")
            curr_ts = sorted_ts.iloc[pos].strftime("%Y-%m-%dT%H:%M:%SZ")
            issues.append(
                {
                    "code": "MISSING_INTERVALS",
                    "zone_id": str(zid),
                    "detail": (
                        f"Detected {len(gap_diffs)} gap(s) with {exact_gap_hours} missing "
                        f"{INTERVAL_MINUTES}-min interval(s)"
                        + (
                            f" and {non_multiple_gaps} non-multiple gap(s)"
                            if non_multiple_gaps
                            else ""
                        )
                        + f" (first gap: {prev_ts} -> {curr_ts})."
                    ),
                }
            )

        short_or_irregular = diffs[
            (diffs < expected_delta)
            | ((diffs > expected_delta) & (diffs.dt.total_seconds() % expected_seconds != 0))
        ]
        if not short_or_irregular.empty:
            issues.append(
                {
                    "code": "NON_STANDARD_INTERVAL_SPACING",
                    "zone_id": str(zid),
                    "detail": (
                        f"Detected {len(short_or_irregular)} timestamp step(s) not aligned "
                        f"to {INTERVAL_MINUTES}-minute intervals."
                    ),
                }
            )

    return issues


def validate_readings(
    readings_df: pd.DataFrame,
    zones_df: pd.DataFrame,
    thresholds: ValidationThresholds = ValidationThresholds(),
) -> ReadingsValidationReport:
    """Validate readings without mutating, dropping, or imputing any rows.

    Returns a ``ReadingsValidationReport`` with:
    - ``row_quality``: DataFrame aligned to ``readings_df.index`` with columns
      ``quality_status`` and ``quality_reasons`` (tuple of reason codes).
    - ``dataset_issues``: list of ``{"code", "zone_id", "detail"}`` dicts.
    - ``summary``: counts per status, per reason, per zone, and peer-outlier diagnostics.
    - ``is_clean``: ``True`` iff zero MISSING/INVALID/SUSPECT rows and zero dataset issues.
    """
    missing_reading_cols = [
        col for col in ENERGY_READINGS_COLUMNS if col not in readings_df.columns
    ]
    if missing_reading_cols:
        raise ValueError(
            f"readings_df is missing required columns: {missing_reading_cols}"
        )
    missing_zone_cols = [
        col for col in ZONES_METADATA_COLUMNS if col not in zones_df.columns
    ]
    if missing_zone_cols:
        raise ValueError(
            f"zones_df is missing required columns: {missing_zone_cols}"
        )

    n_rows = len(readings_df)
    idx = readings_df.index

    if n_rows == 0:
        row_quality = pd.DataFrame(
            {
                "quality_status": pd.Series(dtype="object", index=idx),
                "quality_reasons": pd.Series(dtype="object", index=idx),
            },
            index=idx,
        )
        dataset_issues = _collect_dataset_issues(
            readings_df, zones_df, pd.Series(dtype="datetime64[ns, UTC]", index=idx), set(zones_df["zone_id"])
        )
        summary = {
            "total_rows": 0,
            "counts_by_status": {s: 0 for s in STATUS_PRECEDENCE},
            "counts_by_reason": {},
            "counts_by_zone": {},
            "dataset_issue_count": len(dataset_issues),
            "peer_outlier_diagnostics": {
                "peer_z_threshold": thresholds.peer_z_threshold,
                "peer_scale_floor_kwh": thresholds.peer_scale_floor_kwh,
                "peer_min_group_size": thresholds.peer_min_group_size,
                "max_robust_z": None,
                "rows_within_20pct_of_threshold": 0,
                "closest_rows": [],
            },
        }
        return ReadingsValidationReport(
            row_quality=row_quality,
            dataset_issues=dataset_issues,
            summary=summary,
            is_clean=False,
        )

    # Track per-row status rank (lower rank = higher precedence) and reason codes.
    status_rank = np.full(n_rows, _STATUS_RANK[STATUS_VALID], dtype=np.int64)
    reasons_per_row: list[list[str]] = [[] for _ in range(n_rows)]

    def _apply_rule(mask: pd.Series | np.ndarray, status: str, reason: str) -> None:
        arr = np.asarray(mask, dtype=bool)
        if not arr.any():
            return
        target_rank = _STATUS_RANK[status]
        status_rank[arr] = np.minimum(status_rank[arr], target_rank)
        for pos in np.flatnonzero(arr):
            reasons_per_row[pos].append(reason)

    # Prepare coerced numeric/boolean/timestamp series without mutating inputs.
    zone_limits = zones_df.drop_duplicates(subset=["zone_id"]).set_index("zone_id")
    valid_zone_ids = set(zone_limits.index)
    known_zone = readings_df["zone_id"].isin(valid_zone_ids)

    flag_series = readings_df["data_quality_flag"]
    energy_raw = readings_df["energy_kwh"]
    energy_is_null = energy_raw.isna()
    energy_num = pd.to_numeric(energy_raw, errors="coerce")
    energy_unparseable = (~energy_is_null) & energy_num.isna()

    # 1. MISSING rules (and FLAG_VALUE_CONFLICT when MISSING_METER_READ has non-null energy).
    is_missing_flag = flag_series == "MISSING_METER_READ"
    _apply_rule(energy_is_null, STATUS_MISSING, "MISSING_ENERGY_KWH")
    _apply_rule(is_missing_flag & energy_is_null, STATUS_MISSING, "MISSING_METER_READ")
    _apply_rule(is_missing_flag & (~energy_is_null), STATUS_INVALID, "FLAG_VALUE_CONFLICT")

    # 2. INVALID rules.
    ts_parsed, on_half_hour = _parse_utc_timestamps(readings_df["timestamp_utc"])
    _apply_rule(ts_parsed.isna(), STATUS_INVALID, "UNPARSEABLE_TIMESTAMP")
    _apply_rule(ts_parsed.notna() & (~on_half_hour), STATUS_INVALID, "TIMESTAMP_NOT_HALF_HOUR_UTC")

    dup_mask = readings_df.duplicated(subset=["zone_id", "timestamp_utc"], keep="first")
    _apply_rule(dup_mask, STATUS_INVALID, "DUPLICATE_TIMESTAMP")

    _apply_rule(~known_zone, STATUS_INVALID, "UNKNOWN_ZONE_ID")

    interval_num = pd.to_numeric(readings_df["interval_minutes"], errors="coerce")
    _apply_rule(
        interval_num.isna() | (interval_num != INTERVAL_MINUTES),
        STATUS_INVALID,
        "INVALID_INTERVAL_MINUTES",
    )

    _apply_rule(energy_unparseable, STATUS_INVALID, "NON_NUMERIC_ENERGY")
    _apply_rule(energy_num.notna() & (energy_num < 0), STATUS_INVALID, "NEGATIVE_ENERGY")

    total_rated_kw = readings_df["zone_id"].map(
        zone_limits["rated_hvac_kw"]
        + zone_limits["rated_lighting_kw"]
        + zone_limits["rated_equipment_kw"]
    )
    max_energy_kwh = total_rated_kw * (INTERVAL_MINUTES / 60.0)
    _apply_rule(
        known_zone & energy_num.notna() & (energy_num > max_energy_kwh + 1e-6),
        STATUS_INVALID,
        "ENERGY_ABOVE_RATED_CAPACITY",
    )

    occ_raw = readings_df["occupancy_count"]
    occ_is_null = occ_raw.isna()
    occ_num = pd.to_numeric(occ_raw, errors="coerce")
    occ_non_int = (~occ_is_null) & (occ_num.isna() | ((occ_num % 1) != 0))
    _apply_rule(occ_is_null, STATUS_INVALID, "MISSING_OCCUPANCY")
    _apply_rule(occ_non_int, STATUS_INVALID, "NON_INTEGER_OCCUPANCY")
    _apply_rule(occ_num.notna() & (occ_num < 0), STATUS_INVALID, "NEGATIVE_OCCUPANCY")

    max_occ = readings_df["zone_id"].map(zone_limits["max_occupancy"])
    _apply_rule(
        known_zone & occ_num.notna() & (occ_num > max_occ),
        STATUS_INVALID,
        "OCCUPANCY_ABOVE_MAX",
    )

    outdoor_raw = readings_df["outdoor_temp_c"]
    outdoor_num = pd.to_numeric(outdoor_raw, errors="coerce")
    _apply_rule(outdoor_raw.isna(), STATUS_INVALID, "MISSING_OUTDOOR_TEMP")
    _apply_rule(
        outdoor_raw.notna() & outdoor_num.isna(),
        STATUS_INVALID,
        "NON_NUMERIC_OUTDOOR_TEMP",
    )

    indoor_raw = readings_df["indoor_temp_c"]
    indoor_num = pd.to_numeric(indoor_raw, errors="coerce")
    _apply_rule(
        indoor_raw.notna() & indoor_num.isna(),
        STATUS_INVALID,
        "NON_NUMERIC_INDOOR_TEMP",
    )

    setpoint_raw = readings_df["setpoint_temp_c"]
    setpoint_num = pd.to_numeric(setpoint_raw, errors="coerce")
    _apply_rule(
        setpoint_raw.notna() & setpoint_num.isna(),
        STATUS_INVALID,
        "NON_NUMERIC_SETPOINT_TEMP",
    )

    humidity_raw = readings_df["outdoor_humidity_pct"]
    humidity_num = pd.to_numeric(humidity_raw, errors="coerce")
    _apply_rule(
        humidity_raw.notna() & humidity_num.isna(),
        STATUS_INVALID,
        "NON_NUMERIC_HUMIDITY",
    )

    # Hard bounds.
    indoor_hard_bad = indoor_num.notna() & (
        (indoor_num < thresholds.indoor_temp_hard_min_c)
        | (indoor_num > thresholds.indoor_temp_hard_max_c)
    )
    _apply_rule(indoor_hard_bad, STATUS_INVALID, "INDOOR_TEMP_HARD_BOUNDS")

    outdoor_hard_bad = outdoor_num.notna() & (
        (outdoor_num < thresholds.outdoor_temp_hard_min_c)
        | (outdoor_num > thresholds.outdoor_temp_hard_max_c)
    )
    _apply_rule(outdoor_hard_bad, STATUS_INVALID, "OUTDOOR_TEMP_HARD_BOUNDS")

    setpoint_hard_bad = setpoint_num.notna() & (
        (setpoint_num < thresholds.setpoint_temp_hard_min_c)
        | (setpoint_num > thresholds.setpoint_temp_hard_max_c)
    )
    _apply_rule(setpoint_hard_bad, STATUS_INVALID, "SETPOINT_TEMP_HARD_BOUNDS")

    humidity_hard_bad = humidity_num.notna() & (
        (humidity_num < thresholds.humidity_hard_min_pct)
        | (humidity_num > thresholds.humidity_hard_max_pct)
    )
    _apply_rule(humidity_hard_bad, STATUS_INVALID, "HUMIDITY_HARD_BOUNDS")

    # Enum checks.
    _apply_rule(
        ~readings_df["schedule_state"].isin(VALID_SCHEDULE_STATES),
        STATUS_INVALID,
        "INVALID_SCHEDULE_STATE",
    )
    _apply_rule(
        ~readings_df["hvac_mode"].isin(VALID_HVAC_MODES),
        STATUS_INVALID,
        "INVALID_HVAC_MODE",
    )
    _apply_rule(
        ~readings_df["equipment_state"].isin(VALID_EQUIPMENT_STATES),
        STATUS_INVALID,
        "INVALID_EQUIPMENT_STATE",
    )
    _apply_rule(
        readings_df["lighting_state"].notna()
        & (~readings_df["lighting_state"].isin(VALID_LIGHTING_STATES)),
        STATUS_INVALID,
        "INVALID_LIGHTING_STATE",
    )
    _apply_rule(
        ~flag_series.isin(VALID_DATA_QUALITY_FLAGS),
        STATUS_INVALID,
        "INVALID_DATA_QUALITY_FLAG",
    )

    is_holiday_norm = _normalize_bool_series(readings_df["is_holiday"])
    _apply_rule(is_holiday_norm.isna(), STATUS_INVALID, "INVALID_IS_HOLIDAY")

    _apply_rule(flag_series == "SENSOR_FAULT", STATUS_INVALID, "SENSOR_FAULT")

    # 3. SUSPECT rules.
    _apply_rule(energy_num.notna() & (energy_num == 0), STATUS_SUSPECT, "ZERO_ENERGY_UNCONFIRMED")

    indoor_implausible = (
        indoor_num.notna()
        & (~indoor_hard_bad)
        & (
            (indoor_num < thresholds.indoor_temp_plausible_min_c)
            | (indoor_num > thresholds.indoor_temp_plausible_max_c)
        )
    )
    _apply_rule(indoor_implausible, STATUS_SUSPECT, "INDOOR_TEMP_IMPLAUSIBLE")

    outdoor_implausible = (
        outdoor_num.notna()
        & (~outdoor_hard_bad)
        & (
            (outdoor_num < thresholds.outdoor_temp_plausible_min_c)
            | (outdoor_num > thresholds.outdoor_temp_plausible_max_c)
        )
    )
    _apply_rule(outdoor_implausible, STATUS_SUSPECT, "OUTDOOR_TEMP_IMPLAUSIBLE")

    holiday_true = is_holiday_norm.fillna(False).to_numpy(dtype=bool)
    _apply_rule(
        holiday_true
        & (
            (readings_df["schedule_state"] != "HOLIDAY_CLOSED")
            | (occ_num.notna() & (occ_num > 0))
        ),
        STATUS_SUSPECT,
        "HOLIDAY_STATE_CONFLICT",
    )

    _apply_rule(
        (readings_df["schedule_state"] == "OCCUPIED_OPERATING")
        & occ_num.notna()
        & (occ_num == 0),
        STATUS_SUSPECT,
        "OCCUPIED_ZERO_OCCUPANCY",
    )

    # Peer-outlier rule within (zone_id, schedule_state, local_hour).
    local_hours = _compute_local_hours(readings_df, ts_parsed, zones_df)
    eligible_peer = (
        (status_rank >= _STATUS_RANK[STATUS_SUSPECT])
        & energy_num.notna()
        & known_zone
        & readings_df["schedule_state"].isin(VALID_SCHEDULE_STATES)
        & local_hours.notna()
    )

    max_robust_z: float | None = None
    rows_near_threshold = 0
    closest_rows: list[dict[str, Any]] = []

    if eligible_peer.any():
        eligible_arr = np.asarray(eligible_peer, dtype=bool)
        eligible_positions = np.flatnonzero(eligible_arr)
        peer_df = pd.DataFrame(
            {
                "_pos": eligible_positions,
                "zone_id": readings_df["zone_id"].iloc[eligible_positions].to_numpy(),
                "schedule_state": readings_df["schedule_state"].iloc[eligible_positions].to_numpy(),
                "local_hour": local_hours.iloc[eligible_positions].to_numpy(dtype=int),
                "energy_kwh": energy_num.iloc[eligible_positions].to_numpy(dtype=float),
            }
        )
        grp_cols = ["zone_id", "schedule_state", "local_hour"]
        grouped = peer_df.groupby(grp_cols)["energy_kwh"]
        peer_df["group_size"] = grouped.transform("count")
        peer_df["median_kwh"] = grouped.transform("median")
        peer_df["abs_dev"] = (peer_df["energy_kwh"] - peer_df["median_kwh"]).abs()
        peer_df["mad_kwh"] = peer_df.groupby(grp_cols)["abs_dev"].transform("median")
        peer_df["scale_kwh"] = np.maximum(
            _ROBUST_Z_MAD_SCALE * peer_df["mad_kwh"],
            thresholds.peer_scale_floor_kwh,
        )
        peer_df["robust_z"] = peer_df["abs_dev"] / peer_df["scale_kwh"]

        sized_df = peer_df[peer_df["group_size"] >= thresholds.peer_min_group_size]
        if not sized_df.empty:
            max_robust_z = round(float(sized_df["robust_z"].max()), 4)
            near_low = 0.8 * thresholds.peer_z_threshold
            near_mask = (sized_df["robust_z"] >= near_low) & (
                sized_df["robust_z"] <= thresholds.peer_z_threshold
            )
            rows_near_threshold = int(near_mask.sum())
            top5 = sized_df.sort_values("robust_z", ascending=False).head(5)
            closest_rows = [
                {
                    "zone_id": str(row["zone_id"]),
                    "schedule_state": str(row["schedule_state"]),
                    "local_hour": int(row["local_hour"]),
                    "energy_kwh": float(row["energy_kwh"]),
                    "median_kwh": round(float(row["median_kwh"]), 4),
                    "mad_kwh": round(float(row["mad_kwh"]), 4),
                    "group_size": int(row["group_size"]),
                    "robust_z": round(float(row["robust_z"]), 4),
                }
                for _, row in top5.iterrows()
            ]

            outlier_positions = sized_df.loc[
                sized_df["robust_z"] > thresholds.peer_z_threshold, "_pos"
            ].to_numpy(dtype=int)
            if len(outlier_positions) > 0:
                outlier_mask = np.zeros(n_rows, dtype=bool)
                outlier_mask[outlier_positions] = True
                _apply_rule(outlier_mask, STATUS_SUSPECT, "PEER_ENERGY_OUTLIER")

    # 4. ESTIMATED pass-through.
    _apply_rule(flag_series == "ESTIMATED", STATUS_ESTIMATED, "ESTIMATED_INPUT_FLAG")

    # Build row_quality DataFrame preserving exact input index.
    status_names = np.array(STATUS_PRECEDENCE, dtype=object)[status_rank]
    reasons_tuples = [tuple(r) for r in reasons_per_row]
    row_quality = pd.DataFrame(
        {
            "quality_status": pd.Series(status_names, index=idx, dtype="object"),
            "quality_reasons": pd.Series(reasons_tuples, index=idx, dtype="object"),
        },
        index=idx,
    )

    dataset_issues = _collect_dataset_issues(
        readings_df, zones_df, ts_parsed, valid_zone_ids
    )

    # Summary counts.
    status_vc = row_quality["quality_status"].value_counts().to_dict()
    counts_by_status = {
        status: int(status_vc.get(status, 0)) for status in STATUS_PRECEDENCE
    }

    reason_counts: dict[str, int] = {}
    for reason_tuple in reasons_tuples:
        for reason in reason_tuple:
            reason_counts[reason] = reason_counts.get(reason, 0) + 1
    counts_by_reason = dict(
        sorted(reason_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    )

    tmp_zone = pd.DataFrame(
        {
            "zone_id": readings_df["zone_id"].fillna("<NULL>").astype(str),
            "quality_status": row_quality["quality_status"],
        },
        index=idx,
    )
    zone_cross = pd.crosstab(tmp_zone["zone_id"], tmp_zone["quality_status"])
    counts_by_zone: dict[str, dict[str, int]] = {}
    for zid in sorted(zone_cross.index):
        row_counts = {
            status: int(zone_cross.loc[zid, status]) if status in zone_cross.columns else 0
            for status in STATUS_PRECEDENCE
        }
        row_counts["total_rows"] = sum(row_counts.values())
        counts_by_zone[str(zid)] = row_counts

    is_clean = (
        counts_by_status[STATUS_MISSING] == 0
        and counts_by_status[STATUS_INVALID] == 0
        and counts_by_status[STATUS_SUSPECT] == 0
        and len(dataset_issues) == 0
    )

    summary: dict[str, Any] = {
        "total_rows": n_rows,
        "counts_by_status": counts_by_status,
        "counts_by_reason": counts_by_reason,
        "counts_by_zone": counts_by_zone,
        "dataset_issue_count": len(dataset_issues),
        "peer_outlier_diagnostics": {
            "peer_z_threshold": thresholds.peer_z_threshold,
            "peer_scale_floor_kwh": thresholds.peer_scale_floor_kwh,
            "peer_min_group_size": thresholds.peer_min_group_size,
            "max_robust_z": max_robust_z,
            "rows_within_20pct_of_threshold": rows_near_threshold,
            "closest_rows": closest_rows,
        },
    }

    return ReadingsValidationReport(
        row_quality=row_quality,
        dataset_issues=dataset_issues,
        summary=summary,
        is_clean=is_clean,
    )
