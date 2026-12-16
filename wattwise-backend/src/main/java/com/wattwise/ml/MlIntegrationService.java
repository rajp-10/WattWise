package com.wattwise.ml;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.response.PageResponse;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.ml.client.MlServiceClient;
import com.wattwise.ml.client.MlServiceClient.MlCallResult;
import com.wattwise.ml.client.dto.MlAnomalyItem;
import com.wattwise.ml.client.dto.MlAnomalyResponse;
import com.wattwise.ml.client.dto.MlHealthResponse;
import com.wattwise.ml.client.dto.MlPredictResponse;
import com.wattwise.ml.client.dto.MlPredictionItem;
import com.wattwise.ml.client.dto.MlValidateResponse;
import com.wattwise.ml.client.dto.ReadingInput;
import com.wattwise.ml.dto.MlAnomalyRunRequest;
import com.wattwise.ml.dto.MlAnomalyRunResponse;
import com.wattwise.ml.dto.MlPredictRunResponse;
import com.wattwise.ml.dto.MlRunRequest;
import com.wattwise.ml.dto.PersistedAnomalyResponse;
import com.wattwise.ml.dto.PersistedPredictionResponse;
import com.wattwise.organization.OrganizationService.Role;

@Service
public class MlIntegrationService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final TypeReference<List<String>> STRING_LIST_TYPE = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;
    private final MlServiceClient mlClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public MlIntegrationService(
            JdbcTemplate jdbc,
            OrganizationAccessService accessService,
            MlServiceClient mlClient
    ) {
        this.jdbc = jdbc;
        this.accessService = accessService;
        this.mlClient = mlClient;
    }

    public MlHealthResponse getHealth() {
        return mlClient.getHealth().body();
    }

    public Map<String, Object> getModelInfo() {
        return mlClient.getModelInfo().body();
    }

    public MlValidateResponse validateBuildingReadings(
            String userId,
            String buildingId,
            MlRunRequest request
    ) {
        BuildingAccess access = accessService.requireBuildingRole(
                userId, buildingId, Role.ADMIN, Role.OPERATOR, Role.ANALYST
        );
        MlRunRequest req = request != null ? request : new MlRunRequest(null, null, null);
        validateDateRange(req.from(), req.to());
        String zoneId = validateOptionalZoneInBuilding(req.zoneId(), buildingId, access.orgId());

        List<ReadingWithActual> readings = loadReadings(buildingId, zoneId, req.from(), req.to());
        List<ReadingInput> batch = readings.stream()
                .limit(MlServiceClient.MAX_BATCH_SIZE)
                .map(ReadingWithActual::input)
                .toList();

        return mlClient.validate(batch).body();
    }

    @Transactional
    public MlPredictRunResponse runPredictions(
            String userId,
            String buildingId,
            MlRunRequest request
    ) {
        BuildingAccess access = accessService.requireBuildingRole(
                userId, buildingId, Role.ADMIN, Role.OPERATOR, Role.ANALYST
        );
        MlRunRequest req = request != null ? request : new MlRunRequest(null, null, null);
        validateDateRange(req.from(), req.to());
        String zoneId = validateOptionalZoneInBuilding(req.zoneId(), buildingId, access.orgId());

        List<ReadingWithActual> rows = loadReadings(buildingId, zoneId, req.from(), req.to());
        Map<ReadingKey, BigDecimal> actualByKey = new HashMap<>(rows.size());
        for (ReadingWithActual r : rows) {
            actualByKey.put(new ReadingKey(r.input().zoneId(), Instant.parse(r.input().timestampUtc())), r.actualKwh());
        }

        String lastRequestId = null;
        String modelVersion = null;
        String dataClassification = null;
        int persistedCount = 0;
        int skippedDuplicates = 0;
        int failedOrNullCount = 0;
        List<PersistedPredictionResponse> persistedList = new ArrayList<>();

        for (List<ReadingInput> chunk : chunkReadings(rows)) {
            MlCallResult<MlPredictResponse> call = mlClient.predict(chunk);
            MlPredictResponse res = call.body();
            lastRequestId = call.requestId();
            modelVersion = res.modelVersion();
            dataClassification = res.dataClassification();

            for (MlPredictionItem item : res.predictions()) {
                if (!isValidPrediction(item)) {
                    failedOrNullCount++;
                    continue;
                }

                Instant ts = parseInstant(item.timestampUtc());
                BigDecimal actualKwh = actualByKey.get(new ReadingKey(item.zoneId(), ts));
                UUID predictionId = UUID.randomUUID();
                String reasonsJson = toJson(item.dataQualityReasons());

                int inserted = jdbc.update(
                        """
                        INSERT INTO ml_predictions (
                            prediction_id, org_id, building_id, zone_id, timestamp_utc,
                            actual_energy_kwh, expected_kwh, residual_scale_kwh,
                            model_used, model_version, prediction_status,
                            data_quality, data_quality_reasons, request_id
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT (zone_id, timestamp_utc, model_version) DO NOTHING
                        """,
                        predictionId,
                        access.orgId(),
                        buildingId,
                        item.zoneId(),
                        Timestamp.from(ts),
                        actualKwh,
                        item.expectedKwh(),
                        item.residualScaleKwh(),
                        item.modelUsed(),
                        res.modelVersion(),
                        item.predictionStatus(),
                        item.dataQuality(),
                        reasonsJson,
                        lastRequestId
                );

                if (inserted == 1) {
                    persistedCount++;
                    persistedList.add(findPredictionById(predictionId));
                } else {
                    skippedDuplicates++;
                }
            }
        }

        return new MlPredictRunResponse(
                lastRequestId,
                modelVersion,
                dataClassification,
                rows.size(),
                persistedCount,
                skippedDuplicates,
                failedOrNullCount,
                persistedList
        );
    }

    @Transactional
    public MlAnomalyRunResponse runAnomalyDetection(
            String userId,
            String buildingId,
            MlAnomalyRunRequest request
    ) {
        BuildingAccess access = accessService.requireBuildingRole(
                userId, buildingId, Role.ADMIN, Role.OPERATOR, Role.ANALYST
        );
        MlAnomalyRunRequest req = request != null
                ? request
                : new MlAnomalyRunRequest(null, null, null, null, true);
        validateDateRange(req.from(), req.to());
        String zoneId = validateOptionalZoneInBuilding(req.zoneId(), buildingId, access.orgId());
        boolean withEvidence = req.withEvidence() == null || req.withEvidence();

        List<ReadingWithActual> rows = loadReadings(buildingId, zoneId, req.from(), req.to());

        String lastRequestId = null;
        String modelVersion = null;
        String dataClassification = null;
        Map<String, Object> lastSummary = Map.of();
        int persistedCount = 0;
        int skippedDuplicates = 0;
        int skippedInvalidCount = 0;
        int confirmedCount = 0;
        int candidateCount = 0;
        List<PersistedAnomalyResponse> persistedList = new ArrayList<>();

        for (List<ReadingInput> chunk : chunkReadings(rows)) {
            MlCallResult<MlAnomalyResponse> call = mlClient.detectAnomalies(chunk, req.config(), withEvidence);
            MlAnomalyResponse res = call.body();
            lastRequestId = call.requestId();
            modelVersion = res.modelVersion();
            dataClassification = res.dataClassification();
            lastSummary = res.summary() != null ? res.summary() : Map.of();

            for (MlAnomalyItem item : res.results()) {
                if (!isValidAnomalyResult(item)) {
                    skippedInvalidCount++;
                    continue;
                }

                if ("ANOMALY".equalsIgnoreCase(item.anomalyStatus())) {
                    confirmedCount++;
                } else if ("CANDIDATE".equalsIgnoreCase(item.anomalyStatus())) {
                    candidateCount++;
                }

                Instant ts = parseInstant(item.timestampUtc());
                UUID anomalyId = UUID.randomUUID();
                String reasonsJson = toJson(item.dataQualityReasons());
                String evidenceJson = toJson(item.evidence());

                int inserted = jdbc.update(
                        """
                        INSERT INTO ml_anomalies (
                            anomaly_id, org_id, building_id, zone_id, timestamp_utc,
                            actual_energy_kwh, expected_energy_kwh, residual_kwh,
                            threshold_kwh, z_score, direction,
                            anomaly_status, anomaly_detected, severity, persistence_intervals,
                            data_quality, data_quality_reasons, model_used, model_version,
                            prediction_status, evidence, request_id
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT (zone_id, timestamp_utc) DO NOTHING
                        """,
                        anomalyId,
                        access.orgId(),
                        buildingId,
                        item.zoneId(),
                        Timestamp.from(ts),
                        item.actualEnergyKwh(),
                        item.expectedEnergyKwh(),
                        item.residualKwh(),
                        item.thresholdKwh(),
                        item.zScore(),
                        item.direction(),
                        item.anomalyStatus(),
                        item.anomalyDetected(),
                        item.severity(),
                        item.persistenceIntervals(),
                        item.dataQuality(),
                        reasonsJson,
                        item.modelUsed(),
                        res.modelVersion(),
                        item.predictionStatus(),
                        evidenceJson,
                        lastRequestId
                );

                if (inserted == 1) {
                    persistedCount++;
                    persistedList.add(findAnomalyById(anomalyId));
                } else {
                    skippedDuplicates++;
                }
            }
        }

        return new MlAnomalyRunResponse(
                lastRequestId,
                modelVersion,
                dataClassification,
                rows.size(),
                persistedCount,
                skippedDuplicates,
                skippedInvalidCount,
                confirmedCount,
                candidateCount,
                lastSummary,
                persistedList
        );
    }

    public PageResponse<PersistedPredictionResponse> listPredictions(
            String userId,
            String buildingId,
            String zoneId,
            Instant from,
            Instant to,
            int page,
            int size
    ) {
        BuildingAccess access = accessService.requireBuildingMembership(userId, buildingId);
        validateDateRange(from, to);
        validatePagination(page, size);
        String normalizedZoneId = validateOptionalZoneInBuilding(zoneId, buildingId, access.orgId());

        StringBuilder where = new StringBuilder(" WHERE org_id = ? AND building_id = ?");
        List<Object> params = new ArrayList<>();
        params.add(access.orgId());
        params.add(buildingId);
        if (normalizedZoneId != null) {
            where.append(" AND zone_id = ?");
            params.add(normalizedZoneId);
        }
        appendTimestampFilter(where, params, "timestamp_utc", from, to);

        Long totalObj = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ml_predictions" + where,
                Long.class,
                params.toArray()
        );
        long total = totalObj != null ? totalObj : 0L;

        List<Object> dataParams = new ArrayList<>(params);
        dataParams.add(size);
        dataParams.add((long) page * size);

        List<PersistedPredictionResponse> content = jdbc.query(
                """
                SELECT prediction_id, org_id, building_id, zone_id, timestamp_utc,
                       actual_energy_kwh, expected_kwh, residual_scale_kwh,
                       model_used, model_version, prediction_status,
                       data_quality, data_quality_reasons, request_id, processed_at
                FROM ml_predictions
                """
                        + where
                        + " ORDER BY timestamp_utc DESC, zone_id ASC LIMIT ? OFFSET ?",
                (rs, rowNum) -> mapPrediction(rs),
                dataParams.toArray()
        );

        return buildPage(content, page, size, total);
    }

    public PageResponse<PersistedAnomalyResponse> listAnomalies(
            String userId,
            String buildingId,
            String zoneId,
            String status,
            Instant from,
            Instant to,
            int page,
            int size
    ) {
        BuildingAccess access = accessService.requireBuildingMembership(userId, buildingId);
        validateDateRange(from, to);
        validatePagination(page, size);
        String normalizedZoneId = validateOptionalZoneInBuilding(zoneId, buildingId, access.orgId());

        StringBuilder where = new StringBuilder(" WHERE org_id = ? AND building_id = ?");
        List<Object> params = new ArrayList<>();
        params.add(access.orgId());
        params.add(buildingId);
        if (normalizedZoneId != null) {
            where.append(" AND zone_id = ?");
            params.add(normalizedZoneId);
        }
        if (status != null && !status.isBlank()) {
            where.append(" AND anomaly_status = ?");
            params.add(status.trim().toUpperCase());
        }
        appendTimestampFilter(where, params, "timestamp_utc", from, to);

        Long totalObj = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ml_anomalies" + where,
                Long.class,
                params.toArray()
        );
        long total = totalObj != null ? totalObj : 0L;

        List<Object> dataParams = new ArrayList<>(params);
        dataParams.add(size);
        dataParams.add((long) page * size);

        List<PersistedAnomalyResponse> content = jdbc.query(
                """
                SELECT anomaly_id, org_id, building_id, zone_id, timestamp_utc,
                       actual_energy_kwh, expected_energy_kwh, residual_kwh,
                       threshold_kwh, z_score, direction, anomaly_status,
                       anomaly_detected, severity, persistence_intervals,
                       data_quality, data_quality_reasons, model_used, model_version,
                       prediction_status, evidence, request_id, processed_at
                FROM ml_anomalies
                """
                        + where
                        + " ORDER BY timestamp_utc DESC, zone_id ASC LIMIT ? OFFSET ?",
                (rs, rowNum) -> mapAnomaly(rs),
                dataParams.toArray()
        );

        return buildPage(content, page, size, total);
    }

    private List<ReadingWithActual> loadReadings(
            String buildingId,
            String zoneId,
            Instant from,
            Instant to
    ) {
        StringBuilder sql = new StringBuilder(
                """
                SELECT er.zone_id, er.timestamp_utc, er.interval_minutes, er.energy_kwh,
                       er.occupancy_count, er.outdoor_temp_c, er.outdoor_humidity_pct,
                       er.is_holiday, er.schedule_state, er.hvac_mode, er.equipment_state,
                       er.lighting_state, er.indoor_temp_c, er.setpoint_temp_c, er.data_quality_flag
                FROM energy_readings er
                JOIN zones z ON z.zone_id = er.zone_id
                WHERE z.building_id = ?
                """
        );
        List<Object> params = new ArrayList<>();
        params.add(buildingId);
        if (zoneId != null) {
            sql.append(" AND er.zone_id = ?");
            params.add(zoneId);
        }
        appendTimestampFilter(sql, params, "er.timestamp_utc", from, to);
        sql.append(" ORDER BY er.zone_id ASC, er.timestamp_utc ASC");

        List<ReadingWithActual> rows = jdbc.query(
                sql.toString(),
                (rs, rowNum) -> {
                    int rawOcc = rs.getInt("occupancy_count");
                    Integer occ = rs.wasNull() ? null : rawOcc;
                    Instant ts = rs.getTimestamp("timestamp_utc").toInstant();
                    BigDecimal energyKwh = rs.getBigDecimal("energy_kwh");

                    ReadingInput input = new ReadingInput(
                            rs.getString("zone_id"),
                            DateTimeFormatter.ISO_INSTANT.format(ts),
                            rs.getShort("interval_minutes"),
                            energyKwh,
                            occ,
                            rs.getBigDecimal("outdoor_temp_c"),
                            rs.getBigDecimal("outdoor_humidity_pct"),
                            rs.getBoolean("is_holiday"),
                            rs.getString("schedule_state"),
                            rs.getString("hvac_mode"),
                            rs.getString("equipment_state"),
                            rs.getString("lighting_state"),
                            rs.getBigDecimal("indoor_temp_c"),
                            rs.getBigDecimal("setpoint_temp_c"),
                            rs.getString("data_quality_flag")
                    );
                    return new ReadingWithActual(input, energyKwh);
                },
                params.toArray()
        );

        if (rows.isEmpty()) {
            throw new IllegalArgumentException("No energy readings found for the specified criteria");
        }
        return rows;
    }

    private List<List<ReadingInput>> chunkReadings(List<ReadingWithActual> rows) {
        List<List<ReadingInput>> chunks = new ArrayList<>();
        for (int i = 0; i < rows.size(); i += MlServiceClient.MAX_BATCH_SIZE) {
            int end = Math.min(i + MlServiceClient.MAX_BATCH_SIZE, rows.size());
            List<ReadingInput> slice = new ArrayList<>(end - i);
            for (int j = i; j < end; j++) {
                slice.add(rows.get(j).input());
            }
            chunks.add(slice);
        }
        return chunks;
    }

    private boolean isValidPrediction(MlPredictionItem item) {
        return item.expectedKwh() != null
                && "OK".equalsIgnoreCase(item.predictionStatus())
                && !"INVALID".equalsIgnoreCase(item.dataQuality())
                && !"MISSING".equalsIgnoreCase(item.dataQuality());
    }

    private boolean isValidAnomalyResult(MlAnomalyItem item) {
        return "OK".equalsIgnoreCase(item.predictionStatus())
                && !"INVALID".equalsIgnoreCase(item.dataQuality())
                && !"MISSING".equalsIgnoreCase(item.dataQuality());
    }

    private PersistedPredictionResponse findPredictionById(UUID predictionId) {
        return jdbc.queryForObject(
                """
                SELECT prediction_id, org_id, building_id, zone_id, timestamp_utc,
                       actual_energy_kwh, expected_kwh, residual_scale_kwh,
                       model_used, model_version, prediction_status,
                       data_quality, data_quality_reasons, request_id, processed_at
                FROM ml_predictions
                WHERE prediction_id = ?
                """,
                (rs, rowNum) -> mapPrediction(rs),
                predictionId
        );
    }

    private PersistedAnomalyResponse findAnomalyById(UUID anomalyId) {
        return jdbc.queryForObject(
                """
                SELECT anomaly_id, org_id, building_id, zone_id, timestamp_utc,
                       actual_energy_kwh, expected_energy_kwh, residual_kwh,
                       threshold_kwh, z_score, direction, anomaly_status,
                       anomaly_detected, severity, persistence_intervals,
                       data_quality, data_quality_reasons, model_used, model_version,
                       prediction_status, evidence, request_id, processed_at
                FROM ml_anomalies
                WHERE anomaly_id = ?
                """,
                (rs, rowNum) -> mapAnomaly(rs),
                anomalyId
        );
    }

    private PersistedPredictionResponse mapPrediction(ResultSet rs) throws SQLException {
        return new PersistedPredictionResponse(
                rs.getObject("prediction_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("zone_id"),
                rs.getTimestamp("timestamp_utc").toInstant(),
                rs.getBigDecimal("actual_energy_kwh"),
                rs.getBigDecimal("expected_kwh"),
                rs.getBigDecimal("residual_scale_kwh"),
                rs.getString("model_used"),
                rs.getString("model_version"),
                rs.getString("prediction_status"),
                rs.getString("data_quality"),
                fromJsonList(rs.getString("data_quality_reasons")),
                rs.getString("request_id"),
                rs.getTimestamp("processed_at").toInstant()
        );
    }

    private PersistedAnomalyResponse mapAnomaly(ResultSet rs) throws SQLException {
        return new PersistedAnomalyResponse(
                rs.getObject("anomaly_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("zone_id"),
                rs.getTimestamp("timestamp_utc").toInstant(),
                rs.getBigDecimal("actual_energy_kwh"),
                rs.getBigDecimal("expected_energy_kwh"),
                rs.getBigDecimal("residual_kwh"),
                rs.getBigDecimal("threshold_kwh"),
                rs.getBigDecimal("z_score"),
                rs.getString("direction"),
                rs.getString("anomaly_status"),
                rs.getBoolean("anomaly_detected"),
                rs.getString("severity"),
                rs.getInt("persistence_intervals"),
                rs.getString("data_quality"),
                fromJsonList(rs.getString("data_quality_reasons")),
                rs.getString("model_used"),
                rs.getString("model_version"),
                rs.getString("prediction_status"),
                fromJsonList(rs.getString("evidence")),
                rs.getString("request_id"),
                rs.getTimestamp("processed_at").toInstant()
        );
    }

    private String validateOptionalZoneInBuilding(String zoneId, String buildingId, String orgId) {
        if (zoneId == null || zoneId.isBlank()) {
            return null;
        }
        String trimmed = zoneId.trim();
        ZoneOwner owner = jdbc.query(
                "SELECT building_id, org_id FROM zones WHERE zone_id = ?",
                rs -> rs.next()
                        ? new ZoneOwner(rs.getString("building_id"), rs.getString("org_id"))
                        : null,
                trimmed
        );
        if (owner == null) {
            throw new ResourceNotFoundException("Zone not found");
        }
        if (!owner.orgId().equals(orgId)) {
            throw new AccessDeniedException("Zone does not belong to this organization");
        }
        if (!owner.buildingId().equals(buildingId)) {
            throw new IllegalArgumentException("Zone does not belong to the specified building");
        }
        return trimmed;
    }

    private void validateDateRange(Instant from, Instant to) {
        if (from != null && to != null && from.isAfter(to)) {
            throw new IllegalArgumentException("'from' timestamp must not be after 'to' timestamp");
        }
    }

    private void validatePagination(int page, int size) {
        if (page < 0) {
            throw new IllegalArgumentException("Page index must be >= 0");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("Page size must be between 1 and " + MAX_PAGE_SIZE);
        }
    }

    private void appendTimestampFilter(
            StringBuilder sql,
            List<Object> params,
            String column,
            Instant from,
            Instant to
    ) {
        if (from != null) {
            sql.append(" AND ").append(column).append(" >= ?");
            params.add(Timestamp.from(from));
        }
        if (to != null) {
            sql.append(" AND ").append(column).append(" <= ?");
            params.add(Timestamp.from(to));
        }
    }

    private <T> PageResponse<T> buildPage(List<T> content, int page, int size, long total) {
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / size);
        boolean first = page == 0;
        boolean last = totalPages == 0 || page >= totalPages - 1;
        return new PageResponse<>(content, page, size, total, totalPages, first, last);
    }

    private Instant parseInstant(String raw) {
        return OffsetDateTime.parse(raw).toInstant();
    }

    private String toJson(List<String> items) {
        try {
            return objectMapper.writeValueAsString(items == null ? List.of() : items);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize ML list", ex);
        }
    }

    private List<String> fromJsonList(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, STRING_LIST_TYPE);
        } catch (JsonProcessingException ex) {
            return List.of();
        }
    }

    private record ReadingWithActual(ReadingInput input, BigDecimal actualKwh) {}

    private record ReadingKey(String zoneId, Instant timestampUtc) {}

    private record ZoneOwner(String buildingId, String orgId) {}
}
