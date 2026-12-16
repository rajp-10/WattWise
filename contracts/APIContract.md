# WattWise — Backend API Contract

**Version:** 0.1  
**API prefix:** `/api/v1`  
**Backend:** Java 25, Spring Boot, Spring Security  
**Database:** PostgreSQL

---

## 1. Development Environment

| Component | URL |
|---|---|
| React frontend | `http://localhost:5173` |
| Spring Boot backend | `http://localhost:8080` |
| PostgreSQL | `localhost:5432` |
| REST API base URL | `http://localhost:8080/api/v1` |

React and Spring Boot run independently. React communicates with Spring Boot through REST APIs.

The frontend should configure the API URL using `VITE_API_BASE_URL`, rather than hardcoding it in individual components.

## 2. Authentication

### 2.1 Register

`POST /api/v1/auth/register`

Request:

```json
{
  "fullName": "WattWise Admin",
  "email": "admin@example.com",
  "password": "WattWiseSecure123!"
}
```

Response: `200 OK`

```json
{
  "userId": "generated-user-uuid",
  "email": "admin@example.com",
  "accessToken": "jwt-access-token",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

A refresh token is set in an HttpOnly cookie. The first user account is not automatically attached to an organization; the user creates an organization separately.

### 2.2 Login

`POST /api/v1/auth/login`

Request:

```json
{
  "email": "admin@example.com",
  "password": "WattWiseSecure123!"
}
```

Response: `200 OK`

Same response structure as registration.

### 2.3 Refresh Access Token

`POST /api/v1/auth/refresh`

Required:
- Browser credentials included.
- `X-Refresh-Request: true` header.
- Valid refresh cookie named `wattwise_refresh`.

Response: `200 OK`

Returns a new access token and rotates the refresh cookie.

### 2.4 Logout

`POST /api/v1/auth/logout`

Required:
- Browser credentials included.
- `X-Refresh-Request: true` header.
- Refresh cookie, if available.

Response: `200 OK`

```json
{
  "message": "Logged out successfully"
}
```

The refresh token is revoked and the cookie is cleared.

## 3. Authenticated Requests

For protected API requests, send:

```http
Authorization: Bearer <accessToken>
```

Do not store the refresh token in JavaScript, local storage or session storage. The browser manages the HttpOnly cookie.

The frontend should keep the access token in memory and refresh it when necessary.

## 4. User APIs

### Get Current User

`GET /api/v1/users/me`

Authentication required.

Response: `200 OK`

```json
{
  "userId": "generated-user-uuid",
  "fullName": "WattWise Admin",
  "email": "admin@example.com"
}
```

## 5. Organization APIs

### 5.1 Create Organization

`POST /api/v1/organizations`

Authentication required.

Request:

```json
{
  "orgName": "Demo Educational Institution"
}
```

Response: `200 OK`

```json
{
  "orgId": "ORG-generated-uuid",
  "orgName": "Demo Educational Institution"
}
```

The creator becomes an ADMIN of the new organization.

### 5.2 List Organizations

`GET /api/v1/organizations`

Authentication required.

Response: `200 OK`

```json
[
  {
    "orgId": "ORG-generated-uuid",
    "orgName": "Demo Educational Institution"
  }
]
```

Only organizations associated with the authenticated user's memberships are returned.

### 5.3 List Organization Members

`GET /api/v1/organizations/{orgId}/members`

Authentication required. The caller must belong to the requested organization.

Response: `200 OK`

```json
[
  {
    "userId": "generated-user-uuid",
    "fullName": "WattWise Admin",
    "email": "admin@example.com",
    "role": "ADMIN"
  }
]
```

### 5.4 Add an Organization Member

`POST /api/v1/organizations/{orgId}/members`

Authentication required. Caller must be an ADMIN of that organization.

Request:

```json
{
  "email": "analyst@example.com",
  "role": "ANALYST"
}
```

The invited person must already have registered an account.

Allowed roles:
- `ADMIN`
- `OPERATOR`
- `ANALYST`
- `VIEWER`

Response: `200 OK`, with the created membership's user details and role.

## 6. Role Definitions

Roles belong to organization memberships, not global user accounts.

| Role | Intended responsibility |
|---|---|
| ADMIN | Manage organization and its members |
| OPERATOR | Manage building operations |
| ANALYST | Analyze energy consumption and recommendations |
| VIEWER | View dashboards and reports |

Backend authorization must be enforced on every organization-specific operation. Frontend visibility controls are not a substitute for backend authorization.

## 7. HTTP Status Conventions

| Status | Meaning |
|---|---|
| 200 | Request successful |
| 400 | Invalid request or validation failure |
| 401 | Missing or invalid authentication |
| 403 | Authenticated but not authorized |
| 404 | Requested resource not found |
| 409 | Data conflict, such as duplicate email |
| 500 | Unexpected server error |

Error responses should be treated as backend-owned responses. The frontend should not assume that every error has the same body shape unless the backend's shared error format is confirmed.

## 8. Existing Database Data Model

The initial database contains:
- `organizations`
- `buildings`
- `zones`
- `energy_readings`
- `interventions`

Phase 4 adds:
- `users`
- `memberships`
- `refresh_tokens`

Important relationships:

```text
users
  |
  | one user can have multiple memberships
  |
memberships
  |
  | each membership belongs to one organization
  |
organizations
  |
  +--- buildings
         |
         +--- zones
                |
                +--- energy_readings
                |
                +--- interventions
```

## 9. Shared Energy Dataset Conventions

The agreed synthetic dataset schema is retained.

- Organization ID: `ORG-DEMO-EDU`
- Building ID: `BLD-ENG-01`
- Six zones.
- Time zone: `Asia/Kolkata`.
- Stored timestamps: UTC.
- Reading interval: 60 minutes.
- `energy_kwh`: energy consumed during the preceding interval.
- `occupancy_count`: synthetic occupant count, not motion-sensor detections.
- Missing occupancy must remain `NULL`; it must not be treated as zero.
- Unique reading key: `(zone_id, timestamp_utc)`.

CSV field names must not be renamed without agreement between all three team members.

## 10. ML Service Integration

The Python ML service is a separate internal service. The Java backend is responsible for:
- Authentication and authorization.
- Organization and building data ownership.
- Canonical energy-reading storage.
- User approval of recommendations.
- Simulated equipment commands and audit history.

The Python service is responsible for:
- Analytics and forecasting.
- Anomaly detection.
- Energy optimization recommendations.
- Model inference.

The frontend must communicate with the Python service through the Java backend. It must never call FastAPI directly.

## 11. Phase 5 — Building, Floor, Zone, Meter & Equipment APIs

All Phase 5 endpoints require `Authorization: Bearer <accessToken>` and organization membership.

- `POST /api/v1/organizations/{orgId}/buildings` (`ADMIN` only) — create building (`buildingName`, `timezone`).
- `GET /api/v1/organizations/{orgId}/buildings` (any org member) — list buildings in organization.
- `GET /api/v1/buildings/{buildingId}` (any org member) — get building by ID.
- `POST /api/v1/buildings/{buildingId}/floors` (`ADMIN` only) — create floor (`floorNumber`, `floorName`).
- `GET /api/v1/buildings/{buildingId}/floors` (any org member) — list floors in building.
- `POST /api/v1/buildings/{buildingId}/zones` (`ADMIN` only) — create zone (`zoneName`, `zoneType`, optional `floorId`, `floorNumber`, `floorAreaSqm`, `maxOccupancy`, `ratedHvacKw`, `ratedLightingKw`, `ratedEquipmentKw`, optional `scheduledOpenLocal`, `scheduledCloseLocal`).
- `GET /api/v1/buildings/{buildingId}/zones` (any org member) — list zones in building.
- `POST /api/v1/buildings/{buildingId}/meters` (`ADMIN` or `OPERATOR`) — create meter (`meterCode`, `meterName`, `meterType`, optional `zoneId`, `measurementUnit`, `status`, `installedAt`).
- `GET /api/v1/buildings/{buildingId}/meters` (any org member) — list meters in building.
- `POST /api/v1/zones/{zoneId}/equipment` (`ADMIN` or `OPERATOR`) — create equipment (`equipmentCode`, `equipmentName`, `equipmentType`, optional `ratedPowerKw`, `status`, `manufacturer`, `modelNumber`, `installedAt`).
- `GET /api/v1/zones/{zoneId}/equipment` (any org member) — list equipment in zone.

## 12. Phase 6 — CSV Ingestion APIs

All CSV ingestion endpoints require `Authorization: Bearer <accessToken>` and organization `ADMIN` role (`403 Forbidden` for `OPERATOR`, `ANALYST`, `VIEWER`, or non-members).

Requests use `multipart/form-data` with part name `file`.

### 12.1 Import Zones Metadata

`POST /api/v1/organizations/{orgId}/imports/zones-metadata`

### 12.2 Import Energy Readings

`POST /api/v1/organizations/{orgId}/imports/energy-readings`

### 12.3 Import Interventions

`POST /api/v1/organizations/{orgId}/imports/interventions`

**Success Response (`200 OK`):**

```json
{
  "totalRows": 65520,
  "importedRows": 65520,
  "skippedRows": 0,
  "rejectedRows": 0,
  "errors": []
}
```

**Error Responses:**
- `400 Bad Request` — empty file, missing/invalid CSV header (`ApiError` JSON).
- `403 Forbidden` — caller is not an `ADMIN` of `{orgId}`.
- `404 Not Found` — `{orgId}` does not exist.
- `413 Payload Too Large` — file exceeds 25 MB limit.

## 13. Phase 6 — Energy Analytics APIs

All analytics endpoints require `Authorization: Bearer <accessToken>` and membership in the target organization (`ADMIN`, `OPERATOR`, `ANALYST`, `VIEWER`).

Optional `from` and `to` query parameters accept ISO-8601 UTC timestamps (e.g. `2025-01-01T00:00:00Z`).

- `GET /api/v1/buildings/{buildingId}/analytics/summary?from=&to=` — building energy summary (`totalEnergyKwh`, `avgEnergyKwh`, `peakEnergyKwh`, `avgOccupancy`, `readingCount`, `validEnergyReadings`, `firstReadingUtc`, `lastReadingUtc`).
- `GET /api/v1/zones/{zoneId}/analytics/summary?from=&to=` — zone energy summary.
- `GET /api/v1/buildings/{buildingId}/analytics/daily?zoneId=&from=&to=` — daily consumption in the building's local timezone (`[{ "date": "2025-01-01", "totalEnergyKwh": ..., "avgEnergyKwh": ..., "readingCount": ..., "avgOccupancy": ... }]`).
- `GET /api/v1/buildings/{buildingId}/analytics/hourly?zoneId=&from=&to=` — hourly UTC time series (`[{ "timestampUtc": "2025-01-01T03:30:00Z", "totalEnergyKwh": ..., "avgEnergyKwh": ..., "readingCount": ..., "avgOccupancy": ... }]`).
- `GET /api/v1/buildings/{buildingId}/analytics/zone-comparison?from=&to=` — zone-to-zone comparison (`totalEnergyKwh`, `avgEnergyKwh`, `energyPerSqm`, `floorAreaSqm`, `readingCount`, `avgOccupancy`).
- `GET /api/v1/buildings/{buildingId}/analytics/readings?zoneId=&from=&to=&page=0&size=20` — paginated historical readings (`PageResponse<EnergyReadingResponse>`, `size` 1–100).

## 14. Phase 7 — ML Service Integration APIs

The Java backend communicates with the internal Python FastAPI ML service (`app.ml.base-url`, default `http://localhost:8000`, timeouts `app.ml.connect-timeout-ms=3000`, `app.ml.read-timeout-ms=15000`), forwarding `X-Request-ID` and enforcing JWT + organization RBAC.

The frontend must never call FastAPI directly.

### 14.1 ML Service Health & Model Info

- `GET /api/v1/ml/health` (authenticated) — returns `{ "status", "model_loaded", "model_version", "data_classification", "zones" }`.
- `GET /api/v1/ml/model-info` (authenticated) — returns per-zone model metadata from FastAPI `/model/info`.

### 14.2 Trigger ML Validation, Prediction & Anomaly Detection

Requires `Authorization: Bearer <accessToken>` and `ADMIN`, `OPERATOR`, or `ANALYST` role (`VIEWER` and non-members receive `403 Forbidden`).

Optional JSON body:

```json
{
  "zoneId": "...",
  "from": "2025-01-01T00:00:00Z",
  "to": "2025-01-02T00:00:00Z"
}
```

- `POST /api/v1/buildings/{buildingId}/ml/validate` — validates persisted readings via FastAPI `/validate` (batches up to `20,000` readings).
- `POST /api/v1/buildings/{buildingId}/ml/predict` — runs counterfactual predictions via FastAPI `/predict`, skips `expected_kwh = null` / non-`OK` rows, and persists valid predictions idempotently into `ml_predictions`.
- `POST /api/v1/buildings/{buildingId}/ml/anomalies` — accepts optional `config` (`AnomalyOptions`) and `withEvidence` (`true` default); runs FastAPI `/anomalies` in chronological order and persists results idempotently into `ml_anomalies`.

### 14.3 Query Persisted ML Results

Requires any organization membership (`ADMIN`, `OPERATOR`, `ANALYST`, `VIEWER`).

- `GET /api/v1/buildings/{buildingId}/ml/predictions?zoneId=&from=&to=&page=0&size=20`
- `GET /api/v1/buildings/{buildingId}/ml/anomalies?zoneId=&status=&from=&to=&page=0&size=20`

**Error Responses:**
- `400 Bad Request` — invalid date range, pagination, or no readings found.
- `403 Forbidden` — insufficient role or cross-organization access.
- `404 Not Found` — building or zone not found.
- `502 Bad Gateway` / `503 Service Unavailable` / `504 Gateway Timeout` — ML service error, unreachable, or timed out (`ApiError` JSON, no internal URLs/stack traces).

## 15. Phase 8 — Recommendations, Approval Workflow & Audit History

Recommendations are generated only from confirmed anomalies (`anomaly_status == 'ANOMALY'`) mapped to known intervention policies (`PC_STANDBY_POLICY`, `HVAC_SCHEDULE_SETBACK`).

`CANDIDATE` anomalies and unmapped anomalies (e.g. `LOW` direction) do not generate recommendations.

**Lifecycle:** `PENDING` → `APPROVED` or `PENDING` → `REJECTED` (one-time transition; repeated review returns `409 Conflict`).

- `POST /api/v1/buildings/{buildingId}/recommendations/generate` (`ADMIN`, `OPERATOR`, `ANALYST`) — optional `{ "zoneId", "from", "to" }`; creates `PENDING` recommendations idempotently per `(anomaly_id, policy_id)` and logs `CREATED` in `recommendation_audit_log`.
- `GET /api/v1/buildings/{buildingId}/recommendations?zoneId=&status=&page=0&size=20` (any org member) — paginated recommendations.
- `GET /api/v1/recommendations/{recommendationId}` (any org member) — single recommendation details.
- `POST /api/v1/recommendations/{recommendationId}/approve` (`ADMIN` or `OPERATOR` only; `403` for `ANALYST`/`VIEWER`) — transitions `PENDING` → `APPROVED`, records authenticated reviewer and timestamp, writes `APPROVED` audit entry.
- `POST /api/v1/recommendations/{recommendationId}/reject` (`ADMIN` or `OPERATOR` only) — body `{ "reason": "..." }` (`@NotBlank`); transitions `PENDING` → `REJECTED`, writes `REJECTED` audit entry.
- `GET /api/v1/recommendations/{recommendationId}/audit` (any org member) — returns immutable chronological audit trail (`CREATED`, `APPROVED`, `REJECTED`).

## 16. Phase 9 — Simulated Equipment Commands

Only `APPROVED` recommendations can produce simulated commands (`is_simulated = TRUE` enforced in PostgreSQL; no real hardware control).

- `POST /api/v1/recommendations/{recommendationId}/commands` (`ADMIN` or `OPERATOR` only) — body `{ "equipmentId": "uuid", "commandAction": "ENABLE_WORKSTATION_SLEEP | APPLY_HVAC_SETBACK" }`; validates zone ownership and policy-equipment alignment; creates `PENDING` command + `CREATED` audit log
- `POST /api/v1/commands/{commandId}/simulate` (`ADMIN` or `OPERATOR` only) — transitions `PENDING` → `SIMULATED` (when equipment is `ACTIVE`) or `FAILED` (e.g. `MAINTENANCE`/`INACTIVE`), preventing duplicate execution (`409 Conflict`) and recording audit entry
- `GET /api/v1/buildings/{buildingId}/commands?zoneId=&status=&page=0&size=20` (any org member) — paginated building command history
- `GET /api/v1/commands/{commandId}` (any org member) — single command details
- `GET /api/v1/commands/{commandId}/audit` (any org member) — immutable command audit trail

## 17. Phase 11 — Counterfactual Savings Verification

Integrates FastAPI `POST /savings` for reporting-period M&V with 90% uncertainty bounds. Cost savings are computed **only** when a positive `tariffPerKwh` is supplied (otherwise `estimatedCostSavings` is `null`).

- `POST /api/v1/buildings/{buildingId}/savings/verify` (`ADMIN`, `OPERATOR`, `ANALYST`) — body `{ "reportingStartUtc", "reportingEndUtc", "interventionId"?, "baselineStartUtc"?, "baselineEndUtc"?, "confidenceLevel"?, "minScoreableIntervals"?, "autocorrelationRho"?, "tariffPerKwh"?, "currencyCode"? }`; idempotent per `(building_id, intervention_id, reporting_start_utc, reporting_end_utc, confidence_level, model_version)`
- `GET /api/v1/buildings/{buildingId}/savings?page=0&size=20` (any org member) — paginated verification runs with per-zone breakdown
- `GET /api/v1/savings/{verificationId}` (any org member) — single verification run with zone details

## 18. Current implementation status

| Capability | Status |
|---|---|
| Project foundation | Implemented |
| PostgreSQL and Flyway | Implemented |
| Common error and validation infrastructure | Implemented |
| Registration and login | Implemented |
| JWT access token | Implemented |
| Refresh and logout | Implemented |
| User profile | Implemented |
| Organization creation and listing | Implemented |
| Organization membership and roles | Implemented |
| Building/floor/zone management | Implemented |
| Meter and equipment management | Implemented |
| CSV ingestion (metadata, readings, interventions) | Implemented |
| Energy analytics APIs | Implemented |
| Python ML service integration | Implemented |
| Recommendation generation, approval & audit | Implemented |
| Simulated equipment commands & audit | Implemented |
| React frontend integration (`frontend/`) | Implemented |
| Counterfactual savings verification (`/savings`) | Implemented |

**Contract rule:** Confirm endpoint implementation and request/response DTOs in the backend source before frontend integration. If an endpoint is not confirmed as implemented, consult the backend owner before using it in frontend or ML development.
