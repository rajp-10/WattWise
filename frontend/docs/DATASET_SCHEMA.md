# WattWise — Shared Synthetic Dataset Schema

Source: latest ML teammate handoff. All data is synthetic
(classification: SYNTHETIC_SIMULATED_DATA, seed 42, schema
2.0.0-interval-end-frozen) — not measured building telemetry.
For ML model/service details, see
[ML_INTEGRATION.md](./ML_INTEGRATION.md); for confirmed Java APIs,
see [BACKEND_API_CONTRACT.md](./BACKEND_API_CONTRACT.md).

## 8. Shared Dataset Files

Repository directory: data/synthetic/

- zones_metadata.csv — 6 rows, 15 columns.
- energy_readings.csv — 65,520 rows, 15 columns.
- interventions.csv — 2 rows, 7 columns.
- dataset_metadata.json — machine-readable dataset metadata.

Dataset ingestion into PostgreSQL is pending.

Do not assume these files are already present in the frontend checkout.

## 9. Dataset Summary

- Organization ID: ORG-DEMO-EDU
- Building ID: BLD-ENG-01
- Building name: Engineering Block A
- Timezone: Asia/Kolkata
- Three floors.
- Six zones.
- Two computer labs.
- Two classrooms.
- Two faculty office zones.
- Reading interval: 60 minutes.
- Total readings: 65,520.
- Readings per zone: 10,920.
- Total simulated energy: 311590.34 kWh.
- Reported missing values: 0.
- Reported duplicate readings: 0.

Baseline period:
- January–December 2025.
- 52,560 readings.
- Training: January–August.
- Validation: September–October.
- Testing: November–December.

Reporting period:
- January–March 2026.
- 12,960 readings.
- Excluded from model training.

## 10. Zone Metadata

| Zone ID | Zone Name | Type | Floor | Area m² | Capacity | HVAC/Lighting/Equipment kW | Local Schedule |
|---|---|---|---:|---:|---:|---|---|
| ZONE-LAB-101 | CS Computing Lab 101 | COMPUTER_LAB | 1 | 140 | 50 | 18/2.8/22 | 08:00–19:00 |
| ZONE-LAB-102 | AI & Systems Lab 102 | COMPUTER_LAB | 1 | 120 | 40 | 15/2.4/18 | 08:00–19:00 |
| ZONE-CLS-201 | Lecture Hall 201 | CLASSROOM | 2 | 110 | 60 | 14/2/2.5 | 08:00–17:00 |
| ZONE-CLS-202 | Seminar Classroom 202 | CLASSROOM | 2 | 95 | 45 | 12/1.8/2 | 08:00–17:00 |
| ZONE-OFF-301 | Faculty Wing A Offices 301 | FACULTY_OFFICE | 3 | 75 | 12 | 7.5/1.2/4.5 | 09:00–18:00 |
| ZONE-OFF-302 | Faculty Wing B Offices 302 | FACULTY_OFFICE | 3 | 60 | 10 | 6/1/3.8 | 09:00–18:00 |

These are reference dataset records, not confirmed database records.

Do not hardcode them into production React components.

## 11. Energy Readings CSV Schema

- zone_id: string, foreign key.
- timestamp_utc: ISO-8601 UTC interval-END timestamp.
- interval_minutes: integer, 60.
- energy_kwh: float, preceding interval energy consumption.
- occupancy_count: integer headcount; missing values must remain null.
- schedule_state: enum.
- hvac_mode: enum.
- equipment_state: enum.
- lighting_state: enum.
- outdoor_temp_c: float, Celsius.
- outdoor_humidity_pct: float, percentage.
- indoor_temp_c: float, Celsius.
- setpoint_temp_c: float, Celsius.
- is_holiday: boolean, based on local interval-start date.
- data_quality_flag: enum.

schedule_state:
OCCUPIED_OPERATING, PRE_CONDITIONING, UNOCCUPIED_SETBACK, WEEKEND_CLOSED, HOLIDAY_CLOSED, MAINTENANCE_OVERRIDE.

hvac_mode:
OFF, FAN_ONLY, COOLING, HEATING, ECONOMIZER.

equipment_state:
OFF, STANDBY, PARTIAL_LOAD, FULL_LOAD.

lighting_state:
OFF, DIMMED, ON.

data_quality_flag:
VALID, ESTIMATED, SENSOR_FAULT, MISSING_METER_READ.

Keep source CSV quality flags separate from ML validation classifications.

ML validation classifications:
VALID, ESTIMATED, SUSPECT, INVALID, MISSING.

## 12. Zone Metadata CSV Schema

org_id, building_id, building_name, timezone, zone_id, zone_name, zone_type, floor_number, floor_area_sqm, max_occupancy, rated_hvac_kw, rated_lighting_kw, rated_equipment_kw, scheduled_open_local, scheduled_close_local.

## 13. Interventions CSV Schema

intervention_id, zone_id, measure_type, start_timestamp_utc, end_timestamp_utc, is_simulated, description.

Two simulated interventions begin on 2026-01-01 at 00:00 IST:

1. INT-LAB101-PC-01
   - Zone: ZONE-LAB-101
   - Measure: PC_STANDBY_POLICY
   - Reduced overnight standby consumption and automated workstation sleep.

2. INT-CLS201-HVAC-01
   - Zone: ZONE-CLS-201
   - Measure: HVAC_SCHEDULE_SETBACK
   - Stricter unoccupied HVAC shutoff and +1.5°C occupied cooling setpoint optimization.

The remaining four zones are control zones.

## 14. Dataset Handling Rules

- Preserve original CSV field names.
- Unique reading key: zone_id and timestamp_utc.
- Store timestamps in UTC.
- Display local building times using Asia/Kolkata.
- Timestamps represent interval END.
- Use local interval-start date for period classification.
- energy_kwh is interval energy, not instantaneous power.
- Average interval power in kW may be calculated as energy_kwh divided by interval duration in hours.
- Missing occupancy must remain null.
- Never replace missing measurements with fabricated zeros.
- Do not generate random frontend telemetry.
- Do not label historical synthetic data as live telemetry.
- Java owns canonical data ingestion and persistence.

## 15. Pending Team Clarifications (dataset-related)

Documented as unresolved; do not silently "correct" source data:

1. The ML prediction API reportedly defaults omitted occupancy_count to zero, while the shared backend contract requires missing occupancy to remain null. (See ML_INTEGRATION.md.)
2. The reported first interval-END timestamp is 2024-12-31T19:30:00Z, which corresponds to 2025-01-01 00:00 IST, not the end of the 00:00–01:00 interval. The reported last timestamp also needs verification against the CSV and metadata.
3. The sample prediction response reports count: 2 but shows only one prediction. Confirm whether the example was abbreviated. (ML API example.)
4. Confirm Java-to-Python correlation ID header mapping. (See ML_INTEGRATION.md.)
5. Obtain the finalized ML OpenAPI specification. (See ML_INTEGRATION.md.)
6. Confirm controlled dataset import and database identifier mapping.
7. Confirm Java frontend-facing analytics endpoints and response structures before integration. (See ML_INTEGRATION.md.)
