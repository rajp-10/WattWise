# WattWise — ML Integration Reference

Source: latest ML teammate handoff. Status figures below (phases
implemented, test counts, evaluation metrics) are **reported** by
the ML team and have not been independently verified in this
frontend checkout. For the dataset itself, see
[DATASET_SCHEMA.md](./DATASET_SCHEMA.md); for confirmed Java APIs,
see [BACKEND_API_CONTRACT.md](./BACKEND_API_CONTRACT.md).

## 1. ML Service Architecture

- Python FastAPI, Pydantic v2 and Uvicorn.
- Development URL: http://localhost:8000.
- Git branch: ml-service.
- Model version: 1.0.0+fd346676.
- Phases 1–9 reportedly implemented.
- 196 automated pytest tests reportedly passing.

Integration architecture:

React Frontend (5173) → Spring Boot (8080) → FastAPI (8000).

Frontend must communicate only with Spring Boot.

Java owns authentication, authorization, PostgreSQL persistence, business workflows and organization membership.

Python provides internal ML inference and analytics.

Java-to-Python integration is still pending.

## 2. Data Provenance

All current ML data is synthetic.

- Classification: SYNTHETIC_SIMULATED_DATA
- Generation seed: 42
- Schema: 2.0.0-interval-end-frozen

This is not measured building telemetry, actual CCTV occupancy or verified real-world energy savings.

All relevant future frontend interfaces must clearly disclose this provenance.

## 3. Implemented ML Capabilities

Reported as implemented by the ML team:

- Non-mutating data validation with quality classifications and reason codes.
- Driver-only feature engineering without target leakage.
- Chronological training, validation and test splits.
- Hierarchical historical median baseline.
- Per-zone expected-energy counterfactual regression.
- Linear Regression and Random Forest model evaluation.
- Random Forest selected for all six zones.
- Adaptive residual-based anomaly detection.
- Minimum two consecutive intervals for anomaly persistence.
- Plain-language anomaly evidence.
- FastAPI REST service with X-Request-ID tracing.

Expected-energy prediction is counterfactual regression using supplied driver inputs, not unrestricted future forecasting.

## 4. Internal Python API Endpoints

Implemented:

- GET /health
- GET /model/info
- POST /validate
- POST /predict
- POST /anomalies

Planned:

- POST /savings

No standalone ML recommendation endpoint exists.

No standalone ML occupancy endpoint exists.

These are internal Python endpoints, not confirmed frontend-facing Java endpoints.

### POST /predict

Input:

readings array containing 1–20,000 items.

Required per reading:
- zone_id
- timestamp_utc
- outdoor_temp_c

Optional:
- occupancy_count
- outdoor_humidity_pct
- is_holiday
- interval_minutes
- energy_kwh (ignored by prediction model)

Output:
- request_id
- model_version
- data_classification
- count
- predictions[]

Prediction fields:
- zone_id
- timestamp_utc
- expected_kwh (number or null)
- residual_scale_kwh
- model_used
- prediction_status
- data_quality
- data_quality_reasons

Prediction statuses:
- OK
- UNKNOWN_ZONE
- FEATURES_INCOMPLETE
- NO_BASELINE_HISTORY

### POST /anomalies

Input:
- readings array with energy_kwh populated.
- Optional config: z_threshold, min_abs_residual_kwh, min_rel_residual, min_persistence_intervals, flag_below_expected.
- with_evidence, default true.

Output:
- request_id
- model_version
- data_classification
- summary
- dataset_issues[]
- results[]

Summary:
- total_readings
- counts_by_status
- anomalies_detected
- events[]

Event fields:
- zone_id
- direction
- start_timestamp_utc
- end_timestamp_utc
- intervals
- total_excess_kwh
- peak_severity

Per-reading result fields:
- zone_id
- timestamp_utc
- actual_energy_kwh
- expected_energy_kwh
- residual_kwh
- threshold_kwh
- z_score
- direction
- anomaly_status
- anomaly_detected
- severity
- persistence_intervals
- data_quality
- data_quality_reasons
- model_used
- prediction_status
- evidence[]

Anomaly statuses:
- ANOMALY
- CANDIDATE
- BELOW_EXPECTED
- NORMAL
- NOT_EVALUATED

Severity:
- LOW
- MEDIUM
- HIGH
- null

Anomalies indicate deviations from expected consumption, not confirmed energy waste.

### POST /savings — Planned, Not Implemented

Planned calculation:

savings_kwh = expected_kwh - actual_kwh

Planned output:
- Portfolio and per-zone rollups.
- actual_kwh
- expected_kwh
- savings_kwh
- savings_pct
- lower_bound_kwh
- upper_bound_kwh
- fractional_savings_uncertainty_pct
- status
- is_simulated_data: true

Planned statuses:
- VERIFIED_SAVINGS
- INCONCLUSIVE
- INCREASED_USAGE
- INSUFFICIENT_DATA

Default planned confidence level: 90%.

Do not present simulated savings as verified real-world savings.

## 5. Recommendations and Occupancy

Recommendations will be rule-based and supported by anomaly evidence and intervention metadata.

Recommendation approval and simulated equipment commands belong to the Java backend.

Historical occupancy aggregations should come through Java and PostgreSQL.

Occupancy is a synthetic headcount, not PIR motion detection.

Do not invent recommendation, occupancy or equipment-control endpoints.

## 6. Model Evaluation (reported, synthetic)

Reported held-out November–December 2025 synthetic test results:

| Zone | Baseline MAE kWh | Random Forest MAE kWh | WAPE |
|---|---:|---:|---:|
| ZONE-CLS-201 | 1.333 | 0.072 | 4.62% |
| ZONE-CLS-202 | 1.127 | 0.057 | 4.25% |
| ZONE-LAB-101 | 3.162 | 0.329 | 3.94% |
| ZONE-LAB-102 | 2.555 | 0.257 | 3.68% |
| ZONE-OFF-301 | 1.041 | 0.079 | 4.83% |
| ZONE-OFF-302 | 0.800 | 0.099 | 7.16% |

Reported apparent simulated savings during the 2026 reporting period:
- ZONE-LAB-101: 16.42%
- ZONE-CLS-201: 8.85%

These are reported synthetic evaluation results, not verified real-world performance or completed savings verification.

Do not hardcode these values as dynamic dashboard metrics.

## 7. Pending ML Development

Phase 10:
- OpenAPI contract at contracts/ml-api.yaml.
- Java integration guide at docs/java-ml-integration.md.

Phase 11:
- Counterfactual savings verification.
- Confidence intervals and uncertainty classification.

Phase 12:
- Docker containerization.
- ML methodology documentation.
- Java-to-Python end-to-end integration testing.

## 15. Pending Team Clarifications (ML-related)

Documented as unresolved; do not silently "correct" source data:

1. The ML prediction API reportedly defaults omitted occupancy_count to zero, while the shared backend contract requires missing occupancy to remain null.
2. The reported first interval-END timestamp is 2024-12-31T19:30:00Z, which corresponds to 2025-01-01 00:00 IST, not the end of the 00:00–01:00 interval. The reported last timestamp also needs verification against the CSV and metadata.
3. The sample prediction response reports count: 2 but shows only one prediction. Confirm whether the example was abbreviated.
4. Confirm Java-to-Python correlation ID header mapping.
5. Obtain the finalized ML OpenAPI specification.
6. Confirm controlled dataset import and database identifier mapping. (See DATASET_SCHEMA.md.)
7. Confirm Java frontend-facing analytics endpoints and response structures before integration.
