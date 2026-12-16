package com.wattwise.savings.dto;

import java.math.BigDecimal;
import java.time.Instant;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

public record SavingsVerifyRequest(
        String interventionId,
        Instant baselineStartUtc,
        Instant baselineEndUtc,

        @NotNull(message = "Reporting start timestamp is required")
        Instant reportingStartUtc,

        @NotNull(message = "Reporting end timestamp is required")
        Instant reportingEndUtc,

        @DecimalMin(value = "0.50", message = "Confidence level must be >= 0.50")
        @DecimalMax(value = "0.9989", message = "Confidence level must be < 0.999")
        BigDecimal confidenceLevel,

        @Min(value = 1, message = "minScoreableIntervals must be >= 1")
        Integer minScoreableIntervals,

        @DecimalMin(value = "0.0", message = "autocorrelationRho must be >= 0.0")
        @DecimalMax(value = "0.90", message = "autocorrelationRho must be <= 0.90")
        BigDecimal autocorrelationRho,

        @DecimalMin(value = "0.0001", message = "Tariff per kWh must be positive when provided")
        BigDecimal tariffPerKwh,

        @Pattern(regexp = "^[A-Z]{3}$", message = "Currency code must be a 3-letter ISO code")
        String currencyCode
) {
}
