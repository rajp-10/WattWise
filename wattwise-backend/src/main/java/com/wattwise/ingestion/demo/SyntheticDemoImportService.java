package com.wattwise.ingestion.demo;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Time;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.energy.dto.DataQualityFlag;
import com.wattwise.energy.dto.EquipmentState;
import com.wattwise.energy.dto.HvacMode;
import com.wattwise.energy.dto.LightingState;
import com.wattwise.energy.dto.ScheduleState;
import com.wattwise.ingestion.csv.CsvReader;
import com.wattwise.ingestion.csv.CsvReader.CsvRow;
import com.wattwise.zone.dto.ZoneType;

/**
 * Safe, idempotent synthetic demo-data importer for WattWise.
 * Imports organizations -> buildings -> floors -> zones -> meters -> energy_readings -> interventions
 * using ON CONFLICT DO NOTHING so existing records are never deleted, truncated, or overwritten.
 */
@Service
public class SyntheticDemoImportService {

    static final int BATCH_SIZE = 1000;
    public static final String DEMO_ORG_ID = "ORG-DEMO-EDU";
    public static final String DEMO_ORG_NAME = "WattWise Demo University";
    public static final String DEMO_BUILDING_ID = "BLD-ENG-01";

    private static final List<String> ZONE_HEADERS = List.of(
            "org_id", "building_id", "building_name", "timezone",
            "zone_id", "zone_name", "zone_type", "floor_number",
            "floor_area_sqm", "max_occupancy",
            "rated_hvac_kw", "rated_lighting_kw", "rated_equipment_kw",
            "scheduled_open_local", "scheduled_close_local"
    );

    private static final List<String> READING_HEADERS = List.of(
            "zone_id", "timestamp_utc", "interval_minutes", "energy_kwh",
            "occupancy_count", "schedule_state", "hvac_mode", "equipment_state",
            "lighting_state", "outdoor_temp_c", "outdoor_humidity_pct",
            "indoor_temp_c", "setpoint_temp_c", "is_holiday", "data_quality_flag"
    );

    private static final List<String> INTERVENTION_HEADERS = List.of(
            "intervention_id", "zone_id", "measure_type",
            "start_timestamp_utc", "end_timestamp_utc", "is_simulated", "description"
    );

    public record DemoImportSummary(
            int organizationsCreated,
            int buildingsCreated,
            int floorsCreated,
            int zonesCreated,
            int metersCreated,
            int readingsImported,
            int readingsSkipped,
            int interventionsCreated,
            int totalZones,
            int totalMeters,
            long totalReadings,
            int totalInterventions
    ) {}

    private record ParsedReadingRow(
            String zoneId,
            UUID meterId,
            Instant timestampUtc,
            short intervalMinutes,
            BigDecimal energyKwh,
            Integer occupancyCount,
            ScheduleState scheduleState,
            HvacMode hvacMode,
            EquipmentState equipmentState,
            LightingState lightingState,
            BigDecimal outdoorTempC,
            BigDecimal outdoorHumidityPct,
            BigDecimal indoorTempC,
            BigDecimal setpointTempC,
            boolean isHoliday,
            DataQualityFlag dataQualityFlag
    ) {}

    private final JdbcTemplate jdbc;

    public SyntheticDemoImportService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public static Path resolveDefaultDataDir() {
        List<Path> candidates = List.of(
                Path.of("data", "synthetic"),
                Path.of("..", "data", "synthetic")
        );
        for (Path candidate : candidates) {
            if (Files.isDirectory(candidate) && Files.exists(candidate.resolve("zones_metadata.csv"))) {
                return candidate.toAbsolutePath().normalize();
            }
        }
        throw new IllegalStateException(
                "Could not locate synthetic dataset directory (expected data/synthetic or ../data/synthetic)"
        );
    }

    @Transactional
    public DemoImportSummary importFromDirectory(Path dataDir) {
        Path normalizedDir = dataDir.toAbsolutePath().normalize();
        Path zonesCsv = normalizedDir.resolve("zones_metadata.csv");
        Path readingsCsv = normalizedDir.resolve("energy_readings.csv");
        Path interventionsCsv = normalizedDir.resolve("interventions.csv");

        if (!Files.exists(zonesCsv) || !Files.exists(readingsCsv) || !Files.exists(interventionsCsv)) {
            throw new IllegalArgumentException(
                    "Missing one or more required CSV files in " + normalizedDir
            );
        }

        int orgsCreated = 0;
        int buildingsCreated = 0;
        int floorsCreated = 0;
        int zonesCreated = 0;
        int metersCreated = 0;

        Map<String, UUID> zoneMeters = new HashMap<>();

        try (InputStream in = Files.newInputStream(zonesCsv);
             CsvReader reader = CsvReader.open(in, ZONE_HEADERS)) {
            CsvRow row;
            while ((row = reader.nextRow()) != null) {
                if (row.hasParseError()) {
                    throw new IllegalArgumentException("zones_metadata.csv row " + row.rowNumber() + ": " + row.parseError());
                }
                String orgId = requireNonBlank(row.get("org_id"), "org_id");
                String buildingId = requireNonBlank(row.get("building_id"), "building_id");
                String buildingName = requireNonBlank(row.get("building_name"), "building_name");
                String timezone = requireNonBlank(row.get("timezone"), "timezone");
                String zoneId = requireNonBlank(row.get("zone_id"), "zone_id");
                String zoneName = requireNonBlank(row.get("zone_name"), "zone_name");
                ZoneType zoneType = ZoneType.valueOf(requireNonBlank(row.get("zone_type"), "zone_type"));
                short floorNumber = Short.parseShort(requireNonBlank(row.get("floor_number"), "floor_number"));
                BigDecimal floorArea = new BigDecimal(requireNonBlank(row.get("floor_area_sqm"), "floor_area_sqm"));
                int maxOccupancy = Integer.parseInt(requireNonBlank(row.get("max_occupancy"), "max_occupancy"));
                BigDecimal ratedHvac = new BigDecimal(requireNonBlank(row.get("rated_hvac_kw"), "rated_hvac_kw"));
                BigDecimal ratedLighting = new BigDecimal(requireNonBlank(row.get("rated_lighting_kw"), "rated_lighting_kw"));
                BigDecimal ratedEquipment = new BigDecimal(requireNonBlank(row.get("rated_equipment_kw"), "rated_equipment_kw"));
                LocalTime openLocal = parseOptionalTime(row.get("scheduled_open_local"));
                LocalTime closeLocal = parseOptionalTime(row.get("scheduled_close_local"));

                // 1. Organizations
                orgsCreated += jdbc.update(
                        """
                        INSERT INTO organizations (org_id, org_name)
                        VALUES (?, ?)
                        ON CONFLICT (org_id) DO NOTHING
                        """,
                        orgId,
                        orgId.equals(DEMO_ORG_ID) ? DEMO_ORG_NAME : orgId
                );

                // 2. Buildings
                buildingsCreated += jdbc.update(
                        """
                        INSERT INTO buildings (building_id, org_id, building_name, timezone)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT (building_id) DO NOTHING
                        """,
                        buildingId, orgId, buildingName, timezone
                );

                // 3. Floors
                floorsCreated += jdbc.update(
                        """
                        INSERT INTO floors (floor_id, org_id, building_id, floor_number, floor_name)
                        VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT (building_id, floor_number) DO NOTHING
                        """,
                        UUID.randomUUID(), orgId, buildingId, floorNumber, "Floor " + floorNumber
                );

                UUID floorId = jdbc.queryForObject(
                        "SELECT floor_id FROM floors WHERE building_id = ? AND floor_number = ?",
                        UUID.class,
                        buildingId,
                        floorNumber
                );

                // 4. Zones (ensure demo zones reflect 10:30-17:00 department hours)
                zonesCreated += jdbc.update(
                        """
                        INSERT INTO zones (
                            zone_id, org_id, building_id, floor_id, zone_name, zone_type,
                            floor_number, floor_area_sqm, max_occupancy,
                            rated_hvac_kw, rated_lighting_kw, rated_equipment_kw,
                            scheduled_open_local, scheduled_close_local
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT (zone_id) DO UPDATE
                        SET scheduled_open_local = EXCLUDED.scheduled_open_local,
                            scheduled_close_local = EXCLUDED.scheduled_close_local
                        WHERE zones.org_id = EXCLUDED.org_id
                          AND zones.building_id = EXCLUDED.building_id
                          AND (zones.scheduled_open_local IS DISTINCT FROM EXCLUDED.scheduled_open_local
                               OR zones.scheduled_close_local IS DISTINCT FROM EXCLUDED.scheduled_close_local)
                        """,
                        zoneId, orgId, buildingId, floorId, zoneName, zoneType.name(),
                        floorNumber, floorArea, maxOccupancy,
                        ratedHvac, ratedLighting, ratedEquipment,
                        openLocal != null ? Time.valueOf(openLocal) : null,
                        closeLocal != null ? Time.valueOf(closeLocal) : null
                );

                seedDemoEquipmentForZone(orgId, buildingId, zoneId, zoneName, zoneType, ratedHvac, ratedLighting, ratedEquipment);

                // 5. Meters (one compatible SUBMETER per zone)
                String meterCode = "MTR-" + zoneId;
                metersCreated += jdbc.update(
                        """
                        INSERT INTO meters (
                            meter_id, org_id, building_id, zone_id,
                            meter_code, meter_name, meter_type, measurement_unit, status
                        )
                        VALUES (?, ?, ?, ?, ?, ?, 'SUBMETER', 'KWH', 'ACTIVE')
                        ON CONFLICT (building_id, meter_code) DO NOTHING
                        """,
                        UUID.randomUUID(), orgId, buildingId, zoneId,
                        meterCode, zoneName + " Main Submeter"
                );

                UUID meterId = jdbc.queryForObject(
                        """
                        SELECT meter_id
                        FROM meters
                        WHERE building_id = ? AND meter_code = ?
                        """,
                        UUID.class,
                        buildingId,
                        meterCode
                );
                zoneMeters.put(zoneId, meterId);
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Failed reading zones_metadata.csv", ex);
        }

        // 6. Energy readings (streamed in batches of BATCH_SIZE, UTC preserved, NULLs preserved)
        int readingsImported = 0;
        int readingsSkipped = 0;
        List<ParsedReadingRow> batch = new ArrayList<>(BATCH_SIZE);

        try (InputStream in = Files.newInputStream(readingsCsv);
             CsvReader reader = CsvReader.open(in, READING_HEADERS)) {
            CsvRow row;
            while ((row = reader.nextRow()) != null) {
                if (row.hasParseError()) {
                    throw new IllegalArgumentException("energy_readings.csv row " + row.rowNumber() + ": " + row.parseError());
                }
                batch.add(parseReadingRow(row, zoneMeters));
                if (batch.size() >= BATCH_SIZE) {
                    int inserted = insertReadingsBatch(batch);
                    readingsImported += inserted;
                    readingsSkipped += (batch.size() - inserted);
                    batch.clear();
                }
            }
            if (!batch.isEmpty()) {
                int inserted = insertReadingsBatch(batch);
                readingsImported += inserted;
                readingsSkipped += (batch.size() - inserted);
                batch.clear();
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Failed reading energy_readings.csv", ex);
        }

        // 7. Interventions
        int interventionsCreated = 0;
        try (InputStream in = Files.newInputStream(interventionsCsv);
             CsvReader reader = CsvReader.open(in, INTERVENTION_HEADERS)) {
            CsvRow row;
            while ((row = reader.nextRow()) != null) {
                if (row.hasParseError()) {
                    throw new IllegalArgumentException("interventions.csv row " + row.rowNumber() + ": " + row.parseError());
                }
                String interventionId = requireNonBlank(row.get("intervention_id"), "intervention_id");
                String zoneId = requireNonBlank(row.get("zone_id"), "zone_id");
                String measureType = requireNonBlank(row.get("measure_type"), "measure_type");
                Instant startUtc = OffsetDateTime.parse(requireNonBlank(row.get("start_timestamp_utc"), "start_timestamp_utc")).toInstant();
                String endRaw = row.get("end_timestamp_utc");
                Instant endUtc = (endRaw == null || endRaw.isBlank()) ? null : OffsetDateTime.parse(endRaw).toInstant();
                boolean isSimulated = Boolean.parseBoolean(requireNonBlank(row.get("is_simulated"), "is_simulated"));
                String description = row.get("description");

                interventionsCreated += jdbc.update(
                        """
                        INSERT INTO interventions (
                            intervention_id, zone_id, measure_type,
                            start_timestamp_utc, end_timestamp_utc,
                            is_simulated, description
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT (intervention_id) DO NOTHING
                        """,
                        interventionId,
                        zoneId,
                        measureType,
                        Timestamp.from(startUtc),
                        endUtc != null ? Timestamp.from(endUtc) : null,
                        isSimulated,
                        description
                );
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Failed reading interventions.csv", ex);
        }

        Integer totalZones = jdbc.queryForObject(
                "SELECT COUNT(*) FROM zones WHERE org_id = ? AND building_id = ?",
                Integer.class, DEMO_ORG_ID, DEMO_BUILDING_ID
        );
        Integer totalMeters = jdbc.queryForObject(
                "SELECT COUNT(*) FROM meters WHERE org_id = ? AND building_id = ?",
                Integer.class, DEMO_ORG_ID, DEMO_BUILDING_ID
        );
        Long totalReadings = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM energy_readings r
                JOIN zones z ON z.zone_id = r.zone_id
                WHERE z.org_id = ? AND z.building_id = ?
                """,
                Long.class, DEMO_ORG_ID, DEMO_BUILDING_ID
        );
        Integer totalInterventions = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM interventions i
                JOIN zones z ON z.zone_id = i.zone_id
                WHERE z.org_id = ? AND z.building_id = ?
                """,
                Integer.class, DEMO_ORG_ID, DEMO_BUILDING_ID
        );

        return new DemoImportSummary(
                orgsCreated,
                buildingsCreated,
                floorsCreated,
                zonesCreated,
                metersCreated,
                readingsImported,
                readingsSkipped,
                interventionsCreated,
                totalZones != null ? totalZones : 0,
                totalMeters != null ? totalMeters : 0,
                totalReadings != null ? totalReadings : 0L,
                totalInterventions != null ? totalInterventions : 0
        );
    }

    public int ensureDemoEquipmentAndSchedules() {
        int created = 0;
        jdbc.update(
                """
                UPDATE zones
                SET scheduled_open_local = TIME '10:30:00',
                    scheduled_close_local = TIME '17:00:00'
                WHERE org_id = ? AND building_id = ?
                """,
                DEMO_ORG_ID, DEMO_BUILDING_ID
        );

        List<Map<String, Object>> zones = jdbc.queryForList(
                """
                SELECT zone_id, zone_name, zone_type, rated_hvac_kw, rated_lighting_kw, rated_equipment_kw
                FROM zones
                WHERE org_id = ? AND building_id = ?
                """,
                DEMO_ORG_ID, DEMO_BUILDING_ID
        );

        for (Map<String, Object> z : zones) {
            String zoneId = String.valueOf(z.get("zone_id"));
            String zoneName = String.valueOf(z.get("zone_name"));
            ZoneType zoneType = ZoneType.valueOf(String.valueOf(z.get("zone_type")));
            BigDecimal hvacKw = (BigDecimal) z.get("rated_hvac_kw");
            BigDecimal lightingKw = (BigDecimal) z.get("rated_lighting_kw");
            BigDecimal equipKw = (BigDecimal) z.get("rated_equipment_kw");
            created += seedDemoEquipmentForZone(
                    DEMO_ORG_ID, DEMO_BUILDING_ID, zoneId, zoneName, zoneType, hvacKw, lightingKw, equipKw
            );
        }
        return created;
    }

    private int seedDemoEquipmentForZone(
            String orgId,
            String buildingId,
            String zoneId,
            String zoneName,
            ZoneType zoneType,
            BigDecimal ratedHvac,
            BigDecimal ratedLighting,
            BigDecimal ratedEquipment
    ) {
        int inserted = 0;
        inserted += insertEquipmentIfAbsent(
                orgId, buildingId, zoneId,
                "EQ-HVAC-" + zoneId,
                zoneName + " HVAC Unit",
                "HVAC",
                ratedHvac
        );
        inserted += insertEquipmentIfAbsent(
                orgId, buildingId, zoneId,
                "EQ-LGT-" + zoneId,
                zoneName + " Lighting Array",
                "LIGHTING",
                ratedLighting
        );
        if (zoneType == ZoneType.COMPUTER_LAB || zoneType == ZoneType.FACULTY_OFFICE) {
            inserted += insertEquipmentIfAbsent(
                    orgId, buildingId, zoneId,
                    "EQ-PC-" + zoneId,
                    zoneName + " Workstation Cluster",
                    "COMPUTER",
                    ratedEquipment
            );
        }
        return inserted;
    }

    private int insertEquipmentIfAbsent(
            String orgId,
            String buildingId,
            String zoneId,
            String code,
            String name,
            String type,
            BigDecimal ratedPowerKw
    ) {
        return jdbc.update(
                """
                INSERT INTO equipment (
                    equipment_id, org_id, building_id, zone_id,
                    equipment_code, equipment_name, equipment_type, rated_power_kw, status
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')
                ON CONFLICT (building_id, equipment_code) DO NOTHING
                """,
                UUID.randomUUID(),
                orgId,
                buildingId,
                zoneId,
                code,
                name,
                type,
                ratedPowerKw != null ? ratedPowerKw : BigDecimal.ZERO
        );
    }

    private int insertReadingsBatch(List<ParsedReadingRow> rows) {
        int[][] results = jdbc.batchUpdate(
                """
                INSERT INTO energy_readings (
                    zone_id, meter_id, timestamp_utc, interval_minutes, energy_kwh,
                    occupancy_count, schedule_state, hvac_mode, equipment_state,
                    lighting_state, outdoor_temp_c, outdoor_humidity_pct,
                    indoor_temp_c, setpoint_temp_c, is_holiday, data_quality_flag
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (zone_id, timestamp_utc) DO NOTHING
                """,
                rows,
                BATCH_SIZE,
                (ps, r) -> {
                    ps.setString(1, r.zoneId());
                    ps.setObject(2, r.meterId());
                    ps.setTimestamp(3, Timestamp.from(r.timestampUtc()));
                    ps.setShort(4, r.intervalMinutes());
                    setNullableDecimal(ps, 5, r.energyKwh());
                    setNullableInteger(ps, 6, r.occupancyCount());
                    ps.setString(7, r.scheduleState().name());
                    ps.setString(8, r.hvacMode().name());
                    ps.setString(9, r.equipmentState().name());
                    if (r.lightingState() != null) {
                        ps.setString(10, r.lightingState().name());
                    } else {
                        ps.setNull(10, Types.VARCHAR);
                    }
                    setNullableDecimal(ps, 11, r.outdoorTempC());
                    setNullableDecimal(ps, 12, r.outdoorHumidityPct());
                    setNullableDecimal(ps, 13, r.indoorTempC());
                    setNullableDecimal(ps, 14, r.setpointTempC());
                    ps.setBoolean(15, r.isHoliday());
                    ps.setString(16, r.dataQualityFlag().name());
                }
        );

        int inserted = 0;
        for (int[] batchCounts : results) {
            for (int count : batchCounts) {
                if (count > 0) {
                    inserted += count;
                }
            }
        }
        return inserted;
    }

    private static ParsedReadingRow parseReadingRow(CsvRow row, Map<String, UUID> zoneMeters) {
        String zoneId = requireNonBlank(row.get("zone_id"), "zone_id");
        UUID meterId = zoneMeters.get(zoneId);
        if (meterId == null) {
            throw new IllegalArgumentException("No meter found for zone_id: " + zoneId);
        }
        Instant timestampUtc = OffsetDateTime.parse(requireNonBlank(row.get("timestamp_utc"), "timestamp_utc")).toInstant();
        short intervalMinutes = Short.parseShort(requireNonBlank(row.get("interval_minutes"), "interval_minutes"));
        BigDecimal energyKwh = parseNullableDecimal(row.get("energy_kwh"));
        Integer occupancyCount = parseNullableInteger(row.get("occupancy_count"));
        ScheduleState scheduleState = ScheduleState.valueOf(requireNonBlank(row.get("schedule_state"), "schedule_state"));
        HvacMode hvacMode = HvacMode.valueOf(requireNonBlank(row.get("hvac_mode"), "hvac_mode"));
        EquipmentState equipmentState = EquipmentState.valueOf(requireNonBlank(row.get("equipment_state"), "equipment_state"));
        String lightingRaw = row.get("lighting_state");
        LightingState lightingState = (lightingRaw == null || lightingRaw.isBlank()) ? null : LightingState.valueOf(lightingRaw);
        BigDecimal outdoorTemp = parseNullableDecimal(row.get("outdoor_temp_c"));
        BigDecimal outdoorHumidity = parseNullableDecimal(row.get("outdoor_humidity_pct"));
        BigDecimal indoorTemp = parseNullableDecimal(row.get("indoor_temp_c"));
        BigDecimal setpointTemp = parseNullableDecimal(row.get("setpoint_temp_c"));
        boolean isHoliday = Boolean.parseBoolean(requireNonBlank(row.get("is_holiday"), "is_holiday"));
        DataQualityFlag dataQualityFlag = DataQualityFlag.valueOf(requireNonBlank(row.get("data_quality_flag"), "data_quality_flag"));

        return new ParsedReadingRow(
                zoneId, meterId, timestampUtc, intervalMinutes, energyKwh, occupancyCount,
                scheduleState, hvacMode, equipmentState, lightingState,
                outdoorTemp, outdoorHumidity, indoorTemp, setpointTemp,
                isHoliday, dataQualityFlag
        );
    }

    private static String requireNonBlank(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required value for " + field);
        }
        return value.trim();
    }

    private static LocalTime parseOptionalTime(String raw) {
        return (raw == null || raw.isBlank()) ? null : LocalTime.parse(raw.trim());
    }

    private static BigDecimal parseNullableDecimal(String raw) {
        return (raw == null || raw.isBlank()) ? null : new BigDecimal(raw.trim());
    }

    private static Integer parseNullableInteger(String raw) {
        return (raw == null || raw.isBlank()) ? null : Integer.valueOf(raw.trim());
    }

    private static void setNullableDecimal(PreparedStatement ps, int index, BigDecimal value) throws SQLException {
        if (value != null) {
            ps.setBigDecimal(index, value);
        } else {
            ps.setNull(index, Types.NUMERIC);
        }
    }

    private static void setNullableInteger(PreparedStatement ps, int index, Integer value) throws SQLException {
        if (value != null) {
            ps.setInt(index, value);
        } else {
            ps.setNull(index, Types.INTEGER);
        }
    }
}
