package com.wattwise.ml.client.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlPredictResponse(
        @JsonProperty("request_id") String requestId,
        @JsonProperty("model_version") String modelVersion,
        @JsonProperty("data_classification") String dataClassification,
        int count,
        List<MlPredictionItem> predictions
) {
}
