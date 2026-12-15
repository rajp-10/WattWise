package com.wattwise.ingestion;

import java.io.IOException;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Time;
import java.time.DateTimeException;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.ingestion.csv.CsvReader;
import com.wattwise.ingestion.csv.CsvReader.CsvRow;
import com.wattwise.ingestion.dto.CsvImportError;
import com.wattwise.ingestion.dto.CsvImportSummary;
import com.wattwise.organization.OrganizationService.Role;
import com.wattwise.zone.dto.ZoneType;

@Service
public class MetadataImportService {

    private static final List<String> REQUIRED_HEADERS = List.of(
            "org_id",
            "building_id",
            "building_name",
            "timezone",
            "zone_id",
            "zone_name",
            "zone_type",
            "floor_number",
            "floor_area_sqm",
            "max_occupancy",
            "rated_hvac_kw",
            "rated_lighting_kw",
            "rated_equipment_kw",
            "scheduled_open_local",
            "scheduled_close_local"
    );

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public MetadataImportService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public CsvImportSummary importZonesMetadata(String userId, String orgId, MultipartFile file) {
        accessService.requireRole(userId, orgId, Role.ADMIN);
        validateFile(file);

        int totalRows = 0;
        int importedRows = 0;
        int skippedRows = 0;
        int rejectedRows = 0;
        List<CsvImportError> errors = new ArrayList<>();

        try (CsvReader reader = CsvReader.open(file.getInputStream(), REQUIRED_HEADERS)) {
            CsvRow row;
            while ((row = reader.nextRow()) != null) {
                totalRows++;
                if (row.hasParseError()) {
                    rejectedRows++;
                    addError(errors, row.rowNumber(), row.parseError());
                    continue;
                }

                try {
                    ParsedZoneRow parsed = parseRow(row, orgId);
                    RowOutcome outcome = processRow(orgId, parsed);
                    switch (outcome) {
                        case IMPORTED -> importedRows++;
                        case SKIPPED -> skippedRows++;
                    }
                } catch (IllegalArgumentException ex) {
                    rejectedRows++;
                    addError(errors, row.rowNumber(), ex.getMessage());
                }
            }
        } catch (IOException ex) {
            throw new IllegalArgumentException("Failed to read CSV file: " + ex.getMessage(), ex);
        }

        return new CsvImportSummary(totalRows, importedRows, skippedRows, rejectedRows, errors);
    }

    private RowOutcome processRow(String orgId, ParsedZoneRow row) {
        String existingBuildingOrg = jdbc.query(
                "SELECT org_id FROM buildings WHERE building_id = ?",
                rs -> rs.next() ? rs.getString("org_id") : null,
                row.buildingId()
        );

        if (existingBuildingOrg != null && !existingBuildingOrg.equals(orgId)) {
            throw new IllegalArgumentException(
                    "Building '" + row.buildingId() + "' belongs to a different organization"
            );
        }

        if (existingBuildingOrg == null) {
            jdbc.update(
                    """
                    INSERT INTO buildings (building_id, org_id, building_name, timezone)
                    VALUES (?, ?, ?, ?)
                    """,
                    row.buildingId(),
                    orgId,
                    row.buildingName(),
                    row.timezone()
            );
        }

        UUID floorId = null;
        if (row.floorNumber() != null) {
            floorId = jdbc.query(
                    """
                    SELECT floor_id
                    FROM floors
                    WHERE building_id = ? AND floor_number = ?
                    """,
                    rs -> rs.next() ? rs.getObject("floor_id", UUID.class) : null,
                    row.buildingId(),
                    row.floorNumber()
            );

            if (floorId == null) {
                floorId = UUID.randomUUID();
                jdbc.update(
                        """
                        INSERT INTO floors (floor_id, org_id, building_id, floor_number, floor_name)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        floorId,
                        orgId,
                        row.buildingId(),
                        row.floorNumber(),
                        "Floor " + row.floorNumber()
                );
            }
        }

        ExistingZone existingZone = jdbc.query(
                """
                SELECT org_id, building_id, zone_name, zone_type, floor_number,
                       floor_area_sqm, max_occupancy, rated_hvac_kw,
                       rated_lighting_kw, rated_equipment_kw,
                       scheduled_open_local, scheduled_close_local
                FROM zones
                WHERE zone_id = ?
                """,
                rs -> rs.next() ? mapExistingZone(rs) : null,
                row.zoneId()
        );

        if (existingZone != null) {
            if (!existingZone.orgId().equals(orgId)) {
                throw new IllegalArgumentException(
                        "Zone '" + row.zoneId() + "' belongs to a different organization"
                );
            }
            if (matches(existingZone, row)) {
                return RowOutcome.SKIPPED;
            }
            throw new IllegalArgumentException(
                    "Zone '" + row.zoneId() + "' already exists with different metadata"
            );
        }

        jdbc.update(
                """
                INSERT INTO zones (
                    zone_id, org_id, building_id, floor_id, zone_name, zone_type,
                    floor_number, floor_area_sqm, max_occupancy,
                    rated_hvac_kw, rated_lighting_kw, rated_equipment_kw,
                    scheduled_open_local, scheduled_close_local
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                row.zoneId(),
                orgId,
                row.buildingId(),
                floorId,
                row.zoneName(),
                row.zoneType().name(),
                row.floorNumber(),
                row.floorAreaSqm(),
                row.maxOccupancy(),
                row.ratedHvacKw(),
                row.ratedLightingKw(),
                row.ratedEquipmentKw(),
                row.scheduledOpenLocal(),
                row.scheduledCloseLocal()
        );

        return RowOutcome.IMPORTED;
    }

    private ParsedZoneRow parseRow(CsvRow row, String expectedOrgId) {
        String rowOrgId = requireNonBlank(row.get("org_id"), "org_id", 64);
        if (!rowOrgId.equals(expectedOrgId)) {
            throw new IllegalArgumentException(
                    "Row org_id '" + rowOrgId + "' does not match target organization '" + expectedOrgId + "'"
            );
        }

        String buildingId = requireNonBlank(row.get("building_id"), "building_id", 64);
        String buildingName = requireNonBlank(row.get("building_name"), "building_name", 120);
        String timezone = validateTimezone(requireNonBlank(row.get("timezone"), "timezone", 64));
        String zoneId = requireNonBlank(row.get("zone_id"), "zone_id", 64);
        String zoneName = requireNonBlank(row.get("zone_name"), "zone_name", 120);
        ZoneType zoneType = parseEnum(ZoneType.class, row.get("zone_type"), "zone_type");
        Short floorNumber = parseOptionalShort(row.get("floor_number"), "floor_number");
        BigDecimal floorAreaSqm = parsePositiveDecimal(row.get("floor_area_sqm"), "floor_area_sqm");
        int maxOccupancy = parseNonNegativeInt(row.get("max_occupancy"), "max_occupancy");
        BigDecimal ratedHvacKw = parseNonNegativeDecimal(row.get("rated_hvac_kw"), "rated_hvac_kw");
        BigDecimal ratedLightingKw = parseNonNegativeDecimal(row.get("rated_lighting_kw"), "rated_lighting_kw");
        BigDecimal ratedEquipmentKw = parseNonNegativeDecimal(row.get("rated_equipment_kw"), "rated_equipment_kw");
        LocalTime openLocal = parseOptionalTime(row.get("scheduled_open_local"), "scheduled_open_local");
        LocalTime closeLocal = parseOptionalTime(row.get("scheduled_close_local"), "scheduled_close_local");

        if ((openLocal == null) != (closeLocal == null)) {
            throw new IllegalArgumentException(
                    "scheduled_open_local and scheduled_close_local must both be provided or both empty"
            );
        }

        return new ParsedZoneRow(
                buildingId,
                buildingName,
                timezone,
                zoneId,
                zoneName,
                zoneType,
                floorNumber,
                floorAreaSqm,
                maxOccupancy,
                ratedHvacKw,
                ratedLightingKw,
                ratedEquipmentKw,
                openLocal,
                closeLocal
        );
    }

    private boolean matches(ExistingZone existing, ParsedZoneRow row) {
        return existing.buildingId().equals(row.buildingId())
                && Objects.equals(existing.zoneName(), row.zoneName())
                && existing.zoneType() == row.zoneType()
                && Objects.equals(existing.floorNumber(), row.floorNumber())
                && existing.floorAreaSqm().compareTo(row.floorAreaSqm()) == 0
                && existing.maxOccupancy() == row.maxOccupancy()
                && existing.ratedHvacKw().compareTo(row.ratedHvacKw()) == 0
                && existing.ratedLightingKw().compareTo(row.ratedLightingKw()) == 0
                && existing.ratedEquipmentKw().compareTo(row.ratedEquipmentKw()) == 0
                && Objects.equals(existing.scheduledOpenLocal(), row.scheduledOpenLocal())
                && Objects.equals(existing.scheduledCloseLocal(), row.scheduledCloseLocal());
    }

    private ExistingZone mapExistingZone(ResultSet rs) throws SQLException {
        short rawFloorNum = rs.getShort("floor_number");
        Short floorNumber = rs.wasNull() ? null : rawFloorNum;
        Time open = rs.getTime("scheduled_open_local");
        Time close = rs.getTime("scheduled_close_local");
        return new ExistingZone(
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("zone_name"),
                ZoneType.valueOf(rs.getString("zone_type")),
                floorNumber,
                rs.getBigDecimal("floor_area_sqm"),
                rs.getInt("max_occupancy"),
                rs.getBigDecimal("rated_hvac_kw"),
                rs.getBigDecimal("rated_lighting_kw"),
                rs.getBigDecimal("rated_equipment_kw"),
                open != null ? open.toLocalTime() : null,
                close != null ? close.toLocalTime() : null
        );
    }

    private void validateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("CSV file is required and cannot be empty");
        }
    }

    private void addError(List<CsvImportError> errors, long rowNumber, String message) {
        if (errors.size() < CsvImportSummary.MAX_RETURNED_ERRORS) {
            errors.add(new CsvImportError(rowNumber, message));
        }
    }

    private String requireNonBlank(String value, String field, int maxLength) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required field '" + field + "'");
        }
        String trimmed = value.trim();
        if (trimmed.length() > maxLength) {
            throw new IllegalArgumentException("Field '" + field + "' exceeds max length " + maxLength);
        }
        return trimmed;
    }

    private String validateTimezone(String timezone) {
        try {
            return ZoneId.of(timezone).getId();
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("Invalid timezone '" + timezone + "'");
        }
    }

    private <E extends Enum<E>> E parseEnum(Class<E> enumType, String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required field '" + field + "'");
        }
        try {
            return Enum.valueOf(enumType, value.trim());
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Invalid " + field + " '" + value + "'");
        }
    }

    private Short parseOptionalShort(String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Short.parseShort(value.trim());
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid integer for '" + field + "': " + value);
        }
    }

    private int parseNonNegativeInt(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required field '" + field + "'");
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

    private BigDecimal parsePositiveDecimal(String value, String field) {
        BigDecimal parsed = parseNonNegativeDecimal(value, field);
        if (parsed.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Field '" + field + "' must be greater than 0");
        }
        return parsed;
    }

    private BigDecimal parseNonNegativeDecimal(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Missing required field '" + field + "'");
        }
        try {
            BigDecimal parsed = new BigDecimal(value.trim());
            if (parsed.compareTo(BigDecimal.ZERO) < 0) {
                throw new IllegalArgumentException("Field '" + field + "' cannot be negative");
            }
            return parsed;
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid decimal for '" + field + "': " + value);
        }
    }

    private LocalTime parseOptionalTime(String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return LocalTime.parse(value.trim());
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("Invalid time for '" + field + "': " + value);
        }
    }

    private enum RowOutcome {
        IMPORTED, SKIPPED
    }

    private record ParsedZoneRow(
            String buildingId,
            String buildingName,
            String timezone,
            String zoneId,
            String zoneName,
            ZoneType zoneType,
            Short floorNumber,
            BigDecimal floorAreaSqm,
            int maxOccupancy,
            BigDecimal ratedHvacKw,
            BigDecimal ratedLightingKw,
            BigDecimal ratedEquipmentKw,
            LocalTime scheduledOpenLocal,
            LocalTime scheduledCloseLocal
    ) {}

    private record ExistingZone(
            String orgId,
            String buildingId,
            String zoneName,
            ZoneType zoneType,
            Short floorNumber,
            BigDecimal floorAreaSqm,
            int maxOccupancy,
            BigDecimal ratedHvacKw,
            BigDecimal ratedLightingKw,
            BigDecimal ratedEquipmentKw,
            LocalTime scheduledOpenLocal,
            LocalTime scheduledCloseLocal
    ) {}
}
