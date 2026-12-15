package com.wattwise.analytics.dto;

import java.math.BigDecimal;
import java.time.Instant;

import com.wattwise.energy.dto.DataQualityFlag;
import com.wattwise.energy.dto.EquipmentState;
import com.wattwise.energy.dto.HvacMode;
import com.wattwise.energy.dto.LightingState;
import com.wattwise.energy.dto.ScheduleState;

public record EnergyReadingResponse(
        long readingId,
        String zoneId,
        Instant timestampUtc,
        short intervalMinutes,
        BigDecimal energyKwh,
        Integer occupancyCount,
        ScheduleState scheduleState,
        HvacMode hvacMode,
        EquipmentState equipmentState,
        LightingState lightingState,
        BigDecimal outdoorTempC,
        BigDecimal outdoorHumidityPct,
        BigDecimal indoorTempC,
        BigDecimal setpointTempC,
        boolean isHoliday,
        DataQualityFlag dataQualityFlag
) {
}
