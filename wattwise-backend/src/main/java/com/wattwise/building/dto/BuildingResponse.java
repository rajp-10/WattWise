package com.wattwise.building.dto;

import java.time.Instant;

public record BuildingResponse(
        String buildingId,
        String orgId,
        String buildingName,
        String timezone,
        Instant createdAt
) {
}
