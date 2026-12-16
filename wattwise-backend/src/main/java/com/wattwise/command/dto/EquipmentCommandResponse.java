package com.wattwise.command.dto;

import java.time.Instant;
import java.util.UUID;

public record EquipmentCommandResponse(
        UUID commandId,
        String orgId,
        String buildingId,
        String zoneId,
        UUID equipmentId,
        UUID recommendationId,
        String policyId,
        CommandAction commandAction,
        String commandPayload,
        CommandStatus status,
        boolean isSimulated,
        UUID initiatedBy,
        Instant createdAt,
        Instant executedAt,
        String resultSummary,
        String failureReason,
        String correlationId
) {
}
