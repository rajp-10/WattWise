package com.wattwise.common.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.security.access.AccessDeniedException;

import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.organization.OrganizationService.Role;

class OrganizationAccessServiceTest {

    private JdbcTemplate jdbc;
    private OrganizationAccessService accessService;
    private String userId;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        accessService = new OrganizationAccessService(jdbc);
        userId = UUID.randomUUID().toString();
    }

    @Test
    void requireMemberReturns404WhenOrganizationDoesNotExist() {
        when(jdbc.queryForObject(anyString(), eq(Boolean.class), eq("ORG-MISSING")))
                .thenReturn(false);

        assertThrows(
                ResourceNotFoundException.class,
                () -> accessService.requireMember(userId, "ORG-MISSING")
        );
    }

    @Test
    @SuppressWarnings("unchecked")
    void requireMemberReturns403WhenUserIsNotAMember() {
        when(jdbc.queryForObject(anyString(), eq(Boolean.class), eq("ORG-1")))
                .thenReturn(true);
        when(jdbc.query(anyString(), any(ResultSetExtractor.class), any(), eq("ORG-1")))
                .thenReturn(null);

        assertThrows(
                AccessDeniedException.class,
                () -> accessService.requireMember(userId, "ORG-1")
        );
    }

    @Test
    @SuppressWarnings("unchecked")
    void requireRoleEnforcesAllowedRoles() {
        when(jdbc.queryForObject(anyString(), eq(Boolean.class), eq("ORG-1")))
                .thenReturn(true);
        when(jdbc.query(anyString(), any(ResultSetExtractor.class), any(), eq("ORG-1")))
                .thenReturn("VIEWER");

        assertThrows(
                AccessDeniedException.class,
                () -> accessService.requireRole(userId, "ORG-1", Role.ADMIN, Role.OPERATOR)
        );

        Role role = accessService.requireRole(userId, "ORG-1", Role.VIEWER, Role.ANALYST);
        assertEquals(Role.VIEWER, role);
    }

    @Test
    @SuppressWarnings("unchecked")
    void requireBuildingMembershipReturns404WhenBuildingMissing() {
        when(jdbc.query(anyString(), any(ResultSetExtractor.class), eq("BLD-MISSING")))
                .thenReturn(null);

        assertThrows(
                ResourceNotFoundException.class,
                () -> accessService.requireBuildingMembership(userId, "BLD-MISSING")
        );
    }

    @Test
    @SuppressWarnings("unchecked")
    void requireZoneMembershipReturns404WhenZoneMissing() {
        when(jdbc.query(anyString(), any(ResultSetExtractor.class), eq("ZONE-MISSING")))
                .thenReturn(null);

        assertThrows(
                ResourceNotFoundException.class,
                () -> accessService.requireZoneMembership(userId, "ZONE-MISSING")
        );
    }
}
