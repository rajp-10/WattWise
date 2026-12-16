package com.wattwise.command.dto;

import java.time.Instant;
import java.util.UUID;

public record EquipmentCommandAuditResponse(
        UUID auditId,
        UUID commandId,
        String orgId,
        UUID actorUserId,
        String action,
        CommandStatus previousStatus,
        CommandStatus newStatus,
        String details,
        String correlationId,
        Instant createdAt
) {
}
