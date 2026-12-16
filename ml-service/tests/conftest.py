"""Shared pytest fixtures for the WattWise ML service tests."""

from __future__ import annotations

import pandas as pd
import pytest

from app.core.config import get_data_dir


@pytest.fixture(scope="session")
def _clean_readings_master() -> pd.DataFrame:
    """Load the clean readings CSV once per test session (never hand this out directly)."""
    return pd.read_csv(get_data_dir() / "energy_readings.csv")


@pytest.fixture(scope="session")
def _zones_master() -> pd.DataFrame:
    """Load the zones metadata CSV once per test session (never hand this out directly)."""
    return pd.read_csv(get_data_dir() / "zones_metadata.csv")


@pytest.fixture()
def clean_readings(_clean_readings_master: pd.DataFrame) -> pd.DataFrame:
    """Fresh copy of the clean readings for each test, so no test can corrupt another."""
    return _clean_readings_master.copy()


@pytest.fixture()
def zones(_zones_master: pd.DataFrame) -> pd.DataFrame:
    """Fresh copy of the zones metadata for each test."""
    return _zones_master.copy()


# ----------------------------------------------------------------------------------------
# Shared, session-scoped model fixtures (Phase 7 onwards). A FAST config keeps tests quick:
# the real defaults (200 trees, 6-point grid) are used by scripts/train_model.py.
# ----------------------------------------------------------------------------------------
from app.models.training import TrainingConfig, train_expected_energy_models  # noqa: E402
from app.services.preprocessing import preprocess_readings  # noqa: E402


@pytest.fixture(scope="session")
def fast_training_config() -> TrainingConfig:
    return TrainingConfig(
        rf_n_estimators=20,
        rf_min_samples_leaf_grid=(5,),
        rf_max_features_grid=(1.0,),
    )


@pytest.fixture(scope="session")
def prepared_all(_clean_readings_master: pd.DataFrame, _zones_master: pd.DataFrame):
    """Preprocessed clean dataset (all 6 zones)."""
    return preprocess_readings(_clean_readings_master.copy(), _zones_master.copy())


@pytest.fixture(scope="session")
def trained(prepared_all, _zones_master: pd.DataFrame, fast_training_config: TrainingConfig):
    """TrainingResult from a fast training run on the clean dataset (shared by many tests)."""
    return train_expected_energy_models(
        prepared_all, _zones_master.copy(), fast_training_config,
        data_classification="SYNTHETIC_SIMULATED_DATA",
    )
