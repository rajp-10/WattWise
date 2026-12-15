package com.wattwise.building;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.building.dto.BuildingCreateRequest;
import com.wattwise.building.dto.BuildingResponse;
import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.organization.OrganizationService.Role;

@Service
public class BuildingService {

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public BuildingService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public BuildingResponse create(String userId, String orgId, BuildingCreateRequest request) {
        accessService.requireRole(userId, orgId, Role.ADMIN);

        String trimmedName = request.buildingName().trim();
        String validatedTimezone = validateTimezone(request.timezone());
        String buildingId = "BLD-" + UUID.randomUUID();

        jdbc.update(
                """
                INSERT INTO buildings (building_id, org_id, building_name, timezone)
                VALUES (?, ?, ?, ?)
                """,
                buildingId,
                orgId,
                trimmedName,
                validatedTimezone
        );

        return findById(buildingId);
    }

    public List<BuildingResponse> listByOrganization(String userId, String orgId) {
        accessService.requireMember(userId, orgId);

        return jdbc.query(
                """
                SELECT building_id, org_id, building_name, timezone, created_at
                FROM buildings
                WHERE org_id = ?
                ORDER BY building_name, created_at
                """,
                (rs, rowNum) -> mapRow(rs),
                orgId
        );
    }

    public BuildingResponse getById(String userId, String buildingId) {
        accessService.requireBuildingMembership(userId, buildingId);
        return findById(buildingId);
    }

    private BuildingResponse findById(String buildingId) {
        BuildingResponse building = jdbc.query(
                """
                SELECT building_id, org_id, building_name, timezone, created_at
                FROM buildings
                WHERE building_id = ?
                """,
                rs -> rs.next() ? mapRow(rs) : null,
                buildingId
        );

        if (building == null) {
            throw new ResourceNotFoundException("Building not found");
        }
        return building;
    }

    private BuildingResponse mapRow(ResultSet rs) throws SQLException {
        Instant createdAt = rs.getTimestamp("created_at").toInstant();
        return new BuildingResponse(
                rs.getString("building_id"),
                rs.getString("org_id"),
                rs.getString("building_name"),
                rs.getString("timezone"),
                createdAt
        );
    }

    private String validateTimezone(String timezone) {
        String trimmed = timezone.trim();
        try {
            return ZoneId.of(trimmed).getId();
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("Invalid timezone: " + trimmed);
        }
    }
}
