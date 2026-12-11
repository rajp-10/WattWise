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
