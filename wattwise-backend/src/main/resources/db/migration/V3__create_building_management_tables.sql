-- Add floor relationship while preserving the original CSV floor_number.

CREATE TABLE floors (
    floor_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    floor_number SMALLINT NOT NULL,
    floor_name VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_floors_building
        FOREIGN KEY (building_id, org_id)
        REFERENCES buildings (building_id, org_id),

    CONSTRAINT uq_floor_number_per_building
        UNIQUE (building_id, floor_number),

    CONSTRAINT uq_floor_identity
        UNIQUE (floor_id, building_id, org_id)
);

ALTER TABLE zones
    ADD COLUMN floor_id UUID;
    
ALTER TABLE zones
    ADD CONSTRAINT uq_zones_identity_building_org
    UNIQUE (zone_id, building_id, org_id);

-- Create floor records for existing zones with a known floor number.
INSERT INTO floors (org_id, building_id, floor_number, floor_name)
SELECT DISTINCT
    org_id,
    building_id,
    floor_number,
    'Floor ' || floor_number
FROM zones
WHERE floor_number IS NOT NULL
ON CONFLICT (building_id, floor_number) DO NOTHING;

-- Link existing zones to their corresponding floors.
UPDATE zones z
SET floor_id = f.floor_id
FROM floors f
WHERE z.building_id = f.building_id
  AND z.org_id = f.org_id
  AND z.floor_number = f.floor_number;

ALTER TABLE zones
    ADD CONSTRAINT fk_zones_floor
    FOREIGN KEY (floor_id, building_id, org_id)
    REFERENCES floors (floor_id, building_id, org_id);

CREATE INDEX idx_zones_floor
    ON zones (floor_id);


-- Meter records. A meter can be building-level or zone-level.
CREATE TABLE meters (
    meter_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64),

    meter_code VARCHAR(64) NOT NULL,
    meter_name VARCHAR(120) NOT NULL,
    meter_type VARCHAR(32) NOT NULL,
    measurement_unit VARCHAR(16) NOT NULL DEFAULT 'KWH',
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    installed_at DATE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_meters_building
        FOREIGN KEY (building_id, org_id)
        REFERENCES buildings (building_id, org_id),

    CONSTRAINT fk_meters_zone
        FOREIGN KEY (zone_id, building_id, org_id)
        REFERENCES zones (zone_id, building_id, org_id),

    CONSTRAINT uq_meter_code_per_building
        UNIQUE (building_id, meter_code),

    CONSTRAINT uq_meter_identity_zone
        UNIQUE (meter_id, zone_id),

    CONSTRAINT chk_meter_type
        CHECK (meter_type IN (
            'MAIN',
            'SUBMETER',
            'HVAC',
            'LIGHTING',
            'EQUIPMENT',
            'OTHER'
        )),

    CONSTRAINT chk_meter_unit
        CHECK (measurement_unit IN ('KWH', 'KW')),

    CONSTRAINT chk_meter_status
        CHECK (status IN ('ACTIVE', 'INACTIVE', 'MAINTENANCE'))
);

CREATE INDEX idx_meters_building
    ON meters (building_id);

CREATE INDEX idx_meters_zone
    ON meters (zone_id);


-- Equipment belongs to a specific zone.
CREATE TABLE equipment (
    equipment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64) NOT NULL,

    equipment_code VARCHAR(64) NOT NULL,
    equipment_name VARCHAR(120) NOT NULL,
    equipment_type VARCHAR(32) NOT NULL,
    rated_power_kw NUMERIC(10,3) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',

    manufacturer VARCHAR(120),
    model_number VARCHAR(120),
    installed_at DATE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_equipment_zone
        FOREIGN KEY (zone_id, building_id, org_id)
        REFERENCES zones (zone_id, building_id, org_id),

    CONSTRAINT uq_equipment_code_per_building
        UNIQUE (building_id, equipment_code),

    CONSTRAINT chk_equipment_type
        CHECK (equipment_type IN (
            'HVAC',
            'LIGHTING',
            'COMPUTER',
            'SERVER',
            'OTHER'
        )),

    CONSTRAINT chk_equipment_power
        CHECK (rated_power_kw >= 0),

    CONSTRAINT chk_equipment_status
        CHECK (status IN ('ACTIVE', 'INACTIVE', 'MAINTENANCE'))
);

CREATE INDEX idx_equipment_zone
    ON equipment (zone_id);


-- Optional meter association for future meter-based ingestion.
ALTER TABLE energy_readings
    ADD COLUMN meter_id UUID;

ALTER TABLE energy_readings
    ADD CONSTRAINT fk_readings_meter
    FOREIGN KEY (meter_id)
    REFERENCES meters (meter_id);

CREATE INDEX idx_readings_meter_timestamp
    ON energy_readings (meter_id, timestamp_utc DESC)
    WHERE meter_id IS NOT NULL;