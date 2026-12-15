package com.wattwise.building;

import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.wattwise.building.dto.BuildingCreateRequest;
import com.wattwise.building.dto.BuildingResponse;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1")
public class BuildingController {

    private final BuildingService service;

    public BuildingController(BuildingService service) {
        this.service = service;
    }

    @PostMapping("/organizations/{orgId}/buildings")
    public BuildingResponse create(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String orgId,
            @Valid @RequestBody BuildingCreateRequest request
    ) {
        return service.create(jwt.getSubject(), orgId, request);
    }

    @GetMapping("/organizations/{orgId}/buildings")
    public List<BuildingResponse> listByOrganization(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String orgId
    ) {
        return service.listByOrganization(jwt.getSubject(), orgId);
    }

    @GetMapping("/buildings/{buildingId}")
    public BuildingResponse getById(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId
    ) {
        return service.getById(jwt.getSubject(), buildingId);
    }
}
