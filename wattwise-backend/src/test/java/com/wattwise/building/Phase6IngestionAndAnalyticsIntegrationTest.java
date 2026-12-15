package com.wattwise.building;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class Phase6IngestionAndAnalyticsIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    private UUID adminId;
    private UUID operatorId;
    private UUID analystId;
    private UUID viewerId;
    private UUID otherOrgAdminId;

    private String orgA;
    private String orgB;
    private String buildingA;
    private String zoneLab;
    private String zoneClass;
    private String zoneOtherOrg;

    @BeforeEach
    void setUp() {
        adminId = insertUser("admin-" + UUID.randomUUID() + "@wattwise.test");
        operatorId = insertUser("operator-" + UUID.randomUUID() + "@wattwise.test");
        analystId = insertUser("analyst-" + UUID.randomUUID() + "@wattwise.test");
        viewerId = insertUser("viewer-" + UUID.randomUUID() + "@wattwise.test");
        otherOrgAdminId = insertUser("other-" + UUID.randomUUID() + "@wattwise.test");

        orgA = "ORG-P6-A-" + UUID.randomUUID();
        orgB = "ORG-P6-B-" + UUID.randomUUID();
        buildingA = "BLD-P6-A-" + UUID.randomUUID();
        zoneLab = "ZONE-LAB-" + UUID.randomUUID();
        zoneClass = "ZONE-CLS-" + UUID.randomUUID();
        zoneOtherOrg = "ZONE-OTHER-" + UUID.randomUUID();

        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgA, "Phase 6 Org A");
        jdbc.update("INSERT INTO organizations (org_id, org_name) VALUES (?, ?)", orgB, "Phase 6 Org B");

        insertMembership(adminId, orgA, "ADMIN");
        insertMembership(operatorId, orgA, "OPERATOR");
        insertMembership(analystId, orgA, "ANALYST");
        insertMembership(viewerId, orgA, "VIEWER");
        insertMembership(otherOrgAdminId, orgB, "ADMIN");
    }

    @Test
    void metadataImportIsIdempotentAndEnforcesAdminAndTenantRules() throws Exception {
        String csv = """
                org_id,building_id,building_name,timezone,zone_id,zone_name,zone_type,floor_number,floor_area_sqm,max_occupancy,rated_hvac_kw,rated_lighting_kw,rated_equipment_kw,scheduled_open_local,scheduled_close_local
                %1$s,%2$s,Engineering Block A,Asia/Kolkata,%3$s,CS Lab 101,COMPUTER_LAB,1,140.0,50,18.0,2.8,22.0,08:00,19:00
                %1$s,%2$s,Engineering Block A,Asia/Kolkata,%4$s,Lecture Hall 201,CLASSROOM,2,110.0,60,14.0,2.0,2.5,08:00,17:00
                """.formatted(orgA, buildingA, zoneLab, zoneClass);

        MockMultipartFile file = csvFile("zones_metadata.csv", csv);

        // OPERATOR cannot import
        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/zones-metadata", orgA)
                        .file(file)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString()))))
                .andExpect(status().isForbidden());

        // Cross-org user cannot import
        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/zones-metadata", orgA)
                        .file(file)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());

        // ADMIN imports 2 zones
        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/zones-metadata", orgA)
                        .file(file)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalRows").value(2))
                .andExpect(jsonPath("$.importedRows").value(2))
                .andExpect(jsonPath("$.skippedRows").value(0))
                .andExpect(jsonPath("$.rejectedRows").value(0));

        // Repeat import is idempotent
        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/zones-metadata", orgA)
                        .file(file)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalRows").value(2))
                .andExpect(jsonPath("$.importedRows").value(0))
                .andExpect(jsonPath("$.skippedRows").value(2))
                .andExpect(jsonPath("$.rejectedRows").value(0));

        // Invalid header returns 400
        MockMultipartFile badHeader = csvFile("bad.csv", "wrong,header\n1,2\n");
        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/zones-metadata", orgA)
                        .file(badHeader)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void energyReadingsImportHandlesNullOccupancyDuplicatesConflictsAndAnalytics() throws Exception {
        seedBuildingsAndZones();

        String readingsCsv = """
                zone_id,timestamp_utc,interval_minutes,energy_kwh,occupancy_count,schedule_state,hvac_mode,equipment_state,lighting_state,outdoor_temp_c,outdoor_humidity_pct,indoor_temp_c,setpoint_temp_c,is_holiday,data_quality_flag
                %1$s,2025-01-01T03:30:00Z,60,12.5000,30,OCCUPIED_OPERATING,COOLING,PARTIAL_LOAD,ON,22.0,55.0,23.5,23.0,false,VALID
                %1$s,2025-01-01T04:30:00Z,60,15.5000,40,OCCUPIED_OPERATING,COOLING,FULL_LOAD,ON,24.0,50.0,24.0,23.0,false,VALID
                %1$s,2025-01-01T04:30:00Z,60,15.5000,40,OCCUPIED_OPERATING,COOLING,FULL_LOAD,ON,24.0,50.0,24.0,23.0,false,VALID
                %1$s,2025-01-01T05:30:00Z,60,,,OCCUPIED_OPERATING,OFF,OFF,OFF,,,,23.0,false,MISSING_METER_READ
                %2$s,2025-01-01T03:30:00Z,60,8.0000,20,OCCUPIED_OPERATING,COOLING,PARTIAL_LOAD,ON,22.0,55.0,23.5,23.0,false,VALID
                ZONE-UNKNOWN,2025-01-01T03:30:00Z,60,5.0,10,OCCUPIED_OPERATING,OFF,OFF,OFF,22.0,55.0,23.5,23.0,false,VALID
                %3$s,2025-01-01T03:30:00Z,60,5.0,10,OCCUPIED_OPERATING,OFF,OFF,OFF,22.0,55.0,23.5,23.0,false,VALID
                """.formatted(zoneLab, zoneClass, zoneOtherOrg);

        MockMultipartFile file = csvFile("energy_readings.csv", readingsCsv);

        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/energy-readings", orgA)
                        .file(file)
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalRows").value(7))
                .andExpect(jsonPath("$.importedRows").value(4))
                .andExpect(jsonPath("$.skippedRows").value(1))
                .andExpect(jsonPath("$.rejectedRows").value(2));

        // Verify NULL occupancy was preserved (not converted to 0)
        Integer missingOcc = jdbc.queryForObject(
                """
                SELECT occupancy_count
                FROM energy_readings
                WHERE zone_id = ? AND timestamp_utc = '2025-01-01T05:30:00Z'
                """,
                Integer.class,
                zoneLab
        );
        assertNull(missingOcc);

        // Conflicting re-import with different energy_kwh must be rejected and NOT overwrite
        String conflictingCsv = """
                zone_id,timestamp_utc,interval_minutes,energy_kwh,occupancy_count,schedule_state,hvac_mode,equipment_state,lighting_state,outdoor_temp_c,outdoor_humidity_pct,indoor_temp_c,setpoint_temp_c,is_holiday,data_quality_flag
                %s,2025-01-01T03:30:00Z,60,99.9999,30,OCCUPIED_OPERATING,COOLING,PARTIAL_LOAD,ON,22.0,55.0,23.5,23.0,false,VALID
                """.formatted(zoneLab);

        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/energy-readings", orgA)
                        .file(csvFile("conflict.csv", conflictingCsv))
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.importedRows").value(0))
                .andExpect(jsonPath("$.rejectedRows").value(1));

        Double storedEnergy = jdbc.queryForObject(
                """
                SELECT energy_kwh
                FROM energy_readings
                WHERE zone_id = ? AND timestamp_utc = '2025-01-01T03:30:00Z'
                """,
                Double.class,
                zoneLab
        );
        assertEquals(12.5, storedEnergy);

        // Analytics: VIEWER can read all 6 endpoints
        // Building summary: 12.5 + 15.5 + 8.0 = 36.0
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/summary", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.readingCount").value(4))
                .andExpect(jsonPath("$.validEnergyReadings").value(3))
                .andExpect(jsonPath("$.totalEnergyKwh").value(36.0))
                .andExpect(jsonPath("$.avgEnergyKwh").value(12.0));

        // Zone summary
        mockMvc.perform(get("/api/v1/zones/{zoneId}/analytics/summary", zoneLab)
                        .with(jwt().jwt(j -> j.subject(analystId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalEnergyKwh").value(28.0))
                .andExpect(jsonPath("$.avgEnergyKwh").value(14.0));

        // Daily consumption
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/daily", buildingA)
                        .with(jwt().jwt(j -> j.subject(operatorId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].date").value("2025-01-01"))
                .andExpect(jsonPath("$[0].totalEnergyKwh").value(36.0));

        // Hourly time series
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/hourly", buildingA)
                        .param("zoneId", zoneLab)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].totalEnergyKwh").value(12.5))
                .andExpect(jsonPath("$[1].totalEnergyKwh").value(15.5));

        // Zone comparison
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/zone-comparison", buildingA)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].zoneId").value(zoneLab))
                .andExpect(jsonPath("$[0].totalEnergyKwh").value(28.0));

        // Paginated historical readings
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/readings", buildingA)
                        .param("page", "0")
                        .param("size", "2")
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(4))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.content.length()").value(2));

        // Invalid date range returns 400
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/summary", buildingA)
                        .param("from", "2025-02-01T00:00:00Z")
                        .param("to", "2025-01-01T00:00:00Z")
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isBadRequest());

        // Cross-org isolation: orgB admin gets 403
        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/summary", buildingA)
                        .with(jwt().jwt(j -> j.subject(otherOrgAdminId.toString()))))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/buildings/{buildingId}/analytics/readings", buildingA)
                        .param("zoneId", zoneOtherOrg)
                        .with(jwt().jwt(j -> j.subject(viewerId.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void interventionsImportIsIdempotentAndRejectsInvalidDates() throws Exception {
        seedBuildingsAndZones();

        String csv = """
                intervention_id,zone_id,measure_type,start_timestamp_utc,end_timestamp_utc,is_simulated,description
                INT-1,%1$s,HVAC_SCHEDULE_SETBACK,2025-12-31T19:30:00Z,,true,"Simulated policy: +1.5 degC, occupied setback"
                INT-BAD,%1$s,HVAC_SCHEDULE_SETBACK,2025-12-31T19:30:00Z,2025-12-30T19:30:00Z,true,Bad dates
                """.formatted(zoneLab);

        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/interventions", orgA)
                        .file(csvFile("interventions.csv", csv))
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalRows").value(2))
                .andExpect(jsonPath("$.importedRows").value(1))
                .andExpect(jsonPath("$.rejectedRows").value(1));

        // Repeat valid row is skipped
        String validOnly = """
                intervention_id,zone_id,measure_type,start_timestamp_utc,end_timestamp_utc,is_simulated,description
                INT-1,%s,HVAC_SCHEDULE_SETBACK,2025-12-31T19:30:00Z,,true,"Simulated policy: +1.5 degC, occupied setback"
                """.formatted(zoneLab);

        mockMvc.perform(multipart("/api/v1/organizations/{orgId}/imports/interventions", orgA)
                        .file(csvFile("interventions.csv", validOnly))
                        .with(jwt().jwt(j -> j.subject(adminId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.importedRows").value(0))
                .andExpect(jsonPath("$.skippedRows").value(1));
    }

    private void seedBuildingsAndZones() {
        String buildingB = "BLD-P6-B-" + UUID.randomUUID();
        jdbc.update(
                "INSERT INTO buildings (building_id, org_id, building_name, timezone) VALUES (?, ?, ?, ?)",
                buildingA, orgA, "Engineering Block A", "Asia/Kolkata"
        );
        jdbc.update(
                "INSERT INTO buildings (building_id, org_id, building_name, timezone) VALUES (?, ?, ?, ?)",
                buildingB, orgB, "Other Block", "Asia/Kolkata"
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
        jdbc.update(
                """
                INSERT INTO zones (
                    zone_id, org_id, building_id, zone_name, zone_type,
                    floor_area_sqm, max_occupancy, rated_hvac_kw, rated_lighting_kw, rated_equipment_kw
                ) VALUES (?, ?, ?, 'Other Zone', 'CLASSROOM', 100.0, 30, 10.0, 1.0, 1.0)
                """,
                zoneOtherOrg, orgB, buildingB
        );
    }

    private MockMultipartFile csvFile(String filename, String content) {
        return new MockMultipartFile(
                "file",
                filename,
                "text/csv",
                content.getBytes(StandardCharsets.UTF_8)
        );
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
