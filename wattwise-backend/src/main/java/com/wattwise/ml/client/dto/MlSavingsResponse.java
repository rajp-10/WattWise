package com.wattwise.ml.client.dto;

import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlSavingsResponse(
        @JsonProperty("request_id") String requestId,
        @JsonProperty("model_version") String modelVersion,
        @JsonProperty("data_classification") String dataClassification,
        @JsonProperty("dataset_issues") List<Map<String, Object>> datasetIssues,
        Map<String, Object> portfolio,
        List<MlZoneSavingsItem> zones
) {
}
