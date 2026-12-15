# WattWise — Backend API Contract

**Version:** 0.1  
**API prefix:** `/api/v1`  
**Backend:** Java 25, Spring Boot, Spring Security  
**Database:** PostgreSQL 
---

## 1. Development environment

| Component | URL |
|---|---|
| React frontend | `http://localhost:5173` |
| Spring Boot backend | `http://localhost:8080` |
| PostgreSQL | `localhost:5432` |
| REST API base URL | `http://localhost:8080/api/v1` |

React and Spring Boot run independently. React communicates with Spring Boot through REST APIs.

Frontend should configure the API URL using `VITE_API_BASE_URL`, rather than hardcoding it in individual components.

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

### 2.3 Refresh access token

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

## 3. Authenticated requests

For protected API requests, send:

```http
Authorization: Bearer <accessToken>
```

Do not store the refresh token in JavaScript, local storage or session storage. The browser manages the HttpOnly cookie.

The frontend should keep the access token in memory and refresh it when necessary.

## 4. User APIs

### Get current user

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

### 5.1 Create organization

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

### 5.2 List organizations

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

### 5.3 List organization members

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

### 5.4 Add an organization member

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

## 6. Role definitions

Roles belong to organization memberships, not global user accounts.

| Role | Intended responsibility |
|---|---|
| ADMIN | Manage organization and its members |
| OPERATOR | Manage building operations |
| ANALYST | Analyze energy consumption and recommendations |
| VIEWER | View dashboards and reports |

Backend authorization must be enforced on every organization-specific operation. Frontend visibility controls are not a substitute for backend authorization.

## 7. HTTP status conventions

| Status | Meaning |
|---|---|
| 200 | Request successful |
| 400 | Invalid request or validation failure |
| 401 | Missing or invalid authentication |
| 403 | Authenticated but not authorized |
| 404 | Requested resource not found |
| 409 | Data conflict, such as duplicate email |
| 500 | Unexpected server error |

Error responses should be treated as backend-owned responses. Frontend should not assume that every error has the same body shape unless the backend's shared error format is confirmed.

## 8. Existing database data model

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

## 9. Shared energy dataset conventions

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

## 10. ML service integration status

The Python ML service is a separate service. It will eventually receive energy and building context through a defined backend integration contract.

The Java backend remains responsible for:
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

**Important:** Energy-reading ingestion, dashboard, ML inference and recommendation APIs are not yet implemented. They must not be treated as available endpoints.

## 11. Current implementation status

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
| Building/floor/zone management | Phase 5 |
| Meter and equipment management | Phase 5 |
| Energy ingestion | Future phase |
| Dashboard APIs | Future phase |
| Python ML integration | Future phase |

**Contract rule:** If an endpoint is not listed as implemented, confirm with the backend owner before using it in frontend or ML development.