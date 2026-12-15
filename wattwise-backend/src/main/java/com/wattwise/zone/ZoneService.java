package com.wattwise.zone;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Time;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.organization.OrganizationService.Role;
import com.wattwise.zone.dto.ZoneCreateRequest;
import com.wattwise.zone.dto.ZoneResponse;
import com.wattwise.zone.dto.ZoneType;

@Service
public class ZoneService {

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public ZoneService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public ZoneResponse create(String userId, String buildingId, ZoneCreateRequest request) {
        BuildingAccess access = accessService.requireBuildingRole(userId, buildingId, Role.ADMIN);

        if ((request.scheduledOpenLocal() == null) != (request.scheduledCloseLocal() == null)) {
            throw new IllegalArgumentException(
                    "Both scheduledOpenLocal and scheduledCloseLocal must be provided together, or both omitted"
            );
        }

        Short floorNumber = request.floorNumber();
        if (request.floorId() != null) {
            FloorInfo floor = jdbc.query(
                    """
                    SELECT building_id, org_id, floor_number
                    FROM floors
                    WHERE floor_id = ?
                    """,
                    rs -> rs.next()
                            ? new FloorInfo(
                                    rs.getString("building_id"),
                                    rs.getString("org_id"),
                                    rs.getShort("floor_number")
                            )
                            : null,
                    request.floorId()
            );

            if (floor == null) {
                throw new ResourceNotFoundException("Floor not found");
            }
            if (!floor.orgId().equals(access.orgId())) {
                throw new AccessDeniedException("Floor does not belong to this organization");
            }
            if (!floor.buildingId().equals(buildingId)) {
                throw new IllegalArgumentException("Floor does not belong to the specified building");
            }
            if (floorNumber == null) {
                floorNumber = floor.floorNumber();
            }
        }

        String zoneId = "ZONE-" + UUID.randomUUID();
        String zoneName = request.zoneName().trim();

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
                zoneId,
                access.orgId(),
                buildingId,
                request.floorId(),
                zoneName,
                request.zoneType().name(),
                floorNumber,
                request.floorAreaSqm(),
                request.maxOccupancy(),
                request.ratedHvacKw(),
                request.ratedLightingKw(),
                request.ratedEquipmentKw(),
                request.scheduledOpenLocal(),
                request.scheduledCloseLocal()
        );

        return jdbc.queryForObject(
                """
                SELECT zone_id, org_id, building_id, floor_id, zone_name, zone_type,
                       floor_number, floor_area_sqm, max_occupancy,
                       rated_hvac_kw, rated_lighting_kw, rated_equipment_kw,
                       scheduled_open_local, scheduled_close_local, created_at
                FROM zones
                WHERE zone_id = ?
                """,
                (rs, rowNum) -> mapRow(rs),
                zoneId
        );
    }

    public List<ZoneResponse> listByBuilding(String userId, String buildingId) {
        accessService.requireBuildingMembership(userId, buildingId);

        return jdbc.query(
                """
                SELECT zone_id, org_id, building_id, floor_id, zone_name, zone_type,
                       floor_number, floor_area_sqm, max_occupancy,
                       rated_hvac_kw, rated_lighting_kw, rated_equipment_kw,
                       scheduled_open_local, scheduled_close_local, created_at
                FROM zones
                WHERE building_id = ?
                ORDER BY floor_number NULLS LAST, zone_name, created_at
                """,
                (rs, rowNum) -> mapRow(rs),
                buildingId
        );
    }

    private ZoneResponse mapRow(ResultSet rs) throws SQLException {
        Time openTime = rs.getTime("scheduled_open_local");
        Time closeTime = rs.getTime("scheduled_close_local");
        LocalTime openLocal = openTime != null ? openTime.toLocalTime() : null;
        LocalTime closeLocal = closeTime != null ? closeTime.toLocalTime() : null;
        short rawFloorNum = rs.getShort("floor_number");
        Short floorNumber = rs.wasNull() ? null : rawFloorNum;

        return new ZoneResponse(
                rs.getString("zone_id"),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getObject("floor_id", UUID.class),
                rs.getString("zone_name"),
                ZoneType.valueOf(rs.getString("zone_type")),
                floorNumber,
                rs.getBigDecimal("floor_area_sqm"),
                rs.getInt("max_occupancy"),
                rs.getBigDecimal("rated_hvac_kw"),
                rs.getBigDecimal("rated_lighting_kw"),
                rs.getBigDecimal("rated_equipment_kw"),
                openLocal,
                closeLocal,
                rs.getTimestamp("created_at").toInstant()
        );
    }

    private record FloorInfo(String buildingId, String orgId, short floorNumber) {}
}
