package com.wattwise.ingestion.demo;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.ingestion.demo.SyntheticDemoImportService.DemoImportSummary;

@SpringBootTest
@Transactional
class SyntheticDemoImportIntegrationTest {

    @Autowired
    private SyntheticDemoImportService importService;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void importsSyntheticDatasetIdempotentlyWithMetersAndAll65520Readings() {
        Path dataDir = SyntheticDemoImportService.resolveDefaultDataDir();

        // First import
        DemoImportSummary first = importService.importFromDirectory(dataDir);

        assertThat(first.totalZones()).isEqualTo(6);
        assertThat(first.totalMeters()).isEqualTo(6);
        assertThat(first.totalReadings()).isEqualTo(65_520L);
        assertThat(first.totalInterventions()).isEqualTo(2);

        List<String> zoneIds = jdbc.queryForList(
                "SELECT zone_id FROM zones WHERE org_id = ? AND building_id = ? ORDER BY zone_id",
                String.class,
                SyntheticDemoImportService.DEMO_ORG_ID,
                SyntheticDemoImportService.DEMO_BUILDING_ID
        );
        assertThat(zoneIds).containsExactly(
                "ZONE-CLS-201",
                "ZONE-CLS-202",
                "ZONE-LAB-101",
                "ZONE-LAB-102",
                "ZONE-OFF-301",
                "ZONE-OFF-302"
        );

        Integer readingsWithoutMeter = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM energy_readings r
                JOIN zones z ON z.zone_id = r.zone_id
                WHERE z.org_id = ? AND z.building_id = ? AND r.meter_id IS NULL
                """,
                Integer.class,
                SyntheticDemoImportService.DEMO_ORG_ID,
                SyntheticDemoImportService.DEMO_BUILDING_ID
        );
        assertThat(readingsWithoutMeter).isZero();

        // Second import must be completely idempotent (0 new rows created, no duplicates)
        DemoImportSummary second = importService.importFromDirectory(dataDir);

        assertThat(second.organizationsCreated()).isZero();
        assertThat(second.buildingsCreated()).isZero();
        assertThat(second.floorsCreated()).isZero();
        assertThat(second.zonesCreated()).isZero();
        assertThat(second.metersCreated()).isZero();
        assertThat(second.readingsImported()).isZero();
        assertThat(second.readingsSkipped()).isEqualTo(65_520);
        assertThat(second.interventionsCreated()).isZero();
        assertThat(second.totalZones()).isEqualTo(6);
        assertThat(second.totalMeters()).isEqualTo(6);
        assertThat(second.totalReadings()).isEqualTo(65_520L);
        assertThat(second.totalInterventions()).isEqualTo(2);
    }
}
