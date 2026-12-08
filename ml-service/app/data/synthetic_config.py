"""Configuration and frozen Phase 2 schema constants for WattWise synthetic data."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date


GENERATOR_VERSION = "1.0.0"
SCHEMA_VERSION = "2.0.0-interval-end-frozen"
DEFAULT_SEED = 42

ORG_ID = "ORG-DEMO-EDU"
BUILDING_ID = "BLD-ENG-01"
BUILDING_NAME = "Engineering Block A"
TIMEZONE_NAME = "Asia/Kolkata"

INTERVAL_MINUTES = 60
FIRST_INTERVAL_END_UTC = "2024-12-31T19:30:00Z"
LAST_BASELINE_END_UTC = "2025-12-31T18:30:00Z"
INTERVENTION_START_UTC = "2025-12-31T19:30:00Z"
LAST_INTERVAL_END_UTC = "2026-03-31T18:30:00Z"

EXPECTED_HOURS_PER_ZONE = 10920
EXPECTED_BASELINE_HOURS_PER_ZONE = 8760
EXPECTED_REPORTING_HOURS_PER_ZONE = 2160
EXPECTED_ZONE_COUNT = 6
EXPECTED_TOTAL_READINGS = EXPECTED_HOURS_PER_ZONE * EXPECTED_ZONE_COUNT

# Frozen Phase 2 CSV column contracts (do not add, remove, or rename).
ZONES_METADATA_COLUMNS: tuple[str, ...] = (
    "org_id",
    "building_id",
    "building_name",
    "timezone",
    "zone_id",
    "zone_name",
    "zone_type",
    "floor_number",
    "floor_area_sqm",
    "max_occupancy",
    "rated_hvac_kw",
    "rated_lighting_kw",
    "rated_equipment_kw",
    "scheduled_open_local",
    "scheduled_close_local",
)

ENERGY_READINGS_COLUMNS: tuple[str, ...] = (
    "zone_id",
    "timestamp_utc",
    "interval_minutes",
    "energy_kwh",
    "occupancy_count",
    "schedule_state",
    "hvac_mode",
    "equipment_state",
    "lighting_state",
    "outdoor_temp_c",
    "outdoor_humidity_pct",
    "indoor_temp_c",
    "setpoint_temp_c",
    "is_holiday",
    "data_quality_flag",
)

INTERVENTIONS_COLUMNS: tuple[str, ...] = (
    "intervention_id",
    "zone_id",
    "measure_type",
    "start_timestamp_utc",
    "end_timestamp_utc",
    "is_simulated",
    "description",
)

VALID_ZONE_TYPES: tuple[str, ...] = ("COMPUTER_LAB", "CLASSROOM", "FACULTY_OFFICE")
VALID_SCHEDULE_STATES: tuple[str, ...] = (
    "OCCUPIED_OPERATING",
    "PRE_CONDITIONING",
    "UNOCCUPIED_SETBACK",
    "WEEKEND_CLOSED",
    "HOLIDAY_CLOSED",
    "MAINTENANCE_OVERRIDE",
)
VALID_HVAC_MODES: tuple[str, ...] = (
    "OFF",
    "FAN_ONLY",
    "COOLING",
    "HEATING",
    "ECONOMIZER",
)
VALID_EQUIPMENT_STATES: tuple[str, ...] = (
    "OFF",
    "STANDBY",
    "PARTIAL_LOAD",
    "FULL_LOAD",
)
VALID_LIGHTING_STATES: tuple[str, ...] = ("OFF", "DIMMED", "ON")
VALID_DATA_QUALITY_FLAGS: tuple[str, ...] = (
    "VALID",
    "ESTIMATED",
    "SENSOR_FAULT",
    "MISSING_METER_READ",
)


@dataclass(frozen=True)
class ZoneSpec:
    """Static metadata specification for a single building zone."""

    org_id: str
    building_id: str
    building_name: str
    timezone: str
    zone_id: str
    zone_name: str
    zone_type: str
    floor_number: int
    floor_area_sqm: float
    max_occupancy: int
    rated_hvac_kw: float
    rated_lighting_kw: float
    rated_equipment_kw: float
    scheduled_open_local: str
    scheduled_close_local: str

    @property
    def total_rated_kw(self) -> float:
        """Total connected electrical load capacity in kW."""
        return self.rated_hvac_kw + self.rated_lighting_kw + self.rated_equipment_kw


@dataclass(frozen=True)
class InterventionSpec:
    """Simulated M&V intervention specification."""

    intervention_id: str
    zone_id: str
    measure_type: str
    start_timestamp_utc: str
    end_timestamp_utc: str | None
    is_simulated: bool
    description: str


@dataclass(frozen=True)
class PhysicalModelParams:
    """Explicit physical and stochastic parameters for the bottom-up synthetic model."""

    # Base/standby fractions of rated equipment capacity by zone_type.
    alpha_base_by_zone_type: dict[str, float]
    # Emergency/egress lighting fraction of rated lighting capacity.
    beta_emerg_lighting: float = 0.02
    # Variable lighting factors by lighting_state.
    lighting_factor_off: float = 0.0
    lighting_factor_dimmed: float = 0.45
    lighting_factor_on: float = 0.88
    # HVAC fan & ventilation ratios relative to rated_hvac_kw.
    gamma_vent_active: float = 0.12
    gamma_fan_only: float = 0.16
    # Area-normalized thermal envelope conductance in kW_th / (m^2 * degC).
    c_env_kw_per_sqm_c: float = 0.011
    # HVAC electrical-to-thermal coefficients of performance.
    cop_cooling: float = 3.2
    cop_heating: float = 2.8
    # Internal sensible heat gain coefficients.
    heat_gain_per_occupant_kw: float = 0.09
    heat_gain_equipment_fraction: float = 0.65
    # Thermal inertia weights tau (weight on previous hour indoor_temp_c).
    tau_hvac_active: float = 0.45
    tau_fan_only: float = 0.65
    tau_hvac_off: float = 0.80
    # Weather AR(1) and sensor noise parameters.
    weather_ar1_rho: float = 0.94
    weather_ar1_sigma_c: float = 0.45
    outdoor_temp_noise_sigma_c: float = 0.20
    humidity_ar1_rho: float = 0.92
    humidity_ar1_sigma_pct: float = 2.2
    humidity_noise_sigma_pct: float = 1.5
    # Occupancy variation parameters.
    occ_day_sigma: float = 0.10
    occ_day_min: float = 0.65
    occ_day_max: float = 1.25
    occ_hour_sigma: float = 0.08
    occ_hour_min: float = 0.70
    occ_hour_max: float = 1.25
    # Zone operational disturbance AR(1) and component measurement noise.
    zone_disturbance_rho: float = 0.55
    zone_disturbance_sigma: float = 0.04
    zone_disturbance_clip: float = 0.18
    equip_noise_sigma: float = 0.025
    equip_noise_clip: float = 0.10
    light_noise_sigma: float = 0.020
    light_noise_clip: float = 0.08
    hvac_noise_sigma: float = 0.030
    hvac_noise_clip: float = 0.12
    indoor_temp_noise_sigma_c: float = 0.15
    # Simulated intervention parameters.
    lab_standby_alpha_policy: float = 0.045
    lab_standby_feq_policy: float = 0.015
    lab_partial_idle_multiplier: float = 0.82
    lab_partial_occ_threshold: float = 0.60
    cls_cooling_setpoint_delta_c: float = 1.5


DEFAULT_PHYSICAL_PARAMS = PhysicalModelParams(
    alpha_base_by_zone_type={
        "COMPUTER_LAB": 0.12,
        "CLASSROOM": 0.03,
        "FACULTY_OFFICE": 0.07,
    }
)

DEFAULT_ZONES: tuple[ZoneSpec, ...] = (
    ZoneSpec(
        org_id=ORG_ID,
        building_id=BUILDING_ID,
        building_name=BUILDING_NAME,
        timezone=TIMEZONE_NAME,
        zone_id="ZONE-LAB-101",
        zone_name="CS Computing Lab 101",
        zone_type="COMPUTER_LAB",
        floor_number=1,
        floor_area_sqm=140.0,
        max_occupancy=50,
        rated_hvac_kw=18.0,
        rated_lighting_kw=2.8,
        rated_equipment_kw=22.0,
        scheduled_open_local="08:00",
        scheduled_close_local="19:00",
    ),
    ZoneSpec(
        org_id=ORG_ID,
        building_id=BUILDING_ID,
        building_name=BUILDING_NAME,
        timezone=TIMEZONE_NAME,
        zone_id="ZONE-LAB-102",
        zone_name="AI & Systems Lab 102",
        zone_type="COMPUTER_LAB",
        floor_number=1,
        floor_area_sqm=120.0,
        max_occupancy=40,
        rated_hvac_kw=15.0,
        rated_lighting_kw=2.4,
        rated_equipment_kw=18.0,
        scheduled_open_local="08:00",
        scheduled_close_local="19:00",
    ),
    ZoneSpec(
        org_id=ORG_ID,
        building_id=BUILDING_ID,
        building_name=BUILDING_NAME,
        timezone=TIMEZONE_NAME,
        zone_id="ZONE-CLS-201",
        zone_name="Lecture Hall 201",
        zone_type="CLASSROOM",
        floor_number=2,
        floor_area_sqm=110.0,
        max_occupancy=60,
        rated_hvac_kw=14.0,
        rated_lighting_kw=2.0,
        rated_equipment_kw=2.5,
        scheduled_open_local="08:00",
        scheduled_close_local="17:00",
    ),
    ZoneSpec(
        org_id=ORG_ID,
        building_id=BUILDING_ID,
        building_name=BUILDING_NAME,
        timezone=TIMEZONE_NAME,
        zone_id="ZONE-CLS-202",
        zone_name="Seminar Classroom 202",
        zone_type="CLASSROOM",
        floor_number=2,
        floor_area_sqm=95.0,
        max_occupancy=45,
        rated_hvac_kw=12.0,
        rated_lighting_kw=1.8,
        rated_equipment_kw=2.0,
        scheduled_open_local="08:00",
        scheduled_close_local="17:00",
    ),
    ZoneSpec(
        org_id=ORG_ID,
        building_id=BUILDING_ID,
        building_name=BUILDING_NAME,
        timezone=TIMEZONE_NAME,
        zone_id="ZONE-OFF-301",
        zone_name="Faculty Wing A Offices 301",
        zone_type="FACULTY_OFFICE",
        floor_number=3,
        floor_area_sqm=75.0,
        max_occupancy=12,
        rated_hvac_kw=7.5,
        rated_lighting_kw=1.2,
        rated_equipment_kw=4.5,
        scheduled_open_local="09:00",
        scheduled_close_local="18:00",
    ),
    ZoneSpec(
        org_id=ORG_ID,
        building_id=BUILDING_ID,
        building_name=BUILDING_NAME,
        timezone=TIMEZONE_NAME,
        zone_id="ZONE-OFF-302",
        zone_name="Faculty Wing B Offices 302",
        zone_type="FACULTY_OFFICE",
        floor_number=3,
        floor_area_sqm=60.0,
        max_occupancy=10,
        rated_hvac_kw=6.0,
        rated_lighting_kw=1.0,
        rated_equipment_kw=3.8,
        scheduled_open_local="09:00",
        scheduled_close_local="18:00",
    ),
)

DEFAULT_INTERVENTIONS: tuple[InterventionSpec, ...] = (
    InterventionSpec(
        intervention_id="INT-LAB101-PC-01",
        zone_id="ZONE-LAB-101",
        measure_type="PC_STANDBY_POLICY",
        start_timestamp_utc=INTERVENTION_START_UTC,
        end_timestamp_utc=None,
        is_simulated=True,
        description=(
            "Simulated policy: automated workstation sleep after idle periods and "
            "reduced overnight standby draw in ZONE-LAB-101."
        ),
    ),
    InterventionSpec(
        intervention_id="INT-CLS201-HVAC-01",
        zone_id="ZONE-CLS-201",
        measure_type="HVAC_SCHEDULE_SETBACK",
        start_timestamp_utc=INTERVENTION_START_UTC,
        end_timestamp_utc=None,
        is_simulated=True,
        description=(
            "Simulated policy: stricter unoccupied HVAC shutoff and +1.5 degC "
            "occupied cooling setpoint optimization in ZONE-CLS-201."
        ),
    ),
)

# Synthetic academic & public holidays (Asia/Kolkata local dates, 2025-01-01 to 2026-03-31).
# These are synthetic assumptions for simulation, not verified institutional records.
SYNTHETIC_HOLIDAY_DATES: frozenset[date] = frozenset(
    {
        date(2025, 1, 1),
        date(2025, 1, 14),
        date(2025, 1, 26),
        date(2025, 3, 14),
        date(2025, 3, 31),
        date(2025, 4, 18),
        date(2025, 5, 1),
        date(2025, 8, 15),
        date(2025, 8, 27),
        date(2025, 10, 2),
        date(2025, 10, 20),
        date(2025, 10, 21),
        date(2025, 11, 5),
        date(2025, 12, 25),
        date(2026, 1, 1),
        date(2026, 1, 14),
        date(2026, 1, 26),
        date(2026, 3, 4),
        date(2026, 3, 21),
    }
)


@dataclass(frozen=True)
class GenerationConfig:
    """Top-level configuration bundle for synthetic dataset generation."""

    seed: int = DEFAULT_SEED
    timezone_name: str = TIMEZONE_NAME
    interval_minutes: int = INTERVAL_MINUTES
    first_interval_end_utc: str = FIRST_INTERVAL_END_UTC
    last_interval_end_utc: str = LAST_INTERVAL_END_UTC
    zones: tuple[ZoneSpec, ...] = DEFAULT_ZONES
    interventions: tuple[InterventionSpec, ...] = DEFAULT_INTERVENTIONS
    params: PhysicalModelParams = DEFAULT_PHYSICAL_PARAMS
    holidays: frozenset[date] = SYNTHETIC_HOLIDAY_DATES


def validate_generation_config(config: GenerationConfig) -> None:
    """Validate configuration parameters and fail loudly on invalid setup."""
    from datetime import datetime
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    if not isinstance(config.seed, int) or isinstance(config.seed, bool) or config.seed < 0:
        raise ValueError(f"seed must be a non-negative integer, got {config.seed!r}")

    if config.interval_minutes != 60:
        raise ValueError(
            f"Only interval_minutes=60 is supported for the initial dataset, got {config.interval_minutes!r}"
        )

    try:
        ZoneInfo(config.timezone_name)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Invalid IANA timezone: {config.timezone_name!r}") from exc

    start_dt = datetime.fromisoformat(config.first_interval_end_utc.replace("Z", "+00:00"))
    end_dt = datetime.fromisoformat(config.last_interval_end_utc.replace("Z", "+00:00"))
    if end_dt <= start_dt:
        raise ValueError(
            f"last_interval_end_utc ({config.last_interval_end_utc}) must be after "
            f"first_interval_end_utc ({config.first_interval_end_utc})"
        )

    total_seconds = (end_dt - start_dt).total_seconds()
    if total_seconds % (config.interval_minutes * 60) != 0:
        raise ValueError("Date range span must be an exact multiple of interval_minutes.")

    if not config.zones:
        raise ValueError("At least one ZoneSpec must be configured.")

    seen_zone_ids: set[str] = set()
    for zone in config.zones:
        if zone.zone_id in seen_zone_ids:
            raise ValueError(f"Duplicate zone_id in config: {zone.zone_id}")
        seen_zone_ids.add(zone.zone_id)
        if zone.zone_type not in VALID_ZONE_TYPES:
            raise ValueError(f"Invalid zone_type {zone.zone_type!r} for {zone.zone_id}")
        if zone.floor_area_sqm <= 0:
            raise ValueError(f"floor_area_sqm must be > 0 for {zone.zone_id}")
        if zone.max_occupancy < 0:
            raise ValueError(f"max_occupancy must be >= 0 for {zone.zone_id}")
        if zone.rated_hvac_kw < 0 or zone.rated_lighting_kw < 0 or zone.rated_equipment_kw < 0:
            raise ValueError(f"Rated capacities must be >= 0 for {zone.zone_id}")
        if zone.timezone != config.timezone_name:
            raise ValueError(
                f"Zone {zone.zone_id} timezone {zone.timezone!r} does not match {config.timezone_name!r}"
            )

    seen_intervention_ids: set[str] = set()
    for iv in config.interventions:
        if iv.intervention_id in seen_intervention_ids:
            raise ValueError(f"Duplicate intervention_id: {iv.intervention_id}")
        seen_intervention_ids.add(iv.intervention_id)
        if iv.zone_id not in seen_zone_ids:
            raise ValueError(f"Intervention {iv.intervention_id} references unknown zone {iv.zone_id}")
        iv_start = datetime.fromisoformat(iv.start_timestamp_utc.replace("Z", "+00:00"))
        if iv.end_timestamp_utc is not None:
            iv_end = datetime.fromisoformat(iv.end_timestamp_utc.replace("Z", "+00:00"))
            if iv_end < iv_start:
                raise ValueError(
                    f"Intervention {iv.intervention_id} end_timestamp_utc precedes start_timestamp_utc"
                )
