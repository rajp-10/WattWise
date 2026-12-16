package com.wattwise.ml.client.dto;

import java.math.BigDecimal;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MlAnomalyOptions(
        @JsonProperty("z_threshold") BigDecimal zThreshold,
        @JsonProperty("min_abs_residual_kwh") BigDecimal minAbsResidualKwh,
        @JsonProperty("min_rel_residual") BigDecimal minRelResidual,
        @JsonProperty("min_persistence_intervals") Integer minPersistenceIntervals,
        @JsonProperty("flag_below_expected") Boolean flagBelowExpected
) {
}
