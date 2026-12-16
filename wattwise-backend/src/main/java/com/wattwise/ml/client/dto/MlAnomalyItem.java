package com.wattwise.ml.client.dto;

import java.math.BigDecimal;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonProperty;

public record MlAnomalyItem(
        @JsonProperty("zone_id") String zoneId,
        @JsonProperty("timestamp_utc") String timestampUtc,
        @JsonProperty("actual_energy_kwh") BigDecimal actualEnergyKwh,
        @JsonProperty("expected_energy_kwh") BigDecimal expectedEnergyKwh,
        @JsonProperty("residual_kwh") BigDecimal residualKwh,
        @JsonProperty("threshold_kwh") BigDecimal thresholdKwh,
        @JsonProperty("z_score") BigDecimal zScore,
        String direction,
        @JsonProperty("anomaly_status") String anomalyStatus,
        @JsonProperty("anomaly_detected") boolean anomalyDetected,
        String severity,
        @JsonProperty("persistence_intervals") int persistenceIntervals,
        @JsonProperty("data_quality") String dataQuality,
        @JsonProperty("data_quality_reasons") List<String> dataQualityReasons,
        @JsonProperty("model_used") String modelUsed,
        @JsonProperty("prediction_status") String predictionStatus,
        List<String> evidence
) {
}
