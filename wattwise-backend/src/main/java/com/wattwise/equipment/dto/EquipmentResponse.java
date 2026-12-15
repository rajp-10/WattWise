package com.wattwise.equipment.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import com.wattwise.common.model.AssetStatus;

public record EquipmentResponse(
        UUID equipmentId,
        String orgId,
        String buildingId,
        String zoneId,
        String equipmentCode,
        String equipmentName,
        EquipmentType equipmentType,
        BigDecimal ratedPowerKw,
        AssetStatus status,
        String manufacturer,
        String modelNumber,
        LocalDate installedAt,
        Instant createdAt
) {
}
