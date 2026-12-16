package com.wattwise.savings;

import static org.mockito.ArgumentMatchers.any;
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

import org.hamcrest.Matchers;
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
import com.wattwise.ml.client.dto.MlSavingsResponse;
import com.wattwise.ml.client.dto.MlZoneSavingsItem;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class Phase11SavingsIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private MlServiceClient mlClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private UUID analystId;
    private UUID viewerId;
    private UUID otherOrgAdminId;

    private String orgA;
    private String buildingA;
    private String zoneLab;
    private String interventionId;

    @BeforeEach
    void setUp() {
        analystId = insertUser("analyst-" + UUID.randomUUID() + "@wattwise.test");
        viewerId = insertUser("viewer-" + UUID.randomUUID() + "@wattwise.test");
        otherOrgAdminId = insertUser("other-" + UUID.randomUUID() + "@wattwise.test");

        orgA = "ORG-P11-A-" + UUID.randomUUID();
        String orgB = "ORG-P11-B-" + UUID.randomUUID();
        buildingA = "BLD-P11-A-" + UUID.randomUUID();
        zoneLab = "ZONE-P11-LAB-" + UUID.randomUUID();
        interventionId = "INT-P11-" + UUID.randomUUID();

        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgA, "Phase 11 Org A");
        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgB, "Phase 11 Org B");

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
                INSERT INTO interventions (
                    intervention_id, zone_id, measure_type, start_timestamp_utc, is_simulated, description
                ) VALUES (?, ?, 'PC_STANDBY_POLICY', '2025-12-31T19:30:00Z', TRUE, 'Workstation standby')
                """,
                interventionId, zoneLab
        );
        jdbc.update(
                """
                INSERT INTO energy_readings (
                    zone_id, timestamp_utc, interval_minutes, energy_kwh, occupancy_count,
                    schedule_state, hvac_mode, equipment_state, lighting_state,
                    outdoor_temp_c, outdoor_humidity_pct, indoor_temp_c, setpoint_temp_c,
                    is_holiday, data_quality_flag
                ) VALUES (?, '2026-01-05T04:30:00Z', 60, 10.5, 32,
                          'OCCUPIED_OPERATING', 'COOLING', 'PARTIAL_LOAD', 'ON',
                          22.0, 55.0, 23.0, 23.0, FALSE, 'VALID')
                """,
                zoneLab
        );
    }

    @Test
    void savingsVerificationHandlesTariffNullsIdempotencyAndSecurity() throws Exception {
        MlSavingsResponse mlRes = new MlSavingsResponse(
                "req-sav-1",
                "1.0.0",
                "SYNTHETIC_SIMULATED_DATA",
                List.of(),
                Map.ofEntries(
                        Map.entry("total_zones", 1),
                        Map.entry("scoreable_zones", 1),
                        Map.entry("scoreable_intervals", 24),
                        Map.entry("actual_kwh", 240.0),
                        Map.entry("expected_kwh", 320.0),
                        Map.entry("savings_kwh", 80.0),
                        Map.entry("savings_pct", 25.0),
                        Map.entry("uncertainty_kwh", 6.69),
                        Map.entry("lower_bound_kwh", 73.31),
                        Map.entry("upper_bound_kwh", 86.69),
                        Map.entry("fractional_savings_uncertainty_pct", 8.36),
                        Map.entry("confidence_level", 0.90),
                        Map.entry("status", "VERIFIED_SAVINGS")
                ),
                List.of(
                        new MlZoneSavingsItem(
                                zoneLab, 24, 24, 0,
                                BigDecimal.valueOf(240.0), BigDecimal.valueOf(320.0),
                                BigDecimal.valueOf(80.0), BigDecimal.valueOf(25.0),
                                BigDecimal.valueOf(6.69), BigDecimal.valueOf(73.31),
                                BigDecimal.valueOf(86.69), BigDecimal.valueOf(8.36),
                                BigDecimal.valueOf(0.90), "VERIFIED_SAVINGS",
                                "Verified savings of 80.00 kWh (25.0%), 90% CI [73.31, 86.69] kWh."
                        )
                )
        );
        when(mlClient.verifySavings(any())).thenReturn(new MlCallResult<>(mlRes, "req-sav-1"));

        String withoutTariffBody = """
                {
                  "interventionId": "%s",
                  "baselineStartUtc": "2025-12-01T00:00:00Z",
                  "baselineEndUtc": "2025-12-31T23:59:59Z",
                  "reportingStartUtc": "2026-01-01T00:00:00Z",
                  "reportingEndUtc": "2026-01-10T23:59:59Z"
                }
                """.formatted(interventionId);

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/savings/verify", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(withoutTariffBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/savings/verify", buildingA)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(withoutTariffBody))
                .andExpect(status().isForbidden());

        MvcResult res = mockMvc.perform(post("/api/v1/buildings/{buildingId}/savings/verify", buildingA)
                        .with(jwt().jwt(j -> j.subject(analystId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(withoutTariffBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.savingsKwh").value(80.0))
                .andExpect(jsonPath("$.lowerBoundKwh").value(73.31))
                .andExpect(jsonPath("$.upperBoundKwh").value(86.69))
                .andExpect(jsonPath("$.status").value("VERIFIED_SAVINGS"))
                .andExpect(jsonPath("$.estimatedCostSavings").value(Matchers.nullValue()))
                .andReturn();

        String verificationId = readJson(res).get("verificationId").asText();

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/savings/verify", buildingA)
                        .with(jwt().jwt(j -> j.subject(analystId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(withoutTariffBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.verificationId").value(verificationId));

        String withTariffBody = """
                {
                  "interventionId": "%s",
                  "reportingStartUtc": "2026-01-02T00:00:00Z",
                  "reportingEndUtc": "2026-01-10T23:59:59Z",
                  "tariffPerKwh": 8.50,
                  "currencyCode": "INR"
                }
                """.formatted(interventionId);

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/savings/verify", buildingA)
                        .with(jwt().jwt(j -> j.subject(analystId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(withTariffBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estimatedCostSavings").value(680.0))
                .andExpect(jsonPath("$.currencyCode").value("INR"));

        mockMvc.perform(get("/api/v1/buildings/{buildingId}/savings", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2));

        mockMvc.perform(get("/api/v1/savings/{id}", verificationId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());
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
