package com.wattwise.recommendation.dto;

import java.time.Instant;
import java.util.UUID;

public record RecommendationResponse(
        UUID recommendationId,
        String orgId,
        String buildingId,
        String zoneId,
        UUID anomalyId,
        String policyId,
        String title,
        String description,
        String reason,
        String actionSummary,
        String expectedBenefit,
        RecommendationStatus status,
        Instant createdAt,
        UUID reviewedBy,
        Instant reviewedAt,
        String rejectionReason
) {
}
