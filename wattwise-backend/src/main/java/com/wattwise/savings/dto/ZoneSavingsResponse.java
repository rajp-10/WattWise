package com.wattwise.savings.dto;

import java.math.BigDecimal;
import java.util.UUID;

public record ZoneSavingsResponse(
        UUID zoneVerificationId,
        String zoneId,
        int totalIntervals,
        int scoreableIntervals,
        int excludedIntervals,
        BigDecimal actualKwh,
        BigDecimal expectedKwh,
        BigDecimal savingsKwh,
        BigDecimal savingsPct,
        BigDecimal uncertaintyKwh,
        BigDecimal lowerBoundKwh,
        BigDecimal upperBoundKwh,
        BigDecimal fractionalSavingsUncertaintyPct,
        BigDecimal estimatedCostSavings,
        String status,
        String summary
) {
}
