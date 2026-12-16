package com.wattwise.recommendation;

import java.util.List;
import java.util.UUID;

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
import com.wattwise.recommendation.dto.RecommendationAuditResponse;
import com.wattwise.recommendation.dto.RecommendationGenerateRequest;
import com.wattwise.recommendation.dto.RecommendationGenerationResponse;
import com.wattwise.recommendation.dto.RecommendationResponse;
import com.wattwise.recommendation.dto.RecommendationStatus;
import com.wattwise.recommendation.dto.RejectRecommendationRequest;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1")
public class RecommendationController {

    private final RecommendationService service;

    public RecommendationController(RecommendationService service) {
        this.service = service;
    }

    @PostMapping("/buildings/{buildingId}/recommendations/generate")
    public RecommendationGenerationResponse generate(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestBody(required = false) RecommendationGenerateRequest request
    ) {
        return service.generateForBuilding(jwt.getSubject(), buildingId, request);
    }

    @GetMapping("/buildings/{buildingId}/recommendations")
    public PageResponse<RecommendationResponse> listForBuilding(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) RecommendationStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.listForBuilding(jwt.getSubject(), buildingId, zoneId, status, page, size);
    }

    @GetMapping("/recommendations/{recommendationId}")
    public RecommendationResponse getById(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID recommendationId
    ) {
        return service.getById(jwt.getSubject(), recommendationId);
    }

    @PostMapping("/recommendations/{recommendationId}/approve")
    public RecommendationResponse approve(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID recommendationId
    ) {
        return service.approve(jwt.getSubject(), recommendationId);
    }

    @PostMapping("/recommendations/{recommendationId}/reject")
    public RecommendationResponse reject(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID recommendationId,
            @Valid @RequestBody RejectRecommendationRequest request
    ) {
        return service.reject(jwt.getSubject(), recommendationId, request.reason());
    }

    @GetMapping("/recommendations/{recommendationId}/audit")
    public List<RecommendationAuditResponse> auditHistory(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID recommendationId
    ) {
        return service.getAuditHistory(jwt.getSubject(), recommendationId);
    }
}
