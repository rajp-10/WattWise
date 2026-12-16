package com.wattwise.ml.client.dto;

import java.math.BigDecimal;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlZoneSavingsItem(
        @JsonProperty("zone_id") String zoneId,
        @JsonProperty("total_intervals") int totalIntervals,
        @JsonProperty("scoreable_intervals") int scoreableIntervals,
        @JsonProperty("excluded_intervals") int excludedIntervals,
        @JsonProperty("actual_kwh") BigDecimal actualKwh,
        @JsonProperty("expected_kwh") BigDecimal expectedKwh,
        @JsonProperty("savings_kwh") BigDecimal savingsKwh,
        @JsonProperty("savings_pct") BigDecimal savingsPct,
        @JsonProperty("uncertainty_kwh") BigDecimal uncertaintyKwh,
        @JsonProperty("lower_bound_kwh") BigDecimal lowerBoundKwh,
        @JsonProperty("upper_bound_kwh") BigDecimal upperBoundKwh,
        @JsonProperty("fractional_savings_uncertainty_pct") BigDecimal fractionalSavingsUncertaintyPct,
        @JsonProperty("confidence_level") BigDecimal confidenceLevel,
        String status,
        String summary
) {
}
