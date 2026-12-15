package com.wattwise.organization;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class OrganizationService {

    private final JdbcTemplate jdbc;

    public OrganizationService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record OrganizationResponse(String orgId, String orgName) {}

    public record MemberResponse(
            String userId,
            String fullName,
            String email,
            String role
    ) {}

    public enum Role {
        ADMIN, OPERATOR, ANALYST, VIEWER
    }

    @Transactional
    public OrganizationResponse create(String userId, String orgName) {
        String orgId = "ORG-" + UUID.randomUUID();

        jdbc.update(
                "INSERT INTO organizations (org_id, org_name) VALUES (?, ?)",
                orgId,
                orgName.trim()
        );

        jdbc.update(
                """
                INSERT INTO memberships (membership_id, user_id, org_id, role)
                VALUES (?, ?, ?, 'ADMIN')
                """,
                UUID.randomUUID(),
                UUID.fromString(userId),
                orgId
        );

        return new OrganizationResponse(orgId, orgName.trim());
    }

    public List<OrganizationResponse> listForUser(String userId) {
        return jdbc.query(
                """
                SELECT o.org_id, o.org_name
                FROM organizations o
                JOIN memberships m ON m.org_id = o.org_id
                WHERE m.user_id = ?
                ORDER BY o.org_name
                """,
                (rs, rowNum) -> new OrganizationResponse(
                        rs.getString("org_id"),
                        rs.getString("org_name")
                ),
                UUID.fromString(userId)
        );
    }

    public List<MemberResponse> listMembers(String userId, String orgId) {
        requireMembership(userId, orgId);

        return jdbc.query(
                """
                SELECT u.user_id, u.full_name, u.email, m.role
                FROM memberships m
                JOIN users u ON u.user_id = m.user_id
                WHERE m.org_id = ?
                ORDER BY u.full_name
                """,
                (rs, rowNum) -> new MemberResponse(
                        rs.getString("user_id"),
                        rs.getString("full_name"),
                        rs.getString("email"),
                        rs.getString("role")
                ),
                orgId
        );
    }

    @Transactional
    public MemberResponse addMember(
            String actingUserId,
            String orgId,
            String email,
            Role role
    ) {
        requireAdmin(actingUserId, orgId);

        UUID newUserId = jdbc.query(
                """
                SELECT user_id FROM users
                WHERE LOWER(email) = LOWER(?) AND enabled = TRUE
                """,
                rs -> rs.next() ? rs.getObject("user_id", UUID.class) : null,
                email.trim()
        );

        if (newUserId == null) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "User account not found. Ask them to register first."
            );
        }

        jdbc.update(
                """
                INSERT INTO memberships (membership_id, user_id, org_id, role)
                VALUES (?, ?, ?, ?)
                """,
                UUID.randomUUID(),
                newUserId,
                orgId,
                role.name()
        );

        return jdbc.queryForObject(
                """
                SELECT u.user_id, u.full_name, u.email, m.role
                FROM memberships m
                JOIN users u ON u.user_id = m.user_id
                WHERE m.org_id = ? AND m.user_id = ?
                """,
                (rs, rowNum) -> new MemberResponse(
                        rs.getString("user_id"),
                        rs.getString("full_name"),
                        rs.getString("email"),
                        rs.getString("role")
                ),
                orgId,
                newUserId
        );
    }

    private void requireMembership(String userId, String orgId) {
        Integer count = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM memberships
                WHERE user_id = ? AND org_id = ?
                """,
                Integer.class,
                UUID.fromString(userId),
                orgId
        );

        if (count == null || count == 0) {
            throw new AccessDeniedException(
                    "You are not a member of this organization"
            );
        }
    }

    private void requireAdmin(String userId, String orgId) {
        Integer count = jdbc.queryForObject(
                """
                SELECT COUNT(*)
                FROM memberships
                WHERE user_id = ? AND org_id = ? AND role = 'ADMIN'
                """,
                Integer.class,
                UUID.fromString(userId),
                orgId
        );

        if (count == null || count == 0) {
            throw new AccessDeniedException(
                    "Organization ADMIN role required"
            );
        }
    }
}