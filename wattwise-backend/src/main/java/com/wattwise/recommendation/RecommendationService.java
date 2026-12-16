package com.wattwise.recommendation;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.response.PageResponse;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.organization.OrganizationService.Role;
import com.wattwise.recommendation.dto.RecommendationAuditResponse;
import com.wattwise.recommendation.dto.RecommendationGenerateRequest;
import com.wattwise.recommendation.dto.RecommendationGenerationResponse;
import com.wattwise.recommendation.dto.RecommendationResponse;
import com.wattwise.recommendation.dto.RecommendationStatus;

@Service
public class RecommendationService {

    public static final String POLICY_PC_STANDBY = "PC_STANDBY_POLICY";
    public static final String POLICY_HVAC_SETBACK = "HVAC_SCHEDULE_SETBACK";

    private static final int MAX_PAGE_SIZE = 100;
    private static final TypeReference<List<String>> STRING_LIST_TYPE = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public RecommendationService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public RecommendationGenerationResponse generateForBuilding(
            String userId,
            String buildingId,
            RecommendationGenerateRequest request
    ) {
        BuildingAccess access = accessService.requireBuildingRole(
                userId, buildingId, Role.ADMIN, Role.OPERATOR, Role.ANALYST
        );
        RecommendationGenerateRequest req = request != null
                ? request
                : new RecommendationGenerateRequest(null, null, null);
        validateDateRange(req.from(), req.to());
        String zoneId = validateOptionalZoneInBuilding(req.zoneId(), buildingId, access.orgId());

        StringBuilder sql = new StringBuilder(
                """
                SELECT a.anomaly_id, a.zone_id, z.zone_name, z.zone_type,
                       a.timestamp_utc, a.actual_energy_kwh, a.expected_energy_kwh,
                       a.residual_kwh, a.z_score, a.direction, a.severity,
                       a.persistence_intervals, a.evidence
                FROM ml_anomalies a
                JOIN zones z ON z.zone_id = a.zone_id AND z.org_id = a.org_id
                WHERE a.org_id = ?
                  AND a.building_id = ?
                  AND a.anomaly_status = 'ANOMALY'
                """
        );
        List<Object> params = new ArrayList<>();
        params.add(access.orgId());
        params.add(buildingId);
        if (zoneId != null) {
            sql.append(" AND a.zone_id = ?");
            params.add(zoneId);
        }
        if (req.from() != null) {
            sql.append(" AND a.timestamp_utc >= ?");
            params.add(Timestamp.from(req.from()));
        }
        if (req.to() != null) {
            sql.append(" AND a.timestamp_utc <= ?");
            params.add(Timestamp.from(req.to()));
        }
        sql.append(" ORDER BY a.timestamp_utc ASC");

        List<AnomalyCandidate> anomalies = jdbc.query(
                sql.toString(),
                (rs, rowNum) -> new AnomalyCandidate(
                        rs.getObject("anomaly_id", UUID.class),
                        rs.getString("zone_id"),
                        rs.getString("zone_name"),
                        rs.getString("zone_type"),
                        rs.getTimestamp("timestamp_utc").toInstant(),
                        rs.getBigDecimal("actual_energy_kwh"),
                        rs.getBigDecimal("expected_energy_kwh"),
                        rs.getBigDecimal("residual_kwh"),
                        rs.getBigDecimal("z_score"),
                        rs.getString("direction"),
                        rs.getString("severity"),
                        rs.getInt("persistence_intervals"),
                        fromJsonList(rs.getString("evidence"))
                ),
                params.toArray()
        );

        Map<String, List<String>> zonePolicies = loadZoneInterventionPolicies(buildingId);
        UUID actorUserId = UUID.fromString(userId);
        String correlationId = MDC.get("correlationId");

        int createdCount = 0;
        int skippedDuplicateCount = 0;
        int unmappedCount = 0;
        List<RecommendationResponse> createdList = new ArrayList<>();

        for (AnomalyCandidate anomaly : anomalies) {
            PolicyMapping mapping = resolvePolicy(anomaly, zonePolicies.getOrDefault(anomaly.zoneId(), List.of()));
            if (mapping == null) {
                unmappedCount++;
                continue;
            }

            UUID recommendationId = UUID.randomUUID();
            int inserted = jdbc.update(
                    """
                    INSERT INTO recommendations (
                        recommendation_id, org_id, building_id, zone_id, anomaly_id,
                        policy_id, title, description, reason, action_summary,
                        expected_benefit, status
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
                    ON CONFLICT (anomaly_id, policy_id) DO NOTHING
                    """,
                    recommendationId,
                    access.orgId(),
                    buildingId,
                    anomaly.zoneId(),
                    anomaly.anomalyId(),
                    mapping.policyId(),
                    mapping.title(),
                    mapping.description(),
                    mapping.reason(),
                    mapping.actionSummary(),
                    mapping.expectedBenefit()
            );

            if (inserted == 1) {
                createdCount++;
                insertAuditLog(
                        recommendationId,
                        access.orgId(),
                        actorUserId,
                        "CREATED",
                        null,
                        RecommendationStatus.PENDING,
                        null,
                        correlationId
                );
                createdList.add(findByIdInternal(recommendationId));
            } else {
                skippedDuplicateCount++;
            }
        }

        return new RecommendationGenerationResponse(
                anomalies.size(),
                createdCount,
                skippedDuplicateCount,
                unmappedCount,
                createdList
        );
    }

    public PageResponse<RecommendationResponse> listForBuilding(
            String userId,
            String buildingId,
            String zoneId,
            RecommendationStatus status,
            int page,
            int size
    ) {
        BuildingAccess access = accessService.requireBuildingMembership(userId, buildingId);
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
        if (status != null) {
            where.append(" AND status = ?");
            params.add(status.name());
        }

        Long totalObj = jdbc.queryForObject(
                "SELECT COUNT(*) FROM recommendations" + where,
                Long.class,
                params.toArray()
        );
        long total = totalObj != null ? totalObj : 0L;

        List<Object> dataParams = new ArrayList<>(params);
        dataParams.add(size);
        dataParams.add((long) page * size);

        List<RecommendationResponse> content = jdbc.query(
                """
                SELECT recommendation_id, org_id, building_id, zone_id, anomaly_id,
                       policy_id, title, description, reason, action_summary,
                       expected_benefit, status, created_at, reviewed_by, reviewed_at, rejection_reason
                FROM recommendations
                """
                        + where
                        + " ORDER BY created_at DESC LIMIT ? OFFSET ?",
                (rs, rowNum) -> mapRow(rs),
                dataParams.toArray()
        );

        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / size);
        return new PageResponse<>(
                content,
                page,
                size,
                total,
                totalPages,
                page == 0,
                totalPages == 0 || page >= totalPages - 1
        );
    }

    public RecommendationResponse getById(String userId, UUID recommendationId) {
        RecommendationResponse rec = findByIdInternal(recommendationId);
        accessService.requireMember(userId, rec.orgId());
        return rec;
    }

    @Transactional
    public RecommendationResponse approve(String userId, UUID recommendationId) {
        RecommendationResponse existing = findByIdInternal(recommendationId);
        accessService.requireRole(userId, existing.orgId(), Role.ADMIN, Role.OPERATOR);

        if (existing.status() != RecommendationStatus.PENDING) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Only PENDING recommendations can be approved; current status is " + existing.status()
            );
        }

        UUID reviewerId = UUID.fromString(userId);
        int updated = jdbc.update(
                """
                UPDATE recommendations
                SET status = 'APPROVED',
                    reviewed_by = ?,
                    reviewed_at = CURRENT_TIMESTAMP,
                    rejection_reason = NULL
                WHERE recommendation_id = ?
                  AND status = 'PENDING'
                """,
                reviewerId,
                recommendationId
        );

        if (updated != 1) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Recommendation has already been reviewed"
            );
        }

        insertAuditLog(
                recommendationId,
                existing.orgId(),
                reviewerId,
                "APPROVED",
                RecommendationStatus.PENDING,
                RecommendationStatus.APPROVED,
                null,
                MDC.get("correlationId")
        );

        return findByIdInternal(recommendationId);
    }

    @Transactional
    public RecommendationResponse reject(String userId, UUID recommendationId, String reason) {
        RecommendationResponse existing = findByIdInternal(recommendationId);
        accessService.requireRole(userId, existing.orgId(), Role.ADMIN, Role.OPERATOR);

        if (reason == null || reason.isBlank()) {
            throw new IllegalArgumentException("Rejection reason is required");
        }
        String trimmedReason = reason.trim();

        if (existing.status() != RecommendationStatus.PENDING) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Only PENDING recommendations can be rejected; current status is " + existing.status()
            );
        }

        UUID reviewerId = UUID.fromString(userId);
        int updated = jdbc.update(
                """
                UPDATE recommendations
                SET status = 'REJECTED',
                    reviewed_by = ?,
                    reviewed_at = CURRENT_TIMESTAMP,
                    rejection_reason = ?
                WHERE recommendation_id = ?
                  AND status = 'PENDING'
                """,
                reviewerId,
                trimmedReason,
                recommendationId
        );

        if (updated != 1) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Recommendation has already been reviewed"
            );
        }

        insertAuditLog(
                recommendationId,
                existing.orgId(),
                reviewerId,
                "REJECTED",
                RecommendationStatus.PENDING,
                RecommendationStatus.REJECTED,
                trimmedReason,
                MDC.get("correlationId")
        );

        return findByIdInternal(recommendationId);
    }

    public List<RecommendationAuditResponse> getAuditHistory(String userId, UUID recommendationId) {
        RecommendationResponse rec = findByIdInternal(recommendationId);
        accessService.requireMember(userId, rec.orgId());

        return jdbc.query(
                """
                SELECT audit_id, recommendation_id, org_id, actor_user_id,
                       action, previous_status, new_status, reason,
                       correlation_id, created_at
                FROM recommendation_audit_log
                WHERE recommendation_id = ?
                ORDER BY created_at ASC
                """,
                (rs, rowNum) -> {
                    String prev = rs.getString("previous_status");
                    return new RecommendationAuditResponse(
                            rs.getObject("audit_id", UUID.class),
                            rs.getObject("recommendation_id", UUID.class),
                            rs.getString("org_id"),
                            rs.getObject("actor_user_id", UUID.class),
                            rs.getString("action"),
                            prev != null ? RecommendationStatus.valueOf(prev) : null,
                            RecommendationStatus.valueOf(rs.getString("new_status")),
                            rs.getString("reason"),
                            rs.getString("correlation_id"),
                            rs.getTimestamp("created_at").toInstant()
                    );
                },
                recommendationId
        );
    }

    private PolicyMapping resolvePolicy(AnomalyCandidate anomaly, List<String> zoneMeasureTypes) {
        if ("LOW".equalsIgnoreCase(anomaly.direction())) {
            return null;
        }
        if (anomaly.residualKwh() != null && anomaly.residualKwh().compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }

        String evidenceText = String.join(" ", anomaly.evidence()).toLowerCase(Locale.ROOT);
        String selectedPolicy = null;

        boolean mentionsEquipment = containsAny(
                evidenceText,
                "equipment", "standby", "workstation", "pc", "computer", "overnight", "plug"
        );
        boolean mentionsHvac = containsAny(
                evidenceText,
                "hvac", "cooling", "heating", "setpoint", "setback", "schedule", "unoccupied"
        );

        if (mentionsEquipment && zoneMeasureTypes.contains(POLICY_PC_STANDBY)) {
            selectedPolicy = POLICY_PC_STANDBY;
        } else if (mentionsHvac && zoneMeasureTypes.contains(POLICY_HVAC_SETBACK)) {
            selectedPolicy = POLICY_HVAC_SETBACK;
        } else if (zoneMeasureTypes.contains(POLICY_PC_STANDBY)
                && "COMPUTER_LAB".equalsIgnoreCase(anomaly.zoneType())) {
            selectedPolicy = POLICY_PC_STANDBY;
        } else if (zoneMeasureTypes.contains(POLICY_HVAC_SETBACK)) {
            selectedPolicy = POLICY_HVAC_SETBACK;
        } else if (mentionsEquipment && "COMPUTER_LAB".equalsIgnoreCase(anomaly.zoneType())) {
            selectedPolicy = POLICY_PC_STANDBY;
        } else if (mentionsHvac) {
            selectedPolicy = POLICY_HVAC_SETBACK;
        }

        if (selectedPolicy == null) {
            return null;
        }

        String observedExcess = anomaly.residualKwh() != null
                ? "Observed excess of " + anomaly.residualKwh().setScale(2, RoundingMode.HALF_UP)
                        + " kWh in this interval; actual savings require post-implementation verification."
                : null;

        String reason = buildReason(anomaly);

        if (POLICY_PC_STANDBY.equals(selectedPolicy)) {
            return new PolicyMapping(
                    POLICY_PC_STANDBY,
                    "Apply PC Standby & Idle Sleep Policy in " + anomaly.zoneName(),
                    "Confirmed energy anomaly detected in " + anomaly.zoneName()
                            + ". Recommended action aligns with " + POLICY_PC_STANDBY
                            + " to curb idle workstation and standby equipment draw.",
                    reason,
                    "Enable automated workstation sleep after idle periods and verify overnight power-down schedules.",
                    observedExcess
            );
        }

        return new PolicyMapping(
                POLICY_HVAC_SETBACK,
                "Apply HVAC Schedule Setback Policy in " + anomaly.zoneName(),
                "Confirmed energy anomaly detected in " + anomaly.zoneName()
                        + ". Recommended action aligns with " + POLICY_HVAC_SETBACK
                        + " to reduce unoccupied HVAC run-time and optimize cooling setpoints.",
                reason,
                "Enforce unoccupied HVAC shutoff/setback schedule and review cooling setpoint (+1.5 degC) during low-load periods.",
                observedExcess
        );
    }

    private String buildReason(AnomalyCandidate anomaly) {
        StringBuilder sb = new StringBuilder();
        sb.append("Confirmed ").append(anomaly.severity() != null ? anomaly.severity() : "ANOMALY")
                .append(" anomaly at ").append(anomaly.timestampUtc())
                .append(" (persistence ").append(anomaly.persistenceIntervals()).append(" intervals");
        if (anomaly.residualKwh() != null) {
            sb.append(", residual ").append(anomaly.residualKwh().setScale(2, RoundingMode.HALF_UP)).append(" kWh");
        }
        if (anomaly.zScore() != null) {
            sb.append(", z-score ").append(anomaly.zScore().setScale(2, RoundingMode.HALF_UP));
        }
        sb.append(").");
        if (!anomaly.evidence().isEmpty()) {
            sb.append(" Evidence: ").append(String.join("; ", anomaly.evidence()));
        }
        return sb.toString();
    }

    private boolean containsAny(String text, String... keywords) {
        for (String kw : keywords) {
            if (text.contains(kw)) {
                return true;
            }
        }
        return false;
    }

    private Map<String, List<String>> loadZoneInterventionPolicies(String buildingId) {
        Map<String, List<String>> map = new HashMap<>();
        jdbc.query(
                """
                SELECT i.zone_id, i.measure_type
                FROM interventions i
                JOIN zones z ON z.zone_id = i.zone_id
                WHERE z.building_id = ?
                """,
                rs -> {
                    String zId = rs.getString("zone_id");
                    String policy = rs.getString("measure_type");
                    map.computeIfAbsent(zId, k -> new ArrayList<>()).add(policy);
                },
                buildingId
        );
        return map;
    }

    private void insertAuditLog(
            UUID recommendationId,
            String orgId,
            UUID actorUserId,
            String action,
            RecommendationStatus previousStatus,
            RecommendationStatus newStatus,
            String reason,
            String correlationId
    ) {
        jdbc.update(
                """
                INSERT INTO recommendation_audit_log (
                    audit_id, recommendation_id, org_id, actor_user_id,
                    action, previous_status, new_status, reason, correlation_id
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                UUID.randomUUID(),
                recommendationId,
                orgId,
                actorUserId,
                action,
                previousStatus != null ? previousStatus.name() : null,
                newStatus.name(),
                reason,
                correlationId
        );
    }

    private RecommendationResponse findByIdInternal(UUID recommendationId) {
        RecommendationResponse rec = jdbc.query(
                """
                SELECT recommendation_id, org_id, building_id, zone_id, anomaly_id,
                       policy_id, title, description, reason, action_summary,
                       expected_benefit, status, created_at, reviewed_by, reviewed_at, rejection_reason
                FROM recommendations
                WHERE recommendation_id = ?
                """,
                rs -> rs.next() ? mapRow(rs) : null,
                recommendationId
        );
        if (rec == null) {
            throw new ResourceNotFoundException("Recommendation not found");
        }
        return rec;
    }

    private RecommendationResponse mapRow(ResultSet rs) throws SQLException {
        Timestamp reviewedAt = rs.getTimestamp("reviewed_at");
        return new RecommendationResponse(
                rs.getObject("recommendation_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("zone_id"),
                rs.getObject("anomaly_id", UUID.class),
                rs.getString("policy_id"),
                rs.getString("title"),
                rs.getString("description"),
                rs.getString("reason"),
                rs.getString("action_summary"),
                rs.getString("expected_benefit"),
                RecommendationStatus.valueOf(rs.getString("status")),
                rs.getTimestamp("created_at").toInstant(),
                rs.getObject("reviewed_by", UUID.class),
                reviewedAt != null ? reviewedAt.toInstant() : null,
                rs.getString("rejection_reason")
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

    private record AnomalyCandidate(
            UUID anomalyId,
            String zoneId,
            String zoneName,
            String zoneType,
            Instant timestampUtc,
            BigDecimal actualEnergyKwh,
            BigDecimal expectedEnergyKwh,
            BigDecimal residualKwh,
            BigDecimal zScore,
            String direction,
            String severity,
            int persistenceIntervals,
            List<String> evidence
    ) {}

    private record PolicyMapping(
            String policyId,
            String title,
            String description,
            String reason,
            String actionSummary,
            String expectedBenefit
    ) {}

    private record ZoneOwner(String buildingId, String orgId) {}
}
