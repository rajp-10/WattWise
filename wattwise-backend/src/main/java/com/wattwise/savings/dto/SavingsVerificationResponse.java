package com.wattwise.savings.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record SavingsVerificationResponse(
        UUID verificationId,
        String orgId,
        String buildingId,
        String interventionId,
        Instant baselineStartUtc,
        Instant baselineEndUtc,
        Instant reportingStartUtc,
        Instant reportingEndUtc,
        BigDecimal confidenceLevel,
        int minScoreableIntervals,
        BigDecimal autocorrelationRho,
        BigDecimal tariffPerKwh,
        String currencyCode,
        int totalZones,
        int scoreableZones,
        int scoreableIntervals,
        BigDecimal actualKwh,
        BigDecimal expectedKwh,
        BigDecimal savingsKwh,
        BigDecimal savingsPct,
        BigDecimal uncertaintyKwh,
        BigDecimal lowerBoundKwh,
        BigDecimal upperBoundKwh,
        BigDecimal fractionalSavingsUncertaintyPct,
        BigDecimal estimatedCostSavings,
        BigDecimal costSavingsLowerBound,
        BigDecimal costSavingsUpperBound,
        String status,
        String modelVersion,
        String dataClassification,
        String requestId,
        UUID initiatedBy,
        Instant createdAt,
        List<ZoneSavingsResponse> zones
) {
}
