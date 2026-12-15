package com.wattwise.zone.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalTime;
import java.util.UUID;

public record ZoneResponse(
        String zoneId,
        String orgId,
        String buildingId,
        UUID floorId,
        String zoneName,
        ZoneType zoneType,
        Short floorNumber,
        BigDecimal floorAreaSqm,
        int maxOccupancy,
        BigDecimal ratedHvacKw,
        BigDecimal ratedLightingKw,
        BigDecimal ratedEquipmentKw,
        LocalTime scheduledOpenLocal,
        LocalTime scheduledCloseLocal,
        Instant createdAt
) {
}
