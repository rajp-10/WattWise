"""Dev tool: how good is the anomaly detector? (false alarms and detection rate)

Run from ml-service (after scripts/train_model.py):   python scripts/evaluate_anomaly_detection.py

A. FALSE ALARMS. Untouched ("control") zones in the reporting period are data the final model
   has never seen and where nothing unusual was injected. Confirmed anomalies there are false alarms.
B. DETECTION RATE. Synthetic "equipment left on" events are injected into the control zones on
   weekday evenings: extra kWh (a fraction of the zone's rated capacity) for 1-8 hours.
   We measure which events end up as a confirmed ANOMALY, and how fast.

Everything here is synthetic. It shows the detector works as designed on simulated data; it is
not evidence of accuracy on real buildings.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import get_data_dir
from app.core.settings import get_model_dir
from app.data.features import local_interval_start
from app.data.synthetic_config import INTERVENTION_START_UTC
from app.models.anomaly import STATUS_ANOMALY, STATUS_BELOW_EXPECTED, STATUS_CANDIDATE, AnomalyConfig
from app.models.predictor import ExpectedEnergyModel
from app.services.anomaly_service import analyze_readings

pd.set_option("display.width", 200)
MAGNITUDES = (0.05, 0.10, 0.20, 0.40)  # extra load as a fraction of the zone's total rated kW
DURATIONS = (1, 2, 4, 8)  # hours
EVENTS_PER_ZONE = 20
EVENT_START_HOUR = 21  # local time: evening, building is empty
SEED = 42


def pick_event_days(readings: pd.DataFrame, local_start: pd.Series, rng: np.random.Generator) -> list[pd.Timestamp]:
    """Distinct weekday evenings (not holidays), at least 3 days apart so events never touch."""
    days = pd.DatetimeIndex(sorted(local_start.dt.normalize().unique()))
    holiday_days = set(local_start[readings["is_holiday"].astype(bool)].dt.normalize())
    candidates = [d for d in days if d.day_of_week < 4 and d not in holiday_days and d < days.max() - pd.Timedelta(days=2)]
    rng.shuffle(candidates)
    chosen: list[pd.Timestamp] = []
    for day in candidates:
        if all(abs((day - other).days) >= 3 for other in chosen):
            chosen.append(day)
        if len(chosen) == EVENTS_PER_ZONE:
            break
    return sorted(chosen)


def main() -> None:
    data_dir, model_dir = get_data_dir(), get_model_dir()
    model = ExpectedEnergyModel.load(model_dir)
    readings = pd.read_csv(data_dir / "energy_readings.csv")
    zones = pd.read_csv(data_dir / "zones_metadata.csv")
    interventions = pd.read_csv(data_dir / "interventions.csv")
    treated = sorted(interventions["zone_id"].unique())
    controls = [z for z in sorted(zones["zone_id"]) if z not in treated]
    rated = (zones.set_index("zone_id")[["rated_hvac_kw", "rated_lighting_kw", "rated_equipment_kw"]].sum(axis=1)).to_dict()
    reporting = readings[readings["timestamp_utc"] >= INTERVENTION_START_UTC]
    config = AnomalyConfig()
    print(f"Model {model.model_version}; control zones: {controls}; treated zones: {treated}")

    # ---------------------------------------------------------------- A. false alarms
    clean = analyze_readings(reporting[reporting["zone_id"].isin(controls)], model, config, with_evidence=False)
    counts = clean.summary["counts_by_status"]
    n = clean.summary["total_readings"]
    print(f"\n=== A. FALSE ALARMS: {n:,} untouched control-zone hours (reporting period) ===")
    print(f"  confirmed ANOMALY : {counts[STATUS_ANOMALY]:>6,}  ({100 * counts[STATUS_ANOMALY] / n:.3f}%)")
    print(f"  CANDIDATE (1 hour): {counts[STATUS_CANDIDATE]:>6,}  ({100 * counts[STATUS_CANDIDATE] / n:.3f}%)")
    treated_run = analyze_readings(reporting[reporting["zone_id"].isin(treated)], model, config, with_evidence=False)
    t = treated_run.summary["counts_by_status"]
    print(f"  treated zones     : {t[STATUS_BELOW_EXPECTED]:,} of {treated_run.summary['total_readings']:,} hours are "
          f"BELOW_EXPECTED (the installed savings, informational); ANOMALY = {t[STATUS_ANOMALY]}")

    # ---------------------------------------------------------------- B. injected events
    rng = np.random.default_rng(SEED)
    recall = {m: {d: [] for d in DURATIONS} for m in MAGNITUDES}
    delay = {m: {d: [] for d in DURATIONS} for m in MAGNITUDES}
    false_alarm_rows = 0
    sample_evidence: list[str] = []
    for zone in controls:
        zone_df = reporting[reporting["zone_id"] == zone].copy()
        start = local_interval_start(zone_df, zones)
        days = pick_event_days(zone_df, start, rng)
        for magnitude in MAGNITUDES:
            extra = magnitude * rated[zone]
            for duration in DURATIONS:
                injected = zone_df.copy()
                windows = []
                for day in days:
                    t0 = day + pd.Timedelta(hours=EVENT_START_HOUR)
                    mask = ((start >= t0) & (start < t0 + pd.Timedelta(hours=duration))).to_numpy()
                    injected.loc[mask, "energy_kwh"] = np.minimum(injected.loc[mask, "energy_kwh"] + extra, rated[zone])
                    windows.append(mask)
                want_evidence = not sample_evidence and magnitude == 0.20 and duration == 4
                run = analyze_readings(injected, model, config, with_evidence=want_evidence)
                flagged = (run.results["anomaly_status"] == STATUS_ANOMALY).to_numpy()
                for mask in windows:
                    hit = flagged & mask
                    recall[magnitude][duration].append(bool(hit.any()))
                    if hit.any():
                        delay[magnitude][duration].append(int(np.argmax(hit[mask])) + config.min_persistence_intervals)
                near_event = np.zeros(len(zone_df), dtype=bool)
                for mask in windows:
                    near_event |= np.convolve(mask, np.ones(5), mode="same") > 0  # window +/- 2h
                false_alarm_rows += int((flagged & ~near_event).sum())
                if want_evidence and flagged.any():
                    row = run.results[flagged].iloc[0]
                    sample_evidence = [f"{zone} {row['timestamp_utc']} severity={row['severity']}"] + list(row["evidence"])

    recall_table = pd.DataFrame(
        {f"{d}h event": {f"+{int(m * 100)}% of rated kW": 100 * np.mean(recall[m][d]) for m in MAGNITUDES} for d in DURATIONS}
    )
    delay_table = pd.DataFrame(
        {f"{d}h event": {f"+{int(m * 100)}% of rated kW": (np.mean(delay[m][d]) if delay[m][d] else np.nan) for m in MAGNITUDES}
         for d in DURATIONS}
    )
    total_events = EVENTS_PER_ZONE * len(controls)
    print(f"\n=== B. DETECTION RATE (% of {total_events} injected events per cell confirmed as ANOMALY) ===")
    print(recall_table.round(0).to_string())
    print("\n  hours into the event when it can first be CONFIRMED (needs consecutive hours; detected events only):")
    print(delay_table.round(1).to_string())
    print(f"\n  false-alarm hours outside the injected windows, across all cells: {false_alarm_rows}")
    print("  A 1-hour event can never be confirmed: min_persistence_intervals=2 needs two consecutive hours.")
    if sample_evidence:
        print("\n  Example result for a detected event (what Java would receive):")
        for line in sample_evidence:
            print("   -", line)

    out = ROOT / "artifacts" / "anomaly_evaluation.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(
        json.dumps(
            {
                "model_version": model.model_version,
                "config": config.__dict__,
                "false_alarms_control_zones": {"hours": n, "anomaly": counts[STATUS_ANOMALY], "candidate": counts[STATUS_CANDIDATE]},
                "recall_pct": recall_table.round(1).to_dict(),
                "avg_hours_to_confirm": delay_table.round(2).to_dict(),
                "false_alarm_hours_outside_events": false_alarm_rows,
            },
            indent=2,
            default=float,
        ),
        encoding="utf-8",
    )
    print(f"\nSaved: {out}")


if __name__ == "__main__":
    main()
