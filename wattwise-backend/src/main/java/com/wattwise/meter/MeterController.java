package com.wattwise.meter;

import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.wattwise.meter.dto.MeterCreateRequest;
import com.wattwise.meter.dto.MeterResponse;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/buildings/{buildingId}/meters")
public class MeterController {

    private final MeterService service;

    public MeterController(MeterService service) {
        this.service = service;
    }

    @PostMapping
    public MeterResponse create(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @Valid @RequestBody MeterCreateRequest request
    ) {
        return service.create(jwt.getSubject(), buildingId, request);
    }

    @GetMapping
    public List<MeterResponse> listByBuilding(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId
    ) {
        return service.listByBuilding(jwt.getSubject(), buildingId);
    }
}
