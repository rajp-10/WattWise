package com.wattwise.recommendation.dto;

import java.time.Instant;

public record RecommendationGenerateRequest(
        String zoneId,
        Instant from,
        Instant to
) {
}
