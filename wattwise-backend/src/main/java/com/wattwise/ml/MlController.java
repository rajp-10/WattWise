package com.wattwise.ml;

import java.time.Instant;
import java.util.Map;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.wattwise.common.response.PageResponse;
import com.wattwise.ml.client.dto.MlHealthResponse;
import com.wattwise.ml.client.dto.MlValidateResponse;
import com.wattwise.ml.dto.MlAnomalyRunRequest;
import com.wattwise.ml.dto.MlAnomalyRunResponse;
import com.wattwise.ml.dto.MlPredictRunResponse;
import com.wattwise.ml.dto.MlRunRequest;
import com.wattwise.ml.dto.PersistedAnomalyResponse;
import com.wattwise.ml.dto.PersistedPredictionResponse;

@RestController
@RequestMapping("/api/v1")
public class MlController {

    private final MlIntegrationService service;

    public MlController(MlIntegrationService service) {
        this.service = service;
    }

    @GetMapping("/ml/health")
    public MlHealthResponse health() {
        return service.getHealth();
    }

    @GetMapping("/ml/model-info")
    public Map<String, Object> modelInfo() {
        return service.getModelInfo();
    }

    @PostMapping("/buildings/{buildingId}/ml/validate")
    public MlValidateResponse validate(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestBody(required = false) MlRunRequest request
    ) {
        return service.validateBuildingReadings(jwt.getSubject(), buildingId, request);
    }

    @PostMapping("/buildings/{buildingId}/ml/predict")
    public MlPredictRunResponse predict(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestBody(required = false) MlRunRequest request
    ) {
        return service.runPredictions(jwt.getSubject(), buildingId, request);
    }

    @PostMapping("/buildings/{buildingId}/ml/anomalies")
    public MlAnomalyRunResponse detectAnomalies(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestBody(required = false) MlAnomalyRunRequest request
    ) {
        return service.runAnomalyDetection(jwt.getSubject(), buildingId, request);
    }

    @GetMapping("/buildings/{buildingId}/ml/predictions")
    public PageResponse<PersistedPredictionResponse> listPredictions(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.listPredictions(jwt.getSubject(), buildingId, zoneId, from, to, page, size);
    }

    @GetMapping("/buildings/{buildingId}/ml/anomalies")
    public PageResponse<PersistedAnomalyResponse> listAnomalies(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.listAnomalies(jwt.getSubject(), buildingId, zoneId, status, from, to, page, size);
    }
}
