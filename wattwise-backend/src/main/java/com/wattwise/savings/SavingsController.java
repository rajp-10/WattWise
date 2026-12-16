package com.wattwise.savings;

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
import com.wattwise.savings.dto.SavingsVerificationResponse;
import com.wattwise.savings.dto.SavingsVerifyRequest;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1")
public class SavingsController {

    private final SavingsService service;

    public SavingsController(SavingsService service) {
        this.service = service;
    }

    @PostMapping("/buildings/{buildingId}/savings/verify")
    public SavingsVerificationResponse verifySavings(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @Valid @RequestBody SavingsVerifyRequest request
    ) {
        return service.verifySavings(jwt.getSubject(), buildingId, request);
    }

    @GetMapping("/buildings/{buildingId}/savings")
    public PageResponse<SavingsVerificationResponse> listForBuilding(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.listForBuilding(jwt.getSubject(), buildingId, page, size);
    }

    @GetMapping("/savings/{verificationId}")
    public SavingsVerificationResponse getById(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID verificationId
    ) {
        return service.getById(jwt.getSubject(), verificationId);
    }
}
