package com.wattwise.analytics.dto;

import java.math.BigDecimal;
import java.time.Instant;

public record BuildingEnergySummary(
        String buildingId,
        String buildingName,
        String timezone,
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
