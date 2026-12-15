package com.wattwise.building;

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
class Phase5BuildingManagementIntegrationTest {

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
    private String orgB;

    @BeforeEach
    void setUp() {
        adminId = insertUser("Admin User", "admin-" + UUID.randomUUID() + "@wattwise.test");
        operatorId = insertUser("Operator User", "operator-" + UUID.randomUUID() + "@wattwise.test");
        analystId = insertUser("Analyst User", "analyst-" + UUID.randomUUID() + "@wattwise.test");
        viewerId = insertUser("Viewer User", "viewer-" + UUID.randomUUID() + "@wattwise.test");
        otherOrgAdminId = insertUser("Other Admin", "other-" + UUID.randomUUID() + "@wattwise.test");

        orgA = "ORG-TEST-A-" + UUID.randomUUID();
        orgB = "ORG-TEST-B-" + UUID.randomUUID();

        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgA, "Org A");
        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgB, "Org B");

        insertMembership(adminId, orgA, "ADMIN");
        insertMembership(operatorId, orgA, "OPERATOR");
        insertMembership(analystId, orgA, "ANALYST");
        insertMembership(viewerId, orgA, "VIEWER");
        insertMembership(otherOrgAdminId, orgB, "ADMIN");
    }

    @Test
    void buildingCrudAndAuthorizationRules() throws Exception {
        String body = """
                {
                  "buildingName": "Engineering Block",
                  "timezone": "Asia/Kolkata"
                }
                """;

        // OPERATOR, ANALYST, VIEWER cannot create building
        mockMvc.perform(post("/api/v1/organizations/{orgId}/buildings", orgA)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isForbidden());

        // Cross-org user cannot create building in orgA
        mockMvc.perform(post("/api/v1/organizations/{orgId}/buildings", orgA)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isForbidden());

        // Invalid timezone returns 400
        mockMvc.perform(post("/api/v1/organizations/{orgId}/buildings", orgA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "buildingName": "Bad TZ",
                                  "timezone": "Mars/Phobos"
                                }
                                """))
                .andExpect(status().isBadRequest());

        // ADMIN creates building
        MvcResult createResult = mockMvc.perform(post("/api/v1/organizations/{orgId}/buildings", orgA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.orgId").value(orgA))
                .andExpect(jsonPath("$.buildingName").value("Engineering Block"))
                .andExpect(jsonPath("$.timezone").value("Asia/Kolkata"))
                .andReturn();

        String buildingId = readJson(createResult).get("buildingId").asText();

        // VIEWER can list and get building
        mockMvc.perform(get("/api/v1/organizations/{orgId}/buildings", orgA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].buildingId").value(buildingId));

        mockMvc.perform(get("/api/v1/buildings/{buildingId}", buildingId)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.buildingId").value(buildingId));

        // Cross-org user gets 403 on list and get
        mockMvc.perform(get("/api/v1/organizations/{orgId}/buildings", orgA)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/buildings/{buildingId}", buildingId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());

        // Nonexistent building returns 404
        mockMvc.perform(get("/api/v1/buildings/{buildingId}", "BLD-DOES-NOT-EXIST")
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isNotFound());
    }

    @Test
    void floorZoneMeterAndEquipmentEndToEndWithCrossTenantAndRoleChecks() throws Exception {
        String buildingA = createBuilding(adminId, orgA, "Main Block");
        String buildingA2 = createBuilding(adminId, orgA, "Annex Block");
        String buildingB = createBuilding(otherOrgAdminId, orgB, "Other Org Block");

        // Floor: OPERATOR cannot create, ADMIN can create, duplicate returns 409
        String floorBody = """
                {
                  "floorNumber": 1,
                  "floorName": "First Floor"
                }
                """;
        mockMvc.perform(post("/api/v1/buildings/{buildingId}/floors", buildingA)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(floorBody))
                .andExpect(status().isForbidden());

        MvcResult floorRes = mockMvc.perform(post("/api/v1/buildings/{buildingId}/floors", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(floorBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.floorNumber").value(1))
                .andReturn();

        String floorAId = readJson(floorRes).get("floorId").asText();

        mockMvc.perform(get("/api/v1/buildings/{buildingId}/floors", buildingA)
                        .with(jwt().jwt(j -> j.subject(analystId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].floorId").value(floorAId));

        // Floor in buildingB for cross-org IDOR check
        String floorBId = createFloor(otherOrgAdminId, buildingB, 1, "Other Floor");
        // Floor in buildingA2 for cross-building check within same org
        String floorA2Id = createFloor(adminId, buildingA2, 1, "Annex Floor");

        // Zone: cross-org floorId -> 403, cross-building floorId -> 400, partial schedule -> 400
        mockMvc.perform(post("/api/v1/buildings/{buildingId}/zones", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(zonePayload("Lab 101", floorBId, null)))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/zones", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(zonePayload("Lab 101", floorA2Id, null)))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/zones", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(zonePayload("Lab 101", floorAId, "\"08:00:00\"")))
                .andExpect(status().isBadRequest());

        MvcResult zoneRes = mockMvc.perform(post("/api/v1/buildings/{buildingId}/zones", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(zonePayload("Lab 101", floorAId, null)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.floorId").value(floorAId))
                .andExpect(jsonPath("$.floorNumber").value(1))
                .andReturn();

        String zoneAId = readJson(zoneRes).get("zoneId").asText();

        // Meter: OPERATOR can create, ANALYST cannot, cross-org cannot
        String meterBody = """
                {
                  "zoneId": "%s",
                  "meterCode": "MTR-LAB-101",
                  "meterName": "Lab 101 Submeter",
                  "meterType": "SUBMETER"
                }
                """.formatted(zoneAId);

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/meters", buildingA)
                        .with(jwt().jwt(j -> j.subject(analystId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(meterBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/meters", buildingA)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(meterBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.meterCode").value("MTR-LAB-101"))
                .andExpect(jsonPath("$.measurementUnit").value("KWH"))
                .andExpect(jsonPath("$.status").value("ACTIVE"));

        mockMvc.perform(get("/api/v1/buildings/{buildingId}/meters", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].meterCode").value("MTR-LAB-101"));

        // Equipment: OPERATOR can create, VIEWER cannot, cross-org cannot
        String equipBody = """
                {
                  "equipmentCode": "AC-101",
                  "equipmentName": "Split AC Unit",
                  "equipmentType": "HVAC",
                  "ratedPowerKw": 3.5
                }
                """;

        mockMvc.perform(post("/api/v1/zones/{zoneId}/equipment", zoneAId)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(equipBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/zones/{zoneId}/equipment", zoneAId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(equipBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/zones/{zoneId}/equipment", zoneAId)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(equipBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.equipmentCode").value("AC-101"))
                .andExpect(jsonPath("$.buildingId").value(buildingA));

        mockMvc.perform(get("/api/v1/zones/{zoneId}/equipment", zoneAId)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].equipmentCode").value("AC-101"));

        mockMvc.perform(get("/api/v1/zones/{zoneId}/equipment", zoneAId)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void duplicateFloorNumberReturns409Conflict() throws Exception {
        String buildingA = createBuilding(adminId, orgA, "Conflict Block");
        String floorBody = """
                {
                  "floorNumber": 1,
                  "floorName": "First Floor"
                }
                """;

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/floors", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(floorBody))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/floors", buildingA)
                        .with(jwt().jwt(j -> j.subject(adminId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(floorBody))
                .andExpect(status().isConflict());
    }

    @Test
    void duplicateMeterCodeReturns409Conflict() throws Exception {
        String buildingA = createBuilding(adminId, orgA, "Meter Conflict Block");
        String meterBody = """
                {
                  "meterCode": "MTR-DUP-01",
                  "meterName": "Main Meter",
                  "meterType": "MAIN"
                }
                """;

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/meters", buildingA)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(meterBody))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/buildings/{buildingId}/meters", buildingA)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(meterBody))
                .andExpect(status().isConflict());
    }

    private UUID insertUser(String fullName, String email) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                """
                INSERT INTO users (user_id, full_name, email, password_hash, enabled)
                VALUES (?, ?, ?, 'test-hash', TRUE)
                """,
                id,
                fullName,
                email
        );
        return id;
    }

    private void insertMembership(UUID userId, String orgId, String role) {
        jdbc.update(
                """
                INSERT INTO memberships (membership_id, user_id, org_id, role)
                VALUES (?, ?, ?, ?)
                """,
                UUID.randomUUID(),
                userId,
                orgId,
                role
        );
    }

    private String createBuilding(UUID actorId, String orgId, String name) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/organizations/{orgId}/buildings", orgId)
                        .with(jwt().jwt(j -> j.subject(actorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "buildingName": "%s",
                                  "timezone": "Asia/Kolkata"
                                }
                                """.formatted(name)))
                .andExpect(status().isOk())
                .andReturn();
        return readJson(res).get("buildingId").asText();
    }

    private String createFloor(UUID actorId, String buildingId, int num, String name) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/buildings/{buildingId}/floors", buildingId)
                        .with(jwt().jwt(j -> j.subject(actorId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "floorNumber": %d,
                                  "floorName": "%s"
                                }
                                """.formatted(num, name)))
                .andExpect(status().isOk())
                .andReturn();
        return readJson(res).get("floorId").asText();
    }

    private String zonePayload(String name, String floorId, String openOnly) {
        String schedulePart = openOnly != null
                ? ", \"scheduledOpenLocal\": " + openOnly
                : "";
        return """
                {
                  "zoneName": "%s",
                  "zoneType": "COMPUTER_LAB",
                  "floorId": "%s",
                  "floorAreaSqm": 120.5,
                  "maxOccupancy": 40,
                  "ratedHvacKw": 12.0,
                  "ratedLightingKw": 3.5,
                  "ratedEquipmentKw": 18.0%s
                }
                """.formatted(name, floorId, schedulePart);
    }

    private JsonNode readJson(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }
}
