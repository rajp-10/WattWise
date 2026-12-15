package com.wattwise.floor;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.floor.dto.FloorCreateRequest;
import com.wattwise.floor.dto.FloorResponse;
import com.wattwise.organization.OrganizationService.Role;

@Service
public class FloorService {

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public FloorService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public FloorResponse create(String userId, String buildingId, FloorCreateRequest request) {
        BuildingAccess access = accessService.requireBuildingRole(userId, buildingId, Role.ADMIN);

        UUID floorId = UUID.randomUUID();
        String floorName = request.floorName().trim();

        jdbc.update(
                """
                INSERT INTO floors (floor_id, org_id, building_id, floor_number, floor_name)
                VALUES (?, ?, ?, ?, ?)
                """,
                floorId,
                access.orgId(),
                buildingId,
                request.floorNumber(),
                floorName
        );

        return jdbc.queryForObject(
                """
                SELECT floor_id, org_id, building_id, floor_number, floor_name, created_at
                FROM floors
                WHERE floor_id = ?
                """,
                (rs, rowNum) -> mapRow(rs),
                floorId
        );
    }

    public List<FloorResponse> listByBuilding(String userId, String buildingId) {
        accessService.requireBuildingMembership(userId, buildingId);

        return jdbc.query(
                """
                SELECT floor_id, org_id, building_id, floor_number, floor_name, created_at
                FROM floors
                WHERE building_id = ?
                ORDER BY floor_number, created_at
                """,
                (rs, rowNum) -> mapRow(rs),
                buildingId
        );
    }

    private FloorResponse mapRow(ResultSet rs) throws SQLException {
        return new FloorResponse(
                rs.getObject("floor_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getShort("floor_number"),
                rs.getString("floor_name"),
                rs.getTimestamp("created_at").toInstant()
        );
    }
}
