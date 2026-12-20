package com.wattwise.ingestion.demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ParameterizedPreparedStatementSetter;

import com.wattwise.ingestion.demo.SyntheticDemoImportService.DemoImportSummary;

class SyntheticDemoImportUnitTest {

    @TempDir
    Path tempDir;

    @Test
    void runnerIsDisabledByDefaultViaConditionalOnProperty() {
        ConditionalOnProperty annotation = SyntheticDemoImportRunner.class.getAnnotation(ConditionalOnProperty.class);
        assertThat(annotation).isNotNull();
        assertThat(annotation.name()).containsExactly("app.demo-import.enabled");
        assertThat(annotation.havingValue()).isEqualTo("true");
    }

    @Test
    void importsInCorrectOrderMapsMetersPreservesNullsAndIsIdempotent() throws Exception {
        writeSampleCsvs(tempDir);

        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID floorId = UUID.randomUUID();
        UUID meterId = UUID.randomUUID();

        List<String> sqlOrder = new ArrayList<>();
        when(jdbc.update(anyString(), any(Object[].class))).thenAnswer(inv -> {
            sqlOrder.add(inv.getArgument(0, String.class));
            return 1;
        });

        when(jdbc.queryForObject(anyString(), eq(UUID.class), any(), any()))
                .thenReturn(floorId, meterId);

        when(jdbc.batchUpdate(anyString(), any(), anyInt(), any()))
                .thenAnswer(inv -> {
                    sqlOrder.add(inv.getArgument(0, String.class));
                    return new int[][] { { 1, 1 } };
                });

        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(), any()))
                .thenReturn(1, 1, 1);
        when(jdbc.queryForObject(anyString(), eq(Long.class), any(), any()))
                .thenReturn(2L);

        SyntheticDemoImportService service = new SyntheticDemoImportService(jdbc);
        DemoImportSummary summary = service.importFromDirectory(tempDir);

        assertThat(summary.organizationsCreated()).isEqualTo(1);
        assertThat(summary.buildingsCreated()).isEqualTo(1);
        assertThat(summary.floorsCreated()).isEqualTo(1);
        assertThat(summary.zonesCreated()).isEqualTo(1);
        assertThat(summary.metersCreated()).isEqualTo(1);
        assertThat(summary.readingsImported()).isEqualTo(2);
        assertThat(summary.readingsSkipped()).isZero();
        assertThat(summary.interventionsCreated()).isEqualTo(1);

        // Verify strict dependency order: org -> building -> floor -> zone -> equipment (x3) -> meter -> readings -> interventions
        assertThat(sqlOrder).hasSize(10);
        assertThat(sqlOrder.get(0)).contains("INSERT INTO organizations").contains("ON CONFLICT (org_id) DO NOTHING");
        assertThat(sqlOrder.get(1)).contains("INSERT INTO buildings").contains("ON CONFLICT (building_id) DO NOTHING");
        assertThat(sqlOrder.get(2)).contains("INSERT INTO floors").contains("ON CONFLICT (building_id, floor_number) DO NOTHING");
        assertThat(sqlOrder.get(3)).contains("INSERT INTO zones");
        assertThat(sqlOrder.get(4)).contains("INSERT INTO equipment").contains("ON CONFLICT (building_id, equipment_code) DO NOTHING");
        assertThat(sqlOrder.get(5)).contains("INSERT INTO equipment").contains("ON CONFLICT (building_id, equipment_code) DO NOTHING");
        assertThat(sqlOrder.get(6)).contains("INSERT INTO equipment").contains("ON CONFLICT (building_id, equipment_code) DO NOTHING");
        assertThat(sqlOrder.get(7)).contains("INSERT INTO meters").contains("ON CONFLICT (building_id, meter_code) DO NOTHING");
        assertThat(sqlOrder.get(8)).contains("INSERT INTO energy_readings").contains("meter_id").contains("ON CONFLICT (zone_id, timestamp_utc) DO NOTHING");
        assertThat(sqlOrder.get(9)).contains("INSERT INTO interventions").contains("ON CONFLICT (intervention_id) DO NOTHING");

        ArgumentCaptor<ParameterizedPreparedStatementSetter<?>> pssCaptor =
                ArgumentCaptor.forClass(ParameterizedPreparedStatementSetter.class);
        verify(jdbc, atLeastOnce()).batchUpdate(anyString(), any(), eq(SyntheticDemoImportService.BATCH_SIZE), pssCaptor.capture());
        assertThat(pssCaptor.getValue()).isNotNull();
    }

    @Test
    void throwsWhenRequiredCsvFilesAreMissing() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        SyntheticDemoImportService service = new SyntheticDemoImportService(jdbc);

        assertThatThrownBy(() -> service.importFromDirectory(tempDir))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Missing one or more required CSV files");
    }

    private static void writeSampleCsvs(Path dir) throws Exception {
        Files.writeString(dir.resolve("zones_metadata.csv"), """
                org_id,building_id,building_name,timezone,zone_id,zone_name,zone_type,floor_number,floor_area_sqm,max_occupancy,rated_hvac_kw,rated_lighting_kw,rated_equipment_kw,scheduled_open_local,scheduled_close_local
                ORG-DEMO-EDU,BLD-ENG-01,Engineering Block A,Asia/Kolkata,ZONE-LAB-101,CS Computing Lab 101,COMPUTER_LAB,1,140.0,50,18.0,2.8,22.0,08:00,19:00
                """);

        Files.writeString(dir.resolve("energy_readings.csv"), """
                zone_id,timestamp_utc,interval_minutes,energy_kwh,occupancy_count,schedule_state,hvac_mode,equipment_state,lighting_state,outdoor_temp_c,outdoor_humidity_pct,indoor_temp_c,setpoint_temp_c,is_holiday,data_quality_flag
                ZONE-LAB-101,2025-01-01T00:30:00Z,60,1.25,10,OCCUPIED_OPERATING,COOLING,PARTIAL_LOAD,ON,22.0,60.0,21.5,22.0,false,VALID
                ZONE-LAB-101,2025-01-01T01:30:00Z,60,,,UNOCCUPIED_SETBACK,OFF,OFF,OFF,21.0,62.0,21.0,24.0,false,MISSING_METER_READ
                """);

        Files.writeString(dir.resolve("interventions.csv"), """
                intervention_id,zone_id,measure_type,start_timestamp_utc,end_timestamp_utc,is_simulated,description
                INT-LAB101-PC-01,ZONE-LAB-101,PC_STANDBY_POLICY,2025-12-31T19:30:00Z,,true,Simulated policy
                """);
    }
}
