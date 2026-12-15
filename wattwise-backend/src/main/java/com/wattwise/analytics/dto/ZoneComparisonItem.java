package com.wattwise.analytics.dto;

import java.math.BigDecimal;

import com.wattwise.zone.dto.ZoneType;

public record ZoneComparisonItem(
        String zoneId,
        String zoneName,
        ZoneType zoneType,
        BigDecimal floorAreaSqm,
        BigDecimal totalEnergyKwh,
        BigDecimal avgEnergyKwh,
        BigDecimal energyPerSqm,
        long readingCount,
        BigDecimal avgOccupancy
) {
}
