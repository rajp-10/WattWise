"""Automated test suite for WattWise synthetic dataset generation and validation."""

from __future__ import annotations

import json
from pathlib import Path
import sys

import pandas as pd
import pytest

_ML_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(_ML_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_ML_SERVICE_ROOT))

from app.data.dataset_validator import validate_dataset, validate_exported_csvs
from app.data.synthetic_config import (
    DEFAULT_SEED,
    DEFAULT_ZONES,
    ENERGY_READINGS_COLUMNS,
    EXPECTED_HOURS_PER_ZONE,
    EXPECTED_TOTAL_READINGS,
    FIRST_INTERVAL_END_UTC,
    GenerationConfig,
    INTERVENTIONS_COLUMNS,
    INTERVENTION_START_UTC,
    LAST_BASELINE_END_UTC,
    LAST_INTERVAL_END_UTC,
    ZONES_METADATA_COLUMNS,
    ZoneSpec,
)
from app.data.synthetic_generator import generate_synthetic_dataset
from scripts.generate_synthetic_data import write_and_validate_dataset


@pytest.fixture(scope="module")
def default_dataset():
    return generate_synthetic_dataset(GenerationConfig(seed=DEFAULT_SEED))


def test_frozen_schemas_and_excluded_columns(default_dataset) -> None:
    assert tuple(default_dataset.zones_metadata.columns) == ZONES_METADATA_COLUMNS
    assert tuple(default_dataset.energy_readings.columns) == ENERGY_READINGS_COLUMNS
    assert tuple(default_dataset.interventions.columns) == INTERVENTIONS_COLUMNS

    assert "avg_power_kw" not in default_dataset.energy_readings.columns
    assert "peak_power_kw" not in default_dataset.energy_readings.columns


def test_full_validation_passes_on_generated_dataset(default_dataset) -> None:
    result = validate_dataset(
        default_dataset.zones_metadata,
        default_dataset.energy_readings,
        default_dataset.interventions,
        require_clean_primary=True,
    )
    assert result.is_valid, f"Validation errors: {result.errors}"
    assert result.summary["row_counts"]["zones_metadata"] == 6
    assert result.summary["row_counts"]["energy_readings"] == EXPECTED_TOTAL_READINGS
    assert result.summary["row_counts"]["interventions"] == 2
    assert result.summary["total_missing_values"] == 0
    assert result.summary["duplicate_readings"] == 0


def test_interval_end_timestamps_and_bounds(default_dataset) -> None:
    df = default_dataset.energy_readings
    assert df["timestamp_utc"].min() == FIRST_INTERVAL_END_UTC
    assert df["timestamp_utc"].max() == LAST_INTERVAL_END_UTC
    assert df["timestamp_utc"].str.endswith(":30:00Z").all()

    counts_per_zone = df.groupby("zone_id").size().to_dict()
    assert len(counts_per_zone) == 6
    assert all(count == EXPECTED_HOURS_PER_ZONE for count in counts_per_zone.values())

    # Verify baseline vs reporting split counts.
    baseline_rows = df[df["timestamp_utc"] < INTERVENTION_START_UTC]
    reporting_rows = df[df["timestamp_utc"] >= INTERVENTION_START_UTC]
    assert baseline_rows["timestamp_utc"].max() == LAST_BASELINE_END_UTC
    assert len(baseline_rows) == 52560
    assert len(reporting_rows) == 12960


def test_reproducibility_with_fixed_seed(default_dataset) -> None:
    ds_repeat = generate_synthetic_dataset(GenerationConfig(seed=DEFAULT_SEED))
    pd.testing.assert_frame_equal(default_dataset.zones_metadata, ds_repeat.zones_metadata)
    pd.testing.assert_frame_equal(default_dataset.energy_readings, ds_repeat.energy_readings)
    pd.testing.assert_frame_equal(default_dataset.interventions, ds_repeat.interventions)

    ds_other = generate_synthetic_dataset(GenerationConfig(seed=99))
    assert not default_dataset.energy_readings["energy_kwh"].equals(
        ds_other.energy_readings["energy_kwh"]
    )


def test_baseline_and_control_zones_isolated_from_interventions(default_dataset) -> None:
    no_iv_dataset = generate_synthetic_dataset(GenerationConfig(seed=DEFAULT_SEED, interventions=()))
    df_with_iv = default_dataset.energy_readings
    df_no_iv = no_iv_dataset.energy_readings

    # Baseline period must match identically even when interventions are configured.
    base_with = df_with_iv[df_with_iv["timestamp_utc"] < INTERVENTION_START_UTC].reset_index(drop=True)
    base_no = df_no_iv[df_no_iv["timestamp_utc"] < INTERVENTION_START_UTC].reset_index(drop=True)
    pd.testing.assert_frame_equal(base_with, base_no)

    # All four control zones must match identically across the entire 15-month period.
    control_zones = ["ZONE-LAB-102", "ZONE-CLS-202", "ZONE-OFF-301", "ZONE-OFF-302"]
    ctrl_with = df_with_iv[df_with_iv["zone_id"].isin(control_zones)].reset_index(drop=True)
    ctrl_no = df_no_iv[df_no_iv["zone_id"].isin(control_zones)].reset_index(drop=True)
    pd.testing.assert_frame_equal(ctrl_with, ctrl_no)

    # Treatment zones should exhibit non-zero difference in reporting period without altering occupancy/weather.
    for treated_zone in ("ZONE-LAB-101", "ZONE-CLS-201"):
        rep_with = df_with_iv[
            (df_with_iv["zone_id"] == treated_zone)
            & (df_with_iv["timestamp_utc"] >= INTERVENTION_START_UTC)
        ].reset_index(drop=True)
        rep_no = df_no_iv[
            (df_no_iv["zone_id"] == treated_zone)
            & (df_no_iv["timestamp_utc"] >= INTERVENTION_START_UTC)
        ].reset_index(drop=True)
        pd.testing.assert_series_equal(rep_with["occupancy_count"], rep_no["occupancy_count"])
        pd.testing.assert_series_equal(rep_with["outdoor_temp_c"], rep_no["outdoor_temp_c"])
        assert not rep_with["energy_kwh"].equals(rep_no["energy_kwh"])


def test_invalid_configurations_fail_clearly() -> None:
    with pytest.raises(ValueError, match="seed"):
        generate_synthetic_dataset(GenerationConfig(seed=-1))

    with pytest.raises(ValueError, match="interval_minutes"):
        generate_synthetic_dataset(GenerationConfig(interval_minutes=30))

    with pytest.raises(ValueError, match="timezone"):
        generate_synthetic_dataset(GenerationConfig(timezone_name="Invalid/Timezone"))

    with pytest.raises(ValueError, match="last_interval_end_utc"):
        generate_synthetic_dataset(
            GenerationConfig(
                first_interval_end_utc="2025-02-01T18:30:00Z",
                last_interval_end_utc="2025-01-01T18:30:00Z",
            )
        )

    bad_zone = ZoneSpec(
        org_id="ORG-DEMO-EDU",
        building_id="BLD-ENG-01",
        building_name="Test",
        timezone="Asia/Kolkata",
        zone_id="ZONE-BAD",
        zone_name="Bad",
        zone_type="CLASSROOM",
        floor_number=1,
        floor_area_sqm=-10.0,
        max_occupancy=10,
        rated_hvac_kw=5.0,
        rated_lighting_kw=1.0,
        rated_equipment_kw=1.0,
        scheduled_open_local="08:00",
        scheduled_close_local="17:00",
    )
    with pytest.raises(ValueError, match="floor_area_sqm"):
        generate_synthetic_dataset(GenerationConfig(zones=(bad_zone,)))


def test_validator_catches_duplicates_and_missing_rules(default_dataset) -> None:
    bad_readings = default_dataset.energy_readings.copy()
    bad_readings.loc[0, "energy_kwh"] = None
    res_null = validate_dataset(
        default_dataset.zones_metadata,
        bad_readings,
        default_dataset.interventions,
        require_clean_primary=True,
    )
    assert not res_null.is_valid

    # In fixture mode, MISSING_METER_READ must have NULL energy_kwh (not 0).
    fixture_readings = default_dataset.energy_readings.copy()
    fixture_readings.loc[0, "data_quality_flag"] = "MISSING_METER_READ"
    fixture_readings.loc[0, "energy_kwh"] = 0.0
    res_zero_missing = validate_dataset(
        default_dataset.zones_metadata,
        fixture_readings,
        default_dataset.interventions,
        require_clean_primary=False,
    )
    assert not res_zero_missing.is_valid

    # Duplicate row detection.
    dup_readings = pd.concat(
        [default_dataset.energy_readings, default_dataset.energy_readings.iloc[[0]]],
        ignore_index=True,
    )
    res_dup = validate_dataset(
        default_dataset.zones_metadata,
        dup_readings,
        default_dataset.interventions,
        require_clean_primary=True,
    )
    assert not res_dup.is_valid


def test_export_and_validate_from_disk(tmp_path: Path) -> None:
    summary = write_and_validate_dataset(output_dir=tmp_path, seed=DEFAULT_SEED)
    assert summary["row_counts"]["energy_readings"] == EXPECTED_TOTAL_READINGS

    disk_check = validate_exported_csvs(tmp_path)
    assert disk_check.is_valid, f"Disk validation errors: {disk_check.errors}"

    metadata = json.loads((tmp_path / "dataset_metadata.json").read_text(encoding="utf-8"))
    assert metadata["is_synthetic"] is True
    assert metadata["random_seed"] == DEFAULT_SEED
    assert (tmp_path / "README.md").exists()
