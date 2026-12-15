package com.wattwise.equipment.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

import com.wattwise.common.model.AssetStatus;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record EquipmentCreateRequest(
        @NotBlank(message = "Equipment code is required")
        @Size(max = 64, message = "Equipment code cannot exceed 64 characters")
        String equipmentCode,

        @NotBlank(message = "Equipment name is required")
        @Size(max = 120, message = "Equipment name cannot exceed 120 characters")
        String equipmentName,

        @NotNull(message = "Equipment type is required")
        EquipmentType equipmentType,

        @DecimalMin(value = "0.0", message = "Rated power kW cannot be negative")
        BigDecimal ratedPowerKw,

        AssetStatus status,

        @Size(max = 120, message = "Manufacturer cannot exceed 120 characters")
        String manufacturer,

        @Size(max = 120, message = "Model number cannot exceed 120 characters")
        String modelNumber,

        LocalDate installedAt
) {
}
