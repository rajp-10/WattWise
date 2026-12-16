package com.wattwise.ml.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record PersistedAnomalyResponse(
        UUID anomalyId,
        String orgId,
        String buildingId,
        String zoneId,
        Instant timestampUtc,
        BigDecimal actualEnergyKwh,
        BigDecimal expectedEnergyKwh,
        BigDecimal residualKwh,
        BigDecimal thresholdKwh,
        BigDecimal zScore,
        String direction,
        String anomalyStatus,
        boolean anomalyDetected,
        String severity,
        int persistenceIntervals,
        String dataQuality,
        List<String> dataQualityReasons,
        String modelUsed,
        String modelVersion,
        String predictionStatus,
        List<String> evidence,
        String requestId,
        Instant processedAt
) {
}
