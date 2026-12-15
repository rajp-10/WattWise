"""Counterfactual energy savings verification with uncertainty (Phase 11).

Implements IPMVP-style avoided energy use:
    savings_kwh = expected_kwh - actual_kwh
with serial-correlation-adjusted confidence intervals derived from out-of-sample
baseline residual scales.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
from statistics import NormalDist
from typing import Any

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class SavingsConfig:
    confidence_level: float = 0.90
    min_scoreable_intervals: int = 24
    # Lag-1 autocorrelation inflation factor for hourly energy residuals (IPMVP heuristic)
    autocorrelation_rho: float = 0.45


def _effective_autocorr_multiplier(n: int, rho: float) -> float:
    """Effective sample variance multiplier (1 + rho) / (1 - rho) bounded by n."""
    if n <= 1 or rho <= 0.0:
        return 1.0
    rho_clamped = min(max(float(rho), 0.0), 0.90)
    raw = (1.0 + rho_clamped) / (1.0 - rho_clamped)
    return min(raw, float(n))


def compute_zone_savings(
    df: pd.DataFrame,
    config: SavingsConfig | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Compute portfolio and per-zone verified savings with uncertainty bounds.

    Expects `df` to contain:
        zone_id, timestamp_utc, energy_kwh, data_quality,
        expected_kwh, residual_scale_kwh, prediction_status
    """
    cfg = config or SavingsConfig()
    if not (0.50 <= cfg.confidence_level < 0.999):
        raise ValueError("confidence_level must be in [0.50, 0.999)")
    if cfg.min_scoreable_intervals < 1:
        raise ValueError("min_scoreable_intervals must be >= 1")

    rho_clamped = min(max(float(cfg.autocorrelation_rho), 0.0), 0.90)
    cfg_dict = {
        "confidence_level": float(cfg.confidence_level),
        "min_scoreable_intervals": int(cfg.min_scoreable_intervals),
        "autocorrelation_rho": rho_clamped,
    }

    alpha = 1.0 - cfg.confidence_level
    z_crit = float(NormalDist().inv_cdf(1.0 - alpha / 2.0))

    zone_results: list[dict[str, Any]] = []
    if df.empty:
        portfolio = {
            "total_zones": 0,
            "scoreable_zones": 0,
            "scoreable_intervals": 0,
            "actual_kwh": 0.0,
            "expected_kwh": 0.0,
            "savings_kwh": 0.0,
            "savings_pct": None,
            "uncertainty_kwh": None,
            "lower_bound_kwh": None,
            "upper_bound_kwh": None,
            "fractional_savings_uncertainty_pct": None,
            "confidence_level": cfg.confidence_level,
            "status": "INSUFFICIENT_DATA",
            "config": cfg_dict,
        }
        return portfolio, zone_results

    work = df.copy()
    work["timestamp_utc"] = pd.to_datetime(
        work["timestamp_utc"], format="ISO8601", utc=True, errors="coerce"
    )
    work = work.sort_values(["zone_id", "timestamp_utc"]).reset_index(drop=True)

    raw_scoreable_totals: list[tuple[float, float, float]] = []

    for zone_id, grp in work.groupby("zone_id", sort=True):
        total_intervals = int(len(grp))
        energy_num = pd.to_numeric(grp["energy_kwh"], errors="coerce")
        expected_num = pd.to_numeric(grp["expected_kwh"], errors="coerce")
        valid_mask = (
            grp["data_quality"].isin(["VALID", "ESTIMATED"])
            & (grp["prediction_status"] == "OK")
            & energy_num.notna()
            & expected_num.notna()
        )
        scored = grp.loc[valid_mask]
        n = int(len(scored))
        excluded = total_intervals - n

        actual_arr = energy_num.loc[valid_mask].to_numpy(dtype=float)
        expected_arr = expected_num.loc[valid_mask].to_numpy(dtype=float)

        if n < cfg.min_scoreable_intervals:
            actual_sum = float(np.sum(actual_arr)) if n > 0 else 0.0
            expected_sum = float(np.sum(expected_arr)) if n > 0 else 0.0
            savings_sum = expected_sum - actual_sum
            zone_results.append(
                {
                    "zone_id": str(zone_id),
                    "total_intervals": total_intervals,
                    "scoreable_intervals": n,
                    "excluded_intervals": excluded,
                    "actual_kwh": round(actual_sum, 4),
                    "expected_kwh": round(expected_sum, 4),
                    "savings_kwh": round(savings_sum, 4),
                    "savings_pct": (
                        round((savings_sum / expected_sum) * 100.0, 2)
                        if expected_sum > 0
                        else None
                    ),
                    "uncertainty_kwh": None,
                    "lower_bound_kwh": None,
                    "upper_bound_kwh": None,
                    "fractional_savings_uncertainty_pct": None,
                    "confidence_level": cfg.confidence_level,
                    "status": "INSUFFICIENT_DATA",
                    "summary": (
                        f"Only {n} scoreable intervals available "
                        f"(minimum {cfg.min_scoreable_intervals} required)."
                    ),
                }
            )
            continue

        scale_arr = (
            pd.to_numeric(scored["residual_scale_kwh"], errors="coerce")
            .fillna(0.25)
            .to_numpy(dtype=float)
        )
        scale_arr = np.maximum(scale_arr, 0.10)

        actual_sum = float(np.sum(actual_arr))
        expected_sum = float(np.sum(expected_arr))
        savings_sum = expected_sum - actual_sum

        mult = _effective_autocorr_multiplier(n, rho_clamped)
        se_sum = float(math.sqrt(float(np.sum(scale_arr**2)) * mult))
        margin = z_crit * se_sum

        lower = savings_sum - margin
        upper = savings_sum + margin
        savings_pct = (savings_sum / expected_sum) * 100.0 if expected_sum > 0 else None
        fsu_pct = (margin / abs(savings_sum)) * 100.0 if abs(savings_sum) > 1e-6 else None

        if lower > 0.0:
            status = "VERIFIED_SAVINGS"
            pct_str = f"{savings_pct:.1f}%" if savings_pct is not None else "n/a"
            summary = (
                f"Verified savings of {savings_sum:.2f} kWh ({pct_str}), "
                f"{int(cfg.confidence_level * 100)}% CI [{lower:.2f}, {upper:.2f}] kWh."
            )
        elif upper < 0.0:
            status = "INCREASED_USAGE"
            pct_str = f"{abs(savings_pct):.1f}%" if savings_pct is not None else "n/a"
            summary = (
                f"Statistically significant usage increase of {abs(savings_sum):.2f} kWh "
                f"({pct_str}), {int(cfg.confidence_level * 100)}% CI [{lower:.2f}, {upper:.2f}] kWh."
            )
        else:
            status = "INCONCLUSIVE"
            summary = (
                f"Observed difference {savings_sum:.2f} kWh is within baseline uncertainty "
                f"({int(cfg.confidence_level * 100)}% CI [{lower:.2f}, {upper:.2f}] kWh)."
            )

        raw_scoreable_totals.append((actual_sum, expected_sum, margin))
        zone_results.append(
            {
                "zone_id": str(zone_id),
                "total_intervals": total_intervals,
                "scoreable_intervals": n,
                "excluded_intervals": excluded,
                "actual_kwh": round(actual_sum, 4),
                "expected_kwh": round(expected_sum, 4),
                "savings_kwh": round(savings_sum, 4),
                "savings_pct": round(savings_pct, 2) if savings_pct is not None else None,
                "uncertainty_kwh": round(margin, 4),
                "lower_bound_kwh": round(lower, 4),
                "upper_bound_kwh": round(upper, 4),
                "fractional_savings_uncertainty_pct": (
                    round(fsu_pct, 2) if fsu_pct is not None else None
                ),
                "confidence_level": cfg.confidence_level,
                "status": status,
                "summary": summary,
            }
        )

    scoreable_zones = [z for z in zone_results if z["status"] != "INSUFFICIENT_DATA"]
    p_actual = sum(t[0] for t in raw_scoreable_totals)
    p_expected = sum(t[1] for t in raw_scoreable_totals)
    p_savings = p_expected - p_actual

    if scoreable_zones:
        p_margin = float(math.sqrt(sum(t[2] * t[2] for t in raw_scoreable_totals)))
        p_lower = p_savings - p_margin
        p_upper = p_savings + p_margin
        p_pct = (p_savings / p_expected) * 100.0 if p_expected > 0 else None
        p_fsu = (p_margin / abs(p_savings)) * 100.0 if abs(p_savings) > 1e-6 else None
        if p_lower > 0.0:
            p_status = "VERIFIED_SAVINGS"
        elif p_upper < 0.0:
            p_status = "INCREASED_USAGE"
        else:
            p_status = "INCONCLUSIVE"
    else:
        p_margin = None
        p_lower = None
        p_upper = None
        p_pct = None
        p_fsu = None
        p_status = "INSUFFICIENT_DATA"

    portfolio = {
        "total_zones": len(zone_results),
        "scoreable_zones": len(scoreable_zones),
        "scoreable_intervals": sum(z["scoreable_intervals"] for z in scoreable_zones),
        "actual_kwh": round(p_actual, 4),
        "expected_kwh": round(p_expected, 4),
        "savings_kwh": round(p_savings, 4),
        "savings_pct": round(p_pct, 2) if p_pct is not None else None,
        "uncertainty_kwh": round(p_margin, 4) if p_margin is not None else None,
        "lower_bound_kwh": round(p_lower, 4) if p_lower is not None else None,
        "upper_bound_kwh": round(p_upper, 4) if p_upper is not None else None,
        "fractional_savings_uncertainty_pct": round(p_fsu, 2) if p_fsu is not None else None,
        "confidence_level": cfg.confidence_level,
        "status": p_status,
        "config": cfg_dict,
    }
    return portfolio, zone_results
