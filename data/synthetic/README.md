# WattWise Shared Synthetic Dataset

> **SYNTHETIC DATA NOTICE:** All records in this directory are **100% synthetic simulated data** generated for platform development and verification testing. They are **not** real building meter readings or verified real-world energy savings.

## Files Included

| File | Rows | Columns | Purpose |
| :--- | ---: | ---: | :--- |
| `zones_metadata.csv` | 6 | 15 | Static organization, building, and 6 zone metadata definitions |
| `energy_readings.csv` | 65520 | 15 | Clean hourly (`VALID`) synthetic energy readings (`2025-01-01` to `2026-03-31` IST) |
| `interventions.csv` | 2 | 7 | Simulated intervention scenarios (`is_simulated=true`) |
| `dataset_metadata.json` | — | — | Machine-readable synthetic provenance, seed (`42`), bounds, and statistics |

## Timestamp & Measurement Conventions

- **Timezone:** Building local timezone is `Asia/Kolkata` (`UTC+05:30`); timestamps are stored in UTC.
- **Interval-END Semantics:** Every `timestamp_utc` marks the **END** of its preceding `60`-minute measurement window (e.g., `2025-02-10T04:30:00Z` covers `09:00–10:00 IST`).
- **First interval-END:** `2024-12-31T19:30:00Z` (`2025-01-01 00:00–01:00 IST`)
- **Intervention start (reporting start):** `2025-12-31T19:30:00Z` (`2026-01-01 00:00–01:00 IST`)
- **Last interval-END:** `2026-03-31T18:30:00Z` (`2026-03-31 23:00–24:00 IST`)
- **Energy unit:** `energy_kwh` is total energy consumed over the preceding 60-minute interval in $\text{kWh}$.
- **Occupancy:** `occupancy_count` is synthetic occupant headcount (not PIR motion counts).
- **Primary dataset quality:** All rows are clean `VALID` readings with zero missing values and zero duplicates.
