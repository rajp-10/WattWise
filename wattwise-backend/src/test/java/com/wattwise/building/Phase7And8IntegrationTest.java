package com.wattwise.building;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.wattwise.ml.client.MlServiceClient;
import com.wattwise.ml.client.MlServiceClient.MlCallResult;
import com.wattwise.ml.client.dto.MlAnomalyItem;
import com.wattwise.ml.client.dto.MlAnomalyResponse;
import com.wattwise.ml.client.dto.MlPredictResponse;
import com.wattwise.ml.client.dto.MlPredictionItem;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class Phase7And8IntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private MlServiceClient mlClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private UUID adminId;
    private UUID operatorId;
    private UUID analystId;
    private UUID viewerId;
    private UUID otherOrgAdminId;

    private String orgA;
    private String orgB;
    private String buildingA;
    private String zoneLab;
    private String zoneOffice;

    @BeforeEach
    void setUp() {
        adminId = insertUser("admin-" + UUID.randomUUID() + "@wattwise.test");
        operatorId = insertUser("operator-" + UUID.randomUUID() + "@wattwise.test");
        analystId = insertUser("analyst-" + UUID.randomUUID() + "@wattwise.test");
        viewerId = insertUser("viewer-" + UUID.randomUUID() + "@wattwise.test");
        otherOrgAdminId = insertUser("other-" + UUID.randomUUID() + "@wattwise.test");

        orgA = "ORG-P78-A-" + UUID.randomUUID();
        orgB = "ORG-P78-B-" + UUID.randomUUID();
        buildingA = "BLD-P78-A-" + UUID.randomUUID();
        zoneLab = "ZONE-LAB-" + UUID.randomUUID();
        zoneOffice = "ZONE-OFF-" + UUID.randomUUID();

        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgA, "Phase 7/8 Org A");
        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgB, "Phase 7/8 Org B");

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
                ) VALUES (?, ?, ?, 'CS Lab 101', 'COMPUTER_LAB', 140.0, 50, 18.0, 2.8, 22.0)
                """,
                zoneLab, orgA, buildingA
        );
        jdbc.update(
                """
                INSERT INTO zones (
                    zone_id, org_id, building_id, zone_name, zone_type,
                    floor_area_sqm, max_occupancy, rated_hvac_kw, rated_lighting_kw, rated_equipment_kw
                ) VALUES (?, ?, ?, 'Faculty Office 301', 'FACULTY_OFFICE', 75.0, 12, 7.5, 1.2, 4.5)
                """,
                zoneOffice, orgA, buildingA
        );

        // Seed intervention policy only for zoneLab
        jdbc.update(
                """
                INSERT INTO interventions (
                    intervention_id, zone_id, measure_type, start_timestamp_utc, is_simulated, description
                ) VALUES (?, ?, 'PC_STANDBY_POLICY', '2025-12-31T19:30:00Z', TRUE, 'Workstation standby policy')
                """,
                "INT-" + UUID.randomUUID(),
                zoneLab
        );

        // Seed two energy readings (one with NULL occupancy)
        jdbc.update(
                """
                INSERT INTO energy_readings (
                    zone_id, timestamp_utc, interval_minutes, energy_kwh, occupancy_count,
                    schedule_state, hvac_mode, equipment_state, lighting_state,
                    outdoor_temp_c, outdoor_humidity_pct, indoor_temp_c, setpoint_temp_c,
                    is_holiday, data_quality_flag
                ) VALUES (?, '2025-01-01T03:30:00Z', 60, 24.5, 35,
                          'OCCUPIED_OPERATING', 'COOLING', 'FULL_LOAD', 'ON',
                          22.0, 55.0, 23.0, 23.0, FALSE, 'VALID')
                """,
                zoneLab
        );
        jdbc.update(
                """
                INSERT INTO energy_readings (
                    zone_id, timestamp_utc, interval_minutes, energy_kwh, occupancy_count,
                    schedule_state, hvac_mode, equipment_state, lighting_state,
                    outdoor_temp_c, outdoor_humidity_pct, indoor_temp_c, setpoint_temp_c,
                    is_holiday, data_quality_flag
                ) VALUES (?, '2025-01-01T04:30:00Z', 60, 4.0, NULL,
                          'OCCUPIED_OPERATING', 'OFF', 'OFF', 'OFF',
                          22.0, 55.0, 23.0, 23.0, FALSE, 'MISSING_METER_READ')
                """,
                zoneOffice
        );
    }

    @Test
    void mlPredictionsAndAnomaliesPersistIdempotentlyAndEnforceSecurity() throws Exception {
        MlPredictResponse predictResponse = new MlPredictResponse(
                "ml-req-pred-1",
                "1.0.0",
                "SYNTHETIC_SIMULATED_DATA",
                2,
                List.of(
                        new MlPredictionItem(
                                zoneLab, "2025-01-01T03:30:00Z",
                                BigDecimal.valueOf(12.0), BigDecimal.valueOf(1.5),
                                "lightgbm", "OK", "VALID", List.of()
                        ),
                        new MlPredictionItem(
                                zoneOffice, "2025-01-01T04:30:00Z",
                                null, null,
                                "none", "SKIPPED_INVALID_INPUT", "MISSING", List.of("occupancy_count is null")
                        )
                )
        );
        when(mlClient.predict(anyList()))
                .thenReturn(new MlCallResult<>(predictResponse, "ml-req-pred-1"));

        // VIEWER cannot trigger ML predict
        mockMvc.perform(post("/api/v1/buildings/{buildingId}/ml/predict", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isForbidden());

        // Cross-org cannot trigger ML predict
        mockMvc.perform(post("/api/v1/buildings/{buildingId}/ml/predict", buildingA)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());

        // ADMIN triggers ML predict: 1 valid persisted, 1 null/invalid skipped
        mockMvc.perform(post("/api/v1/buildings/{buildingId}/ml/predict", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.persistedCount").value(1))
                .andExpect(jsonPath("$.failedOrNullCount").value(1));

        // Repeated run is idempotent (skippedDuplicates == 1)
        mockMvc.perform(post("/api/v1/buildings/{buildingId}/ml/predict", buildingA)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.persistedCount").value(0))
                .andExpect(jsonPath("$.skippedDuplicates").value(1));

        // VIEWER can read persisted predictions; cross-org gets 403
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/ml/predictions", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].expectedKwh").value(12.0));

        mockMvc.perform(get("/api/v1/buildings/{buildingId}/ml/predictions", buildingA)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void anomalyToRecommendationApprovalRejectionAndAuditWorkflow() throws Exception {
        // 1 confirmed ANOMALY in zoneLab (maps to PC_STANDBY_POLICY)
        // 1 CANDIDATE in zoneLab (must NOT generate recommendation)
        // 1 confirmed ANOMALY in zoneOffice with LOW direction (no policy mapping -> must NOT invent intervention)
        MlAnomalyResponse anomalyResponse = new MlAnomalyResponse(
                "ml-req-anom-1",
                "1.0.0",
                "SYNTHETIC_SIMULATED_DATA",
                Map.of("anomaly_count", 2),
                List.of(),
                List.of(
                        new MlAnomalyItem(
                                zoneLab, "2025-01-01T03:30:00Z",
                                BigDecimal.valueOf(24.5), BigDecimal.valueOf(12.0),
                                BigDecimal.valueOf(12.5), BigDecimal.valueOf(4.0),
                                BigDecimal.valueOf(5.2), "HIGH",
                                "ANOMALY", true, "HIGH", 3,
                                "VALID", List.of(), "lightgbm", "OK",
                                List.of("Sustained overnight workstation equipment load above baseline")
                        ),
                        new MlAnomalyItem(
                                zoneLab, "2025-01-01T04:30:00Z",
                                BigDecimal.valueOf(15.0), BigDecimal.valueOf(12.0),
                                BigDecimal.valueOf(3.0), BigDecimal.valueOf(2.5),
                                BigDecimal.valueOf(2.1), "HIGH",
                                "CANDIDATE", false, "LOW", 1,
                                "VALID", List.of(), "lightgbm", "OK",
                                List.of("Single interval spike")
                        ),
                        new MlAnomalyItem(
                                zoneOffice, "2025-01-01T04:30:00Z",
                                BigDecimal.valueOf(1.0), BigDecimal.valueOf(5.0),
                                BigDecimal.valueOf(-4.0), BigDecimal.valueOf(2.0),
                                BigDecimal.valueOf(-3.1), "LOW",
                                "ANOMALY", true, "MEDIUM", 2,
                                "VALID", List.of(), "lightgbm", "OK",
                                List.of("Below expected consumption")
                        )
                )
        );
        when(mlClient.detectAnomalies(anyList(), any(), anyBoolean()))
                .thenReturn(new MlCallResult<>(anomalyResponse, "ml-req-anom-1"));

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/ml/anomalies", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.persistedCount").value(3))
                .andExpect(jsonPath("$.confirmedAnomaliesCount").value(2))
                .andExpect(jsonPath("$.candidateAnomaliesCount").value(1));

        // Generate recommendations: 2 ANOMALY rows evaluated -> 1 created, 1 unmapped (LOW direction), CANDIDATE ignored
        MvcResult genRes = mockMvc.perform(post("/api/v1/buildings/{buildingId}/recommendations/generate", buildingA)
                        .with(jwt().jwt(j -> j.subject(analystId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.evaluatedAnomaliesCount").value(2))
                .andExpect(jsonPath("$.createdCount").value(1))
                .andExpect(jsonPath("$.unmappedAnomaliesCount").value(1))
                .andExpect(jsonPath("$.createdRecommendations[0].policyId").value("PC_STANDBY_POLICY"))
                .andExpect(jsonPath("$.createdRecommendations[0].status").value("PENDING"))
                .andReturn();

        String recId = readJson(genRes).get("createdRecommendations").get(0).get("recommendationId").asText();

        // Duplicate generation prevented
        mockMvc.perform(post("/api/v1/buildings/{buildingId}/recommendations/generate", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.createdCount").value(0))
                .andExpect(jsonPath("$.skippedDuplicateCount").value(1));

        // ANALYST, VIEWER, and cross-org user cannot approve or reject
        mockMvc.perform(post("/api/v1/recommendations/{id}/approve", recId)
                        .with(jwt().jwt(j -> j.subject(analystId.toString()))))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/recommendations/{id}/approve", recId)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/recommendations/{id}/approve", recId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());

        // OPERATOR approves recommendation
        mockMvc.perform(post("/api/v1/recommendations/{id}/approve", recId)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"))
                .andExpect(jsonPath("$.reviewedBy").value(operatorId.toString()));

        // Repeated approval or rejection prevented (409 Conflict)
        mockMvc.perform(post("/api/v1/recommendations/{id}/approve", recId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isConflict());

        mockMvc.perform(post("/api/v1/recommendations/{id}/reject", recId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Too late\"}"))
                .andExpect(status().isConflict());

        // Audit history recorded CREATED + APPROVED
        mockMvc.perform(get("/api/v1/recommendations/{id}/audit", recId)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].action").value("CREATED"))
                .andExpect(jsonPath("$[0].newStatus").value("PENDING"))
                .andExpect(jsonPath("$[1].action").value("APPROVED"))
                .andExpect(jsonPath("$[1].previousStatus").value("PENDING"))
                .andExpect(jsonPath("$[1].newStatus").value("APPROVED"))
                .andExpect(jsonPath("$[1].actorUserId").value(operatorId.toString()));

        // Cross-org cannot read audit history
        mockMvc.perform(get("/api/v1/recommendations/{id}/audit", recId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void rejectionRequiresReasonAndAdminCanRejectPendingRecommendation() throws Exception {
        // Insert a confirmed anomaly directly to test rejection flow cleanly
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
                          'OK', '["High equipment load"]', 'req-1')
                """,
                anomalyId, orgA, buildingA, zoneLab
        );

        MvcResult genRes = mockMvc.perform(post("/api/v1/buildings/{buildingId}/recommendations/generate", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andReturn();
        String recId = readJson(genRes).get("createdRecommendations").get(0).get("recommendationId").asText();

        // Blank reason fails validation (400)
        mockMvc.perform(post("/api/v1/recommendations/{id}/reject", recId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"   \"}"))
                .andExpect(status().isBadRequest());

        // ADMIN rejects with valid reason
        mockMvc.perform(post("/api/v1/recommendations/{id}/reject", recId)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Planned exam session\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"))
                .andExpect(jsonPath("$.rejectionReason").value("Planned exam session"))
                .andExpect(jsonPath("$.reviewedBy").value(adminId.toString()));

        assertEquals(2, jdbc.queryForObject(
                "SELECT COUNT(*) FROM recommendation_audit_log WHERE recommendation_id = ?",
                Integer.class,
                UUID.fromString(recId)
        ));
    }

    private JsonNode readJson(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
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
