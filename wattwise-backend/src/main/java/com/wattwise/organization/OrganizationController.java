package com.wattwise.organization;

import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/v1/organizations")
public class OrganizationController {

    private final OrganizationService service;

    public OrganizationController(OrganizationService service) {
        this.service = service;
    }

    public record CreateOrganizationRequest(
            @NotBlank
            @Size(max = 120)
            String orgName
    ) {}

    public record AddMemberRequest(
            @NotBlank
            @Email
            String email,

            OrganizationService.Role role
    ) {}

    @PostMapping
    public OrganizationService.OrganizationResponse create(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateOrganizationRequest request
    ) {
        return service.create(
                jwt.getSubject(),
                request.orgName()
        );
    }

    @GetMapping
    public List<OrganizationService.OrganizationResponse> list(
            @AuthenticationPrincipal Jwt jwt
    ) {
        return service.listForUser(jwt.getSubject());
    }

    @GetMapping("/{orgId}/members")
    public List<OrganizationService.MemberResponse> members(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String orgId
    ) {
        return service.listMembers(
                jwt.getSubject(),
                orgId
        );
    }

    @PostMapping("/{orgId}/members")
    public OrganizationService.MemberResponse addMember(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String orgId,
            @Valid @RequestBody AddMemberRequest request
    ) {
        if (request.role() == null) {
            throw new IllegalArgumentException("Role is required");
        }

        return service.addMember(
                jwt.getSubject(),
                orgId,
                request.email(),
                request.role()
        );
    }
}