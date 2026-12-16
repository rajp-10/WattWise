package com.wattwise.ml.dto;

import java.util.List;
import java.util.Map;

public record MlAnomalyRunResponse(
        String requestId,
        String modelVersion,
        String dataClassification,
        int totalReadingsSent,
        int persistedCount,
        int skippedDuplicates,
        int skippedInvalidCount,
        int confirmedAnomaliesCount,
        int candidateAnomaliesCount,
        Map<String, Object> summary,
        List<PersistedAnomalyResponse> persistedAnomalies
) {
}
