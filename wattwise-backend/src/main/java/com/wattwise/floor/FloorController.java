package com.wattwise.floor;

import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.wattwise.floor.dto.FloorCreateRequest;
import com.wattwise.floor.dto.FloorResponse;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/buildings/{buildingId}/floors")
public class FloorController {

    private final FloorService service;

    public FloorController(FloorService service) {
        this.service = service;
    }

    @PostMapping
    public FloorResponse create(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @Valid @RequestBody FloorCreateRequest request
    ) {
        return service.create(jwt.getSubject(), buildingId, request);
    }

    @GetMapping
    public List<FloorResponse> listByBuilding(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId
    ) {
        return service.listByBuilding(jwt.getSubject(), buildingId);
    }
}
