package com.wattwise.equipment;

import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.wattwise.equipment.dto.EquipmentCreateRequest;
import com.wattwise.equipment.dto.EquipmentResponse;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/zones/{zoneId}/equipment")
public class EquipmentController {

    private final EquipmentService service;

    public EquipmentController(EquipmentService service) {
        this.service = service;
    }

    @PostMapping
    public EquipmentResponse create(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String zoneId,
            @Valid @RequestBody EquipmentCreateRequest request
    ) {
        return service.create(jwt.getSubject(), zoneId, request);
    }

    @GetMapping
    public List<EquipmentResponse> listByZone(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String zoneId
    ) {
        return service.listByZone(jwt.getSubject(), zoneId);
    }
}
