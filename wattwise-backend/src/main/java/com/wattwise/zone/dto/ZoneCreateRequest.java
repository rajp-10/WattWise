package com.wattwise.zone.dto;

import java.math.BigDecimal;
import java.time.LocalTime;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ZoneCreateRequest(
        @NotBlank(message = "Zone name is required")
        @Size(max = 120, message = "Zone name cannot exceed 120 characters")
        String zoneName,

        @NotNull(message = "Zone type is required")
        ZoneType zoneType,

        UUID floorId,

        Short floorNumber,

        @NotNull(message = "Floor area is required")
        @DecimalMin(value = "0.0", inclusive = false, message = "Floor area must be greater than 0")
        BigDecimal floorAreaSqm,

        @NotNull(message = "Max occupancy is required")
        @Min(value = 0, message = "Max occupancy cannot be negative")
        Integer maxOccupancy,

        @NotNull(message = "Rated HVAC kW is required")
        @DecimalMin(value = "0.0", message = "Rated HVAC kW cannot be negative")
        BigDecimal ratedHvacKw,

        @NotNull(message = "Rated lighting kW is required")
        @DecimalMin(value = "0.0", message = "Rated lighting kW cannot be negative")
        BigDecimal ratedLightingKw,

        @NotNull(message = "Rated equipment kW is required")
        @DecimalMin(value = "0.0", message = "Rated equipment kW cannot be negative")
        BigDecimal ratedEquipmentKw,

        LocalTime scheduledOpenLocal,

        LocalTime scheduledCloseLocal
) {
}
