package com.wattwise.floor.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record FloorCreateRequest(
        @NotNull(message = "Floor number is required")
        Short floorNumber,

        @NotBlank(message = "Floor name is required")
        @Size(max = 120, message = "Floor name cannot exceed 120 characters")
        String floorName
) {
}
