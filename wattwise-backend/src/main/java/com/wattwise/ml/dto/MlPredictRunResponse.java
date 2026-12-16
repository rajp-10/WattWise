package com.wattwise.ml.dto;

import java.util.List;

public record MlPredictRunResponse(
        String requestId,
        String modelVersion,
        String dataClassification,
        int totalReadingsSent,
        int persistedCount,
        int skippedDuplicates,
        int failedOrNullCount,
        List<PersistedPredictionResponse> persistedPredictions
) {
}
