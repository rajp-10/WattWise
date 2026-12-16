package com.wattwise.savings;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.response.PageResponse;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.ml.client.MlServiceClient;
import com.wattwise.ml.client.MlServiceClient.MlCallResult;
import com.wattwise.ml.client.dto.MlSavingsRequest;
import com.wattwise.ml.client.dto.MlSavingsResponse;
import com.wattwise.ml.client.dto.MlZoneSavingsItem;
import com.wattwise.ml.client.dto.ReadingInput;
import com.wattwise.organization.OrganizationService.Role;
import com.wattwise.savings.dto.SavingsVerificationResponse;
import com.wattwise.savings.dto.SavingsVerifyRequest;
import com.wattwise.savings.dto.ZoneSavingsResponse;

@Service
public class SavingsService {

    private static final BigDecimal DEFAULT_CONFIDENCE = new BigDecimal("0.9000");
    private static final int DEFAULT_MIN_INTERVALS = 24;
    private static final BigDecimal DEFAULT_RHO = new BigDecimal("0.45");
    private static final int MAX_PAGE_SIZE = 100;

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;
    private final MlServiceClient mlClient;

    public SavingsService(
            JdbcTemplate jdbc,
            OrganizationAccessService accessService,
            MlServiceClient mlClient
    ) {
        this.jdbc = jdbc;
        this.accessService = accessService;
        this.mlClient = mlClient;
    }

    @Transactional
    public SavingsVerificationResponse verifySavings(
            String userId,
            String buildingId,
            SavingsVerifyRequest request
    ) {
        BuildingAccess access = accessService.requireBuildingRole(
                userId, buildingId, Role.ADMIN, Role.OPERATOR, Role.ANALYST
        );

        validateDates(request);

        String interventionId = trimToNull(request.interventionId());
        String targetZoneId = null;
        if (interventionId != null) {
            targetZoneId = validateInterventionInBuilding(interventionId, buildingId, access.orgId());
        }

        BigDecimal confidence = request.confidenceLevel() != null
                ? request.confidenceLevel().setScale(4, RoundingMode.HALF_UP)
                : DEFAULT_CONFIDENCE;
        int minIntervals = request.minScoreableIntervals() != null
                ? request.minScoreableIntervals()
                : DEFAULT_MIN_INTERVALS;
        BigDecimal rho = request.autocorrelationRho() != null
                ? request.autocorrelationRho().setScale(2, RoundingMode.HALF_UP)
                : DEFAULT_RHO;

        BigDecimal tariff = request.tariffPerKwh();
        String currencyCode = null;
        if (tariff != null) {
            currencyCode = request.currencyCode() != null && !request.currencyCode().isBlank()
                    ? request.currencyCode().trim()
                    : "INR";
        }

        List<ReadingInput> readings = loadReportingReadings(
                buildingId,
                targetZoneId,
                request.reportingStartUtc(),
                request.reportingEndUtc()
        );

        MlCallResult<MlSavingsResponse> call = mlClient.verifySavings(
                new MlSavingsRequest(readings, confidence, minIntervals, rho)
        );
        MlSavingsResponse mlRes = call.body();

        UUID existingId = jdbc.query(
                """
                SELECT verification_id
                FROM savings_verifications
                WHERE building_id = ?
                  AND COALESCE(intervention_id, '') = COALESCE(?, '')
                  AND reporting_start_utc = ?
                  AND reporting_end_utc = ?
                  AND confidence_level = ?
                  AND model_version = ?
                """,
                rs -> rs.next() ? rs.getObject("verification_id", UUID.class) : null,
                buildingId,
                interventionId,
                Timestamp.from(request.reportingStartUtc()),
                Timestamp.from(request.reportingEndUtc()),
                confidence,
                mlRes.modelVersion()
        );

        if (existingId != null) {
            return findByIdInternal(existingId);
        }

        Map<String, Object> portfolio = mlRes.portfolio();
        int totalZones = toInt(portfolio.get("total_zones"));
        int scoreableZones = toInt(portfolio.get("scoreable_zones"));
        int scoreableIntervals = toInt(portfolio.get("scoreable_intervals"));
        BigDecimal actualKwh = toDecimal(portfolio.get("actual_kwh"), 4);
        BigDecimal expectedKwh = toDecimal(portfolio.get("expected_kwh"), 4);
        BigDecimal savingsKwh = toDecimal(portfolio.get("savings_kwh"), 4);
        BigDecimal savingsPct = toDecimal(portfolio.get("savings_pct"), 2);
        BigDecimal uncertaintyKwh = toDecimal(portfolio.get("uncertainty_kwh"), 4);
        BigDecimal lowerBoundKwh = toDecimal(portfolio.get("lower_bound_kwh"), 4);
        BigDecimal upperBoundKwh = toDecimal(portfolio.get("upper_bound_kwh"), 4);
        BigDecimal fsuPct = toDecimal(portfolio.get("fractional_savings_uncertainty_pct"), 2);
        String status = String.valueOf(portfolio.get("status"));

        BigDecimal estimatedCostSavings = multiplyIfPresent(savingsKwh, tariff);
        BigDecimal costLower = multiplyIfPresent(lowerBoundKwh, tariff);
        BigDecimal costUpper = multiplyIfPresent(upperBoundKwh, tariff);

        UUID verificationId = UUID.randomUUID();
        UUID actorId = UUID.fromString(userId);

        jdbc.update(
                """
                INSERT INTO savings_verifications (
                    verification_id, org_id, building_id, intervention_id,
                    baseline_start_utc, baseline_end_utc, reporting_start_utc, reporting_end_utc,
                    confidence_level, min_scoreable_intervals, autocorrelation_rho,
                    tariff_per_kwh, currency_code,
                    total_zones, scoreable_zones, scoreable_intervals,
                    actual_kwh, expected_kwh, savings_kwh, savings_pct,
                    uncertainty_kwh, lower_bound_kwh, upper_bound_kwh,
                    fractional_savings_uncertainty_pct,
                    estimated_cost_savings, cost_savings_lower_bound, cost_savings_upper_bound,
                    status, model_version, data_classification, request_id, initiated_by
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                verificationId,
                access.orgId(),
                buildingId,
                interventionId,
                request.baselineStartUtc() != null ? Timestamp.from(request.baselineStartUtc()) : null,
                request.baselineEndUtc() != null ? Timestamp.from(request.baselineEndUtc()) : null,
                Timestamp.from(request.reportingStartUtc()),
                Timestamp.from(request.reportingEndUtc()),
                confidence,
                minIntervals,
                rho,
                tariff,
                currencyCode,
                totalZones,
                scoreableZones,
                scoreableIntervals,
                actualKwh,
                expectedKwh,
                savingsKwh,
                savingsPct,
                uncertaintyKwh,
                lowerBoundKwh,
                upperBoundKwh,
                fsuPct,
                estimatedCostSavings,
                costLower,
                costUpper,
                status,
                mlRes.modelVersion(),
                mlRes.dataClassification(),
                call.requestId(),
                actorId
        );

        if (mlRes.zones() != null) {
            for (MlZoneSavingsItem z : mlRes.zones()) {
                BigDecimal zoneCost = multiplyIfPresent(z.savingsKwh(), tariff);
                jdbc.update(
                        """
                        INSERT INTO savings_verification_zones (
                            zone_verification_id, verification_id, org_id, building_id, zone_id,
                            total_intervals, scoreable_intervals, excluded_intervals,
                            actual_kwh, expected_kwh, savings_kwh, savings_pct,
                            uncertainty_kwh, lower_bound_kwh, upper_bound_kwh,
                            fractional_savings_uncertainty_pct, estimated_cost_savings,
                            status, summary
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        UUID.randomUUID(),
                        verificationId,
                        access.orgId(),
                        buildingId,
                        z.zoneId(),
                        z.totalIntervals(),
                        z.scoreableIntervals(),
                        z.excludedIntervals(),
                        z.actualKwh(),
                        z.expectedKwh(),
                        z.savingsKwh(),
                        z.savingsPct(),
                        z.uncertaintyKwh(),
                        z.lowerBoundKwh(),
                        z.upperBoundKwh(),
                        z.fractionalSavingsUncertaintyPct(),
                        zoneCost,
                        z.status(),
                        z.summary()
                );
            }
        }

        return findByIdInternal(verificationId);
    }

    public PageResponse<SavingsVerificationResponse> listForBuilding(
            String userId,
            String buildingId,
            int page,
            int size
    ) {
        BuildingAccess access = accessService.requireBuildingMembership(userId, buildingId);
        if (page < 0) {
            throw new IllegalArgumentException("Page index must be >= 0");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("Page size must be between 1 and " + MAX_PAGE_SIZE);
        }

        Long totalObj = jdbc.queryForObject(
                "SELECT COUNT(*) FROM savings_verifications WHERE org_id = ? AND building_id = ?",
                Long.class,
                access.orgId(),
                buildingId
        );
        long total = totalObj != null ? totalObj : 0L;

        List<UUID> ids = jdbc.queryForList(
                """
                SELECT verification_id
                FROM savings_verifications
                WHERE org_id = ? AND building_id = ?
                ORDER BY created_at DESC
                LIMIT ? OFFSET ?
                """,
                UUID.class,
                access.orgId(),
                buildingId,
                size,
                (long) page * size
        );

        List<SavingsVerificationResponse> content = ids.stream()
                .map(this::findByIdInternal)
                .toList();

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

    public SavingsVerificationResponse getById(String userId, UUID verificationId) {
        SavingsVerificationResponse res = findByIdInternal(verificationId);
        accessService.requireMember(userId, res.orgId());
        return res;
    }

    private SavingsVerificationResponse findByIdInternal(UUID verificationId) {
        SavingsVerificationResponse parent = jdbc.query(
                """
                SELECT verification_id, org_id, building_id, intervention_id,
                       baseline_start_utc, baseline_end_utc, reporting_start_utc, reporting_end_utc,
                       confidence_level, min_scoreable_intervals, autocorrelation_rho,
                       tariff_per_kwh, currency_code,
                       total_zones, scoreable_zones, scoreable_intervals,
                       actual_kwh, expected_kwh, savings_kwh, savings_pct,
                       uncertainty_kwh, lower_bound_kwh, upper_bound_kwh,
                       fractional_savings_uncertainty_pct,
                       estimated_cost_savings, cost_savings_lower_bound, cost_savings_upper_bound,
                       status, model_version, data_classification, request_id, initiated_by, created_at
                FROM savings_verifications
                WHERE verification_id = ?
                """,
                rs -> rs.next() ? mapParent(rs) : null,
                verificationId
        );
        if (parent == null) {
            throw new ResourceNotFoundException("Savings verification not found");
        }

        List<ZoneSavingsResponse> zones = jdbc.query(
                """
                SELECT zone_verification_id, zone_id, total_intervals, scoreable_intervals,
                       excluded_intervals, actual_kwh, expected_kwh, savings_kwh, savings_pct,
                       uncertainty_kwh, lower_bound_kwh, upper_bound_kwh,
                       fractional_savings_uncertainty_pct, estimated_cost_savings, status, summary
                FROM savings_verification_zones
                WHERE verification_id = ?
                ORDER BY zone_id ASC
                """,
                (rs, rowNum) -> new ZoneSavingsResponse(
                        rs.getObject("zone_verification_id", UUID.class),
                        rs.getString("zone_id"),
                        rs.getInt("total_intervals"),
                        rs.getInt("scoreable_intervals"),
                        rs.getInt("excluded_intervals"),
                        rs.getBigDecimal("actual_kwh"),
                        rs.getBigDecimal("expected_kwh"),
                        rs.getBigDecimal("savings_kwh"),
                        rs.getBigDecimal("savings_pct"),
                        rs.getBigDecimal("uncertainty_kwh"),
                        rs.getBigDecimal("lower_bound_kwh"),
                        rs.getBigDecimal("upper_bound_kwh"),
                        rs.getBigDecimal("fractional_savings_uncertainty_pct"),
                        rs.getBigDecimal("estimated_cost_savings"),
                        rs.getString("status"),
                        rs.getString("summary")
                ),
                verificationId
        );

        return new SavingsVerificationResponse(
                parent.verificationId(),
                parent.orgId(),
                parent.buildingId(),
                parent.interventionId(),
                parent.baselineStartUtc(),
                parent.baselineEndUtc(),
                parent.reportingStartUtc(),
                parent.reportingEndUtc(),
                parent.confidenceLevel(),
                parent.minScoreableIntervals(),
                parent.autocorrelationRho(),
                parent.tariffPerKwh(),
                parent.currencyCode(),
                parent.totalZones(),
                parent.scoreableZones(),
                parent.scoreableIntervals(),
                parent.actualKwh(),
                parent.expectedKwh(),
                parent.savingsKwh(),
                parent.savingsPct(),
                parent.uncertaintyKwh(),
                parent.lowerBoundKwh(),
                parent.upperBoundKwh(),
                parent.fractionalSavingsUncertaintyPct(),
                parent.estimatedCostSavings(),
                parent.costSavingsLowerBound(),
                parent.costSavingsUpperBound(),
                parent.status(),
                parent.modelVersion(),
                parent.dataClassification(),
                parent.requestId(),
                parent.initiatedBy(),
                parent.createdAt(),
                zones
        );
    }

    private SavingsVerificationResponse mapParent(ResultSet rs) throws SQLException {
        Timestamp baseStart = rs.getTimestamp("baseline_start_utc");
        Timestamp baseEnd = rs.getTimestamp("baseline_end_utc");
        return new SavingsVerificationResponse(
                rs.getObject("verification_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("intervention_id"),
                baseStart != null ? baseStart.toInstant() : null,
                baseEnd != null ? baseEnd.toInstant() : null,
                rs.getTimestamp("reporting_start_utc").toInstant(),
                rs.getTimestamp("reporting_end_utc").toInstant(),
                rs.getBigDecimal("confidence_level"),
                rs.getInt("min_scoreable_intervals"),
                rs.getBigDecimal("autocorrelation_rho"),
                rs.getBigDecimal("tariff_per_kwh"),
                rs.getString("currency_code"),
                rs.getInt("total_zones"),
                rs.getInt("scoreable_zones"),
                rs.getInt("scoreable_intervals"),
                rs.getBigDecimal("actual_kwh"),
                rs.getBigDecimal("expected_kwh"),
                rs.getBigDecimal("savings_kwh"),
                rs.getBigDecimal("savings_pct"),
                rs.getBigDecimal("uncertainty_kwh"),
                rs.getBigDecimal("lower_bound_kwh"),
                rs.getBigDecimal("upper_bound_kwh"),
                rs.getBigDecimal("fractional_savings_uncertainty_pct"),
                rs.getBigDecimal("estimated_cost_savings"),
                rs.getBigDecimal("cost_savings_lower_bound"),
                rs.getBigDecimal("cost_savings_upper_bound"),
                rs.getString("status"),
                rs.getString("model_version"),
                rs.getString("data_classification"),
                rs.getString("request_id"),
                rs.getObject("initiated_by", UUID.class),
                rs.getTimestamp("created_at").toInstant(),
                List.of()
        );
    }

    private List<ReadingInput> loadReportingReadings(
            String buildingId,
            String zoneId,
            Instant startUtc,
            Instant endUtc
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
                  AND er.timestamp_utc >= ?
                  AND er.timestamp_utc <= ?
                """
        );
        if (zoneId != null) {
            sql.append(" AND er.zone_id = ?");
        }
        sql.append(" ORDER BY er.zone_id ASC, er.timestamp_utc ASC");

        Object[] params = zoneId != null
                ? new Object[] { buildingId, Timestamp.from(startUtc), Timestamp.from(endUtc), zoneId }
                : new Object[] { buildingId, Timestamp.from(startUtc), Timestamp.from(endUtc) };

        List<ReadingInput> readings = jdbc.query(
                sql.toString(),
                (rs, rowNum) -> {
                    int rawOcc = rs.getInt("occupancy_count");
                    Integer occ = rs.wasNull() ? null : rawOcc;
                    Instant ts = rs.getTimestamp("timestamp_utc").toInstant();
                    return new ReadingInput(
                            rs.getString("zone_id"),
                            DateTimeFormatter.ISO_INSTANT.format(ts),
                            rs.getShort("interval_minutes"),
                            rs.getBigDecimal("energy_kwh"),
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
                },
                params
        );

        if (readings.isEmpty()) {
            throw new IllegalArgumentException("No energy readings found in the reporting period");
        }
        if (readings.size() > MlServiceClient.MAX_BATCH_SIZE) {
            throw new IllegalArgumentException(
                    "Reporting period contains " + readings.size()
                            + " readings, exceeding ML batch limit of " + MlServiceClient.MAX_BATCH_SIZE
            );
        }
        return readings;
    }

    private void validateDates(SavingsVerifyRequest req) {
        if (!req.reportingEndUtc().isAfter(req.reportingStartUtc())) {
            throw new IllegalArgumentException("reportingEndUtc must be after reportingStartUtc");
        }
        if ((req.baselineStartUtc() == null) != (req.baselineEndUtc() == null)) {
            throw new IllegalArgumentException(
                    "baselineStartUtc and baselineEndUtc must both be provided or both omitted"
            );
        }
        if (req.baselineStartUtc() != null) {
            if (!req.baselineEndUtc().isAfter(req.baselineStartUtc())) {
                throw new IllegalArgumentException("baselineEndUtc must be after baselineStartUtc");
            }
            if (req.baselineEndUtc().isAfter(req.reportingStartUtc())) {
                throw new IllegalArgumentException("baselineEndUtc must not be after reportingStartUtc");
            }
        }
    }

    private String validateInterventionInBuilding(String interventionId, String buildingId, String orgId) {
        InterventionOwner owner = jdbc.query(
                """
                SELECT z.zone_id, z.building_id, z.org_id
                FROM interventions i
                JOIN zones z ON z.zone_id = i.zone_id
                WHERE i.intervention_id = ?
                """,
                rs -> rs.next()
                        ? new InterventionOwner(
                                rs.getString("zone_id"),
                                rs.getString("building_id"),
                                rs.getString("org_id")
                        )
                        : null,
                interventionId
        );
        if (owner == null) {
            throw new ResourceNotFoundException("Intervention not found");
        }
        if (!owner.orgId().equals(orgId)) {
            throw new AccessDeniedException("Intervention does not belong to this organization");
        }
        if (!owner.buildingId().equals(buildingId)) {
            throw new IllegalArgumentException("Intervention does not belong to the specified building");
        }
        return owner.zoneId();
    }

    private BigDecimal multiplyIfPresent(BigDecimal kwh, BigDecimal tariff) {
        if (kwh == null || tariff == null) {
            return null;
        }
        return kwh.multiply(tariff).setScale(2, RoundingMode.HALF_UP);
    }

    private int toInt(Object val) {
        return val instanceof Number n ? n.intValue() : 0;
    }

    private BigDecimal toDecimal(Object val, int scale) {
        if (val == null) {
            return null;
        }
        return new BigDecimal(val.toString()).setScale(scale, RoundingMode.HALF_UP);
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private record InterventionOwner(String zoneId, String buildingId, String orgId) {}
}
