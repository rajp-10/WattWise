package com.wattwise.ingestion;

import java.io.IOException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;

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

@Service
public class InterventionImportService {

    private static final List<String> REQUIRED_HEADERS = List.of(
            "intervention_id",
            "zone_id",
            "measure_type",
            "start_timestamp_utc",
            "end_timestamp_utc",
            "is_simulated",
            "description"
    );

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public InterventionImportService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public CsvImportSummary importInterventions(String userId, String orgId, MultipartFile file) {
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
                    ParsedIntervention parsed = parseRow(row, orgZoneIds);
                    boolean imported = processRow(parsed, orgZoneIds);
                    if (imported) {
                        importedRows++;
                    } else {
                        skippedRows++;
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

    private boolean processRow(ParsedIntervention row, Set<String> orgZoneIds) {
        ParsedIntervention existing = jdbc.query(
                """
                SELECT intervention_id, zone_id, measure_type,
                       start_timestamp_utc, end_timestamp_utc,
                       is_simulated, description
                FROM interventions
                WHERE intervention_id = ?
                """,
                rs -> rs.next() ? mapRow(rs) : null,
                row.interventionId()
        );

        if (existing != null) {
            if (!orgZoneIds.contains(existing.zoneId())) {
                throw new IllegalArgumentException(
                        "Intervention '" + row.interventionId() + "' belongs to a different organization"
                );
            }
            if (existing.matches(row)) {
                return false;
            }
            throw new IllegalArgumentException(
                    "Intervention '" + row.interventionId() + "' already exists with different values"
            );
        }

        jdbc.update(
                """
                INSERT INTO interventions (
                    intervention_id, zone_id, measure_type,
                    start_timestamp_utc, end_timestamp_utc,
                    is_simulated, description
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                row.interventionId(),
                row.zoneId(),
                row.measureType(),
                Timestamp.from(row.startTimestampUtc()),
                row.endTimestampUtc() != null ? Timestamp.from(row.endTimestampUtc()) : null,
                row.isSimulated(),
                row.description()
        );
        return true;
    }

    private ParsedIntervention parseRow(CsvRow row, Set<String> orgZoneIds) {
        String interventionId = requireNonBlank(row.get("intervention_id"), "intervention_id", 64);
        String zoneId = requireNonBlank(row.get("zone_id"), "zone_id", 64);
        if (!orgZoneIds.contains(zoneId)) {
            throw new IllegalArgumentException("Zone '" + zoneId + "' not found in target organization");
        }

        String measureType = requireNonBlank(row.get("measure_type"), "measure_type", 64);
        Instant startUtc = parseTimestamp(row.get("start_timestamp_utc"), "start_timestamp_utc");
        Instant endUtc = parseOptionalTimestamp(row.get("end_timestamp_utc"), "end_timestamp_utc");
        if (endUtc != null && !endUtc.isAfter(startUtc)) {
            throw new IllegalArgumentException("end_timestamp_utc must be after start_timestamp_utc");
        }

        boolean isSimulated = parseBoolean(row.get("is_simulated"), "is_simulated");
        String description = trimToNull(row.get("description"));

        return new ParsedIntervention(
                interventionId,
                zoneId,
                measureType,
                startUtc,
                endUtc,
                isSimulated,
                description
        );
    }

    private ParsedIntervention mapRow(ResultSet rs) throws SQLException {
        Timestamp endTs = rs.getTimestamp("end_timestamp_utc");
        return new ParsedIntervention(
                rs.getString("intervention_id"),
                rs.getString("zone_id"),
                rs.getString("measure_type"),
                rs.getTimestamp("start_timestamp_utc").toInstant(),
                endTs != null ? endTs.toInstant() : null,
                rs.getBoolean("is_simulated"),
                rs.getString("description")
        );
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

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private Instant parseTimestamp(String value, String field) {
        String raw = requireNonBlank(value, field, 64);
        try {
            return OffsetDateTime.parse(raw).toInstant();
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("Invalid UTC timestamp for '" + field + "': " + raw);
        }
    }

    private Instant parseOptionalTimestamp(String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return parseTimestamp(value, field);
    }

    private boolean parseBoolean(String value, String field) {
        String raw = requireNonBlank(value, field, 10);
        if ("true".equalsIgnoreCase(raw)) {
            return true;
        }
        if ("false".equalsIgnoreCase(raw)) {
            return false;
        }
        throw new IllegalArgumentException("Invalid boolean for '" + field + "': " + raw);
    }

    private record ParsedIntervention(
            String interventionId,
            String zoneId,
            String measureType,
            Instant startTimestampUtc,
            Instant endTimestampUtc,
            boolean isSimulated,
            String description
    ) {
        boolean matches(ParsedIntervention other) {
            return zoneId.equals(other.zoneId)
                    && measureType.equals(other.measureType)
                    && startTimestampUtc.equals(other.startTimestampUtc)
                    && Objects.equals(endTimestampUtc, other.endTimestampUtc)
                    && isSimulated == other.isSimulated
                    && Objects.equals(description, other.description);
        }
    }
}
