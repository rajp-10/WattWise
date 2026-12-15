package com.wattwise.analytics.dto;

import java.math.BigDecimal;
import java.time.Instant;

import com.wattwise.zone.dto.ZoneType;

public record ZoneEnergySummary(
        String zoneId,
        String zoneName,
        ZoneType zoneType,
        String buildingId,
        long readingCount,
        long validEnergyReadings,
        BigDecimal totalEnergyKwh,
        BigDecimal avgEnergyKwh,
        BigDecimal peakEnergyKwh,
        BigDecimal avgOccupancy,
        Instant firstReadingUtc,
        Instant lastReadingUtc
) {
}
