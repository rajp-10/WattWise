"""Anomaly detection on top of the expected-energy model (Phase 8).

The idea in one sentence: compare what the zone ACTUALLY used with what it SHOULD have
used, and raise a flag only when the gap is big, unusual for this zone, and lasts.

    residual = actual - expected

A reading is an "exceedance" when |residual| is larger than ALL of:
  * z_threshold x (typical model error of this zone)      -> unusual for this zone
  * min_abs_residual_kwh                                  -> big enough to matter in kWh
  * min_rel_residual x expected                           -> big enough relative to the load
and it only becomes an ANOMALY when the exceedance lasts at least
``min_persistence_intervals`` consecutive intervals (one noisy hour is not an anomaly).

This module says "anomaly detected", never "energy waste confirmed": a gap can also be a
meter fault, so data quality and context are returned as evidence for a human to judge.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable

import numpy as np
import pandas as pd

STATUS_NORMAL = "NORMAL"
STATUS_CANDIDATE = "CANDIDATE"  # over the threshold, but not (yet) persistent enough
STATUS_ANOMALY = "ANOMALY"  # over the threshold for >= min_persistence_intervals in a row
STATUS_BELOW_EXPECTED = "BELOW_EXPECTED"  # unusually LOW use (informational, e.g. an installed saving)
STATUS_NOT_EVALUATED = "NOT_EVALUATED"  # bad data or no expected value: nothing to judge

DIRECTION_ABOVE = "ABOVE_EXPECTED"
DIRECTION_BELOW = "BELOW_EXPECTED"

SEVERITY_LOW = "LOW"
SEVERITY_MEDIUM = "MEDIUM"
SEVERITY_HIGH = "HIGH"
_SEVERITY_RANK = {SEVERITY_LOW: 1, SEVERITY_MEDIUM: 2, SEVERITY_HIGH: 3}
_RANK_SEVERITY = {v: k for k, v in _SEVERITY_RANK.items()}


@dataclass(frozen=True)
class AnomalyConfig:
    """Detection settings (documented defaults; checked by scripts/evaluate_anomaly_detection.py)."""

    z_threshold: float = 4.0
    scale_floor_kwh: float = 0.25  # the model error is never assumed smaller than this
    relative_floor: float = 0.10  # ... nor smaller than this fraction of the expected load
    min_abs_residual_kwh: float = 0.75
    min_rel_residual: float = 0.20
    min_persistence_intervals: int = 2
    medium_multiplier: float = 2.0  # severity = |residual| / threshold: >=2 MEDIUM, >=4 HIGH
    high_multiplier: float = 4.0
    flag_below_expected: bool = False  # unusually LOW use is informational unless this is True
    interval_minutes: int = 60

    def __post_init__(self) -> None:
        if self.z_threshold <= 0 or self.scale_floor_kwh < 0 or self.relative_floor < 0:
            raise ValueError("z_threshold must be > 0 and the floors must be >= 0.")
        if self.min_abs_residual_kwh < 0 or self.min_rel_residual < 0:
            raise ValueError("Minimum residuals must be >= 0.")
        if self.min_persistence_intervals < 1:
            raise ValueError("min_persistence_intervals must be >= 1.")
        if not 1.0 <= self.medium_multiplier <= self.high_multiplier:
            raise ValueError("Severity multipliers must satisfy 1 <= medium <= high.")
        if self.interval_minutes <= 0:
            raise ValueError("interval_minutes must be > 0.")


REQUIRED_COLUMNS = ("zone_id", "interval_start_local", "actual_kwh", "expected_kwh", "residual_scale_kwh", "evaluable")


def detect_anomalies(frame: pd.DataFrame, config: AnomalyConfig = AnomalyConfig()) -> pd.DataFrame:
    """Flag unusual gaps between actual and expected energy. Pure function; input is not modified.

    ``frame`` needs: zone_id, interval_start_local (datetime), actual_kwh, expected_kwh,
    residual_scale_kwh (typical model error, NaN allowed) and evaluable (bool: data may be judged).
    Rows may come in any order; runs are found per zone in time order. The output has the same
    index and row order as ``frame``.
    """
    missing = [c for c in REQUIRED_COLUMNS if c not in frame.columns]
    if missing:
        raise ValueError(f"frame is missing required columns: {missing}")

    n = len(frame)
    actual = pd.to_numeric(frame["actual_kwh"], errors="coerce").to_numpy(dtype="float64")
    expected = pd.to_numeric(frame["expected_kwh"], errors="coerce").to_numpy(dtype="float64")
    scale = pd.to_numeric(frame["residual_scale_kwh"], errors="coerce").to_numpy(dtype="float64")
    evaluable = frame["evaluable"].to_numpy(dtype=bool) & np.isfinite(actual) & np.isfinite(expected)

    expected_pos = np.where(np.isfinite(expected), np.maximum(expected, 0.0), 0.0)
    scale = np.where(np.isfinite(scale), scale, 0.0)
    scale_eff = np.maximum.reduce(
        [scale, np.full(n, config.scale_floor_kwh), config.relative_floor * expected_pos]
    ) if n else np.zeros(0)
    scale_eff = np.maximum(scale_eff, 1e-9)
    threshold = np.maximum.reduce(
        [config.z_threshold * scale_eff, np.full(n, config.min_abs_residual_kwh), config.min_rel_residual * expected_pos]
    ) if n else np.zeros(0)

    residual = np.where(evaluable, actual - expected, np.nan)
    z_score = residual / scale_eff
    with np.errstate(invalid="ignore"):
        above = evaluable & (residual > threshold)
        below = evaluable & (residual < -threshold)
    exceeds = above | below
    direction_code = np.where(above, 1, np.where(below, -1, 0))

    # ---- runs of consecutive exceedances (same zone, same direction, exactly one interval apart)
    zone_codes, _ = pd.factorize(frame["zone_id"], use_na_sentinel=True)
    times = pd.to_datetime(frame["interval_start_local"]).to_numpy(dtype="datetime64[ns]").astype("int64")
    order = np.lexsort((times, zone_codes))
    inverse = np.empty(n, dtype=np.int64)
    inverse[order] = np.arange(n)
    step = np.int64(config.interval_minutes) * 60 * 1_000_000_000

    z_s, t_s, e_s, d_s = zone_codes[order], times[order], exceeds[order], direction_code[order]
    continues = np.zeros(n, dtype=bool)
    if n > 1:
        continues[1:] = (
            (z_s[1:] == z_s[:-1]) & (z_s[1:] >= 0)
            & ((t_s[1:] - t_s[:-1]) == step)
            & e_s[1:] & e_s[:-1] & (d_s[1:] == d_s[:-1])
        )
    run_id_sorted = np.cumsum(~continues)
    run_len_sorted = pd.Series(run_id_sorted).groupby(run_id_sorted).transform("size").to_numpy()
    run_len_sorted = np.where(e_s, run_len_sorted, 0)
    run_id = np.where(exceeds, run_id_sorted[inverse], -1)
    run_length = run_len_sorted[inverse]

    # ---- status
    persistent = exceeds & (run_length >= config.min_persistence_intervals)
    status = np.full(n, STATUS_NORMAL, dtype=object)
    above_status = np.where(persistent, STATUS_ANOMALY, STATUS_CANDIDATE)
    status[above] = above_status[above]
    if config.flag_below_expected:
        status[below] = above_status[below]
    else:
        status[below] = STATUS_BELOW_EXPECTED
    status[~evaluable] = STATUS_NOT_EVALUATED

    # ---- severity = how many thresholds big the gap is
    with np.errstate(invalid="ignore", divide="ignore"):
        ratio = np.abs(residual) / threshold
    sev_rank = np.where(
        exceeds,
        np.where(ratio >= config.high_multiplier, 3, np.where(ratio >= config.medium_multiplier, 2, 1)),
        0,
    )
    severity = np.array([_RANK_SEVERITY.get(r) for r in sev_rank], dtype=object)

    # ---- per-run summaries (only for exceedance runs)
    out = pd.DataFrame(
        {
            "run_id": run_id,
            "residual": np.where(exceeds, residual, 0.0),
            "sev_rank": sev_rank,
            "start": frame["interval_start_local"].to_numpy(),
        },
        index=frame.index,
    )
    grouped = out[out["run_id"] >= 0].groupby("run_id")
    run_total = grouped["residual"].transform("sum").reindex(out.index)
    run_peak = grouped["sev_rank"].transform("max").reindex(out.index)
    run_start = grouped["start"].transform("min").reindex(out.index)

    direction = np.where(above, DIRECTION_ABOVE, np.where(below, DIRECTION_BELOW, None)).astype(object)
    return pd.DataFrame(
        {
            "residual_kwh": residual,
            "threshold_kwh": np.where(evaluable, threshold, np.nan),
            "z_score": np.where(evaluable, z_score, np.nan),
            "direction": direction,
            "exceeds_threshold": exceeds,
            "anomaly_status": status,
            "anomaly_detected": status == STATUS_ANOMALY,
            "severity": severity,
            "persistence_intervals": run_length.astype("int64"),
            "run_id": run_id,
            "run_start_local": run_start.to_numpy(),
            "run_total_excess_kwh": run_total.to_numpy(),
            "run_peak_severity": [_RANK_SEVERITY.get(int(r)) if pd.notna(r) else None for r in run_peak],
        },
        index=frame.index,
    )


def _as_reasons(value: Any) -> list[str]:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return []
    return [str(v) for v in value]


def build_evidence(
    *,
    status: str,
    direction: str | None,
    actual: float,
    expected: float,
    residual: float,
    run_length: int,
    occupancy_ratio: float | None,
    in_scheduled_hours: float | None,
    quality_status: str,
    quality_reasons: Iterable[str],
    prediction_status: str,
    min_persistence: int,
) -> list[str]:
    """Plain-language facts behind a result. Only states what the inputs show, never 'waste'."""
    reasons = _as_reasons(list(quality_reasons) if quality_reasons is not None else None)
    if status == STATUS_NORMAL:
        return []
    if status == STATUS_NOT_EVALUATED:
        if quality_status in ("MISSING", "INVALID"):
            return [f"Not evaluated: data quality is {quality_status} ({', '.join(reasons) or 'no reason given'})."]
        if prediction_status != "OK":
            return [f"Not evaluated: no expected value could be computed ({prediction_status})."]
        return ["Not evaluated: the reading is incomplete."]

    evidence: list[str] = []
    if expected and expected > 0:
        ratio_pct = 100 * abs(residual) / expected
        pct = f" ({ratio_pct:.0f}%)" if ratio_pct < 1000 else " (over 10 times the expected value)"
    else:
        pct = ""
    if direction == DIRECTION_ABOVE:
        evidence.append(
            f"Consumption is {actual:.2f} kWh, {residual:.2f} kWh{pct} above the expected {expected:.2f} kWh."
        )
        if occupancy_ratio is not None and not np.isnan(occupancy_ratio):
            if occupancy_ratio == 0:
                evidence.append("Occupancy is zero.")
            else:
                evidence.append(f"Occupancy is {100 * occupancy_ratio:.0f}% of capacity.")
        if in_scheduled_hours is not None and not np.isnan(in_scheduled_hours):
            if in_scheduled_hours == 0:
                evidence.append("Operating schedule is off (outside scheduled hours or a non-working day).")
            elif occupancy_ratio == 0:
                evidence.append("The zone is scheduled to operate but occupancy is zero.")
    else:
        evidence.append(
            f"Consumption is {actual:.2f} kWh, {abs(residual):.2f} kWh{pct} below the expected {expected:.2f} kWh."
        )

    if status == STATUS_CANDIDATE:
        evidence.append(
            f"Exceeded the threshold for {run_length} interval(s); {min_persistence} consecutive "
            "intervals are needed to confirm an anomaly."
        )
    elif status == STATUS_ANOMALY:
        evidence.append(f"The deviation persisted for {run_length} consecutive intervals.")

    if quality_status == "SUSPECT":
        evidence.append(f"Data quality is SUSPECT ({', '.join(reasons)}); check the meter or sensor before acting.")
    elif quality_status == "ESTIMATED":
        evidence.append("The reading is flagged as ESTIMATED, not measured.")
    return evidence
