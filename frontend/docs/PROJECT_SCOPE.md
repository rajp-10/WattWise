# WattWise — Project Scope

Agreed project decisions. These are team scope decisions, separate
from the official backend API contract (see
[BACKEND_API_CONTRACT.md](./BACKEND_API_CONTRACT.md)).

- Postpone the actual department's six classrooms and six laboratories.
- Postpone CCTV-based occupancy detection because camera access is unavailable.
- Remove obsolete PIR sensor functionality in a future targeted task.
- Remove fabricated live telemetry and unconfirmed IoT integrations.
- Do not assume MQTT, CoAP, BACnet, Modbus or BMS connectivity.
- Use the shared six-zone synthetic dataset for platform development.
- Clearly disclose synthetic data provenance throughout relevant interfaces.
- Retain meaningful dataset-based occupancy, HVAC, lighting, equipment and schedule analytics.
- Generalize Classrooms & Labs into Buildings & Zones in a future UI task.
- Retain the existing WattWise branding, dark theme, sidebar and reusable UI components.
- Do not fabricate energy readings, occupancy, anomalies or savings.
- Do not present historical synthetic data as live building telemetry.
- Do not describe detected anomalies as confirmed energy waste.
- Do not present simulated savings as verified real-world savings.
- Equipment commands will eventually be simulated and recorded through Java backend APIs.
- Real equipment control is not assumed.
- Recommendation approvals and audit history remain planned backend workflows.

Do not implement these UI changes during this documentation task.
