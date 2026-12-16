package com.wattwise.ml.client.dto;

import java.math.BigDecimal;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

public record ReadingInput(
        @JsonProperty("zone_id") String zoneId,
        @JsonProperty("timestamp_utc") String timestampUtc,
        @JsonProperty("interval_minutes") int intervalMinutes,
        @JsonInclude(JsonInclude.Include.ALWAYS)
        @JsonProperty("energy_kwh") BigDecimal energyKwh,
        @JsonInclude(JsonInclude.Include.ALWAYS)
        @JsonProperty("occupancy_count") Integer occupancyCount,
        @JsonInclude(JsonInclude.Include.ALWAYS)
        @JsonProperty("outdoor_temp_c") BigDecimal outdoorTempC,
        @JsonInclude(JsonInclude.Include.ALWAYS)
        @JsonProperty("outdoor_humidity_pct") BigDecimal outdoorHumidityPct,
        @JsonProperty("is_holiday") boolean isHoliday,
        @JsonProperty("schedule_state") String scheduleState,
        @JsonProperty("hvac_mode") String hvacMode,
        @JsonProperty("equipment_state") String equipmentState,
        @JsonProperty("lighting_state") String lightingState,
        @JsonProperty("indoor_temp_c") BigDecimal indoorTempC,
        @JsonProperty("setpoint_temp_c") BigDecimal setpointTempC,
        @JsonProperty("data_quality_flag") String dataQualityFlag
) {
}
