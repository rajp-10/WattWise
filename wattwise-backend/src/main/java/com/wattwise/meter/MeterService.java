package com.wattwise.meter;

import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.model.AssetStatus;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.meter.dto.MeasurementUnit;
import com.wattwise.meter.dto.MeterCreateRequest;
import com.wattwise.meter.dto.MeterResponse;
import com.wattwise.meter.dto.MeterType;
import com.wattwise.organization.OrganizationService.Role;

@Service
public class MeterService {

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public MeterService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public MeterResponse create(String userId, String buildingId, MeterCreateRequest request) {
        BuildingAccess access = accessService.requireBuildingRole(
                userId,
                buildingId,
                Role.ADMIN,
                Role.OPERATOR
        );

        String zoneId = request.zoneId() != null && !request.zoneId().isBlank()
                ? request.zoneId().trim()
                : null;

        if (zoneId != null) {
            ZoneInfo zone = jdbc.query(
                    """
                    SELECT building_id, org_id
                    FROM zones
                    WHERE zone_id = ?
                    """,
                    rs -> rs.next()
                            ? new ZoneInfo(rs.getString("building_id"), rs.getString("org_id"))
                            : null,
                    zoneId
            );

            if (zone == null) {
                throw new ResourceNotFoundException("Zone not found");
            }
            if (!zone.orgId().equals(access.orgId())) {
                throw new AccessDeniedException("Zone does not belong to this organization");
            }
            if (!zone.buildingId().equals(buildingId)) {
                throw new IllegalArgumentException("Zone does not belong to the specified building");
            }
        }

        UUID meterId = UUID.randomUUID();
        MeasurementUnit unit = request.measurementUnit() != null
                ? request.measurementUnit()
                : MeasurementUnit.KWH;
        AssetStatus status = request.status() != null
                ? request.status()
                : AssetStatus.ACTIVE;

        jdbc.update(
                """
                INSERT INTO meters (
                    meter_id, org_id, building_id, zone_id,
                    meter_code, meter_name, meter_type,
                    measurement_unit, status, installed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                meterId,
                access.orgId(),
                buildingId,
                zoneId,
                request.meterCode().trim(),
                request.meterName().trim(),
                request.meterType().name(),
                unit.name(),
                status.name(),
                request.installedAt()
        );

        return jdbc.queryForObject(
                """
                SELECT meter_id, org_id, building_id, zone_id,
                       meter_code, meter_name, meter_type,
                       measurement_unit, status, installed_at, created_at
                FROM meters
                WHERE meter_id = ?
                """,
                (rs, rowNum) -> mapRow(rs),
                meterId
        );
    }

    public List<MeterResponse> listByBuilding(String userId, String buildingId) {
        accessService.requireBuildingMembership(userId, buildingId);

        return jdbc.query(
                """
                SELECT meter_id, org_id, building_id, zone_id,
                       meter_code, meter_name, meter_type,
                       measurement_unit, status, installed_at, created_at
                FROM meters
                WHERE building_id = ?
                ORDER BY meter_code, created_at
                """,
                (rs, rowNum) -> mapRow(rs),
                buildingId
        );
    }

    private MeterResponse mapRow(ResultSet rs) throws SQLException {
        Date installedAt = rs.getDate("installed_at");
        return new MeterResponse(
                rs.getObject("meter_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("zone_id"),
                rs.getString("meter_code"),
                rs.getString("meter_name"),
                MeterType.valueOf(rs.getString("meter_type")),
                MeasurementUnit.valueOf(rs.getString("measurement_unit")),
                AssetStatus.valueOf(rs.getString("status")),
                installedAt != null ? installedAt.toLocalDate() : null,
                rs.getTimestamp("created_at").toInstant()
        );
    }

    private record ZoneInfo(String buildingId, String orgId) {}
}
