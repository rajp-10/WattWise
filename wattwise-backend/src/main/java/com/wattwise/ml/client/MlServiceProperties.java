package com.wattwise.ml.client;

import java.time.Duration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class MlServiceProperties {

    private final String baseUrl;
    private final Duration connectTimeout;
    private final Duration readTimeout;

    public MlServiceProperties(
            @Value("${app.ml.base-url:http://localhost:8000}") String baseUrl,
            @Value("${app.ml.connect-timeout-ms:3000}") long connectTimeoutMs,
            @Value("${app.ml.read-timeout-ms:15000}") long readTimeoutMs
    ) {
        this.baseUrl = baseUrl;
        this.connectTimeout = Duration.ofMillis(connectTimeoutMs);
        this.readTimeout = Duration.ofMillis(readTimeoutMs);
    }

    public String baseUrl() {
        return baseUrl;
    }

    public Duration connectTimeout() {
        return connectTimeout;
    }

    public Duration readTimeout() {
        return readTimeout;
    }
}
