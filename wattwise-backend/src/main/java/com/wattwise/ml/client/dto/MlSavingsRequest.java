package com.wattwise.ml.client.dto;

import java.math.BigDecimal;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MlSavingsRequest(
        List<ReadingInput> readings,
        @JsonProperty("confidence_level") BigDecimal confidenceLevel,
        @JsonProperty("min_scoreable_intervals") Integer minScoreableIntervals,
        @JsonProperty("autocorrelation_rho") BigDecimal autocorrelationRho
) {
}
