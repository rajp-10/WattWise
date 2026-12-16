# WattWise — Frontend Progress and Roadmap

## Current Frontend Development Status

The frontend already contains:

- React, TypeScript and Vite foundation.
- Existing dashboard and sidebar.
- Login interface.
- Overview.
- Classrooms & Labs.
- Equipment.
- Energy Analytics.
- Alerts.
- Recommendations.
- Schedules.
- Savings Verification.
- Reports.
- Audit Log.
- Settings.
- API service and React Query hooks.
- Local development preview.

Latest authentication corrections have already been implemented in:

- src/hooks/useAuth.tsx
- src/services/api/client.ts

According to the latest implementation report:

- Access token is held in memory only.
- Refresh token value is never read or stored.
- No localStorage/sessionStorage token persistence.
- No /auth/validate.
- No window.__wattwise_logout.
- Login and registration response types match contract v0.1.
- User profile is fetched through GET /users/me.
- Credentials are included in client requests.
- X-Refresh-Request is used only for refresh and logout.
- Concurrent refresh requests are deduplicated.
- Protected requests retry once after successful refresh.
- Development preview remains separate from authenticated user state.

Latest verification:

- npx tsc --noEmit: PASSED.
- Vitest: 32 passed, 22 failed.
- Reported failures include missing QueryClient providers in milestone page tests involving useRooms and ReportsPage.
- The cause of all failures has not been independently established.
- Baseline comparison could not be completed due to Bash safety classifier timeouts.
- No dedicated authentication tests currently exist.
- Live Spring Boot authentication testing has not been performed.
- Registration UI is still pending.
- Organization management UI is still pending.

Do not repeat authentication refactoring.

Do not claim authentication is fully verified or all frontend tests pass.

## Reference Documents

- [Backend API Contract v0.1](./BACKEND_API_CONTRACT.md)
- [Project Scope](./PROJECT_SCOPE.md)
- [ML Integration](./ML_INTEGRATION.md)
- [Dataset Schema](./DATASET_SCHEMA.md)

## Upcoming Frontend Development Roadmap

Execute these only through future separate instructions:

1. ✅ Save backend contract and project scope documentation.
2. ✅ Save detailed ML integration and dataset schema documentation.
3. Investigate the 22 failing frontend tests.
4. Fix confirmed test issues and add targeted authentication tests.
5. Check local macOS backend prerequisites.
6. Set up PostgreSQL and Spring Boot in a separate backend checkout or Git worktree.
7. Implement registration UI.
8. Verify real authentication against the running backend with development preview disabled.
9. Implement organization onboarding, selection and membership management.
10. Remove obsolete PIR and fabricated telemetry functionality.
11. Update Overview to support dataset-based energy analytics.
12. Generalize Classrooms & Labs into Buildings & Zones.
13. Integrate confirmed Phase 5 APIs when available.
14. Integrate canonical dataset readings through Java.
15. Integrate ML predictions and anomalies through Java.
16. Integrate recommendations, simulated commands and savings verification when available.
17. Perform end-to-end testing.
