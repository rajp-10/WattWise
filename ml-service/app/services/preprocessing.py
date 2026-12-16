"""Preprocessing: validate -> featurise -> split -> mark which rows may be used (Phase 5).

Golden rules
------------
* NOTHING IS DELETED. Every input row stays in the output; rows are only *marked*.
  Counts of what was excluded and why are returned in ``PreprocessedData.report``.
* NOTHING IS IMPUTED. A missing meter reading is never replaced by zero or a guess.
* THE REPORTING PERIOD IS NEVER USED TO FIT OR TUNE A MODEL. It is reserved for
  savings verification. ``PreprocessedData.fit_data`` refuses to return it.
* Splits are chronological and defined on LOCAL interval-START time, so every
  zone has the same boundaries and the 23:00-24:00 hour lands on the right day.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterable

import numpy as np
import pandas as pd

from app.data.features import (
    FeatureConfig,
    build_features,
    get_feature_columns,
    local_interval_start,
)
from app.data.validation import (
    STATUS_INVALID,
    STATUS_MISSING,
    STATUS_VALID,
    ValidationThresholds,
    validate_readings,
)

SPLIT_TRAIN = "train"
SPLIT_VALIDATION = "validation"
SPLIT_TEST = "test"
SPLIT_REPORTING = "reporting"
SPLIT_UNASSIGNED = "unassigned"  # timestamp could not be parsed
FIT_SPLITS: tuple[str, ...] = (SPLIT_TRAIN, SPLIT_VALIDATION, SPLIT_TEST)
ALL_SPLITS: tuple[str, ...] = FIT_SPLITS + (SPLIT_REPORTING, SPLIT_UNASSIGNED)


@dataclass(frozen=True)
class PreprocessingConfig:
    """Split boundaries are LOCAL interval-start times (upper bounds exclusive)."""

    feature_config: FeatureConfig = FeatureConfig()
    thresholds: ValidationThresholds = ValidationThresholds()
    train_end_local: str = "2025-09-01"  # train:      Jan-Aug 2025
    validation_end_local: str = "2025-11-01"  # validation: Sep-Oct 2025
    reporting_start_local: str = "2026-01-01"  # test: Nov-Dec 2025; reporting: 2026+
    # Quality statuses allowed to teach the baseline model. SUSPECT rows are kept in
    # the data (the anomaly stage needs them) but do not train the baseline by default:
    # a baseline must describe NORMAL operation, not learn the waste it should flag.
    fit_statuses: tuple[str, ...] = (STATUS_VALID,)

    def __post_init__(self) -> None:
        t1 = pd.Timestamp(self.train_end_local)
        t2 = pd.Timestamp(self.validation_end_local)
        t3 = pd.Timestamp(self.reporting_start_local)
        if not (t1 < t2 < t3):
            raise ValueError(
                "Split boundaries must satisfy train_end < validation_end < reporting_start, got "
                f"{self.train_end_local}, {self.validation_end_local}, {self.reporting_start_local}."
            )
        if not self.fit_statuses:
            raise ValueError("fit_statuses must not be empty.")

    def to_dict(self) -> dict[str, Any]:
        return {
            "feature_config": self.feature_config.to_dict(),
            "train_end_local": self.train_end_local,
            "validation_end_local": self.validation_end_local,
            "reporting_start_local": self.reporting_start_local,
            "fit_statuses": list(self.fit_statuses),
        }


@dataclass(frozen=True)
class PreprocessedData:
    """Row-aligned outputs (same index and length as the input readings)."""

    meta: pd.DataFrame
    features: pd.DataFrame
    feature_columns: tuple[str, ...]
    config: PreprocessingConfig
    report: dict[str, Any] = field(default_factory=dict)

    def fit_data(self, splits: Iterable[str]) -> tuple[pd.DataFrame, pd.Series, pd.DataFrame]:
        """(X, y, meta) of rows allowed to fit/tune/evaluate a baseline model.

        Raises ValueError if the reporting period is requested: that data is
        reserved for savings verification and must never touch model fitting.
        """
        wanted = tuple(splits)
        bad = [s for s in wanted if s not in FIT_SPLITS]
        if bad:
            raise ValueError(
                f"fit_data only serves splits {FIT_SPLITS}; got {bad}. The reporting period is "
                "reserved for savings verification and must not be used to fit or tune models."
            )
        mask = self.meta["fit_eligible"] & self.meta["split"].isin(wanted)
        return self.features[mask], self.meta.loc[mask, "energy_kwh"], self.meta[mask]

    def scoring_data(self, splits: Iterable[str]) -> tuple[pd.DataFrame, pd.Series, pd.DataFrame]:
        """(X, y, meta) of rows we can score with a trained model, any split.

        Includes SUSPECT rows (the anomaly stage needs them); excludes MISSING/INVALID
        rows and rows whose features or target are incomplete.
        """
        wanted = tuple(splits)
        mask = self.meta["scoreable"] & self.meta["split"].isin(wanted)
        return self.features[mask], self.meta.loc[mask, "energy_kwh"], self.meta[mask]


def assign_splits(local_start: pd.Series, config: PreprocessingConfig) -> pd.Series:
    """Chronological split label per row from LOCAL interval-start time."""
    t1 = pd.Timestamp(config.train_end_local)
    t2 = pd.Timestamp(config.validation_end_local)
    t3 = pd.Timestamp(config.reporting_start_local)
    labels = np.select(
        [local_start.isna().to_numpy(), (local_start < t1).to_numpy(),
         (local_start < t2).to_numpy(), (local_start < t3).to_numpy()],
        [SPLIT_UNASSIGNED, SPLIT_TRAIN, SPLIT_VALIDATION, SPLIT_TEST],
        default=SPLIT_REPORTING,
    )
    return pd.Series(labels, index=local_start.index, name="split", dtype="object")


def preprocess_readings(
    readings_df: pd.DataFrame,
    zones_df: pd.DataFrame,
    config: PreprocessingConfig = PreprocessingConfig(),
) -> PreprocessedData:
    """Validate, featurise and split readings. Inputs are never modified or shortened."""
    quality = validate_readings(readings_df, zones_df, config.thresholds)
    features = build_features(readings_df, zones_df, config.feature_config)
    feature_cols = get_feature_columns(config.feature_config)
    local = local_interval_start(readings_df, zones_df)
    split = assign_splits(local, config)

    energy = pd.to_numeric(readings_df["energy_kwh"], errors="coerce")
    status = quality.row_quality["quality_status"]

    feature_complete = features[list(feature_cols)].notna().all(axis=1)
    target_available = energy.notna()
    not_missing_or_invalid = ~status.isin([STATUS_MISSING, STATUS_INVALID])
    status_ok_for_fit = status.isin(config.fit_statuses)
    in_fit_split = split.isin(FIT_SPLITS)

    scoreable = not_missing_or_invalid & feature_complete & target_available
    fit_eligible = status_ok_for_fit & feature_complete & target_available & in_fit_split

    meta = pd.DataFrame(
        {
            "zone_id": readings_df["zone_id"].to_numpy(),
            "timestamp_utc": readings_df["timestamp_utc"].to_numpy(),
            "interval_start_local": local.to_numpy(),
            "energy_kwh": energy.to_numpy(),
            "quality_status": status.to_numpy(),
            "quality_reasons": quality.row_quality["quality_reasons"].to_numpy(),
            "split": split.to_numpy(),
            "feature_complete": feature_complete.to_numpy(),
            "scoreable": scoreable.to_numpy(),
            "fit_eligible": fit_eligible.to_numpy(),
        },
        index=readings_df.index,
    )

    report = _build_report(meta, quality.dataset_issues, config, in_fit_split.to_numpy(),
                           status_ok_for_fit.to_numpy(), feature_complete.to_numpy(),
                           target_available.to_numpy())
    return PreprocessedData(meta=meta, features=features, feature_columns=feature_cols,
                            config=config, report=report)


def _build_report(
    meta: pd.DataFrame,
    dataset_issues: list[dict[str, Any]],
    config: PreprocessingConfig,
    in_fit_split: np.ndarray,
    status_ok: np.ndarray,
    feature_complete: np.ndarray,
    target_available: np.ndarray,
) -> dict[str, Any]:
    """Counts of what was kept and what was excluded from fitting, and why."""
    fit_rows = meta[meta["fit_eligible"]]
    in_fit = in_fit_split
    return {
        "total_rows": int(len(meta)),
        "rows_by_split": {s: int((meta["split"] == s).sum()) for s in ALL_SPLITS},
        "rows_by_quality_status": {k: int(v) for k, v in meta["quality_status"].value_counts().items()},
        "fit_eligible_rows": int(len(fit_rows)),
        "fit_eligible_by_split": {s: int((fit_rows["split"] == s).sum()) for s in FIT_SPLITS},
        "fit_eligible_by_zone": {str(k): int(v) for k, v in fit_rows["zone_id"].value_counts().sort_index().items()},
        "scoreable_rows": int(meta["scoreable"].sum()),
        # Reasons are not exclusive: one row can fail several checks.
        "excluded_from_fit": {
            "total": int((~meta["fit_eligible"]).sum()),
            "outside_fit_splits_(reporting_or_unassigned)": int((~in_fit).sum()),
            "quality_status_not_allowed": int((in_fit & ~status_ok).sum()),
            "incomplete_features": int((in_fit & ~feature_complete).sum()),
            "missing_target": int((in_fit & ~target_available).sum()),
        },
        "dataset_issues": dataset_issues,
        "config": config.to_dict(),
    }
