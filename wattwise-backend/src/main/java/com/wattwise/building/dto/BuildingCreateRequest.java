
package com.wattwise.building.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record BuildingCreateRequest(

        @NotBlank(message = "Building name is required")
        @Size(max = 120, message = "Building name cannot exceed 120 characters")
        String buildingName,

        @NotBlank(message = "Timezone is required")
        @Size(max = 64, message = "Timezone cannot exceed 64 characters")
        String timezone

) {
}

