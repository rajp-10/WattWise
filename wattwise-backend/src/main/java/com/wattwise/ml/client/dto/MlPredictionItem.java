package com.wattwise.ml.client.dto;

import java.math.BigDecimal;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlPredictionItem(
        @JsonProperty("zone_id") String zoneId,
        @JsonProperty("timestamp_utc") String timestampUtc,
        @JsonProperty("expected_kwh") BigDecimal expectedKwh,
        @JsonProperty("residual_scale_kwh") BigDecimal residualScaleKwh,
        @JsonProperty("model_used") String modelUsed,
        @JsonProperty("prediction_status") String predictionStatus,
        @JsonProperty("data_quality") String dataQuality,
        @JsonProperty("data_quality_reasons") List<String> dataQualityReasons
) {
}
