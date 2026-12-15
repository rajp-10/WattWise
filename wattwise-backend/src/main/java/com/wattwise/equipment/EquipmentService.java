package com.wattwise.equipment;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.wattwise.common.model.AssetStatus;
import com.wattwise.common.security.OrganizationAccessService;
import com.wattwise.common.security.OrganizationAccessService.ZoneAccess;
import com.wattwise.equipment.dto.EquipmentCreateRequest;
import com.wattwise.equipment.dto.EquipmentResponse;
import com.wattwise.equipment.dto.EquipmentType;
import com.wattwise.organization.OrganizationService.Role;

@Service
public class EquipmentService {

    private final JdbcTemplate jdbc;
    private final OrganizationAccessService accessService;

    public EquipmentService(JdbcTemplate jdbc, OrganizationAccessService accessService) {
        this.jdbc = jdbc;
        this.accessService = accessService;
    }

    @Transactional
    public EquipmentResponse create(String userId, String zoneId, EquipmentCreateRequest request) {
        ZoneAccess access = accessService.requireZoneRole(
                userId,
                zoneId,
                Role.ADMIN,
                Role.OPERATOR
        );

        UUID equipmentId = UUID.randomUUID();
        BigDecimal ratedPowerKw = request.ratedPowerKw() != null
                ? request.ratedPowerKw()
                : BigDecimal.ZERO;
        AssetStatus status = request.status() != null
                ? request.status()
                : AssetStatus.ACTIVE;

        String manufacturer = trimToNull(request.manufacturer());
        String modelNumber = trimToNull(request.modelNumber());

        jdbc.update(
                """
                INSERT INTO equipment (
                    equipment_id, org_id, building_id, zone_id,
                    equipment_code, equipment_name, equipment_type,
                    rated_power_kw, status, manufacturer, model_number, installed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                equipmentId,
                access.orgId(),
                access.buildingId(),
                zoneId,
                request.equipmentCode().trim(),
                request.equipmentName().trim(),
                request.equipmentType().name(),
                ratedPowerKw,
                status.name(),
                manufacturer,
                modelNumber,
                request.installedAt()
        );

        return jdbc.queryForObject(
                """
                SELECT equipment_id, org_id, building_id, zone_id,
                       equipment_code, equipment_name, equipment_type,
                       rated_power_kw, status, manufacturer, model_number,
                       installed_at, created_at
                FROM equipment
                WHERE equipment_id = ?
                """,
                (rs, rowNum) -> mapRow(rs),
                equipmentId
        );
    }

    public List<EquipmentResponse> listByZone(String userId, String zoneId) {
        accessService.requireZoneMembership(userId, zoneId);

        return jdbc.query(
                """
                SELECT equipment_id, org_id, building_id, zone_id,
                       equipment_code, equipment_name, equipment_type,
                       rated_power_kw, status, manufacturer, model_number,
                       installed_at, created_at
                FROM equipment
                WHERE zone_id = ?
                ORDER BY equipment_code, created_at
                """,
                (rs, rowNum) -> mapRow(rs),
                zoneId
        );
    }

    private EquipmentResponse mapRow(ResultSet rs) throws SQLException {
        Date installedAt = rs.getDate("installed_at");
        return new EquipmentResponse(
                rs.getObject("equipment_id", UUID.class),
                rs.getString("org_id"),
                rs.getString("building_id"),
                rs.getString("zone_id"),
                rs.getString("equipment_code"),
                rs.getString("equipment_name"),
                EquipmentType.valueOf(rs.getString("equipment_type")),
                rs.getBigDecimal("rated_power_kw"),
                AssetStatus.valueOf(rs.getString("status")),
                rs.getString("manufacturer"),
                rs.getString("model_number"),
                installedAt != null ? installedAt.toLocalDate() : null,
                rs.getTimestamp("created_at").toInstant()
        );
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
