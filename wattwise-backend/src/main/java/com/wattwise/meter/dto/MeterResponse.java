package com.wattwise.meter.dto;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import com.wattwise.common.model.AssetStatus;

public record MeterResponse(
        UUID meterId,
        String orgId,
        String buildingId,
        String zoneId,
        String meterCode,
        String meterName,
        MeterType meterType,
        MeasurementUnit measurementUnit,
        AssetStatus status,
        LocalDate installedAt,
        Instant createdAt
) {
}
