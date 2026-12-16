package com.wattwise.recommendation.dto;

import java.time.Instant;
import java.util.UUID;

public record RecommendationAuditResponse(
        UUID auditId,
        UUID recommendationId,
        String orgId,
        UUID actorUserId,
        String action,
        RecommendationStatus previousStatus,
        RecommendationStatus newStatus,
        String reason,
        String correlationId,
        Instant createdAt
) {
}
