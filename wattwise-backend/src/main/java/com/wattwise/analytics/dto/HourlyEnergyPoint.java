package com.wattwise.analytics.dto;

import java.math.BigDecimal;
import java.time.Instant;

public record HourlyEnergyPoint(
        Instant timestampUtc,
        BigDecimal totalEnergyKwh,
        BigDecimal avgEnergyKwh,
        long readingCount,
        BigDecimal avgOccupancy
) {
}
