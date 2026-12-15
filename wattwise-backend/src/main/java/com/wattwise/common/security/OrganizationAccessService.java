package com.wattwise.common.security;

import java.util.Arrays;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.organization.OrganizationService.Role;

@Service
public class OrganizationAccessService {

    private final JdbcTemplate jdbc;

    public OrganizationAccessService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record BuildingAccess(String buildingId, String orgId, Role role) {}

    public record ZoneAccess(String zoneId, String buildingId, String orgId, Role role) {}

    public Role requireMember(String userId, String orgId) {
        UUID parsedUserId = parseUserId(userId);
        if (orgId == null || orgId.isBlank()) {
            throw new IllegalArgumentException("Organization ID is required");
        }

        Boolean orgExists = jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM organizations WHERE org_id = ?)",
                Boolean.class,
                orgId
        );

        if (!Boolean.TRUE.equals(orgExists)) {
            throw new ResourceNotFoundException("Organization not found");
        }

        String roleValue = jdbc.query(
                """
                SELECT role
                FROM memberships
                WHERE user_id = ? AND org_id = ?
                """,
                rs -> rs.next() ? rs.getString("role") : null,
                parsedUserId,
                orgId
        );

        if (roleValue == null) {
            throw new AccessDeniedException("You are not a member of this organization");
        }

        return Role.valueOf(roleValue);
    }

    public Role requireRole(String userId, String orgId, Role... allowedRoles) {
        if (allowedRoles == null || allowedRoles.length == 0) {
            throw new IllegalArgumentException("At least one allowed role is required");
        }

        Role actualRole = requireMember(userId, orgId);
        Set<Role> allowed = Set.copyOf(Arrays.asList(allowedRoles));

        if (!allowed.contains(actualRole)) {
            throw new AccessDeniedException("Insufficient organization permissions");
        }

        return actualRole;
    }

    public BuildingAccess requireBuildingMembership(String userId, String buildingId) {
        if (buildingId == null || buildingId.isBlank()) {
            throw new IllegalArgumentException("Building ID is required");
        }

        String orgId = jdbc.query(
                """
                SELECT org_id
                FROM buildings
                WHERE building_id = ?
                """,
                rs -> rs.next() ? rs.getString("org_id") : null,
                buildingId
        );

        if (orgId == null) {
            throw new ResourceNotFoundException("Building not found");
        }

        Role role = requireMember(userId, orgId);
        return new BuildingAccess(buildingId, orgId, role);
    }

    public BuildingAccess requireBuildingRole(
            String userId,
            String buildingId,
            Role... allowedRoles
    ) {
        BuildingAccess access = requireBuildingMembership(userId, buildingId);
        Set<Role> allowed = Set.copyOf(Arrays.asList(allowedRoles));
        if (!allowed.contains(access.role())) {
            throw new AccessDeniedException("Insufficient organization permissions");
        }
        return access;
    }

    public ZoneAccess requireZoneMembership(String userId, String zoneId) {
        if (zoneId == null || zoneId.isBlank()) {
            throw new IllegalArgumentException("Zone ID is required");
        }

        ZoneRecord zone = jdbc.query(
                """
                SELECT building_id, org_id
                FROM zones
                WHERE zone_id = ?
                """,
                rs -> rs.next()
                        ? new ZoneRecord(rs.getString("building_id"), rs.getString("org_id"))
                        : null,
                zoneId
        );

        if (zone == null) {
            throw new ResourceNotFoundException("Zone not found");
        }

        Role role = requireMember(userId, zone.orgId());
        return new ZoneAccess(zoneId, zone.buildingId(), zone.orgId(), role);
    }

    public ZoneAccess requireZoneRole(
            String userId,
            String zoneId,
            Role... allowedRoles
    ) {
        ZoneAccess access = requireZoneMembership(userId, zoneId);
        Set<Role> allowed = Set.copyOf(Arrays.asList(allowedRoles));
        if (!allowed.contains(access.role())) {
            throw new AccessDeniedException("Insufficient organization permissions");
        }
        return access;
    }

    private UUID parseUserId(String userId) {
        if (userId == null || userId.isBlank()) {
            throw new AccessDeniedException("Authenticated user ID is missing");
        }
        try {
            return UUID.fromString(userId);
        } catch (IllegalArgumentException ex) {
            throw new AccessDeniedException("Invalid authenticated user ID");
        }
    }

    private record ZoneRecord(String buildingId, String orgId) {}
}
