package com.wattwise.ml.client;

import java.net.SocketTimeoutException;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import com.wattwise.ml.client.dto.MlAnomalyOptions;
import com.wattwise.ml.client.dto.MlAnomalyRequest;
import com.wattwise.ml.client.dto.MlAnomalyResponse;
import com.wattwise.ml.client.dto.MlHealthResponse;
import com.wattwise.ml.client.dto.MlPredictRequest;
import com.wattwise.ml.client.dto.MlPredictResponse;
import com.wattwise.ml.client.dto.MlSavingsRequest;
import com.wattwise.ml.client.dto.MlSavingsResponse;
import com.wattwise.ml.client.dto.MlValidateRequest;
import com.wattwise.ml.client.dto.MlValidateResponse;
import com.wattwise.ml.client.dto.ReadingInput;

@Component
public class MlServiceClient {

    public static final int MAX_BATCH_SIZE = 20_000;
    private static final String REQUEST_ID_HEADER = "X-Request-ID";
    private static final Logger log = LoggerFactory.getLogger(MlServiceClient.class);

    private final RestClient restClient;

    @Autowired
    public MlServiceClient(MlServiceProperties properties) {
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout((int) properties.connectTimeout().toMillis());
        requestFactory.setReadTimeout((int) properties.readTimeout().toMillis());

        this.restClient = RestClient.builder()
                .baseUrl(properties.baseUrl())
                .requestFactory(requestFactory)
                .build();
    }

    public MlServiceClient(RestClient restClient) {
        this.restClient = restClient;
    }

    public record MlCallResult<T>(T body, String requestId) {}

    public MlCallResult<MlHealthResponse> getHealth() {
        String requestId = resolveRequestId();
        return executeGet("/health", requestId, new ParameterizedTypeReference<>() {});
    }

    public MlCallResult<Map<String, Object>> getModelInfo() {
        String requestId = resolveRequestId();
        return executeGet("/model/info", requestId, new ParameterizedTypeReference<>() {});
    }

    public MlCallResult<MlValidateResponse> validate(List<ReadingInput> readings) {
        validateBatch(readings);
        String requestId = resolveRequestId();
        MlCallResult<MlValidateResponse> res = executePost(
                "/validate",
                new MlValidateRequest(readings),
                requestId,
                MlValidateResponse.class
        );
        String resolvedId = nonBlank(res.body().requestId(), res.requestId());
        return new MlCallResult<>(res.body(), resolvedId);
    }

    public MlCallResult<MlPredictResponse> predict(List<ReadingInput> readings) {
        validateBatch(readings);
        String requestId = resolveRequestId();
        MlCallResult<MlPredictResponse> res = executePost(
                "/predict",
                new MlPredictRequest(readings),
                requestId,
                MlPredictResponse.class
        );
        String resolvedId = nonBlank(res.body().requestId(), res.requestId());
        return new MlCallResult<>(res.body(), resolvedId);
    }

    public MlCallResult<MlAnomalyResponse> detectAnomalies(
            List<ReadingInput> readings,
            MlAnomalyOptions options,
            boolean withEvidence
    ) {
        validateBatch(readings);
        String requestId = resolveRequestId();
        MlCallResult<MlAnomalyResponse> res = executePost(
                "/anomalies",
                new MlAnomalyRequest(readings, options, withEvidence),
                requestId,
                MlAnomalyResponse.class
        );
        String resolvedId = nonBlank(res.body().requestId(), res.requestId());
        return new MlCallResult<>(res.body(), resolvedId);
    }

    public MlCallResult<MlSavingsResponse> verifySavings(MlSavingsRequest request) {
        validateBatch(request.readings());
        String requestId = resolveRequestId();
        MlCallResult<MlSavingsResponse> res = executePost(
                "/savings",
                request,
                requestId,
                MlSavingsResponse.class
        );
        String resolvedId = nonBlank(res.body().requestId(), res.requestId());
        return new MlCallResult<>(res.body(), resolvedId);
    }

    private <T> MlCallResult<T> executeGet(
            String path,
            String requestId,
            ParameterizedTypeReference<T> typeRef
    ) {
        try {
            ResponseEntity<T> response = restClient.get()
                    .uri(path)
                    .header(REQUEST_ID_HEADER, requestId)
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .toEntity(typeRef);

            T body = response.getBody();
            if (body == null) {
                throw new MlServiceException(
                        HttpStatus.BAD_GATEWAY,
                        "ML_INVALID_RESPONSE",
                        "ML service returned an empty response"
                );
            }
            String returnedId = nonBlank(response.getHeaders().getFirst(REQUEST_ID_HEADER), requestId);
            return new MlCallResult<>(body, returnedId);
        } catch (MlServiceException ex) {
            throw ex;
        } catch (RestClientResponseException ex) {
            log.warn("ML service GET {} returned status {}", path, ex.getStatusCode().value());
            throw new MlServiceException(
                    HttpStatus.BAD_GATEWAY,
                    "ML_SERVICE_ERROR",
                    "ML service returned an error response (" + ex.getStatusCode().value() + ")"
            );
        } catch (ResourceAccessException ex) {
            throw translateResourceAccess(path, ex);
        } catch (RestClientException ex) {
            log.warn("ML service GET {} failed with invalid response: {}", path, ex.getMessage());
            throw new MlServiceException(
                    HttpStatus.BAD_GATEWAY,
                    "ML_INVALID_RESPONSE",
                    "ML service returned an invalid response"
            );
        }
    }

    private <T> MlCallResult<T> executePost(
            String path,
            Object payload,
            String requestId,
            Class<T> responseType
    ) {
        try {
            ResponseEntity<T> response = restClient.post()
                    .uri(path)
                    .header(REQUEST_ID_HEADER, requestId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .toEntity(responseType);

            T body = response.getBody();
            if (body == null) {
                throw new MlServiceException(
                        HttpStatus.BAD_GATEWAY,
                        "ML_INVALID_RESPONSE",
                        "ML service returned an empty response"
                );
            }
            String returnedId = nonBlank(response.getHeaders().getFirst(REQUEST_ID_HEADER), requestId);
            return new MlCallResult<>(body, returnedId);
        } catch (MlServiceException ex) {
            throw ex;
        } catch (RestClientResponseException ex) {
            log.warn("ML service POST {} returned status {}", path, ex.getStatusCode().value());
            throw new MlServiceException(
                    HttpStatus.BAD_GATEWAY,
                    "ML_SERVICE_ERROR",
                    "ML service returned an error response (" + ex.getStatusCode().value() + ")"
            );
        } catch (ResourceAccessException ex) {
            throw translateResourceAccess(path, ex);
        } catch (RestClientException ex) {
            log.warn("ML service POST {} failed with invalid response: {}", path, ex.getMessage());
            throw new MlServiceException(
                    HttpStatus.BAD_GATEWAY,
                    "ML_INVALID_RESPONSE",
                    "ML service returned an invalid response"
            );
        }
    }

    private MlServiceException translateResourceAccess(String path, ResourceAccessException ex) {
        Throwable cause = ex.getCause();
        while (cause != null) {
            if (cause instanceof SocketTimeoutException) {
                log.warn("ML service request to {} timed out", path);
                return new MlServiceException(
                        HttpStatus.GATEWAY_TIMEOUT,
                        "ML_SERVICE_TIMEOUT",
                        "ML service request timed out"
                );
            }
            cause = cause.getCause();
        }
        log.warn("ML service unavailable for {}: {}", path, ex.getMessage());
        return new MlServiceException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "ML_SERVICE_UNAVAILABLE",
                "ML service is currently unavailable"
        );
    }

    private void validateBatch(List<ReadingInput> readings) {
        if (readings == null || readings.isEmpty()) {
            throw new IllegalArgumentException("At least one reading is required for ML processing");
        }
        if (readings.size() > MAX_BATCH_SIZE) {
            throw new IllegalArgumentException(
                    "ML batch size cannot exceed " + MAX_BATCH_SIZE + " readings"
            );
        }
    }

    private String resolveRequestId() {
        String cid = MDC.get("correlationId");
        return (cid != null && !cid.isBlank()) ? cid : UUID.randomUUID().toString();
    }

    private String nonBlank(String preferred, String fallback) {
        return (preferred != null && !preferred.isBlank()) ? preferred : fallback;
    }
}
