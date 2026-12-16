"""Statistical baseline: historical median per (zone, hour of day, working/non-working day).

This is the "reference to beat" for every ML model in Phase 7. It uses no machine
learning: for each zone it remembers the typical (median) consumption of each
hour on working days and on weekends/holidays.

Rules
-----
* HISTORY ONLY. The baseline is built from the rows it is given (``fit``) and can be
  limited to rows strictly before an ``as_of`` moment. ``predict`` can refuse to score
  any row that is not strictly after the end of that history
  (``require_out_of_sample=True``), so it is impossible to "predict the past with
  knowledge of the future" by accident.
* ZONES NEVER MIX. Every statistic is computed per zone.
* NOT ENOUGH HISTORY? FALL BACK, DON'T GUESS. If the exact group
  (zone, hour, day type) has fewer than ``min_samples`` observations, the next, coarser
  group is used (zone + hour, then the zone overall). Every prediction says which level
  it used and how many observations stand behind it. No group at all -> NaN, never 0.
* MISSING IS NOT ZERO. Training rows with a missing target are skipped and counted.
* The baseline is deliberately weather-blind. It is a benchmark, not the savings method.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

MODEL_TYPE = "historical_median"
_MAD_TO_SIGMA = 1.4826

LEVEL_ZONE_HOUR_DAYTYPE = "zone_hour_daytype"
LEVEL_ZONE_HOUR = "zone_hour"
LEVEL_ZONE = "zone"
LEVEL_NONE = "none"

# Finest -> coarsest. The first level with enough history wins.
LEVELS: tuple[tuple[str, tuple[str, ...]], ...] = (
    (LEVEL_ZONE_HOUR_DAYTYPE, ("zone_id", "local_hour", "is_working_day")),
    (LEVEL_ZONE_HOUR, ("zone_id", "local_hour")),
    (LEVEL_ZONE, ("zone_id",)),
)

_STAT_COLUMNS = ("n_samples", "expected_kwh", "mad_kwh", "scale_kwh")


@dataclass(frozen=True)
class BaselineConfig:
    """Baseline settings, saved with the fitted baseline."""

    min_samples: int = 10
    baseline_version: str = "1.0.0"

    def __post_init__(self) -> None:
        if self.min_samples < 1:
            raise ValueError("min_samples must be >= 1.")


class HistoricalMedianBaseline:
    """Median of past consumption for the same zone, hour and day type."""

    def __init__(self, config: BaselineConfig = BaselineConfig()) -> None:
        self.config = config
        self.tables_: dict[str, pd.DataFrame] | None = None
        self.history_start_local_: pd.Timestamp | None = None
        self.history_end_local_: pd.Timestamp | None = None
        self.fit_summary_: dict[str, Any] | None = None

    # ------------------------------------------------------------------ fit
    def fit(
        self,
        X: pd.DataFrame,
        y: pd.Series,
        meta: pd.DataFrame,
        *,
        as_of: str | pd.Timestamp | None = None,
    ) -> "HistoricalMedianBaseline":
        """Learn typical consumption from history.

        ``X`` needs ``local_hour`` and ``is_working_day`` (from Phase 5 features);
        ``meta`` needs ``zone_id`` and ``interval_start_local`` (from preprocessing).
        With ``as_of``, only rows whose interval started strictly before it are used.
        """
        for col in ("local_hour", "is_working_day"):
            if col not in X.columns:
                raise ValueError(f"X is missing required feature column {col!r}.")
        for col in ("zone_id", "interval_start_local"):
            if col not in meta.columns:
                raise ValueError(f"meta is missing required column {col!r}.")
        if not (len(X) == len(y) == len(meta)):
            raise ValueError("X, y and meta must have the same length.")

        df = pd.DataFrame(
            {
                "zone_id": meta["zone_id"].to_numpy(),
                "local_hour": X["local_hour"].to_numpy(dtype="float64"),
                "is_working_day": X["is_working_day"].to_numpy(dtype="float64"),
                "y": pd.to_numeric(y, errors="coerce").to_numpy(dtype="float64"),
                "t": pd.to_datetime(meta["interval_start_local"]).to_numpy(),
            }
        )
        rows_given = len(df)

        skipped_after_as_of = 0
        if as_of is not None:
            cutoff = pd.Timestamp(as_of)
            keep = (df["t"] < cutoff) & df["t"].notna()
            skipped_after_as_of = int((~keep).sum())
            df = df[keep]

        missing_target = df["y"].isna()
        missing_zone = df["zone_id"].isna()
        skipped_missing_target = int(missing_target.sum())
        df = df[~missing_target & ~missing_zone]

        if df.empty:
            raise ValueError("No usable history rows to fit the baseline.")

        tables: dict[str, pd.DataFrame] = {}
        groups_total: dict[str, int] = {}
        for level_name, keys in LEVELS:
            level_df = df.dropna(subset=list(keys))
            stats = self._group_stats(level_df, list(keys))
            groups_total[level_name] = int(len(stats))
            tables[level_name] = stats[stats["n_samples"] >= self.config.min_samples].reset_index(drop=True)

        self.tables_ = tables
        self.history_start_local_ = pd.Timestamp(df["t"].min())
        self.history_end_local_ = pd.Timestamp(df["t"].max())
        self.fit_summary_ = {
            "rows_given": rows_given,
            "rows_used": int(len(df)),
            "rows_skipped_missing_target": skipped_missing_target,
            "rows_skipped_after_as_of": skipped_after_as_of,
            "zones": sorted(str(z) for z in df["zone_id"].unique()),
            "groups_total": groups_total,
            "groups_with_enough_history": {k: int(len(v)) for k, v in tables.items()},
        }
        return self

    @staticmethod
    def _group_stats(df: pd.DataFrame, keys: list[str]) -> pd.DataFrame:
        stats = df.groupby(keys)["y"].agg(n_samples="count", expected_kwh="median").reset_index()
        merged = df.merge(stats[keys + ["expected_kwh"]], on=keys, how="left")
        merged["abs_dev"] = (merged["y"] - merged["expected_kwh"]).abs()
        mad = merged.groupby(keys)["abs_dev"].median().rename("mad_kwh").reset_index()
        stats = stats.merge(mad, on=keys, how="left")
        stats["scale_kwh"] = _MAD_TO_SIGMA * stats["mad_kwh"]
        return stats

    # -------------------------------------------------------------- predict
    def predict(
        self,
        X: pd.DataFrame,
        meta: pd.DataFrame,
        *,
        require_out_of_sample: bool = False,
    ) -> pd.DataFrame:
        """Expected consumption plus supporting metadata for every row.

        Columns: ``expected_kwh``, ``scale_kwh`` (robust spread of the group),
        ``n_samples`` (history behind the number), ``fallback_level`` and
        ``out_of_sample`` (row starts strictly after the end of the fitted history).
        """
        self._check_fitted()
        for col in ("local_hour", "is_working_day"):
            if col not in X.columns:
                raise ValueError(f"X is missing required feature column {col!r}.")
        if "zone_id" not in meta.columns or "interval_start_local" not in meta.columns:
            raise ValueError("meta needs 'zone_id' and 'interval_start_local'.")
        if len(X) != len(meta):
            raise ValueError("X and meta must have the same length.")

        starts = pd.to_datetime(meta["interval_start_local"]).to_numpy()
        out_of_sample = pd.Series(
            (starts > np.datetime64(self.history_end_local_)) & ~pd.isna(starts),
            index=X.index,
        )
        if require_out_of_sample and not out_of_sample.all():
            raise ValueError(
                f"{int((~out_of_sample).sum())} row(s) start at or before the end of the fitted "
                f"history ({self.history_end_local_}). Predicting them would use future data."
            )

        frame = pd.DataFrame(
            {
                "zone_id": meta["zone_id"].to_numpy(),
                "local_hour": X["local_hour"].to_numpy(dtype="float64"),
                "is_working_day": X["is_working_day"].to_numpy(dtype="float64"),
            }
        )
        n = len(frame)
        result = {
            "expected_kwh": np.full(n, np.nan),
            "scale_kwh": np.full(n, np.nan),
            "n_samples": np.zeros(n, dtype="int64"),
        }
        level_used = np.full(n, LEVEL_NONE, dtype=object)
        open_rows = np.ones(n, dtype=bool)

        for level_name, keys in LEVELS:
            table = self.tables_[level_name]
            if table.empty:
                continue
            joined = frame[list(keys)].merge(table, on=list(keys), how="left")
            hit = open_rows & joined["expected_kwh"].notna().to_numpy()
            if not hit.any():
                continue
            result["expected_kwh"][hit] = joined["expected_kwh"].to_numpy()[hit]
            result["scale_kwh"][hit] = joined["scale_kwh"].to_numpy()[hit]
            result["n_samples"][hit] = joined["n_samples"].to_numpy()[hit].astype("int64")
            level_used[hit] = level_name
            open_rows &= ~hit

        return pd.DataFrame(
            {
                "expected_kwh": result["expected_kwh"],
                "scale_kwh": result["scale_kwh"],
                "n_samples": result["n_samples"],
                "fallback_level": level_used,
                "out_of_sample": out_of_sample.to_numpy(),
            },
            index=X.index,
        )

    # ---------------------------------------------------------- persistence
    def to_dict(self) -> dict[str, Any]:
        """JSON-serialisable description of the fitted baseline (version + history + tables)."""
        self._check_fitted()
        return {
            "model_type": MODEL_TYPE,
            "baseline_version": self.config.baseline_version,
            "config": {"min_samples": self.config.min_samples},
            "history_start_local": self.history_start_local_.isoformat(),
            "history_end_local": self.history_end_local_.isoformat(),
            "fit_summary": self.fit_summary_,
            "tables": {
                name: table.astype(object).where(table.notna(), None).to_dict(orient="records")
                for name, table in self.tables_.items()
            },
        }

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> "HistoricalMedianBaseline":
        if payload.get("model_type") != MODEL_TYPE:
            raise ValueError(f"Not a {MODEL_TYPE} baseline payload.")
        model = cls(BaselineConfig(
            min_samples=int(payload["config"]["min_samples"]),
            baseline_version=str(payload["baseline_version"]),
        ))
        tables = {}
        for level_name, keys in LEVELS:
            cols = list(keys) + list(_STAT_COLUMNS)
            table = pd.DataFrame(payload["tables"][level_name], columns=cols)
            for col in cols:
                if col != "zone_id":
                    table[col] = pd.to_numeric(table[col])
            tables[level_name] = table
        model.tables_ = tables
        model.history_start_local_ = pd.Timestamp(payload["history_start_local"])
        model.history_end_local_ = pd.Timestamp(payload["history_end_local"])
        model.fit_summary_ = payload.get("fit_summary")
        return model

    def _check_fitted(self) -> None:
        if self.tables_ is None:
            raise RuntimeError("Baseline is not fitted. Call fit() first.")
