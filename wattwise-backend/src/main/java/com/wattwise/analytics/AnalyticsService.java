package com.wattwise.analytics;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import com.wattwise.analytics.dto.BuildingEnergySummary;
import com.wattwise.analytics.dto.DailyEnergyPoint;
import com.wattwise.analytics.dto.EnergyReadingResponse;
import com.wattwise.analytics.dto.HourlyEnergyPoint;
import com.wattwise.analytics.dto.ZoneComparisonItem;
import com.wattwise.analytics.dto.ZoneEnergySummary;
import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.response.PageResponse;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.energy.dto.DataQualityFlag;
import com.wattwise.energy.dto.EquipmentState;
import com.wattwise.energy.dto.HvacMode;
import com.wattwise.energy.dto.LightingState;
import com.wattwise.energy.dto.ScheduleState;
import com.wattwise.zone.dto.ZoneType;

@Service
public class AnalyticsService {

    private static final int MAX_PAGE_SIZE = 100;

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public AnalyticsService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    public BuildingEnergySummary getBuildingSummary(
            String userId,
            String buildingId,
            Instant from,
            Instant to
    ) {
        accessService.requireBuildingMembership(userId, buildingId);
        validateDateRange(from, to);

        StringBuilder sql = new StringBuilder(
                """
                SELECT b.building_id,
                       b.building_name,
                       b.timezone,
                       COUNT(er.reading_id) AS reading_count,
                       COUNT(er.energy_kwh) AS valid_energy_readings,
                       COALESCE(SUM(er.energy_kwh), 0) AS total_energy_kwh,
                       AVG(er.energy_kwh) AS avg_energy_kwh,
                       MAX(er.energy_kwh) AS peak_energy_kwh,
                       AVG(er.occupancy_count) AS avg_occupancy,
                       MIN(er.timestamp_utc) AS first_reading_utc,
                       MAX(er.timestamp_utc) AS last_reading_utc
                FROM buildings b
                LEFT JOIN zones z ON z.building_id = b.building_id AND z.org_id = b.org_id
                LEFT JOIN energy_readings er ON er.zone_id = z.zone_id
                """
        );

        List<Object> params = new ArrayList<>();
        appendTimestampFilter(sql, params, "AND", "er.timestamp_utc", from, to);
        sql.append(" WHERE b.building_id = ? GROUP BY b.building_id, b.building_name, b.timezone");
        params.add(buildingId);

        return jdbc.queryForObject(
                sql.toString(),
                (rs, rowNum) -> new BuildingEnergySummary(
                        rs.getString("building_id"),
                        rs.getString("building_name"),
                        rs.getString("timezone"),
                        rs.getLong("reading_count"),
                        rs.getLong("valid_energy_readings"),
                        scale(rs.getBigDecimal("total_energy_kwh"), 4),
                        scale(rs.getBigDecimal("avg_energy_kwh"), 4),
                        scale(rs.getBigDecimal("peak_energy_kwh"), 4),
                        scale(rs.getBigDecimal("avg_occupancy"), 2),
                        toInstant(rs.getTimestamp("first_reading_utc")),
                        toInstant(rs.getTimestamp("last_reading_utc"))
                ),
                params.toArray()
        );
    }

    public ZoneEnergySummary getZoneSummary(
            String userId,
            String zoneId,
            Instant from,
            Instant to
    ) {
        accessService.requireZoneMembership(userId, zoneId);
        validateDateRange(from, to);

        StringBuilder sql = new StringBuilder(
                """
                SELECT z.zone_id,
                       z.zone_name,
                       z.zone_type,
                       z.building_id,
                       COUNT(er.reading_id) AS reading_count,
                       COUNT(er.energy_kwh) AS valid_energy_readings,
                       COALESCE(SUM(er.energy_kwh), 0) AS total_energy_kwh,
                       AVG(er.energy_kwh) AS avg_energy_kwh,
                       MAX(er.energy_kwh) AS peak_energy_kwh,
                       AVG(er.occupancy_count) AS avg_occupancy,
                       MIN(er.timestamp_utc) AS first_reading_utc,
                       MAX(er.timestamp_utc) AS last_reading_utc
                FROM zones z
                LEFT JOIN energy_readings er ON er.zone_id = z.zone_id
                """
        );

        List<Object> params = new ArrayList<>();
        appendTimestampFilter(sql, params, "AND", "er.timestamp_utc", from, to);
        sql.append(" WHERE z.zone_id = ? GROUP BY z.zone_id, z.zone_name, z.zone_type, z.building_id");
        params.add(zoneId);

        return jdbc.queryForObject(
                sql.toString(),
                (rs, rowNum) -> new ZoneEnergySummary(
                        rs.getString("zone_id"),
                        rs.getString("zone_name"),
                        ZoneType.valueOf(rs.getString("zone_type")),
                        rs.getString("building_id"),
                        rs.getLong("reading_count"),
                        rs.getLong("valid_energy_readings"),
                        scale(rs.getBigDecimal("total_energy_kwh"), 4),
                        scale(rs.getBigDecimal("avg_energy_kwh"), 4),
                        scale(rs.getBigDecimal("peak_energy_kwh"), 4),
                        scale(rs.getBigDecimal("avg_occupancy"), 2),
                        toInstant(rs.getTimestamp("first_reading_utc")),
                        toInstant(rs.getTimestamp("last_reading_utc"))
                ),
                params.toArray()
        );
    }

    public List<DailyEnergyPoint> getDailyConsumption(
            String userId,
            String buildingId,
            String zoneId,
            Instant from,
            Instant to
    ) {
        BuildingAccess access = accessService.requireBuildingMembership(userId, buildingId);
        validateDateRange(from, to);
        String normalizedZoneId = validateOptionalZoneInBuilding(zoneId, buildingId, access.orgId());

        StringBuilder sql = new StringBuilder(
                """
                SELECT (er.timestamp_utc AT TIME ZONE b.timezone)::date AS local_date,
                       COALESCE(SUM(er.energy_kwh), 0) AS total_energy_kwh,
                       AVG(er.energy_kwh) AS avg_energy_kwh,
                       COUNT(er.reading_id) AS reading_count,
                       AVG(er.occupancy_count) AS avg_occupancy
                FROM energy_readings er
                JOIN zones z ON z.zone_id = er.zone_id
                JOIN buildings b ON b.building_id = z.building_id AND b.org_id = z.org_id
                WHERE b.building_id = ?
                """
        );

        List<Object> params = new ArrayList<>();
        params.add(buildingId);
        if (normalizedZoneId != null) {
            sql.append(" AND z.zone_id = ?");
            params.add(normalizedZoneId);
        }
        appendTimestampFilter(sql, params, "AND", "er.timestamp_utc", from, to);
        sql.append(" GROUP BY local_date ORDER BY local_date ASC");

        return jdbc.query(
                sql.toString(),
                (rs, rowNum) -> new DailyEnergyPoint(
                        rs.getDate("local_date").toLocalDate(),
                        scale(rs.getBigDecimal("total_energy_kwh"), 4),
                        scale(rs.getBigDecimal("avg_energy_kwh"), 4),
                        rs.getLong("reading_count"),
                        scale(rs.getBigDecimal("avg_occupancy"), 2)
                ),
                params.toArray()
        );
    }

    public List<HourlyEnergyPoint> getHourlyTimeSeries(
            String userId,
            String buildingId,
            String zoneId,
            Instant from,
            Instant to
    ) {
        BuildingAccess access = accessService.requireBuildingMembership(userId, buildingId);
        validateDateRange(from, to);
        String normalizedZoneId = validateOptionalZoneInBuilding(zoneId, buildingId, access.orgId());

        StringBuilder sql = new StringBuilder(
                """
                SELECT date_trunc('hour', er.timestamp_utc) AS bucket_utc,
                       COALESCE(SUM(er.energy_kwh), 0) AS total_energy_kwh,
                       AVG(er.energy_kwh) AS avg_energy_kwh,
                       COUNT(er.reading_id) AS reading_count,
                       AVG(er.occupancy_count) AS avg_occupancy
                FROM energy_readings er
                JOIN zones z ON z.zone_id = er.zone_id
                WHERE z.building_id = ?
                """
        );

        List<Object> params = new ArrayList<>();
        params.add(buildingId);
        if (normalizedZoneId != null) {
            sql.append(" AND z.zone_id = ?");
            params.add(normalizedZoneId);
        }
        appendTimestampFilter(sql, params, "AND", "er.timestamp_utc", from, to);
        sql.append(" GROUP BY bucket_utc ORDER BY bucket_utc ASC");

        return jdbc.query(
                sql.toString(),
                (rs, rowNum) -> new HourlyEnergyPoint(
                        rs.getTimestamp("bucket_utc").toInstant(),
                        scale(rs.getBigDecimal("total_energy_kwh"), 4),
                        scale(rs.getBigDecimal("avg_energy_kwh"), 4),
                        rs.getLong("reading_count"),
                        scale(rs.getBigDecimal("avg_occupancy"), 2)
                ),
                params.toArray()
        );
    }

    public List<ZoneComparisonItem> getZoneComparison(
            String userId,
            String buildingId,
            Instant from,
            Instant to
    ) {
        accessService.requireBuildingMembership(userId, buildingId);
        validateDateRange(from, to);

        StringBuilder sql = new StringBuilder(
                """
                SELECT z.zone_id,
                       z.zone_name,
                       z.zone_type,
                       z.floor_area_sqm,
                       COALESCE(SUM(er.energy_kwh), 0) AS total_energy_kwh,
                       AVG(er.energy_kwh) AS avg_energy_kwh,
                       COALESCE(SUM(er.energy_kwh), 0) / z.floor_area_sqm AS energy_per_sqm,
                       COUNT(er.reading_id) AS reading_count,
                       AVG(er.occupancy_count) AS avg_occupancy
                FROM zones z
                LEFT JOIN energy_readings er ON er.zone_id = z.zone_id
                """
        );

        List<Object> params = new ArrayList<>();
        appendTimestampFilter(sql, params, "AND", "er.timestamp_utc", from, to);
        sql.append(
                """
                 WHERE z.building_id = ?
                 GROUP BY z.zone_id, z.zone_name, z.zone_type, z.floor_area_sqm
                 ORDER BY total_energy_kwh DESC, z.zone_id ASC
                """
        );
        params.add(buildingId);

        return jdbc.query(
                sql.toString(),
                (rs, rowNum) -> new ZoneComparisonItem(
                        rs.getString("zone_id"),
                        rs.getString("zone_name"),
                        ZoneType.valueOf(rs.getString("zone_type")),
                        rs.getBigDecimal("floor_area_sqm"),
                        scale(rs.getBigDecimal("total_energy_kwh"), 4),
                        scale(rs.getBigDecimal("avg_energy_kwh"), 4),
                        scale(rs.getBigDecimal("energy_per_sqm"), 4),
                        rs.getLong("reading_count"),
                        scale(rs.getBigDecimal("avg_occupancy"), 2)
                ),
                params.toArray()
        );
    }

    public PageResponse<EnergyReadingResponse> getHistoricalReadings(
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
        if (page < 0) {
            throw new IllegalArgumentException("Page index must be >= 0");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("Page size must be between 1 and " + MAX_PAGE_SIZE);
        }

        String normalizedZoneId = validateOptionalZoneInBuilding(zoneId, buildingId, access.orgId());

        StringBuilder where = new StringBuilder(" WHERE z.building_id = ?");
        List<Object> filterParams = new ArrayList<>();
        filterParams.add(buildingId);
        if (normalizedZoneId != null) {
            where.append(" AND er.zone_id = ?");
            filterParams.add(normalizedZoneId);
        }
        appendTimestampFilter(where, filterParams, "AND", "er.timestamp_utc", from, to);

        String countSql = "SELECT COUNT(*) FROM energy_readings er JOIN zones z ON z.zone_id = er.zone_id" + where;
        Long totalObj = jdbc.queryForObject(countSql, Long.class, filterParams.toArray());
        long totalElements = totalObj != null ? totalObj : 0L;

        List<Object> dataParams = new ArrayList<>(filterParams);
        dataParams.add(size);
        dataParams.add((long) page * size);

        String dataSql =
                """
                SELECT er.reading_id, er.zone_id, er.timestamp_utc, er.interval_minutes,
                       er.energy_kwh, er.occupancy_count, er.schedule_state, er.hvac_mode,
                       er.equipment_state, er.lighting_state, er.outdoor_temp_c,
                       er.outdoor_humidity_pct, er.indoor_temp_c, er.setpoint_temp_c,
                       er.is_holiday, er.data_quality_flag
                FROM energy_readings er
                JOIN zones z ON z.zone_id = er.zone_id
                """
                        + where
                        + " ORDER BY er.timestamp_utc DESC, er.zone_id ASC LIMIT ? OFFSET ?";

        List<EnergyReadingResponse> content = jdbc.query(
                dataSql,
                (rs, rowNum) -> mapReading(rs),
                dataParams.toArray()
        );

        int totalPages = totalElements == 0 ? 0 : (int) Math.ceil((double) totalElements / size);
        boolean first = page == 0;
        boolean last = totalPages == 0 || page >= totalPages - 1;

        return new PageResponse<>(content, page, size, totalElements, totalPages, first, last);
    }

    private EnergyReadingResponse mapReading(ResultSet rs) throws SQLException {
        int rawOcc = rs.getInt("occupancy_count");
        Integer occupancy = rs.wasNull() ? null : rawOcc;
        String lighting = rs.getString("lighting_state");

        return new EnergyReadingResponse(
                rs.getLong("reading_id"),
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

    private void appendTimestampFilter(
            StringBuilder sql,
            List<Object> params,
            String keyword,
            String column,
            Instant from,
            Instant to
    ) {
        if (from != null) {
            sql.append(" ").append(keyword).append(" ").append(column).append(" >= ?");
            params.add(Timestamp.from(from));
        }
        if (to != null) {
            sql.append(" ").append(keyword).append(" ").append(column).append(" <= ?");
            params.add(Timestamp.from(to));
        }
    }

    private BigDecimal scale(BigDecimal value, int scale) {
        return value == null ? null : value.setScale(scale, RoundingMode.HALF_UP);
    }

    private Instant toInstant(Timestamp ts) {
        return ts == null ? null : ts.toInstant();
    }

    private record ZoneOwner(String buildingId, String orgId) {}
}
