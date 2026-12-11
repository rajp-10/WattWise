"""Read-only exploratory analysis and metadata cross-check for the WattWise synthetic dataset."""

from __future__ import annotations

import json
from pathlib import Path
import sys
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

_ML_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(_ML_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_ML_SERVICE_ROOT))

from app.core.config import get_data_dir


PLOTS_DIR = _ML_SERVICE_ROOT / "artifacts" / "exploration"
LOCAL_TIMEZONE = "Asia/Kolkata"
INTERVAL_MINUTES = 60


def load_dataset(
    data_dir: Path,
) -> tuple[dict[str, Any], pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Load metadata JSON and CSV files, then join readings with zone metadata."""
    if not data_dir.exists():
        raise FileNotFoundError(f"Synthetic data directory not found: {data_dir}")

    metadata = json.loads((data_dir / "dataset_metadata.json").read_text(encoding="utf-8"))
    zones_df = pd.read_csv(data_dir / "zones_metadata.csv", keep_default_na=True)
    readings_df = pd.read_csv(data_dir / "energy_readings.csv", keep_default_na=True)
    interventions_df = pd.read_csv(data_dir / "interventions.csv", keep_default_na=True)

    joined_df = readings_df.merge(
        zones_df,
        on="zone_id",
        how="left",
        validate="many_to_one",
    )

    # Derive local attributes using the interval-END rule:
    # timestamp_utc marks interval end -> convert to Asia/Kolkata, subtract 60 minutes for interval start.
    ts_utc = pd.to_datetime(joined_df["timestamp_utc"], format="%Y-%m-%dT%H:%M:%SZ", utc=True)
    local_end = ts_utc.dt.tz_convert(LOCAL_TIMEZONE)
    local_start = local_end - pd.Timedelta(minutes=INTERVAL_MINUTES)

    joined_df["ts_utc"] = ts_utc
    joined_df["local_end"] = local_end
    joined_df["local_start"] = local_start
    joined_df["local_year"] = local_start.dt.year
    joined_df["local_month"] = local_start.dt.month
    joined_df["local_hour"] = local_start.dt.hour
    joined_df["day_of_week"] = local_start.dt.day_of_week
    joined_df["day_type"] = np.where(joined_df["day_of_week"] >= 5, "Weekend", "Weekday")

    return metadata, zones_df, readings_df, interventions_df, joined_df


def print_section(title: str) -> None:
    """Print a formatted section header."""
    print(f"\n{'=' * 80}")
    print(title)
    print("=" * 80)


def check_required_columns(
    metadata: dict[str, Any],
    tables: dict[str, pd.DataFrame],
) -> None:
    """Compare loaded CSV columns against dataset_metadata.json csv_schemas."""
    print_section("1. REQUIRED COLUMNS CHECK (vs dataset_metadata.json csv_schemas)")
    csv_schemas: dict[str, list[str]] = metadata.get("csv_schemas", {})
    for filename, df in tables.items():
        expected = csv_schemas.get(filename, [])
        actual = list(df.columns)
        missing = [c for c in expected if c not in actual]
        extra = [c for c in actual if c not in expected]
        exact_match = actual == expected
        status = "PASS" if exact_match else "FAIL"
        print(
            f"- {filename}: [{status}] expected={len(expected)} cols, actual={len(actual)} cols, "
            f"missing={missing}, extra={extra}"
        )


def report_row_counts(
    zones_df: pd.DataFrame,
    readings_df: pd.DataFrame,
    interventions_df: pd.DataFrame,
    joined_df: pd.DataFrame,
) -> None:
    """Print overall table row counts and per-zone reading counts."""
    print_section("2. ROW COUNTS (OVERALL & PER ZONE)")
    print(f"zones_metadata.csv : {len(zones_df)}")
    print(f"energy_readings.csv: {len(readings_df)}")
    print(f"interventions.csv  : {len(interventions_df)}")
    unmatched = int(joined_df["zone_type"].isna().sum())
    print(f"Unmatched zone_id after left join: {unmatched}")

    per_zone = (
        joined_df.groupby(["zone_id", "zone_name", "zone_type"], dropna=False)
        .agg(
            row_count=("timestamp_utc", "count"),
            first_utc=("timestamp_utc", "min"),
            last_utc=("timestamp_utc", "max"),
        )
        .reset_index()
    )
    print("\nPer-zone row counts:")
    print(per_zone.to_string(index=False))


def report_nulls_and_duplicates(
    tables: dict[str, pd.DataFrame],
    joined_df: pd.DataFrame,
) -> None:
    """Print null counts across all CSVs and duplicate (zone_id, timestamp_utc) rows."""
    print_section("3. NULL VALUES & DUPLICATES ON (zone_id, timestamp_utc)")
    for filename, df in tables.items():
        null_counts = df.isna().sum()
        total_nulls = int(null_counts.sum())
        nonzero = null_counts[null_counts > 0]
        print(f"- {filename}: total_nulls={total_nulls}")
        if not nonzero.empty:
            for col, cnt in nonzero.items():
                print(f"    {col}: {int(cnt)}")

    dup_mask = joined_df.duplicated(subset=["zone_id", "timestamp_utc"], keep=False)
    dup_rows = int(joined_df.duplicated(subset=["zone_id", "timestamp_utc"]).sum())
    print(f"\nDuplicate (zone_id, timestamp_utc) count: {dup_rows}")
    if dup_rows > 0:
        dup_by_zone = joined_df.loc[dup_mask].groupby("zone_id").size()
        print(dup_by_zone.to_string())


def report_time_gaps(joined_df: pd.DataFrame) -> None:
    """Check 60-minute timestamp continuity per zone."""
    print_section("4. 60-MINUTE CONTINUITY GAPS PER ZONE")
    expected_delta = pd.Timedelta(minutes=INTERVAL_MINUTES)
    rows: list[dict[str, Any]] = []
    anomalies: list[str] = []

    for zid, grp in joined_df.groupby("zone_id", sort=True):
        sorted_grp = grp.sort_values("ts_utc")
        diffs = sorted_grp["ts_utc"].diff().dropna()
        non_60 = diffs[diffs != expected_delta]
        rows.append(
            {
                "zone_id": zid,
                "intervals_checked": len(diffs),
                "non_60m_gaps": int(len(non_60)),
                "min_step": str(diffs.min()) if len(diffs) else "N/A",
                "max_step": str(diffs.max()) if len(diffs) else "N/A",
            }
        )
        for idx in non_60.index[:5]:
            anomalies.append(
                f"  {zid} at {sorted_grp.loc[idx, 'timestamp_utc']}: step={non_60.loc[idx]}"
            )

    print(pd.DataFrame(rows).to_string(index=False))
    if anomalies:
        print("Sample gap anomalies:")
        print("\n".join(anomalies))


def report_energy_and_occupancy_bounds(joined_df: pd.DataFrame) -> None:
    """Check negative energy, data quality flags, occupancy vs max_occupancy, and weather/indoor ranges."""
    print_section("5. NEGATIVE ENERGY, OCCUPANCY VS MAX_OCCUPANCY & ENVIRONMENTAL RANGES")
    neg_count = int((joined_df["energy_kwh"] < 0).sum())
    print(f"Negative energy_kwh rows: {neg_count} (min energy_kwh = {joined_df['energy_kwh'].min():.4f})")
    print("data_quality_flag counts:")
    print(joined_df["data_quality_flag"].value_counts(dropna=False).to_string())

    occ_rows: list[dict[str, Any]] = []
    for zid, grp in joined_df.groupby("zone_id", sort=True):
        max_cap = int(grp["max_occupancy"].iloc[0])
        over_cap = int((grp["occupancy_count"] > max_cap).sum())
        under_zero = int((grp["occupancy_count"] < 0).sum())
        occ_rows.append(
            {
                "zone_id": zid,
                "max_occupancy_cap": max_cap,
                "obs_min": int(grp["occupancy_count"].min()),
                "obs_mean": round(float(grp["occupancy_count"].mean()), 2),
                "obs_max": int(grp["occupancy_count"].max()),
                "pct_of_cap_max": round(100.0 * float(grp["occupancy_count"].max()) / max_cap, 1)
                if max_cap > 0
                else 0.0,
                "under_zero_rows": under_zero,
                "over_cap_rows": over_cap,
            }
        )
    print("\nOccupancy vs max_occupancy per zone:")
    print(pd.DataFrame(occ_rows).to_string(index=False))

    env_cols = ["outdoor_temp_c", "outdoor_humidity_pct", "indoor_temp_c"]
    env_stats = joined_df[env_cols].agg(["min", "mean", "median", "max", "std"]).T.round(3)
    print("\nEnvironmental ranges (overall):")
    print(env_stats.to_string())


def report_largest_energy_jumps(joined_df: pd.DataFrame) -> None:
    """Compute largest contiguous hour-to-hour energy jumps per zone."""
    print_section("6. LARGEST HOUR-TO-HOUR ENERGY JUMPS PER ZONE")
    expected_delta = pd.Timedelta(minutes=INTERVAL_MINUTES)
    rows: list[dict[str, Any]] = []

    for zid, grp in joined_df.groupby("zone_id", sort=True):
        s = grp.sort_values("ts_utc").reset_index(drop=True)
        s["prev_kwh"] = s["energy_kwh"].shift(1)
        s["prev_local_start"] = s["local_start"].shift(1)
        s["prev_schedule"] = s["schedule_state"].shift(1)
        s["dt"] = s["ts_utc"].diff()
        s["delta_kwh"] = s["energy_kwh"] - s["prev_kwh"]

        contiguous = s[s["dt"] == expected_delta].copy()
        contiguous["abs_delta"] = contiguous["delta_kwh"].abs()

        max_up = contiguous.loc[contiguous["delta_kwh"].idxmax()]
        max_dn = contiguous.loc[contiguous["delta_kwh"].idxmin()]
        max_abs = contiguous.loc[contiguous["abs_delta"].idxmax()]

        rows.append(
            {
                "zone_id": zid,
                "max_abs_delta_kwh": round(float(max_abs["delta_kwh"]), 4),
                "max_abs_local_start": max_abs["local_start"].strftime("%Y-%m-%d %H:%M"),
                "max_up_kwh": round(float(max_up["delta_kwh"]), 4),
                "max_up_transition": f"{max_up['prev_kwh']:.3f} -> {max_up['energy_kwh']:.3f} "
                f"({max_up['prev_schedule']} -> {max_up['schedule_state']})",
                "max_up_local_start": max_up["local_start"].strftime("%Y-%m-%d %H:%M"),
                "max_down_kwh": round(float(max_dn["delta_kwh"]), 4),
                "max_down_transition": f"{max_dn['prev_kwh']:.3f} -> {max_dn['energy_kwh']:.3f} "
                f"({max_dn['prev_schedule']} -> {max_dn['schedule_state']})",
                "max_down_local_start": max_dn["local_start"].strftime("%Y-%m-%d %H:%M"),
            }
        )

    print(pd.DataFrame(rows).to_string(index=False))


def report_grouped_energy(joined_df: pd.DataFrame) -> None:
    """Report weekday vs weekend energy per zone type and energy by schedule_state and hvac_mode."""
    print_section("7. WEEKDAY VS WEEKEND ENERGY PER ZONE TYPE (IST INTERVAL-START)")
    wk_summary = (
        joined_df.groupby(["zone_type", "day_type"])["energy_kwh"]
        .agg(count="count", mean_kwh="mean", median_kwh="median", std_kwh="std", total_kwh="sum")
        .round(4)
        .reset_index()
    )
    print(wk_summary.to_string(index=False))

    pivot = wk_summary.pivot(index="zone_type", columns="day_type", values="mean_kwh")
    if {"Weekday", "Weekend"}.issubset(pivot.columns):
        pivot["weekday_to_weekend_ratio"] = (pivot["Weekday"] / pivot["Weekend"]).round(3)
        print("\nMean kWh pivot (Weekday vs Weekend):")
        print(pivot.round(4).to_string())

    print_section("8. ENERGY BY SCHEDULE_STATE AND BY HVAC_MODE")
    total_rows = len(joined_df)
    for col in ("schedule_state", "hvac_mode"):
        tbl = (
            joined_df.groupby(col)["energy_kwh"]
            .agg(
                row_count="count",
                mean_kwh="mean",
                median_kwh="median",
                min_kwh="min",
                max_kwh="max",
                total_kwh="sum",
            )
            .sort_values("total_kwh", ascending=False)
            .reset_index()
        )
        tbl["pct_rows"] = (100.0 * tbl["row_count"] / total_rows).round(2)
        for num_col in ("mean_kwh", "median_kwh", "min_kwh", "max_kwh", "total_kwh"):
            tbl[num_col] = tbl[num_col].round(4)
        print(f"\nBy {col}:")
        print(tbl.to_string(index=False))


def report_same_season_comparison(
    joined_df: pd.DataFrame,
    interventions_df: pd.DataFrame,
) -> None:
    """Compare Jan-Mar 2025 vs Jan-Mar 2026 per zone using local IST interval-start dates."""
    print_section("9. SAME-SEASON COMPARISON: JAN-MAR 2025 VS JAN-MAR 2026 (IST)")
    q1_mask = joined_df["local_month"].isin([1, 2, 3]) & joined_df["local_year"].isin([2025, 2026])
    q1 = joined_df.loc[q1_mask]

    iv_map = (
        interventions_df.groupby("zone_id")["measure_type"]
        .apply(lambda s: ", ".join(s.astype(str)))
        .to_dict()
    )

    rows: list[dict[str, Any]] = []
    for zid, grp in q1.groupby("zone_id", sort=True):
        g25 = grp[grp["local_year"] == 2025]
        g26 = grp[grp["local_year"] == 2026]
        mean25 = float(g25["energy_kwh"].mean())
        mean26 = float(g26["energy_kwh"].mean())
        tot25 = float(g25["energy_kwh"].sum())
        tot26 = float(g26["energy_kwh"].sum())
        pct = ((mean26 - mean25) / mean25 * 100.0) if mean25 != 0 else float("nan")
        rows.append(
            {
                "zone_id": zid,
                "zone_type": grp["zone_type"].iloc[0],
                "rows_2025": len(g25),
                "rows_2026": len(g26),
                "mean_kwh_2025": round(mean25, 4),
                "mean_kwh_2026": round(mean26, 4),
                "delta_mean_kwh": round(mean26 - mean25, 4),
                "total_kwh_2025": round(tot25, 2),
                "total_kwh_2026": round(tot26, 2),
                "delta_total_kwh": round(tot26 - tot25, 2),
                "pct_change": round(pct, 2),
                "simulated_intervention": iv_map.get(zid, "None (control)"),
            }
        )

    comp_df = pd.DataFrame(rows)
    print(comp_df.to_string(index=False))

    tot25_all = float(q1.loc[q1["local_year"] == 2025, "energy_kwh"].sum())
    tot26_all = float(q1.loc[q1["local_year"] == 2026, "energy_kwh"].sum())
    pct_all = (tot26_all - tot25_all) / tot25_all * 100.0 if tot25_all else float("nan")
    print(
        f"\nBuilding Q1 Total: 2025={tot25_all:.2f} kWh vs 2026={tot26_all:.2f} kWh "
        f"(delta={tot26_all - tot25_all:+.2f} kWh, {pct_all:+.2f}%)"
    )


def _compare_metric(
    checks: list[tuple[str, Any, Any, bool]],
    label: str,
    actual: Any,
    expected: Any,
    *,
    tol: float | None = None,
) -> None:
    if tol is not None and isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
        matched = abs(float(actual) - float(expected)) <= tol
    else:
        matched = actual == expected
    checks.append((label, actual, expected, matched))


def cross_check_metadata(
    metadata: dict[str, Any],
    zones_df: pd.DataFrame,
    readings_df: pd.DataFrame,
    interventions_df: pd.DataFrame,
    joined_df: pd.DataFrame,
) -> None:
    """Cross-check computed statistics against summary_statistics in dataset_metadata.json."""
    print_section("10. CROSS-CHECK AGAINST dataset_metadata.json summary_statistics")
    summary = metadata["summary_statistics"]
    intervention_start = metadata["period_boundaries_utc"]["intervention_start_utc"]
    checks: list[tuple[str, Any, Any, bool]] = []

    # Row counts & zone count
    _compare_metric(checks, "row_counts.zones_metadata", len(zones_df), summary["row_counts"]["zones_metadata"])
    _compare_metric(checks, "row_counts.energy_readings", len(readings_df), summary["row_counts"]["energy_readings"])
    _compare_metric(checks, "row_counts.interventions", len(interventions_df), summary["row_counts"]["interventions"])
    _compare_metric(checks, "zone_count", int(zones_df["zone_id"].nunique()), summary["zone_count"])

    # Date range UTC
    _compare_metric(
        checks,
        "date_range_utc.first_interval_end_utc",
        joined_df["ts_utc"].min().strftime("%Y-%m-%dT%H:%M:%SZ"),
        summary["date_range_utc"]["first_interval_end_utc"],
    )
    _compare_metric(
        checks,
        "date_range_utc.last_interval_end_utc",
        joined_df["ts_utc"].max().strftime("%Y-%m-%dT%H:%M:%SZ"),
        summary["date_range_utc"]["last_interval_end_utc"],
    )

    # Missing values & duplicates
    total_missing = int(readings_df.isna().sum().sum())
    _compare_metric(checks, "total_missing_values", total_missing, summary["total_missing_values"])
    for col, exp_miss in summary["missing_values_per_column"].items():
        act_miss = int(readings_df[col].isna().sum()) if col in readings_df.columns else -1
        _compare_metric(checks, f"missing_values.{col}", act_miss, exp_miss)

    dup_count = int(readings_df.duplicated(subset=["zone_id", "timestamp_utc"]).sum())
    _compare_metric(checks, "duplicate_readings", dup_count, summary["duplicate_readings"])

    # Global energy_kwh_stats
    energy = readings_df["energy_kwh"]
    energy_actual = {
        "min": round(float(energy.min()), 4),
        "max": round(float(energy.max()), 4),
        "mean": round(float(energy.mean()), 4),
        "median": round(float(energy.median()), 4),
        "std": round(float(energy.std()), 4),
        "total_kwh": round(float(energy.sum()), 4),
    }
    for key, exp_val in summary["energy_kwh_stats"].items():
        _compare_metric(checks, f"energy_kwh_stats.{key}", energy_actual[key], exp_val, tol=1e-4)

    # Global occupancy_stats
    occ = readings_df["occupancy_count"]
    occ_actual = {
        "min": int(occ.min()),
        "max": int(occ.max()),
        "mean": round(float(occ.mean()), 2),
        "median": float(occ.median()),
        "zero_occupancy_rows": int((occ == 0).sum()),
        "nonzero_occupancy_rows": int((occ > 0).sum()),
        "p95": float(np.percentile(occ, 95)),
    }
    for key, exp_val in summary["occupancy_stats"].items():
        tol = 1e-2 if key == "mean" else (1e-4 if isinstance(exp_val, float) else None)
        _compare_metric(checks, f"occupancy_stats.{key}", occ_actual[key], exp_val, tol=tol)

    # Zone-wise stats
    for zid, exp_zone in summary["zone_wise_stats"].items():
        grp = readings_df[readings_df["zone_id"] == zid]
        base_grp = grp[grp["timestamp_utc"] < intervention_start]
        rep_grp = grp[grp["timestamp_utc"] >= intervention_start]
        act_zone = {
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
        for key, exp_val in exp_zone.items():
            tol = 1e-2 if key == "mean_occupancy" else (1e-4 if isinstance(exp_val, float) else None)
            _compare_metric(checks, f"zone_wise.{zid}.{key}", act_zone[key], exp_val, tol=tol)

    mismatches = 0
    for label, actual, expected, matched in checks:
        tag = "MATCH" if matched else "MISMATCH"
        if not matched:
            mismatches += 1
        print(f"[{tag}] {label}: computed={actual} | metadata={expected}")

    print(
        f"\nCross-check summary: {len(checks) - mismatches}/{len(checks)} MATCH, "
        f"{mismatches} MISMATCH"
    )


def save_plots(joined_df: pd.DataFrame, plots_dir: Path) -> list[Path]:
    """Generate and save exploratory matplotlib plots."""
    plots_dir.mkdir(parents=True, exist_ok=True)
    zone_types = sorted(joined_df["zone_type"].dropna().unique())
    saved: list[Path] = []

    # Plot 1: Average daily profile per zone type (Weekday vs Weekend)
    fig, axes = plt.subplots(1, len(zone_types), figsize=(5.5 * len(zone_types), 4.5), sharey=False)
    if len(zone_types) == 1:
        axes = [axes]
    profile = (
        joined_df.groupby(["zone_type", "day_type", "local_hour"])["energy_kwh"]
        .mean()
        .reset_index()
    )
    for ax, ztype in zip(axes, zone_types):
        sub = profile[profile["zone_type"] == ztype]
        for dtype, color, ls in [("Weekday", "#1f77b4", "-"), ("Weekend", "#ff7f0e", "--")]:
            dsub = sub[sub["day_type"] == dtype].sort_values("local_hour")
            ax.plot(
                dsub["local_hour"],
                dsub["energy_kwh"],
                label=dtype,
                color=color,
                linestyle=ls,
                marker="o",
                markersize=3.5,
                linewidth=2.0,
            )
        ax.set_title(ztype)
        ax.set_xlabel("Local Hour Start (IST)")
        ax.set_ylabel("Mean Energy (kWh)")
        ax.set_xticks(range(0, 24, 3))
        ax.grid(True, alpha=0.3)
        ax.legend()
    fig.suptitle("Average Daily Energy Profile by Zone Type: Weekday vs Weekend (Synthetic Data)", y=1.02)
    fig.tight_layout()
    p1 = plots_dir / "avg_daily_profile_weekday_vs_weekend.png"
    fig.savefig(p1, dpi=150, bbox_inches="tight")
    plt.close(fig)
    saved.append(p1)

    # Plot 2: Energy vs Outdoor Temperature by zone type
    fig, axes = plt.subplots(1, len(zone_types), figsize=(5.5 * len(zone_types), 4.5), sharex=True)
    if len(zone_types) == 1:
        axes = [axes]
    for ax, ztype in zip(axes, zone_types):
        sub = joined_df[joined_df["zone_type"] == ztype]
        ax.scatter(
            sub["outdoor_temp_c"],
            sub["energy_kwh"],
            alpha=0.08,
            s=6,
            color="#2a9d8f",
            edgecolors="none",
            label="Hourly readings",
        )
        temp_bins = pd.cut(sub["outdoor_temp_c"], bins=20)
        binned = sub.groupby(temp_bins, observed=True).agg(
            temp_mid=("outdoor_temp_c", "mean"),
            energy_mean=("energy_kwh", "mean"),
        )
        ax.plot(
            binned["temp_mid"],
            binned["energy_mean"],
            color="#d62828",
            linewidth=2.2,
            label="Binned mean",
        )
        ax.set_title(ztype)
        ax.set_xlabel("Outdoor Temp (°C)")
        ax.set_ylabel("Energy (kWh)")
        ax.grid(True, alpha=0.3)
        ax.legend()
    fig.suptitle("Hourly Energy vs Outdoor Temperature by Zone Type (Synthetic Data)", y=1.02)
    fig.tight_layout()
    p2 = plots_dir / "energy_vs_outdoor_temp.png"
    fig.savefig(p2, dpi=150, bbox_inches="tight")
    plt.close(fig)
    saved.append(p2)

    # Plot 3: Occupancy vs Energy by zone type
    fig, axes = plt.subplots(1, len(zone_types), figsize=(5.5 * len(zone_types), 4.5))
    if len(zone_types) == 1:
        axes = [axes]
    for ax, ztype in zip(axes, zone_types):
        sub = joined_df[joined_df["zone_type"] == ztype]
        ax.scatter(
            sub["occupancy_count"],
            sub["energy_kwh"],
            alpha=0.10,
            s=8,
            color="#457b9d",
            edgecolors="none",
            label="Hourly readings",
        )
        occ_mean = (
            sub.groupby("occupancy_count")["energy_kwh"]
            .mean()
            .reset_index()
            .sort_values("occupancy_count")
        )
        ax.plot(
            occ_mean["occupancy_count"],
            occ_mean["energy_kwh"],
            color="#e63946",
            linewidth=2.0,
            label="Mean per occupancy",
        )
        ax.set_title(ztype)
        ax.set_xlabel("Occupancy Count")
        ax.set_ylabel("Energy (kWh)")
        ax.grid(True, alpha=0.3)
        ax.legend()
    fig.suptitle("Occupancy vs Hourly Energy by Zone Type (Synthetic Data)", y=1.02)
    fig.tight_layout()
    p3 = plots_dir / "occupancy_vs_energy.png"
    fig.savefig(p3, dpi=150, bbox_inches="tight")
    plt.close(fig)
    saved.append(p3)

    return saved


def main() -> None:
    """Run read-only dataset exploration, metadata cross-check, and plot export."""
    data_dir = get_data_dir()
    metadata, zones_df, readings_df, interventions_df, joined_df = load_dataset(data_dir)

    print("WATTWISE SYNTHETIC DATASET EXPLORATION REPORT (READ-ONLY)")
    print(f"Data directory : {data_dir}")
    print(f"Classification : {metadata.get('data_classification')} (schema {metadata.get('schema_version')})")
    print(f"Disclaimer     : {metadata.get('disclaimer')}")
    print(f"Interval rule  : timestamp_utc -> {LOCAL_TIMEZONE} minus {INTERVAL_MINUTES} min (interval-start)")

    tables = {
        "zones_metadata.csv": zones_df,
        "energy_readings.csv": readings_df,
        "interventions.csv": interventions_df,
    }

    check_required_columns(metadata, tables)
    report_row_counts(zones_df, readings_df, interventions_df, joined_df)
    report_nulls_and_duplicates(tables, joined_df)
    report_time_gaps(joined_df)
    report_energy_and_occupancy_bounds(joined_df)
    report_largest_energy_jumps(joined_df)
    report_grouped_energy(joined_df)
    report_same_season_comparison(joined_df, interventions_df)
    cross_check_metadata(metadata, zones_df, readings_df, interventions_df, joined_df)

    saved_plots = save_plots(joined_df, PLOTS_DIR)
    print_section("11. SAVED PLOTS")
    for plot_path in saved_plots:
        print(f"- {plot_path}")


if __name__ == "__main__":
    main()
