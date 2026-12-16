package com.wattwise.ml.client.dto;

import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlValidateResponse(
        @JsonProperty("request_id") String requestId,
        @JsonProperty("is_clean") boolean isClean,
        Map<String, Object> summary,
        @JsonProperty("dataset_issues") List<Map<String, Object>> datasetIssues
) {
}
