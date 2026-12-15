package com.wattwise.analytics.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

public record DailyEnergyPoint(
        LocalDate date,
        BigDecimal totalEnergyKwh,
        BigDecimal avgEnergyKwh,
        long readingCount,
        BigDecimal avgOccupancy
) {
}
