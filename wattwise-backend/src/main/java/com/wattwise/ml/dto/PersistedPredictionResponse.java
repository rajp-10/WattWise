package com.wattwise.ml.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record PersistedPredictionResponse(
        UUID predictionId,
        String orgId,
        String buildingId,
        String zoneId,
        Instant timestampUtc,
        BigDecimal actualEnergyKwh,
        BigDecimal expectedKwh,
        BigDecimal residualScaleKwh,
        String modelUsed,
        String modelVersion,
        String predictionStatus,
        String dataQuality,
        List<String> dataQualityReasons,
        String requestId,
        Instant processedAt
) {
}
