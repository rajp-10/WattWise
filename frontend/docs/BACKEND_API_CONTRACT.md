# WattWise — Backend API Contract v0.1

Source: backend developer's API contract v0.1 plus the latest team
technical handoff. This document records the confirmed backend
specifications. Confirmed APIs are distinguished from planned
capabilities throughout; endpoints marked planned/unconfirmed must
not be invented or called.

ML-service and dataset details in Sections 10–11 are supplementary
integration references, not frontend-facing Java API contracts.

## 1. Technology Stack and Development Environment

- Frontend: React, TypeScript, Vite, React Query.
- Backend: Java 25, Spring Boot, Spring Security, Maven Wrapper.
- Database: PostgreSQL, Flyway migrations.
- ML service: Python FastAPI.
- Frontend URL: http://localhost:5173
- Backend URL: http://localhost:8080
- PostgreSQL: localhost:5432
- Internal ML service: http://localhost:8000
- REST API base URL: http://localhost:8080/api/v1

Frontend environment configuration:

VITE_API_BASE_URL=http://localhost:8080/api/v1

Do not duplicate /api/v1 in individual endpoint paths.

Frontend must communicate with Spring Boot only, not directly with PostgreSQL or FastAPI.

## 2. Backend Repository and Local Setup

Repository:
https://github.com/rajp-10/WattWise

Backend branch: backend

Backend directory: wattwise-backend

Prerequisites:
- Java 25
- PostgreSQL
- Git

Maven is provided through Maven Wrapper.

Backend startup command:

./mvnw spring-boot:run

Required environment variables:

```env
DB_URL=jdbc:postgresql://localhost:5432/wattwise
DB_USERNAME=wattwise_app
DB_PASSWORD=your_local_database_password
JWT_SECRET_BASE64=your_base64_encoded_32_byte_secret
CORS_ALLOWED_ORIGINS=http://localhost:5173
```

These are example configuration values, not shared credentials.

- PostgreSQL database and application user must exist before startup.
- Flyway applies migrations automatically.
- Hibernate schema validation is enabled.
- Do not use ddl-auto=update as a substitute for migrations.
- Never commit database passwords or JWT secrets.
- No shared development account or pre-seeded organization is confirmed.
- Each developer must register their own test account and create a local organization.
- Swagger UI and Postman collection availability is not yet confirmed.

Do not install or configure the backend during this documentation task.

## 3. Confirmed Authentication APIs

All endpoint paths below are relative to /api/v1.

### POST /auth/register

Request:

```json
{
  "fullName": "WattWise Admin",
  "email": "admin@example.com",
  "password": "example-password"
}
```

Response: 200 OK

```json
{
  "userId": "generated-user-uuid",
  "email": "admin@example.com",
  "accessToken": "jwt-access-token",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

The backend sets an HttpOnly refresh cookie.

Registration does not automatically create an organization or assign organization membership.

Example credentials are illustrative, not predefined accounts.

### POST /auth/login

Request:

```json
{
  "email": "admin@example.com",
  "password": "example-password"
}
```

Response: 200 OK

```json
{
  "userId": "generated-user-uuid",
  "email": "admin@example.com",
  "accessToken": "jwt-access-token",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

The backend sets an HttpOnly refresh cookie.

The response does not contain refreshToken, user or token fields.

### POST /auth/refresh

Requirements:
- credentials: 'include'
- X-Refresh-Request: true
- Browser-managed HttpOnly cookie named wattwise_refresh.

Returns a new access token and rotates the refresh cookie.

Do not invent additional response fields that have not been confirmed.

### POST /auth/logout

Requirements:
- credentials: 'include'
- X-Refresh-Request: true
- Browser-managed refresh cookie.

Response:

```json
{
  "message": "Logged out successfully"
}
```

The backend revokes the refresh token.

## 4. Authentication Security Requirements

- Store access tokens in JavaScript memory only.
- Never store access or refresh tokens in localStorage or sessionStorage.
- Never read or store the refresh token value in JavaScript.
- The browser manages the HttpOnly wattwise_refresh cookie.
- Access token validity is 900 seconds.
- Protected API requests must include Authorization: Bearer accessToken.
- Use credentials: 'include' for authentication cookie handling.
- Send X-Refresh-Request: true only for refresh and logout.
- Restore sessions through POST /auth/refresh followed by GET /users/me.
- Deduplicate concurrent refresh requests.
- Retry protected requests at most once after successful refresh.
- Prevent infinite refresh loops.
- Clear authentication state if session restoration or refresh fails.
- Do not use an invented /auth/validate endpoint.
- Do not use window.__wattwise_logout.
- Development preview must remain separate from authenticated user state.
- Development preview must be disabled in production.
- Credentialed CORS requests from http://localhost:5173 are supported.
- Production deployment will require HTTPS and appropriate Secure/SameSite cookie settings.

## 5. Confirmed User API

### GET /users/me

Authentication required.

Response:

```json
{
  "userId": "generated-user-uuid",
  "fullName": "WattWise Admin",
  "email": "admin@example.com"
}
```

Retrieve the authenticated user profile after login, registration and session restoration.

Do not assume organization membership or global roles are included in this response.

## 6. Confirmed Organization APIs

### POST /organizations

Authentication required.

Request:

```json
{
  "orgName": "Demo Educational Institution"
}
```

Response:

```json
{
  "orgId": "generated-organization-id",
  "orgName": "Demo Educational Institution"
}
```

The organization creator receives ADMIN membership.

### GET /organizations

Authentication required.

Response:

```json
[
  {
    "orgId": "generated-organization-id",
    "orgName": "Demo Educational Institution"
  }
]
```

Returns organizations associated with the authenticated user's memberships.

### GET /organizations/{orgId}/members

Authentication and organization membership required.

Response:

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

### POST /organizations/{orgId}/members

Authentication and ADMIN membership required.

Request:

```json
{
  "email": "analyst@example.com",
  "role": "ANALYST"
}
```

The specified user must already have a registered account.

Returns the created membership's user details and role.

## 7. Organization Roles and Authorization

Confirmed organization membership roles:

- ADMIN
- OPERATOR
- ANALYST
- VIEWER

Roles are organization-specific, not global user roles.

A user may belong to multiple organizations.

The backend enforces authorization. Frontend visibility controls must not replace backend security.

Do not assume additional role permissions until confirmed by the backend developer.

Users without organizations should eventually receive an appropriate organization onboarding interface.

## 8. HTTP Status and Error Handling

Confirmed status conventions:

- 400: Invalid request or validation failure.
- 401: Missing or invalid authentication.
- 403: Insufficient authorization.
- 404: Resource not found.
- 409: Conflict.
- 500: Unexpected server error.

Centralized exception handling and validation are implemented.

The exact centralized error JSON envelope from GlobalExceptionHandler is pending confirmation.

Do not invent error response fields.

Frontend must distinguish loading, empty, unavailable, unauthorized and error states.

Unavailable values must not be displayed as fabricated zeros.

## 9. Backend Database Architecture

PostgreSQL database: wattwise.

Existing tables:

- organizations
- buildings
- zones
- energy_readings
- interventions
- users
- memberships
- refresh_tokens

Spring Boot owns:
- Authentication and authorization.
- Organization membership.
- Canonical database records.
- Data persistence.
- Business workflows.
- Future recommendation approvals.
- Future simulated equipment commands.
- Future audit history.

Python must not directly modify the main application database or bypass Java authorization.

## 10. Shared Synthetic Dataset Reference (supplementary)

The agreed dataset is classified as SYNTHETIC_SIMULATED_DATA.

- Schema: 2.0.0-interval-end-frozen
- Generation seed: 42
- Reference organization: ORG-DEMO-EDU
- Reference building: BLD-ENG-01
- Building name: Engineering Block A
- Three floors
- Six zones
- 65,520 hourly energy readings
- Baseline period: January–December 2025
- Reporting period: January–March 2026
- Building timezone: Asia/Kolkata
- Stored timestamps: UTC
- Interval duration: 60 minutes

Reference zones:

| Zone ID | Zone Name | Type | Floor | Capacity |
|---|---|---|---|---|
| ZONE-LAB-101 | CS Computing Lab 101 | COMPUTER_LAB | 1 | 50 |
| ZONE-LAB-102 | AI & Systems Lab 102 | COMPUTER_LAB | 1 | 40 |
| ZONE-CLS-201 | Lecture Hall 201 | CLASSROOM | 2 | 60 |
| ZONE-CLS-202 | Seminar Classroom 202 | CLASSROOM | 2 | 45 |
| ZONE-OFF-301 | Faculty Wing A Offices 301 | FACULTY_OFFICE | 3 | 12 |
| ZONE-OFF-302 | Faculty Wing B Offices 302 | FACULTY_OFFICE | 3 | 10 |

Dataset conventions:

- timestamp_utc represents interval-END timestamps.
- energy_kwh represents consumption during the preceding interval, not instantaneous power in kW.
- occupancy_count represents synthetic occupant headcount, not PIR motion detection.
- Missing occupancy must remain null, not zero.
- Unique reading key: zone_id and timestamp_utc.
- Do not rename CSV fields without team agreement.
- Do not hardcode reference zone records into React components.
- Dataset identifiers must be mapped to actual database records through a controlled seed/import process.
- Dataset ingestion into PostgreSQL is pending.
- Do not assume the reference organization, building or zones already exist in the database.

Detailed ML and dataset documentation will be added in a separate task.

## 11. Java-to-Python ML Architecture (supplementary)

Target architecture:

React Frontend → Java Spring Boot → Python FastAPI

Spring Boot remains the main application backend.

FastAPI is an internal analytics service responsible for:
- Data validation.
- Expected-energy prediction.
- Anomaly detection.
- Future counterfactual savings verification.

The ML service currently implements:
- GET /health
- GET /model/info
- POST /validate
- POST /predict
- POST /anomalies

POST /savings is planned, not implemented.

There is no standalone ML recommendation endpoint or occupancy endpoint.

Expected-energy prediction uses supplied driver inputs and must not be misrepresented as unrestricted future forecasting.

Recommendations will be rule-based and supported by anomaly evidence.

The Java-to-Python integration contract is still being finalized.

These Python endpoints are not frontend-facing Java endpoints.

Do not implement direct frontend requests to FastAPI.

## 12. Backend Implementation Status

### Implemented — Phases 1–4 (confirmed)

- Spring Boot application foundation.
- PostgreSQL integration.
- Flyway migrations.
- Centralized exception handling.
- Validation.
- Pagination support.
- Correlation ID support.
- Health and application information endpoints.
- User registration.
- User login.
- JWT authentication.
- Refresh token rotation.
- Logout.
- User profile retrieval.
- Organization creation.
- Organization listing.
- Organization membership management.
- Organization-scoped roles.

Exact health and application information paths should not be assumed without confirmation.

### Phase 5 — Under Development (contracts not yet available)

- Building management.
- Floor management.
- Zone management.
- Meter management.
- Equipment management.

Their finalized API contracts are not available yet.

### Future Capabilities — Not Implemented or Confirmed

- Synthetic dataset ingestion.
- Dashboard APIs.
- Energy-reading APIs.
- Energy analytics APIs.
- Occupancy aggregation APIs.
- Java-to-Python ML integration.
- Prediction APIs exposed through Java.
- Anomaly and alert APIs.
- Recommendation APIs.
- Recommendation approval workflows.
- Simulated equipment command APIs.
- Savings verification APIs.
- Reports APIs.
- Audit history APIs.
- Schedule management APIs.

Do not invent or call unavailable endpoints.
