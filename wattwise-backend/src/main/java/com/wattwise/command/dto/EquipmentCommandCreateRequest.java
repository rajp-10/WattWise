package com.wattwise.command.dto;

import java.util.UUID;

import jakarta.validation.constraints.NotNull;

public record EquipmentCommandCreateRequest(
        @NotNull(message = "Equipment ID is required")
        UUID equipmentId,

        @NotNull(message = "Command action is required")
        CommandAction commandAction
) {
}
