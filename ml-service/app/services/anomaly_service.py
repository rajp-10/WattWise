"""Run anomaly analysis on raw readings: validate -> features -> expected -> detect -> evidence.

Input is a DataFrame in the dataset's reading schema (the same columns as
``energy_readings.csv``); Phase 9 turns API payloads into exactly this shape.
Nothing here changes the input, deletes rows or invents values.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from app.models.anomaly import (
    STATUS_ANOMALY,
    STATUS_BELOW_EXPECTED,
    STATUS_CANDIDATE,
    STATUS_NORMAL,
    STATUS_NOT_EVALUATED,
    AnomalyConfig,
    build_evidence,
    detect_anomalies,
)
from app.models.predictor import STATUS_OK, ExpectedEnergyModel
from app.services.preprocessing import PreprocessingConfig, preprocess_readings

ALL_STATUSES = (STATUS_ANOMALY, STATUS_CANDIDATE, STATUS_BELOW_EXPECTED, STATUS_NORMAL, STATUS_NOT_EVALUATED)


@dataclass(frozen=True)
class AnomalyAnalysis:
    """Per-reading results (same index as the input) plus a summary."""

    results: pd.DataFrame
    summary: dict[str, Any]
    dataset_issues: list[dict[str, Any]]
    model_version: str


def _none_if_nan(series: pd.Series) -> list[Any]:
    return [None if pd.isna(v) else float(v) for v in series]


def analyze_readings(
    readings_df: pd.DataFrame,
    model: ExpectedEnergyModel,
    config: AnomalyConfig = AnomalyConfig(),
    *,
    with_evidence: bool = True,
) -> AnomalyAnalysis:
    """Judge each reading against what the model expects for that zone and hour."""
    # Only the zones that actually appear in this request: a request about 2 zones must not
    # be reported as "4 zones have no readings". Unknown zone ids stay INVALID (not in the table).
    zones_in_request = model.zones[model.zones["zone_id"].isin(readings_df["zone_id"])]
    prepared = preprocess_readings(readings_df, zones_in_request, PreprocessingConfig(feature_config=model.feature_config))
    meta, features = prepared.meta, prepared.features

    prediction = model.predict(features, meta)
    scale = model.residual_scale(meta["zone_id"], features["in_scheduled_hours"])
    evaluable = meta["scoreable"].to_numpy(dtype=bool) & (prediction["prediction_status"] == STATUS_OK).to_numpy()

    frame = pd.DataFrame(
        {
            "zone_id": meta["zone_id"].to_numpy(),
            "interval_start_local": meta["interval_start_local"].to_numpy(),
            "actual_kwh": meta["energy_kwh"].to_numpy(),
            "expected_kwh": prediction["expected_kwh"].to_numpy(),
            "residual_scale_kwh": scale.to_numpy(),
            "evaluable": evaluable,
        },
        index=meta.index,
    )
    detection = detect_anomalies(frame, config)

    quality_status = meta["quality_status"]
    quality_reasons = meta["quality_reasons"]
    results = pd.DataFrame(
        {
            "zone_id": meta["zone_id"],
            "timestamp_utc": meta["timestamp_utc"],
            "actual_energy_kwh": meta["energy_kwh"],
            "expected_energy_kwh": prediction["expected_kwh"],
            "residual_kwh": detection["residual_kwh"],
            "threshold_kwh": detection["threshold_kwh"],
            "z_score": detection["z_score"],
            "direction": detection["direction"],
            "anomaly_status": detection["anomaly_status"],
            "anomaly_detected": detection["anomaly_detected"],
            "severity": detection["severity"],
            "persistence_intervals": detection["persistence_intervals"],
            "data_quality": quality_status,
            "data_quality_reasons": quality_reasons.map(list),
            "model_used": prediction["model_used"],
            "prediction_status": prediction["prediction_status"],
        },
        index=meta.index,
    )

    if with_evidence:
        occupancy = features["occupancy_ratio"] if "occupancy_ratio" in features.columns else pd.Series(np.nan, index=meta.index)
        evidence = [
            build_evidence(
                status=row.anomaly_status,
                direction=row.direction,
                actual=row.actual_energy_kwh,
                expected=row.expected_energy_kwh,
                residual=row.residual_kwh,
                run_length=int(row.persistence_intervals),
                occupancy_ratio=occ,
                in_scheduled_hours=sched,
                quality_status=row.data_quality,
                quality_reasons=row.data_quality_reasons,
                prediction_status=row.prediction_status,
                min_persistence=config.min_persistence_intervals,
            )
            for row, occ, sched in zip(
                results.itertuples(index=False), occupancy.to_numpy(), features["in_scheduled_hours"].to_numpy()
            )
        ]
    else:
        evidence = [[] for _ in range(len(results))]
    results["evidence"] = evidence

    summary = _summarize(results, detection, config)
    return AnomalyAnalysis(
        results=results,
        summary=summary,
        dataset_issues=prepared.report["dataset_issues"],
        model_version=model.model_version,
    )


def _summarize(results: pd.DataFrame, detection: pd.DataFrame, config: AnomalyConfig) -> dict[str, Any]:
    counts = {s: int((results["anomaly_status"] == s).sum()) for s in ALL_STATUSES}
    events: list[dict[str, Any]] = []
    anomalous = detection["anomaly_status"] == STATUS_ANOMALY
    if anomalous.any():
        table = results[anomalous].assign(
            run_id=detection.loc[anomalous, "run_id"],
            run_peak=detection.loc[anomalous, "run_peak_severity"],
        )
        for (zone, run_id), group in table.groupby(["zone_id", "run_id"], sort=False):
            ordered = group.sort_values("timestamp_utc")
            events.append(
                {
                    "zone_id": zone,
                    "direction": ordered["direction"].iloc[0],
                    "start_timestamp_utc": ordered["timestamp_utc"].iloc[0],
                    "end_timestamp_utc": ordered["timestamp_utc"].iloc[-1],
                    "intervals": int(len(ordered)),
                    "total_excess_kwh": float(ordered["residual_kwh"].sum()),
                    "peak_severity": ordered["run_peak"].iloc[0],
                }
            )
    return {
        "total_readings": int(len(results)),
        "counts_by_status": counts,
        "anomalies_detected": counts[STATUS_ANOMALY],
        "events": events,
        "config": {
            "z_threshold": config.z_threshold,
            "min_abs_residual_kwh": config.min_abs_residual_kwh,
            "min_rel_residual": config.min_rel_residual,
            "min_persistence_intervals": config.min_persistence_intervals,
            "flag_below_expected": config.flag_below_expected,
        },
    }
