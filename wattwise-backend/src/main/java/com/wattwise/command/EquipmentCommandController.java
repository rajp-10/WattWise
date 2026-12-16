package com.wattwise.command;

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

import com.wattwise.command.dto.CommandStatus;
import com.wattwise.command.dto.EquipmentCommandAuditResponse;
import com.wattwise.command.dto.EquipmentCommandCreateRequest;
import com.wattwise.command.dto.EquipmentCommandResponse;
import com.wattwise.common.response.PageResponse;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1")
public class EquipmentCommandController {

    private final EquipmentCommandService service;

    public EquipmentCommandController(EquipmentCommandService service) {
        this.service = service;
    }

    @PostMapping("/recommendations/{recommendationId}/commands")
    public EquipmentCommandResponse createCommand(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID recommendationId,
            @Valid @RequestBody EquipmentCommandCreateRequest request
    ) {
        return service.createCommand(jwt.getSubject(), recommendationId, request);
    }

    @PostMapping("/commands/{commandId}/simulate")
    public EquipmentCommandResponse simulate(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID commandId
    ) {
        return service.simulate(jwt.getSubject(), commandId);
    }

    @GetMapping("/buildings/{buildingId}/commands")
    public PageResponse<EquipmentCommandResponse> listForBuilding(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) CommandStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.listForBuilding(jwt.getSubject(), buildingId, zoneId, status, page, size);
    }

    @GetMapping("/commands/{commandId}")
    public EquipmentCommandResponse getById(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID commandId
    ) {
        return service.getById(jwt.getSubject(), commandId);
    }

    @GetMapping("/commands/{commandId}/audit")
    public List<EquipmentCommandAuditResponse> auditHistory(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID commandId
    ) {
        return service.getAuditHistory(jwt.getSubject(), commandId);
    }
}
