package com.wattwise.command;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class Phase9EquipmentCommandIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private UUID adminId;
    private UUID operatorId;
    private UUID analystId;
    private UUID viewerId;
    private UUID otherOrgAdminId;

    private String orgA;
    private String buildingA;
    private String zoneLab;
    private String zoneClass;
    private UUID pcEquipmentId;
    private UUID maintenancePcId;
    private UUID hvacEquipmentId;
    private UUID approvedRecId;
    private UUID pendingRecId;

    @BeforeEach
    void setUp() {
        adminId = insertUser("admin-" + UUID.randomUUID() + "@wattwise.test");
        operatorId = insertUser("operator-" + UUID.randomUUID() + "@wattwise.test");
        analystId = insertUser("analyst-" + UUID.randomUUID() + "@wattwise.test");
        viewerId = insertUser("viewer-" + UUID.randomUUID() + "@wattwise.test");
        otherOrgAdminId = insertUser("other-" + UUID.randomUUID() + "@wattwise.test");

        orgA = "ORG-P9-A-" + UUID.randomUUID();
        String orgB = "ORG-P9-B-" + UUID.randomUUID();
        buildingA = "BLD-P9-A-" + UUID.randomUUID();
        zoneLab = "ZONE-P9-LAB-" + UUID.randomUUID();
        zoneClass = "ZONE-P9-CLS-" + UUID.randomUUID();

        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgA, "Phase 9 Org A");
        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgB, "Phase 9 Org B");

        insertMembership(adminId, orgA, "ADMIN");
        insertMembership(operatorId, orgA, "OPERATOR");
        insertMembership(analystId, orgA, "ANALYST");
        insertMembership(viewerId, orgA, "VIEWER");
        insertMembership(otherOrgAdminId, orgB, "ADMIN");

        jdbc.update(
                "INSERT INTO buildings (building_id, org_id, building_name, timezone) VALUES (?, ?, 'Eng Block', 'Asia/Kolkata')",
                buildingA, orgA
        );
        jdbc.update(
                """
                INSERT INTO zones (
                    zone_id, org_id, building_id, zone_name, zone_type,
                    floor_area_sqm, max_occupancy, rated_hvac_kw, rated_lighting_kw, rated_equipment_kw
                ) VALUES (?, ?, ?, 'Lab 101', 'COMPUTER_LAB', 140.0, 50, 18.0, 2.8, 22.0)
                """,
                zoneLab, orgA, buildingA
        );
        jdbc.update(
                """
                INSERT INTO zones (
                    zone_id, org_id, building_id, zone_name, zone_type,
                    floor_area_sqm, max_occupancy, rated_hvac_kw, rated_lighting_kw, rated_equipment_kw
                ) VALUES (?, ?, ?, 'Classroom 201', 'CLASSROOM', 110.0, 60, 14.0, 2.0, 2.5)
                """,
                zoneClass, orgA, buildingA
        );

        pcEquipmentId = insertEquipment(orgA, buildingA, zoneLab, "PC-LAB-01", "COMPUTER", "ACTIVE");
        maintenancePcId = insertEquipment(orgA, buildingA, zoneLab, "PC-LAB-02", "COMPUTER", "MAINTENANCE");
        hvacEquipmentId = insertEquipment(orgA, buildingA, zoneClass, "HVAC-CLS-01", "HVAC", "ACTIVE");

        UUID anomalyId = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO ml_anomalies (
                    anomaly_id, org_id, building_id, zone_id, timestamp_utc,
                    actual_energy_kwh, expected_energy_kwh, residual_kwh,
                    threshold_kwh, z_score, direction, anomaly_status,
                    anomaly_detected, severity, persistence_intervals,
                    data_quality, data_quality_reasons, model_used, model_version,
                    prediction_status, evidence, request_id
                ) VALUES (?, ?, ?, ?, '2025-01-01T03:30:00Z',
                          24.5, 12.0, 12.5, 4.0, 5.2, 'HIGH', 'ANOMALY',
                          TRUE, 'HIGH', 3, 'VALID', '[]', 'lightgbm', '1.0.0',
                          'OK', '["High overnight equipment draw"]', 'req-p9')
                """,
                anomalyId, orgA, buildingA, zoneLab
        );

        approvedRecId = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO recommendations (
                    recommendation_id, org_id, building_id, zone_id, anomaly_id,
                    policy_id, title, description, reason, action_summary,
                    status, reviewed_by, reviewed_at
                ) VALUES (?, ?, ?, ?, ?, 'PC_STANDBY_POLICY', 'Sleep PCs', 'Desc', 'Reason', 'Action',
                          'APPROVED', ?, CURRENT_TIMESTAMP)
                """,
                approvedRecId, orgA, buildingA, zoneLab, anomalyId, adminId
        );

        UUID anomalyId2 = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO ml_anomalies (
                    anomaly_id, org_id, building_id, zone_id, timestamp_utc,
                    actual_energy_kwh, expected_energy_kwh, residual_kwh,
                    threshold_kwh, z_score, direction, anomaly_status,
                    anomaly_detected, severity, persistence_intervals,
                    data_quality, data_quality_reasons, model_used, model_version,
                    prediction_status, evidence, request_id
                ) VALUES (?, ?, ?, ?, '2025-01-01T04:30:00Z',
                          22.0, 11.0, 11.0, 4.0, 4.8, 'HIGH', 'ANOMALY',
                          TRUE, 'HIGH', 2, 'VALID', '[]', 'lightgbm', '1.0.0',
                          'OK', '["High overnight equipment draw"]', 'req-p9-2')
                """,
                anomalyId2, orgA, buildingA, zoneLab
        );

        pendingRecId = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO recommendations (
                    recommendation_id, org_id, building_id, zone_id, anomaly_id,
                    policy_id, title, description, reason, action_summary, status
                ) VALUES (?, ?, ?, ?, ?, 'PC_STANDBY_POLICY', 'Pending Sleep', 'Desc', 'Reason', 'Action', 'PENDING')
                """,
                pendingRecId, orgA, buildingA, zoneLab, anomalyId2
        );
    }

    @Test
    void simulatedCommandCreationExecutionAndAuditLifecycle() throws Exception {
        String validBody = """
                {
                  "equipmentId": "%s",
                  "commandAction": "ENABLE_WORKSTATION_SLEEP"
                }
                """.formatted(pcEquipmentId);

        mockMvc.perform(post("/api/v1/recommendations/{recId}/commands", approvedRecId)
                        .with(jwt().jwt(j -> j.subject(analystId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/recommendations/{recId}/commands", approvedRecId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/recommendations/{recId}/commands", pendingRecId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validBody))
                .andExpect(status().isConflict());

        mockMvc.perform(post("/api/v1/recommendations/{recId}/commands", approvedRecId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "equipmentId": "%s",
                                  "commandAction": "APPLY_HVAC_SETBACK"
                                }
                                """.formatted(hvacEquipmentId)))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/v1/recommendations/{recId}/commands", approvedRecId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "equipmentId": "%s",
                                  "commandAction": "APPLY_HVAC_SETBACK"
                                }
                                """.formatted(pcEquipmentId)))
                .andExpect(status().isBadRequest());

        MvcResult createRes = mockMvc.perform(post("/api/v1/recommendations/{recId}/commands", approvedRecId)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.isSimulated").value(true))
                .andExpect(jsonPath("$.initiatedBy").value(operatorId.toString()))
                .andReturn();

        String commandId = readJson(createRes).get("commandId").asText();

        mockMvc.perform(post("/api/v1/commands/{commandId}/simulate", commandId)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SIMULATED"))
                .andExpect(jsonPath("$.resultSummary").isNotEmpty());

        mockMvc.perform(post("/api/v1/commands/{commandId}/simulate", commandId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/v1/buildings/{buildingId}/commands", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));

        mockMvc.perform(get("/api/v1/commands/{commandId}/audit", commandId)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].action").value("CREATED"))
                .andExpect(jsonPath("$[1].action").value("SIMULATED"));

        mockMvc.perform(get("/api/v1/commands/{commandId}/audit", commandId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void maintenanceEquipmentSimulationRecordsFailure() throws Exception {
        String body = """
                {
                  "equipmentId": "%s",
                  "commandAction": "ENABLE_WORKSTATION_SLEEP"
                }
                """.formatted(maintenancePcId);

        MvcResult createRes = mockMvc.perform(post("/api/v1/recommendations/{recId}/commands", approvedRecId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn();

        String commandId = readJson(createRes).get("commandId").asText();

        mockMvc.perform(post("/api/v1/commands/{commandId}/simulate", commandId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FAILED"))
                .andExpect(jsonPath("$.failureReason").isNotEmpty());
    }

    private JsonNode readJson(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    private UUID insertEquipment(
            String orgId,
            String buildingId,
            String zoneId,
            String code,
            String type,
            String status
    ) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO equipment (
                    equipment_id, org_id, building_id, zone_id,
                    equipment_code, equipment_name, equipment_type, rated_power_kw, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 1.5, ?)
                """,
                id, orgId, buildingId, zoneId, code, code, type, status
        );
        return id;
    }

    private UUID insertUser(String email) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO users (user_id, full_name, email, password_hash, enabled) VALUES (?, 'Test User', ?, 'hash', TRUE)",
                id,
                email
        );
        return id;
    }

    private void insertMembership(UUID userId, String orgId, String role) {
        jdbc.update(
                "INSERT INTO memberships (membership_id, user_id, org_id, role) VALUES (?, ?, ?, ?)",
                UUID.randomUUID(),
                userId,
                orgId,
                role
        );
    }
}
