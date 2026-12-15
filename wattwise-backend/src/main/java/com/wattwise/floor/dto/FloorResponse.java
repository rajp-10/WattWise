package com.wattwise.floor.dto;

import java.time.Instant;
import java.util.UUID;

public record FloorResponse(
        UUID floorId,
        String orgId,
        String buildingId,
        short floorNumber,
        String floorName,
        Instant createdAt
) {
}
