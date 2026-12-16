package com.wattwise.ml.dto;

import java.time.Instant;

public record MlRunRequest(
        String zoneId,
        Instant from,
        Instant to
) {
}
