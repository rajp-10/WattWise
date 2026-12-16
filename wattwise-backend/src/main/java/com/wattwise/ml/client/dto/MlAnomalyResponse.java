package com.wattwise.ml.client.dto;

import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlAnomalyResponse(
        @JsonProperty("request_id") String requestId,
        @JsonProperty("model_version") String modelVersion,
        @JsonProperty("data_classification") String dataClassification,
        Map<String, Object> summary,
        @JsonProperty("dataset_issues") List<Map<String, Object>> datasetIssues,
        List<MlAnomalyItem> results
) {
}
