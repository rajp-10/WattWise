"""Deterministic bottom-up synthetic energy dataset generator for WattWise."""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import math
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from app.data.synthetic_config import (
    ENERGY_READINGS_COLUMNS,
    GenerationConfig,
    INTERVENTIONS_COLUMNS,
    InterventionSpec,
    PhysicalModelParams,
    ZONES_METADATA_COLUMNS,
    ZoneSpec,
    validate_generation_config,
)


@dataclass(frozen=True)
class GeneratedDataset:
    """Container holding all three generated DataFrames."""

    zones_metadata: pd.DataFrame
    energy_readings: pd.DataFrame
    interventions: pd.DataFrame


def _parse_utc(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)


def _format_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _academic_term_multiplier(local_date: date) -> float:
    """Return synthetic academic term occupancy multiplier for a local date."""
    month, day = local_date.month, local_date.day
    # Synthetic semester breaks: mid-May through June, and mid-Dec through Dec 31.
    if (month == 5 and day >= 16) or month == 6 or (month == 12 and day >= 12):
        return 0.25
    # Synthetic exam periods: late Apr/early May and late Nov/early Dec.
    if (month == 4 and day >= 20) or (month == 5 and day <= 15) or (month == 11 and day >= 20) or (
        month == 12 and day <= 11
    ):
        return 0.65
    return 1.0


def _scheduled_occupancy_profile(zone_type: str, local_hour: int, is_saturday: bool) -> float:
    """Baseline normalized occupancy expectation in [0, 1] by zone type and IST hour."""
    if zone_type == "COMPUTER_LAB":
        if is_saturday:
            return 0.28 if 10 <= local_hour <= 15 else 0.0
        weekday_curve = {
            8: 0.35,
            9: 0.72,
            10: 0.85,
            11: 0.88,
            12: 0.74,
            13: 0.42,
            14: 0.78,
            15: 0.86,
            16: 0.82,
            17: 0.64,
            18: 0.42,
        }
        return weekday_curve.get(local_hour, 0.0)

    if zone_type == "CLASSROOM":
        if is_saturday:
            return 0.0
        weekday_curve = {
            8: 0.68,
            9: 0.86,
            10: 0.90,
            11: 0.88,
            12: 0.72,
            13: 0.18,
            14: 0.80,
            15: 0.84,
            16: 0.66,
        }
        return weekday_curve.get(local_hour, 0.0)

    if zone_type == "FACULTY_OFFICE":
        if is_saturday:
            return 0.22 if 10 <= local_hour <= 14 else 0.0
        weekday_curve = {
            9: 0.62,
            10: 0.82,
            11: 0.88,
            12: 0.84,
            13: 0.50,
            14: 0.80,
            15: 0.86,
            16: 0.82,
            17: 0.68,
        }
        return weekday_curve.get(local_hour, 0.0)

    raise ValueError(f"Unsupported zone_type: {zone_type!r}")


def _build_interval_grid(config: GenerationConfig) -> list[datetime]:
    """Build ordered list of UTC interval-END timestamps."""
    start_dt = _parse_utc(config.first_interval_end_utc)
    end_dt = _parse_utc(config.last_interval_end_utc)
    step = timedelta(minutes=config.interval_minutes)
    timestamps: list[datetime] = []
    cur = start_dt
    while cur <= end_dt:
        timestamps.append(cur)
        cur += step
    return timestamps


def _generate_building_weather(
    timestamps_utc: list[datetime],
    config: GenerationConfig,
    rng: np.random.Generator,
) -> tuple[np.ndarray, np.ndarray]:
    """Generate building-level outdoor temperature (degC) and RH (%) with leap-year handling."""
    tz = ZoneInfo(config.timezone_name)
    step = timedelta(minutes=config.interval_minutes)
    params = config.params
    n = len(timestamps_utc)

    outdoor_temp = np.empty(n, dtype=float)
    outdoor_hum = np.empty(n, dtype=float)

    w_t = 0.0
    h_t = 0.0
    eta_t = rng.normal(0.0, params.weather_ar1_sigma_c, size=n)
    eps_t = rng.normal(0.0, params.outdoor_temp_noise_sigma_c, size=n)
    eta_h = rng.normal(0.0, params.humidity_ar1_sigma_pct, size=n)
    eps_h = rng.normal(0.0, params.humidity_noise_sigma_pct, size=n)

    for idx, ts_utc in enumerate(timestamps_utc):
        # Map interval-END timestamp to the start of the covered local IST hour.
        local_start = ts_utc.astimezone(tz) - step
        days_in_year = 366 if calendar.isleap(local_start.year) else 365
        d0 = local_start.timetuple().tm_yday - 1
        phi = (d0 + local_start.hour / 24.0) / days_in_year

        seasonal_mean_t = 26.5 + 8.5 * math.sin(2.0 * math.pi * (phi - 80.0 / 365.0))
        diurnal_amp_t = 5.5 + 1.5 * math.cos(2.0 * math.pi * (phi - 140.0 / 365.0))
        diurnal_wave = math.sin(2.0 * math.pi * (local_start.hour - 9) / 24.0)

        w_t = params.weather_ar1_rho * w_t + eta_t[idx]
        t_val = seasonal_mean_t + diurnal_amp_t * diurnal_wave + w_t + eps_t[idx]
        outdoor_temp[idx] = round(float(np.clip(t_val, 6.0, 45.0)), 2)

        monsoon_peak = 20.0 * math.exp(-((phi - 0.58) ** 2) / (2.0 * (0.13**2)))
        h_t = params.humidity_ar1_rho * h_t + eta_h[idx]
        h_val = 56.0 + monsoon_peak - 11.0 * diurnal_wave + h_t + eps_h[idx]
        outdoor_hum[idx] = round(float(np.clip(h_val, 15.0, 98.0)), 2)

    return outdoor_temp, outdoor_hum


def _active_intervention_measures(
    zone_id: str,
    ts_utc: datetime,
    interventions: tuple[InterventionSpec, ...],
) -> set[str]:
    """Return active simulated measure_type codes for (zone_id, ts_utc) using inclusive bounds."""
    active: set[str] = set()
    for iv in interventions:
        if iv.zone_id != zone_id:
            continue
        start_dt = _parse_utc(iv.start_timestamp_utc)
        if ts_utc < start_dt:
            continue
        if iv.end_timestamp_utc is not None and ts_utc > _parse_utc(iv.end_timestamp_utc):
            continue
        active.add(iv.measure_type)
    return active


def _equipment_factor(
    equipment_state: str,
    occ_ratio: float,
    pc_policy_active: bool,
    params: PhysicalModelParams,
) -> float:
    if equipment_state == "OFF":
        return 0.0
    if equipment_state == "STANDBY":
        return params.lab_standby_feq_policy if pc_policy_active else 0.05
    if equipment_state == "PARTIAL_LOAD":
        factor = 0.15 + 0.45 * occ_ratio
        if pc_policy_active and occ_ratio < params.lab_partial_occ_threshold:
            factor *= params.lab_partial_idle_multiplier
        return factor
    if equipment_state == "FULL_LOAD":
        return 0.35 + 0.60 * occ_ratio
    raise ValueError(f"Unsupported equipment_state: {equipment_state!r}")


def _simulate_zone(
    zone: ZoneSpec,
    timestamps_utc: list[datetime],
    outdoor_temp: np.ndarray,
    outdoor_hum: np.ndarray,
    config: GenerationConfig,
    rng: np.random.Generator,
) -> list[dict[str, Any]]:
    """Simulate all hourly intervals for one zone with noise independent of interventions."""
    tz = ZoneInfo(config.timezone_name)
    step = timedelta(minutes=config.interval_minutes)
    params = config.params
    n = len(timestamps_utc)

    # Pre-sample all random processes for this zone independently of intervention policies.
    local_starts = [ts.astimezone(tz) - step for ts in timestamps_utc]
    unique_dates = sorted({dt.date() for dt in local_starts})
    day_factor_map = {
        d: float(np.clip(rng.normal(1.0, params.occ_day_sigma), params.occ_day_min, params.occ_day_max))
        for d in unique_dates
    }
    occ_hour_jitter = np.clip(
        rng.normal(1.0, params.occ_hour_sigma, size=n),
        params.occ_hour_min,
        params.occ_hour_max,
    )
    cancel_roll = rng.random(size=n)
    override_roll = rng.random(size=n)
    override_occ_level = rng.uniform(0.20, 0.45, size=n)
    standby_evening_roll = rng.random(size=n)

    xi = rng.normal(0.0, params.zone_disturbance_sigma, size=n)
    eps_eq = np.clip(rng.normal(0.0, params.equip_noise_sigma, size=n), -params.equip_noise_clip, params.equip_noise_clip)
    eps_lt = np.clip(rng.normal(0.0, params.light_noise_sigma, size=n), -params.light_noise_clip, params.light_noise_clip)
    eps_hv = np.clip(rng.normal(0.0, params.hvac_noise_sigma, size=n), -params.hvac_noise_clip, params.hvac_noise_clip)
    eps_in = rng.normal(0.0, params.indoor_temp_noise_sigma_c, size=n)

    open_hour = int(zone.scheduled_open_local.split(":")[0])
    close_hour = int(zone.scheduled_close_local.split(":")[0])
    k_env = params.c_env_kw_per_sqm_c * zone.floor_area_sqm
    p_emerg = params.beta_emerg_lighting * zone.rated_lighting_kw
    p_vent = params.gamma_vent_active * zone.rated_hvac_kw
    base_alpha = params.alpha_base_by_zone_type[zone.zone_type]

    z_t = 0.0
    indoor_temp = float(np.clip(outdoor_temp[0] + 1.5, 14.0, 38.0))
    rows: list[dict[str, Any]] = []

    for idx, ts_utc in enumerate(timestamps_utc):
        local_start = local_starts[idx]
        local_date = local_start.date()
        local_hour = local_start.hour
        dow = local_start.weekday()  # 0=Mon .. 6=Sun
        is_sunday = dow == 6
        is_saturday = dow == 5
        is_holiday = local_date in config.holidays

        active_measures = _active_intervention_measures(zone.zone_id, ts_utc, config.interventions)
        pc_policy_active = "PC_STANDBY_POLICY" in active_measures
        hvac_setback_active = "HVAC_SCHEDULE_SETBACK" in active_measures

        # 1. Schedule state & occupancy count.
        term_mult = _academic_term_multiplier(local_date)
        if is_holiday:
            schedule_state = "HOLIDAY_CLOSED"
            occ_count = 0
        elif is_sunday or (is_saturday and zone.zone_type == "CLASSROOM"):
            schedule_state = "WEEKEND_CLOSED"
            occ_count = 0
        elif is_saturday and zone.zone_type in ("COMPUTER_LAB", "FACULTY_OFFICE"):
            if 10 <= local_hour <= 15 and override_roll[idx] < 0.35:
                schedule_state = "MAINTENANCE_OVERRIDE"
                occ_frac = _scheduled_occupancy_profile(zone.zone_type, local_hour, True) * term_mult * occ_hour_jitter[idx]
                occ_count = int(round(float(np.clip(occ_frac, 0.0, 1.0)) * zone.max_occupancy))
            else:
                schedule_state = "WEEKEND_CLOSED"
                occ_count = 0
        else:
            # Monday-Friday
            if local_hour == open_hour - 1:
                schedule_state = "PRE_CONDITIONING"
                occ_count = 0
            elif open_hour <= local_hour < close_hour:
                schedule_state = "OCCUPIED_OPERATING"
                base_u = _scheduled_occupancy_profile(zone.zone_type, local_hour, False)
                # Occasional cancelled class or low-attendance block in labs/classrooms.
                if zone.zone_type in ("CLASSROOM", "COMPUTER_LAB") and cancel_roll[idx] < 0.04:
                    occ_frac = 0.08 * occ_hour_jitter[idx]
                else:
                    occ_frac = base_u * term_mult * day_factor_map[local_date] * occ_hour_jitter[idx]
                occ_count = int(round(float(np.clip(occ_frac, 0.0, 1.0)) * zone.max_occupancy))
            elif close_hour <= local_hour <= close_hour + 2 and zone.zone_type in ("COMPUTER_LAB", "FACULTY_OFFICE") and override_roll[idx] < 0.06:
                schedule_state = "MAINTENANCE_OVERRIDE"
                occ_count = int(round(override_occ_level[idx] * zone.max_occupancy))
            else:
                schedule_state = "UNOCCUPIED_SETBACK"
                occ_count = 0

        occ_count = max(0, min(zone.max_occupancy, occ_count))
        occ_ratio = (occ_count / zone.max_occupancy) if zone.max_occupancy > 0 else 0.0

        # 2. Operational states & setpoint.
        t_out = float(outdoor_temp[idx])
        is_occupied_mode = schedule_state in ("OCCUPIED_OPERATING", "MAINTENANCE_OVERRIDE")

        # Setpoint temperature
        if is_occupied_mode or schedule_state == "PRE_CONDITIONING":
            if t_out < 17.0:
                setpoint = 21.0
            else:
                setpoint = 23.0 if zone.zone_type == "COMPUTER_LAB" else 23.5
                if hvac_setback_active:
                    setpoint += params.cls_cooling_setpoint_delta_c
        else:
            setpoint = 17.0 if t_out < 17.0 else 27.0

        # HVAC mode
        if is_occupied_mode:
            if t_out >= setpoint - 0.5 or (zone.zone_type == "COMPUTER_LAB" and t_out >= 18.0 and occ_ratio > 0.25):
                hvac_mode = "COOLING"
            elif t_out <= 16.5:
                hvac_mode = "HEATING"
            elif 17.5 <= t_out <= 22.0 and indoor_temp > 23.0:
                hvac_mode = "ECONOMIZER"
            else:
                hvac_mode = "FAN_ONLY"
        elif schedule_state == "PRE_CONDITIONING":
            if t_out >= setpoint + 0.5:
                hvac_mode = "COOLING"
            elif t_out <= 16.0:
                hvac_mode = "HEATING"
            else:
                hvac_mode = "OFF" if hvac_setback_active else "FAN_ONLY"
        else:
            # Unoccupied / closed hours
            if not hvac_setback_active and schedule_state == "UNOCCUPIED_SETBACK" and local_hour == close_hour and standby_evening_roll[idx] < 0.25:
                hvac_mode = "FAN_ONLY"
            else:
                hvac_mode = "OFF"

        # Equipment state
        if is_occupied_mode:
            if occ_ratio >= 0.55:
                equipment_state = "FULL_LOAD"
            elif occ_count > 0:
                equipment_state = "PARTIAL_LOAD"
            else:
                equipment_state = "STANDBY"
        elif schedule_state in ("PRE_CONDITIONING", "UNOCCUPIED_SETBACK"):
            equipment_state = "STANDBY" if zone.zone_type in ("COMPUTER_LAB", "FACULTY_OFFICE") else "OFF"
        else:
            equipment_state = "STANDBY" if zone.zone_type == "COMPUTER_LAB" else "OFF"

        # Lighting state
        if is_occupied_mode and occ_count > 0:
            lighting_state = "ON"
        elif schedule_state == "PRE_CONDITIONING" or (is_occupied_mode and occ_count == 0):
            lighting_state = "DIMMED"
        else:
            lighting_state = "OFF"

        # 3. Bottom-up power components (kW).
        z_t = float(
            np.clip(
                params.zone_disturbance_rho * z_t + xi[idx],
                -params.zone_disturbance_clip,
                params.zone_disturbance_clip,
            )
        )

        # Policy-adjusted standby alpha (active only for PC_STANDBY_POLICY during reporting).
        effective_alpha = (
            params.lab_standby_alpha_policy
            if (pc_policy_active and not is_occupied_mode)
            else base_alpha
        )
        p_base_eq = effective_alpha * zone.rated_equipment_kw
        p_base = p_base_eq + p_emerg

        f_eq = _equipment_factor(equipment_state, occ_ratio, pc_policy_active, params)
        avail_eq = max(0.0, zone.rated_equipment_kw - p_base_eq)
        p_equip = float(np.clip(avail_eq * f_eq * (1.0 + z_t + eps_eq[idx]), 0.0, avail_eq))

        if lighting_state == "OFF":
            f_light = params.lighting_factor_off
        elif lighting_state == "DIMMED":
            f_light = params.lighting_factor_dimmed
        else:
            f_light = params.lighting_factor_on
        avail_light = max(0.0, zone.rated_lighting_kw - p_emerg)
        p_light = float(np.clip(avail_light * f_light * (1.0 + eps_lt[idx]), 0.0, avail_light))

        q_internal = (
            params.heat_gain_per_occupant_kw * occ_count
            + params.heat_gain_equipment_fraction * (p_base_eq + p_equip)
        )
        delta_t_cool = max(0.0, t_out - setpoint + 1.5)
        delta_t_heat = max(0.0, setpoint - t_out - 2.0)

        if hvac_mode == "OFF":
            p_hvac = 0.0
        elif hvac_mode in ("FAN_ONLY", "ECONOMIZER"):
            p_hvac = float(
                np.clip(
                    params.gamma_fan_only * zone.rated_hvac_kw * (1.0 + eps_hv[idx]),
                    0.0,
                    zone.rated_hvac_kw,
                )
            )
        elif hvac_mode == "COOLING":
            raw_hvac = (p_vent + (k_env * delta_t_cool + q_internal) / params.cop_cooling) * (
                1.0 + 0.7 * z_t + eps_hv[idx]
            )
            p_hvac = float(np.clip(raw_hvac, 0.0, zone.rated_hvac_kw))
        else:  # HEATING
            raw_hvac = (p_vent + (k_env * delta_t_heat) / params.cop_heating) * (
                1.0 + 0.7 * z_t + eps_hv[idx]
            )
            p_hvac = float(np.clip(raw_hvac, 0.0, zone.rated_hvac_kw))

        # 4. Indoor thermal equilibrium T_eq and thermal-inertia update.
        passive_heat_rise = q_internal / k_env if k_env > 0 else 0.0
        if hvac_mode == "COOLING":
            t_eq = setpoint + 0.04 * max(0.0, t_out - setpoint)
            tau = params.tau_hvac_active
        elif hvac_mode == "HEATING":
            t_eq = setpoint - 0.04 * max(0.0, setpoint - t_out)
            tau = params.tau_hvac_active
        elif hvac_mode == "FAN_ONLY":
            t_eq = 0.65 * t_out + 0.35 * indoor_temp + min(2.5, 0.5 * passive_heat_rise)
            tau = params.tau_fan_only
        elif hvac_mode == "ECONOMIZER":
            t_eq = float(np.clip(0.75 * t_out + 0.25 * indoor_temp + min(1.5, 0.3 * passive_heat_rise), 18.0, 35.0))
            tau = params.tau_fan_only
        else:  # OFF
            t_eq = t_out + min(6.0, passive_heat_rise)
            tau = params.tau_hvac_off

        indoor_temp = round(
            float(np.clip(tau * indoor_temp + (1.0 - tau) * t_eq + eps_in[idx], 10.0, 45.0)),
            2,
        )

        # 5. Total interval energy (kWh) over 60 minutes.
        p_total = float(np.clip(p_base + p_equip + p_light + p_hvac, 0.0, zone.total_rated_kw))
        energy_kwh = round(p_total * (config.interval_minutes / 60.0), 4)

        rows.append(
            {
                "zone_id": zone.zone_id,
                "timestamp_utc": _format_utc(ts_utc),
                "interval_minutes": config.interval_minutes,
                "energy_kwh": energy_kwh,
                "occupancy_count": occ_count,
                "schedule_state": schedule_state,
                "hvac_mode": hvac_mode,
                "equipment_state": equipment_state,
                "lighting_state": lighting_state,
                "outdoor_temp_c": round(t_out, 2),
                "outdoor_humidity_pct": round(float(outdoor_hum[idx]), 2),
                "indoor_temp_c": indoor_temp,
                "setpoint_temp_c": round(setpoint, 2),
                "is_holiday": is_holiday,
                "data_quality_flag": "VALID",
            }
        )

    return rows


def generate_synthetic_dataset(config: GenerationConfig | None = None) -> GeneratedDataset:
    """Generate the frozen-schema WattWise synthetic dataset deterministically."""
    cfg = config or GenerationConfig()
    validate_generation_config(cfg)

    rng = np.random.default_rng(cfg.seed)
    timestamps_utc = _build_interval_grid(cfg)
    outdoor_temp, outdoor_hum = _generate_building_weather(timestamps_utc, cfg, rng)

    zone_rows = [
        {
            "org_id": z.org_id,
            "building_id": z.building_id,
            "building_name": z.building_name,
            "timezone": z.timezone,
            "zone_id": z.zone_id,
            "zone_name": z.zone_name,
            "zone_type": z.zone_type,
            "floor_number": z.floor_number,
            "floor_area_sqm": z.floor_area_sqm,
            "max_occupancy": z.max_occupancy,
            "rated_hvac_kw": z.rated_hvac_kw,
            "rated_lighting_kw": z.rated_lighting_kw,
            "rated_equipment_kw": z.rated_equipment_kw,
            "scheduled_open_local": z.scheduled_open_local,
            "scheduled_close_local": z.scheduled_close_local,
        }
        for z in sorted(cfg.zones, key=lambda item: (item.org_id, item.building_id, item.zone_id))
    ]
    zones_df = pd.DataFrame(zone_rows, columns=list(ZONES_METADATA_COLUMNS))

    all_reading_rows: list[dict[str, Any]] = []
    for zone in sorted(cfg.zones, key=lambda item: item.zone_id):
        all_reading_rows.extend(_simulate_zone(zone, timestamps_utc, outdoor_temp, outdoor_hum, cfg, rng))
    readings_df = pd.DataFrame(all_reading_rows, columns=list(ENERGY_READINGS_COLUMNS))

    intervention_rows = [
        {
            "intervention_id": iv.intervention_id,
            "zone_id": iv.zone_id,
            "measure_type": iv.measure_type,
            "start_timestamp_utc": iv.start_timestamp_utc,
            "end_timestamp_utc": iv.end_timestamp_utc if iv.end_timestamp_utc is not None else "",
            "is_simulated": iv.is_simulated,
            "description": iv.description,
        }
        for iv in sorted(cfg.interventions, key=lambda item: item.intervention_id)
    ]
    interventions_df = pd.DataFrame(intervention_rows, columns=list(INTERVENTIONS_COLUMNS))

    return GeneratedDataset(
        zones_metadata=zones_df,
        energy_readings=readings_df,
        interventions=interventions_df,
    )
