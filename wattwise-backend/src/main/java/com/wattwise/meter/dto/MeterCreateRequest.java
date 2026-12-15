package com.wattwise.meter.dto;

import java.time.LocalDate;

import com.wattwise.common.model.AssetStatus;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record MeterCreateRequest(
        @Size(max = 64, message = "Zone ID cannot exceed 64 characters")
        String zoneId,

        @NotBlank(message = "Meter code is required")
        @Size(max = 64, message = "Meter code cannot exceed 64 characters")
        String meterCode,

        @NotBlank(message = "Meter name is required")
        @Size(max = 120, message = "Meter name cannot exceed 120 characters")
        String meterName,

        @NotNull(message = "Meter type is required")
        MeterType meterType,

        MeasurementUnit measurementUnit,

        AssetStatus status,

        LocalDate installedAt
) {
}
