package com.wattwise.recommendation.dto;

import java.util.List;

public record RecommendationGenerationResponse(
        int evaluatedAnomaliesCount,
        int createdCount,
        int skippedDuplicateCount,
        int unmappedAnomaliesCount,
        List<RecommendationResponse> createdRecommendations
) {
}
