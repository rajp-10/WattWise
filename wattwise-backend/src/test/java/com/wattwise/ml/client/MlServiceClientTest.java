package com.wattwise.ml.client;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.util.Collections;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import com.wattwise.ml.client.MlServiceClient.MlCallResult;
import com.wattwise.ml.client.dto.MlHealthResponse;
import com.wattwise.ml.client.dto.MlPredictResponse;
import com.wattwise.ml.client.dto.ReadingInput;

class MlServiceClientTest {

    private MockRestServiceServer mockServer;
    private MlServiceClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl("http://localhost:8000");
        mockServer = MockRestServiceServer.bindTo(builder).build();
        client = new MlServiceClient(builder.build());
    }

    @AfterEach
    void tearDown() {
        MDC.clear();
    }

    @Test
    void forwardsCorrelationIdAndMapsHealthSuccess() {
        MDC.put("correlationId", "cid-health-123");
        mockServer.expect(requestTo("http://localhost:8000/health"))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header("X-Request-ID", "cid-health-123"))
                .andRespond(withSuccess(
                        """
                        {
                          "status": "ok",
                          "model_loaded": true,
                          "model_version": "1.0.0",
                          "data_classification": "SYNTHETIC_SIMULATED_DATA",
                          "zones": ["ZONE-LAB-101"]
                        }
                        """,
                        MediaType.APPLICATION_JSON
                ));

        MlCallResult<MlHealthResponse> result = client.getHealth();
        assertEquals("ok", result.body().status());
        assertTrue(result.body().modelLoaded());
        assertEquals("1.0.0", result.body().modelVersion());
        assertEquals("cid-health-123", result.requestId());
        mockServer.verify();
    }

    @Test
    void serializesNullOccupancyExplicitlyAndHandlesNullExpectedKwh() {
        MDC.put("correlationId", "cid-pred-456");
        mockServer.expect(requestTo("http://localhost:8000/predict"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("X-Request-ID", "cid-pred-456"))
                .andExpect(jsonPath("$.readings[0].occupancy_count").value((Object) null))
                .andRespond(withSuccess(
                        """
                        {
                          "request_id": "ml-req-999",
                          "model_version": "1.0.0",
                          "data_classification": "SYNTHETIC_SIMULATED_DATA",
                          "count": 1,
                          "predictions": [
                            {
                              "zone_id": "ZONE-LAB-101",
                              "timestamp_utc": "2025-01-01T05:30:00Z",
                              "expected_kwh": null,
                              "residual_scale_kwh": null,
                              "model_used": "none",
                              "prediction_status": "SKIPPED_INVALID_INPUT",
                              "data_quality": "MISSING",
                              "data_quality_reasons": ["occupancy_count is null"]
                            }
                          ]
                        }
                        """,
                        MediaType.APPLICATION_JSON
                ));

        ReadingInput input = new ReadingInput(
                "ZONE-LAB-101",
                "2025-01-01T05:30:00Z",
                60,
                null,
                null,
                BigDecimal.valueOf(22.0),
                BigDecimal.valueOf(50.0),
                false,
                "OCCUPIED_OPERATING",
                "OFF",
                "OFF",
                "OFF",
                null,
                BigDecimal.valueOf(23.0),
                "MISSING_METER_READ"
        );

        MlCallResult<MlPredictResponse> res = client.predict(List.of(input));
        assertEquals("ml-req-999", res.requestId());
        assertNull(res.body().predictions().get(0).expectedKwh());
        assertEquals("SKIPPED_INVALID_INPUT", res.body().predictions().get(0).predictionStatus());
        mockServer.verify();
    }

    @Test
    void translatesConnectionFailureTo503() {
        mockServer.expect(requestTo("http://localhost:8000/health"))
                .andRespond(request -> {
                    throw new ConnectException("Connection refused");
                });

        MlServiceException ex = assertThrows(MlServiceException.class, () -> client.getHealth());
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatus());
        assertEquals("ML_SERVICE_UNAVAILABLE", ex.getErrorCode());
    }

    @Test
    void translatesSocketTimeoutTo504() {
        mockServer.expect(requestTo("http://localhost:8000/health"))
                .andRespond(request -> {
                    throw new SocketTimeoutException("Read timed out");
                });

        MlServiceException ex = assertThrows(MlServiceException.class, () -> client.getHealth());
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, ex.getStatus());
        assertEquals("ML_SERVICE_TIMEOUT", ex.getErrorCode());
    }

    @Test
    void translatesServerErrorAndMalformedJsonTo502() {
        mockServer.expect(requestTo("http://localhost:8000/health"))
                .andRespond(withServerError());

        MlServiceException ex500 = assertThrows(MlServiceException.class, () -> client.getHealth());
        assertEquals(HttpStatus.BAD_GATEWAY, ex500.getStatus());

        mockServer.reset();
        mockServer.expect(requestTo("http://localhost:8000/health"))
                .andRespond(withSuccess("not-valid-json", MediaType.APPLICATION_JSON));

        MlServiceException exJson = assertThrows(MlServiceException.class, () -> client.getHealth());
        assertEquals(HttpStatus.BAD_GATEWAY, exJson.getStatus());
    }

    @Test
    void rejectsBatchExceedingMaxSize() {
        ReadingInput sample = new ReadingInput(
                "ZONE-LAB-101", "2025-01-01T00:00:00Z", 60,
                BigDecimal.ONE, 1, BigDecimal.TEN, null, false,
                null, null, null, null, null, null, "VALID"
        );
        List<ReadingInput> oversized = Collections.nCopies(MlServiceClient.MAX_BATCH_SIZE + 1, sample);

        assertThrows(IllegalArgumentException.class, () -> client.predict(oversized));
    }
}
