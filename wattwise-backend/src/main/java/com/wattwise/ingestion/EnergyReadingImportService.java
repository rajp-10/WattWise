package com.wattwise.ingestion;

import java.io.IOException;
import java.math.BigDecimal;
import java.sql.Array;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.energy.dto.DataQualityFlag;
import com.wattwise.energy.dto.EquipmentState;
import com.wattwise.energy.dto.HvacMode;
import com.wattwise.energy.dto.LightingState;
import com.wattwise.energy.dto.ScheduleState;
import com.wattwise.ingestion.csv.CsvReader;
import com.wattwise.ingestion.csv.CsvReader.CsvRow;
import com.wattwise.ingestion.dto.CsvImportError;
import com.wattwise.ingestion.dto.CsvImportSummary;
import com.wattwise.organization.OrganizationService.Role;

@Service
public class EnergyReadingImportService {

    static final int BATCH_SIZE = 1000;

    private static final List<String> REQUIRED_HEADERS = List.of(
            "zone_id",
            "timestamp_utc",
            "interval_minutes",
            "energy_kwh",
            "occupancy_count",
            "schedule_state",
            "hvac_mode",
            "equipment_state",
            "lighting_state",
            "outdoor_temp_c",
            "outdoor_humidity_pct",
            "indoor_temp_c",
            "setpoint_temp_c",
            "is_holiday",
            "data_quality_flag"
    );

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public EnergyReadingImportService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public CsvImportSummary importEnergyReadings(String userId, String orgId, MultipartFile file) {
        accessService.requireRole(userId, orgId, Role.ADMIN);
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("CSV file is required and cannot be empty");
        }

        Set<String> orgZoneIds = Set.copyOf(
                jdbc.queryForList(
                        "SELECT zone_id FROM zones WHERE org_id = ?",
                        String.class,
                        orgId
                )
        );

        ImportAccumulator acc = new ImportAccumulator();
        List<NumberedReading> batch = new ArrayList<>(BATCH_SIZE);

        try (CsvReader reader = CsvReader.open(file.getInputStream(), REQUIRED_HEADERS)) {
            CsvRow row;
            while ((row = reader.nextRow()) != null) {
                acc.totalRows++;
                if (row.hasParseError()) {
                    acc.reject(row.rowNumber(), row.parseError());
                    continue;
                }

                try {
                    ParsedReading parsed = parseRow(row, orgZoneIds);
                    batch.add(new NumberedReading(row.rowNumber(), parsed));
                    if (batch.size() >= BATCH_SIZE) {
                        flushBatch(batch, acc);
                        batch.clear();
                    }
                } catch (IllegalArgumentException ex) {
                    acc.reject(row.rowNumber(), ex.getMessage());
                }
            }

            if (!batch.isEmpty()) {
                flushBatch(batch, acc);
                batch.clear();
            }
        } catch (IOException ex) {
            throw new IllegalArgumentException("Failed to read CSV file: " + ex.getMessage(), ex);
        }

        return new CsvImportSummary(
                acc.totalRows,
                acc.importedRows,
                acc.skippedRows,
                acc.rejectedRows,
                acc.errors
        );
    }

    private void flushBatch(List<NumberedReading> batch, ImportAccumulator acc) {
        Map<ReadingKey, NumberedReading> uniqueInBatch = new LinkedHashMap<>();
        for (NumberedReading item : batch) {
            ReadingKey key = item.reading().key();
            NumberedReading existingInBatch = uniqueInBatch.get(key);
            if (existingInBatch == null) {
                uniqueInBatch.put(key, item);
            } else if (existingInBatch.reading().matches(item.reading())) {
                acc.skippedRows++;
            } else {
                acc.reject(
                        item.rowNumber(),
                        "Duplicate (zone_id, timestamp_utc) in CSV with conflicting values for "
                                + key.zoneId() + " at " + key.timestampUtc()
                );
            }
        }

        if (uniqueInBatch.isEmpty()) {
            return;
        }

        Map<ReadingKey, ParsedReading> existingInDb = loadExistingForBatch(uniqueInBatch.values());
        List<ParsedReading> toInsert = new ArrayList<>(uniqueInBatch.size());

        for (NumberedReading item : uniqueInBatch.values()) {
            ReadingKey key = item.reading().key();
            ParsedReading dbRow = existingInDb.get(key);
            if (dbRow == null) {
                toInsert.add(item.reading());
            } else if (dbRow.matches(item.reading())) {
                acc.skippedRows++;
            } else {
                acc.reject(
                        item.rowNumber(),
                        "Conflicting reading already exists for zone "
                                + key.zoneId() + " at " + key.timestampUtc()
                );
            }
        }

        if (!toInsert.isEmpty()) {
            batchInsert(toInsert);
            acc.importedRows += toInsert.size();
        }
    }

    private Map<ReadingKey, ParsedReading> loadExistingForBatch(Iterable<NumberedReading> items) {
        Instant minTs = null;
        Instant maxTs = null;
        Set<String> zoneIds = new java.util.HashSet<>();

        for (NumberedReading item : items) {
            ParsedReading r = item.reading();
            zoneIds.add(r.zoneId());
            if (minTs == null || r.timestampUtc().isBefore(minTs)) {
                minTs = r.timestampUtc();
            }
            if (maxTs == null || r.timestampUtc().isAfter(maxTs)) {
                maxTs = r.timestampUtc();
            }
        }

        String[] zoneArray = zoneIds.toArray(String[]::new);
        Timestamp minTimestamp = Timestamp.from(minTs);
        Timestamp maxTimestamp = Timestamp.from(maxTs);

        Map<ReadingKey, ParsedReading> existing = new HashMap<>();
        jdbc.query(
                con -> {
                    PreparedStatement ps = con.prepareStatement(
                            """
                            SELECT zone_id, timestamp_utc, interval_minutes, energy_kwh,
                                   occupancy_count, schedule_state, hvac_mode, equipment_state,
                                   lighting_state, outdoor_temp_c, outdoor_humidity_pct,
                                   indoor_temp_c, setpoint_temp_c, is_holiday, data_quality_flag
                            FROM energy_readings
                            WHERE zone_id = ANY(?)
                              AND timestamp_utc BETWEEN ? AND ?
                            """
                    );
                    Array sqlArray = con.createArrayOf("varchar", zoneArray);
                    ps.setArray(1, sqlArray);
                    ps.setTimestamp(2, minTimestamp);
                    ps.setTimestamp(3, maxTimestamp);
                    return ps;
                },
                rs -> {
                    ParsedReading r = mapDbRow(rs);
                    existing.put(r.key(), r);
                }
        );
        return existing;
    }

    private void batchInsert(List<ParsedReading> rows) {
        jdbc.batchUpdate(
                """
                INSERT INTO energy_readings (
                    zone_id, timestamp_utc, interval_minutes, energy_kwh,
                    occupancy_count, schedule_state, hvac_mode, equipment_state,
                    lighting_state, outdoor_temp_c, outdoor_humidity_pct,
                    indoor_temp_c, setpoint_temp_c, is_holiday, data_quality_flag
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
                BATCH_SIZE,
                (ps, r) -> {
                    ps.setString(1, r.zoneId());
                    ps.setTimestamp(2, Timestamp.from(r.timestampUtc()));
                    ps.setShort(3, r.intervalMinutes());
                    setNullableDecimal(ps, 4, r.energyKwh());
                    setNullableInteger(ps, 5, r.occupancyCount());
                    ps.setString(6, r.scheduleState().name());
                    ps.setString(7, r.hvacMode().name());
                    ps.setString(8, r.equipmentState().name());
                    if (r.lightingState() != null) {
                        ps.setString(9, r.lightingState().name());
                    } else {
                        ps.setNull(9, Types.VARCHAR);
                    }
                    setNullableDecimal(ps, 10, r.outdoorTempC());
                    setNullableDecimal(ps, 11, r.outdoorHumidityPct());
                    setNullableDecimal(ps, 12, r.indoorTempC());
                    setNullableDecimal(ps, 13, r.setpointTempC());
                    ps.setBoolean(14, r.isHoliday());
                    ps.setString(15, r.dataQualityFlag().name());
                }
        );
    }

    private ParsedReading parseRow(CsvRow row, Set<String> orgZoneIds) {
        String zoneId = requireNonBlank(row.get("zone_id"), "zone_id");
        if (!orgZoneIds.contains(zoneId)) {
            throw new IllegalArgumentException("Zone '" + zoneId + "' not found in target organization");
        }

        Instant timestampUtc = parseUtcTimestamp(row.get("timestamp_utc"), "timestamp_utc");
        short intervalMinutes = parsePositiveShort(row.get("interval_minutes"), "interval_minutes");
        BigDecimal energyKwh = parseOptionalNonNegativeDecimal(row.get("energy_kwh"), "energy_kwh");
        Integer occupancyCount = parseOptionalNonNegativeInt(row.get("occupancy_count"), "occupancy_count");
        ScheduleState scheduleState = parseEnum(ScheduleState.class, row.get("schedule_state"), "schedule_state");
        HvacMode hvacMode = parseEnum(HvacMode.class, row.get("hvac_mode"), "hvac_mode");
        EquipmentState equipmentState = parseEnum(EquipmentState.class, row.get("equipment_state"), "equipment_state");
        LightingState lightingState = parseOptionalEnum(LightingState.class, row.get("lighting_state"), "lighting_state");
        BigDecimal outdoorTempC = parseOptionalDecimal(row.get("outdoor_temp_c"), "outdoor_temp_c");
        BigDecimal outdoorHumidityPct = parseOptionalHumidity(row.get("outdoor_humidity_pct"));
        BigDecimal indoorTempC = parseOptionalDecimal(row.get("indoor_temp_c"), "indoor_temp_c");
        BigDecimal setpointTempC = parseOptionalDecimal(row.get("setpoint_temp_c"), "setpoint_temp_c");
        boolean isHoliday = parseBoolean(row.get("is_holiday"), "is_holiday");
        DataQualityFlag dataQualityFlag = parseEnum(
                DataQualityFlag.class,
                row.get("data_quality_flag"),
                "data_quality_flag"
        );

        if ((dataQualityFlag == DataQualityFlag.VALID || dataQualityFlag == DataQualityFlag.ESTIMATED)
                && (energyKwh == null || occupancyCount == null || outdoorTempC == null)) {
            throw new IllegalArgumentException(
                    "VALID and ESTIMATED readings require energy_kwh, occupancy_count, and outdoor_temp_c"
            );
        }

        return new ParsedReading(
                zoneId,
                timestampUtc,
                intervalMinutes,
                energyKwh,
                occupancyCount,
                scheduleState,
                hvacMode,
                equipmentState,
                lightingState,
                outdoorTempC,
                outdoorHumidityPct,
                indoorTempC,
                setpointTempC,
                isHoliday,
                dataQualityFlag
        );
    }

    private ParsedReading mapDbRow(ResultSet rs) throws SQLException {
        int rawOcc = rs.getInt("occupancy_count");
        Integer occupancy = rs.wasNull() ? null : rawOcc;
        String lighting = rs.getString("lighting_state");

        return new ParsedReading(
                rs.getString("zone_id"),
                rs.getTimestamp("timestamp_utc").toInstant(),
                rs.getShort("interval_minutes"),
                rs.getBigDecimal("energy_kwh"),
                occupancy,
                ScheduleState.valueOf(rs.getString("schedule_state")),
                HvacMode.valueOf(rs.getString("hvac_mode")),
                EquipmentState.valueOf(rs.getString("equipment_state")),
                lighting != null ? LightingState.valueOf(lighting) : null,
                rs.getBigDecimal("outdoor_temp_c"),
                rs.getBigDecimal("outdoor_humidity_pct"),
                rs.getBigDecimal("indoor_temp_c"),
                rs.getBigDecimal("setpoint_temp_c"),
                rs.getBoolean("is_holiday"),
                DataQualityFlag.valueOf(rs.getString("data_quality_flag"))
        );
    }

    private void setNullableDecimal(PreparedStatement ps, int index, BigDecimal value) throws SQLException {
        if (value != null) {
            ps.setBigDecimal(index, value);
        } else {
            ps.setNull(index, Types.NUMERIC);
        }
    }

    private void setNullableInteger(PreparedStatement ps, int index, Integer value) throws SQLException {
        if (value != null) {
            ps.setInt(index, value);
        } else {
            ps.setNull(index, Types.INTEGER);
        }
    }

    private String requireNonBlank(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required field '" + field + "'");
        }
        return value.trim();
    }

    private Instant parseUtcTimestamp(String value, String field) {
        String raw = requireNonBlank(value, field);
        try {
            return OffsetDateTime.parse(raw).toInstant();
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("Invalid UTC timestamp for '" + field + "': " + raw);
        }
    }

    private short parsePositiveShort(String value, String field) {
        String raw = requireNonBlank(value, field);
        try {
            short parsed = Short.parseShort(raw);
            if (parsed <= 0) {
                throw new IllegalArgumentException("Field '" + field + "' must be positive");
            }
            return parsed;
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid integer for '" + field + "': " + raw);
        }
    }

    private Integer parseOptionalNonNegativeInt(String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            int parsed = Integer.parseInt(value.trim());
            if (parsed < 0) {
                throw new IllegalArgumentException("Field '" + field + "' cannot be negative");
            }
            return parsed;
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid integer for '" + field + "': " + value);
        }
    }

    private BigDecimal parseOptionalNonNegativeDecimal(String value, String field) {
        BigDecimal parsed = parseOptionalDecimal(value, field);
        if (parsed != null && parsed.compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("Field '" + field + "' cannot be negative");
        }
        return parsed;
    }

    private BigDecimal parseOptionalHumidity(String value) {
        BigDecimal parsed = parseOptionalDecimal(value, "outdoor_humidity_pct");
        if (parsed != null && (parsed.compareTo(BigDecimal.ZERO) < 0
                || parsed.compareTo(BigDecimal.valueOf(100)) > 0)) {
            throw new IllegalArgumentException("outdoor_humidity_pct must be between 0 and 100");
        }
        return parsed;
    }

    private BigDecimal parseOptionalDecimal(String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return new BigDecimal(value.trim());
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid decimal for '" + field + "': " + value);
        }
    }

    private <E extends Enum<E>> E parseEnum(Class<E> enumType, String value, String field) {
        String raw = requireNonBlank(value, field);
        try {
            return Enum.valueOf(enumType, raw);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Invalid " + field + " '" + raw + "'");
        }
    }

    private <E extends Enum<E>> E parseOptionalEnum(Class<E> enumType, String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return parseEnum(enumType, value, field);
    }

    private boolean parseBoolean(String value, String field) {
        String raw = requireNonBlank(value, field);
        if ("true".equalsIgnoreCase(raw)) {
            return true;
        }
        if ("false".equalsIgnoreCase(raw)) {
            return false;
        }
        throw new IllegalArgumentException("Invalid boolean for '" + field + "': " + raw);
    }

    private static boolean decimalEquals(BigDecimal a, BigDecimal b) {
        if (a == null && b == null) {
            return true;
        }
        if (a == null || b == null) {
            return false;
        }
        return a.compareTo(b) == 0;
    }

    private static final class ImportAccumulator {
        int totalRows = 0;
        int importedRows = 0;
        int skippedRows = 0;
        int rejectedRows = 0;
        final List<CsvImportError> errors = new ArrayList<>();

        void reject(long rowNumber, String message) {
            rejectedRows++;
            if (errors.size() < CsvImportSummary.MAX_RETURNED_ERRORS) {
                errors.add(new CsvImportError(rowNumber, message));
            }
        }
    }

    private record ReadingKey(String zoneId, Instant timestampUtc) {}

    private record NumberedReading(long rowNumber, ParsedReading reading) {}

    private record ParsedReading(
            String zoneId,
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
    ) {
        ReadingKey key() {
            return new ReadingKey(zoneId, timestampUtc);
        }

        boolean matches(ParsedReading other) {
            return intervalMinutes == other.intervalMinutes
                    && decimalEquals(energyKwh, other.energyKwh)
                    && Objects.equals(occupancyCount, other.occupancyCount)
                    && scheduleState == other.scheduleState
                    && hvacMode == other.hvacMode
                    && equipmentState == other.equipmentState
                    && lightingState == other.lightingState
                    && decimalEquals(outdoorTempC, other.outdoorTempC)
                    && decimalEquals(outdoorHumidityPct, other.outdoorHumidityPct)
                    && decimalEquals(indoorTempC, other.indoorTempC)
                    && decimalEquals(setpointTempC, other.setpointTempC)
                    && isHoliday == other.isHoliday
                    && dataQualityFlag == other.dataQualityFlag;
        }
    }
}
