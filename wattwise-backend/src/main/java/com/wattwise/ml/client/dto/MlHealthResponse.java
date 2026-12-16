package com.wattwise.ml.client.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlHealthResponse(
        String status,
        @JsonProperty("model_loaded") boolean modelLoaded,
        @JsonProperty("model_version") String modelVersion,
        @JsonProperty("data_classification") String dataClassification,
        List<String> zones
) {
}
