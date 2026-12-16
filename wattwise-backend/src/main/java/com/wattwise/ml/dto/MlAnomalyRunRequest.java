package com.wattwise.ml.dto;

import java.time.Instant;

import com.wattwise.ml.client.dto.MlAnomalyOptions;

public record MlAnomalyRunRequest(
        String zoneId,
        Instant from,
        Instant to,
        MlAnomalyOptions config,
        Boolean withEvidence
) {
}
