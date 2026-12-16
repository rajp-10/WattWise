package com.wattwise.command;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.wattwise.command.dto.CommandAction;
import com.wattwise.command.dto.CommandStatus;
import com.wattwise.command.dto.EquipmentCommandAuditResponse;
import com.wattwise.command.dto.EquipmentCommandCreateRequest;
import com.wattwise.command.dto.EquipmentCommandResponse;
import com.wattwise.common.exception.ResourceNotFoundException;
import com.wattwise.common.model.AssetStatus;
import com.wattwise.common.response.PageResponse;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.BuildingAccess;
import com.wattwise.equipment.dto.EquipmentType;
import com.wattwise.organization.OrganizationService.Role;
import com.wattwise.recommendation.RecommendationService;
import com.wattwise.recommendation.dto.RecommendationStatus;

@Service
public class EquipmentCommandService {

    private static final int MAX_PAGE_SIZE = 100;

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public EquipmentCommandService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public EquipmentCommandResponse createCommand(
            String userId,
            UUID recommendationId,
            EquipmentCommandCreateRequest request
    ) {
        RecommendationInfo rec = jdbc.query(
                """
                SELECT org_id, building_id, zone_id, policy_id, status
                FROM recommendations
                WHERE recommendation_id = ?
                """,
                rs -> rs.next()
                        ? new RecommendationInfo(
                                rs.getString("org_id"),
                                rs.getString("building_id"),
                                rs.getString("zone_id"),
                                rs.getString("policy_id"),
                                RecommendationStatus.valueOf(rs.getString("status"))
                        )
                        : null,
                recommendationId
        );

        if (rec == null) {
            throw new ResourceNotFoundException("Recommendation not found");
        }

        accessService.requireRole(userId, rec.orgId(), Role.ADMIN, Role.OPERATOR);

        if (rec.status() != RecommendationStatus.APPROVED) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Only APPROVED recommendations can produce equipment commands; current status is " + rec.status()
            );
        }

        EquipmentInfo equipment = loadEquipment(request.equipmentId());
        if (!equipment.orgId().equals(rec.orgId())) {
            throw new AccessDeniedException("Equipment does not belong to this organization");
        }
        if (!equipment.zoneId().equals(rec.zoneId())) {
            throw new IllegalArgumentException(
                    "Equipment does not belong to the recommendation's target zone"
            );
        }

        validatePolicyAndEquipmentAlignment(rec.policyId(), equipment.equipmentType(), request.commandAction());

        String payload = buildSimulatedPayload(rec.policyId(), request.commandAction());
        UUID commandId = UUID.randomUUID();
        UUID actorUserId = UUID.fromString(userId);
        String correlationId = MDC.get("correlationId");

        jdbc.update(
                """
                INSERT INTO equipment_commands (
                    command_id, org_id, building_id, zone_id, equipment_id,
                    recommendation_id, policy_id, command_action, command_payload,
                    status, is_simulated, initiated_by, correlation_id
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', TRUE, ?, ?)
                """,
                commandId,
                rec.orgId(),
                rec.buildingId(),
                rec.zoneId(),
                request.equipmentId(),
                recommendationId,
                rec.policyId(),
                request.commandAction().name(),
                payload,
                actorUserId,
                correlationId
        );

        insertAuditLog(
                commandId,
                rec.orgId(),
                actorUserId,
                "CREATED",
                null,
                CommandStatus.PENDING,
                "Simulated command created for equipment " + equipment.equipmentCode()
                        + " under approved recommendation " + recommendationId,
                correlationId
        );

        return findByIdInternal(commandId);
    }

    @Transactional
    public EquipmentCommandResponse simulate(String userId, UUID commandId) {
        EquipmentCommandResponse existing = findByIdInternal(commandId);
        accessService.requireRole(userId, existing.orgId(), Role.ADMIN, Role.OPERATOR);

        if (existing.status() != CommandStatus.PENDING) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Only PENDING commands can be simulated; current status is " + existing.status()
            );
        }

        EquipmentInfo equipment = loadEquipment(existing.equipmentId());
        UUID actorUserId = UUID.fromString(userId);
        String correlationId = MDC.get("correlationId");

        if (equipment.status() == AssetStatus.ACTIVE) {
            String summary = "Simulated " + existing.commandAction().name() + " on "
                    + equipment.equipmentCode() + " (" + equipment.equipmentType()
                    + ") in zone " + existing.zoneId() + " with no hardware side effects.";

            int updated = jdbc.update(
                    """
                    UPDATE equipment_commands
                    SET status = 'SIMULATED',
                        executed_at = CURRENT_TIMESTAMP,
                        result_summary = ?,
                        failure_reason = NULL
                    WHERE command_id = ? AND status = 'PENDING'
                    """,
                    summary,
                    commandId
            );
            if (updated != 1) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Command has already been executed");
            }

            insertAuditLog(
                    commandId,
                    existing.orgId(),
                    actorUserId,
                    "SIMULATED",
                    CommandStatus.PENDING,
                    CommandStatus.SIMULATED,
                    summary,
                    correlationId
            );
        } else {
            String failure = "Equipment " + equipment.equipmentCode()
                    + " is currently " + equipment.status().name()
                    + " and cannot accept simulated commands.";

            int updated = jdbc.update(
                    """
                    UPDATE equipment_commands
                    SET status = 'FAILED',
                        executed_at = CURRENT_TIMESTAMP,
                        result_summary = NULL,
                        failure_reason = ?
                    WHERE command_id = ? AND status = 'PENDING'
                    """,
                    failure,
                    commandId
            );
            if (updated != 1) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Command has already been executed");
            }

            insertAuditLog(
                    commandId,
                    existing.orgId(),
                    actorUserId,
                    "FAILED",
                    CommandStatus.PENDING,
                    CommandStatus.FAILED,
                    failure,
                    correlationId
            );
        }

        return findByIdInternal(commandId);
    }

    public PageResponse<EquipmentCommandResponse> listForBuilding(
            String userId,
            String buildingId,
            String zoneId,
            CommandStatus status,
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
                "SELECT COUNT(*) FROM equipment_commands" + where,
                Long.class,
                params.toArray()
        );
        long total = totalObj != null ? totalObj : 0L;

        List<Object> dataParams = new ArrayList<>(params);
        dataParams.add(size);
        dataParams.add((long) page * size);

        List<EquipmentCommandResponse> content = jdbc.query(
                """
                SELECT command_id, org_id, building_id, zone_id, equipment_id,
                       recommendation_id, policy_id, command_action, command_payload,
                       status, is_simulated, initiated_by, created_at, executed_at,
                       result_summary, failure_reason, correlation_id
                FROM equipment_commands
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

    public EquipmentCommandResponse getById(String userId, UUID commandId) {
        EquipmentCommandResponse cmd = findByIdInternal(commandId);
        accessService.requireMember(userId, cmd.orgId());
        return cmd;
    }

    public List<EquipmentCommandAuditResponse> getAuditHistory(String userId, UUID commandId) {
        EquipmentCommandResponse cmd = findByIdInternal(commandId);
        accessService.requireMember(userId, cmd.orgId());

        return jdbc.query(
                """
                SELECT audit_id, command_id, org_id, actor_user_id,
                       action, previous_status, new_status, details,
                       correlation_id, created_at
                FROM equipment_command_audit_log
                WHERE command_id = ?
                ORDER BY created_at ASC
                """,
                (rs, rowNum) -> {
                    String prev = rs.getString("previous_status");
                    return new EquipmentCommandAuditResponse(
                            rs.getObject("audit_id", UUID.class),
                            rs.getObject("command_id", UUID.class),
                            rs.getString("org_id"),
                            rs.getObject("actor_user_id", UUID.class),
                            rs.getString("action"),
                            prev != null ? CommandStatus.valueOf(prev) : null,
                            CommandStatus.valueOf(rs.getString("new_status")),
                            rs.getString("details"),
                            rs.getString("correlation_id"),
                            rs.getTimestamp("created_at").toInstant()
                    );
                },
                commandId
        );
    }

    private void validatePolicyAndEquipmentAlignment(
            String policyId,
            EquipmentType equipmentType,
            CommandAction action
    ) {
        if (RecommendationService.POLICY_PC_STANDBY.equals(policyId)) {
            if (action != CommandAction.ENABLE_WORKSTATION_SLEEP) {
                throw new IllegalArgumentException(
                        "Policy PC_STANDBY_POLICY only supports ENABLE_WORKSTATION_SLEEP"
                );
            }
            if (equipmentType != EquipmentType.COMPUTER && equipmentType != EquipmentType.SERVER) {
                throw new IllegalArgumentException(
                        "ENABLE_WORKSTATION_SLEEP requires COMPUTER or SERVER equipment"
                );
            }
            return;
        }

        if (RecommendationService.POLICY_HVAC_SETBACK.equals(policyId)) {
            if (action != CommandAction.APPLY_HVAC_SETBACK) {
                throw new IllegalArgumentException(
                        "Policy HVAC_SCHEDULE_SETBACK only supports APPLY_HVAC_SETBACK"
                );
            }
            if (equipmentType != EquipmentType.HVAC) {
                throw new IllegalArgumentException(
                        "APPLY_HVAC_SETBACK requires HVAC equipment"
                );
            }
            return;
        }

        throw new IllegalArgumentException("Unsupported intervention policy for equipment simulation: " + policyId);
    }

    private String buildSimulatedPayload(String policyId, CommandAction action) {
        if (action == CommandAction.ENABLE_WORKSTATION_SLEEP) {
            return "{\"policyId\":\"" + policyId + "\",\"idleTimeoutMinutes\":15,\"isSimulated\":true}";
        }
        return "{\"policyId\":\"" + policyId + "\",\"coolingSetpointDeltaC\":1.5,\"isSimulated\":true}";
    }

    private EquipmentInfo loadEquipment(UUID equipmentId) {
        EquipmentInfo eq = jdbc.query(
                """
                SELECT org_id, building_id, zone_id, equipment_code, equipment_type, status
                FROM equipment
                WHERE equipment_id = ?
                """,
                rs -> rs.next()
                        ? new EquipmentInfo(
                                rs.getString("org_id"),
                                rs.getString("building_id"),
                                rs.getString("zone_id"),
                                rs.getString("equipment_code"),
                                EquipmentType.valueOf(rs.getString("equipment_type")),
                                AssetStatus.valueOf(rs.getString("status"))
                        )
                        : null,
                equipmentId
        );
        if (eq == null) {
            throw new ResourceNotFoundException("Equipment not found");
        }
        return eq;
    }

    private EquipmentCommandResponse findByIdInternal(UUID commandId) {
        EquipmentCommandResponse cmd = jdbc.query(
                """
                SELECT command_id, org_id, building_id, zone_id, equipment_id,
                       recommendation_id, policy_id, command_action, command_payload,
                       status, is_simulated, initiated_by, created_at, executed_at,
                       result_summary, failure_reason, correlation_id
                FROM equipment_commands
                WHERE command_id = ?
                """,
                rs -> rs.next() ? mapRow(rs) : null,
                commandId
        );
        if (cmd == null) {
            throw new ResourceNotFoundException("Equipment command not found");
        }
        return cmd;
    }

    private void insertAuditLog(
            UUID commandId,
            String orgId,
            UUID actorUserId,
            String action,
            CommandStatus previousStatus,
            CommandStatus newStatus,
            String details,
            String correlationId
    ) {
        jdbc.update(
                """
                INSERT INTO equipment_command_audit_log (
                    audit_id, command_id, org_id, actor_user_id,
                    action, previous_status, new_status, details, correlation_id
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                UUID.randomUUID(),
                commandId,
                orgId,
                actorUserId,
                action,
                previousStatus != null ? previousStatus.name() : null,
                newStatus.name(),
                details,
                correlationId
        );
    }

    private EquipmentCommandResponse mapRow(ResultSet rs) throws SQLException {
        Timestamp executedAt = rs.getTimestamp("executed_at");
        return new EquipmentCommandResponse(
                rs.getObject("command_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("zone_id"),
                rs.getObject("equipment_id", UUID.class),
                rs.getObject("recommendation_id", UUID.class),
                rs.getString("policy_id"),
                CommandAction.valueOf(rs.getString("command_action")),
                rs.getString("command_payload"),
                CommandStatus.valueOf(rs.getString("status")),
                rs.getBoolean("is_simulated"),
                rs.getObject("initiated_by", UUID.class),
                rs.getTimestamp("created_at").toInstant(),
                executedAt != null ? executedAt.toInstant() : null,
                rs.getString("result_summary"),
                rs.getString("failure_reason"),
                rs.getString("correlation_id")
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

    private record RecommendationInfo(
            String orgId,
            String buildingId,
            String zoneId,
            String policyId,
            RecommendationStatus status
    ) {}

    private record EquipmentInfo(
            String orgId,
            String buildingId,
            String zoneId,
            String equipmentCode,
            EquipmentType equipmentType,
            AssetStatus status
    ) {}

    private record ZoneOwner(String buildingId, String orgId) {}
}
