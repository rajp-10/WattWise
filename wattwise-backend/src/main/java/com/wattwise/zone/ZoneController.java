package com.wattwise.zone;

import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.wattwise.zone.dto.ZoneCreateRequest;
import com.wattwise.zone.dto.ZoneResponse;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/buildings/{buildingId}/zones")
public class ZoneController {

    private final ZoneService service;

    public ZoneController(ZoneService service) {
        this.service = service;
    }

    @PostMapping
    public ZoneResponse create(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @Valid @RequestBody ZoneCreateRequest request
    ) {
        return service.create(jwt.getSubject(), buildingId, request);
    }

    @GetMapping
    public List<ZoneResponse> listByBuilding(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId
    ) {
        return service.listByBuilding(jwt.getSubject(), buildingId);
    }
}
