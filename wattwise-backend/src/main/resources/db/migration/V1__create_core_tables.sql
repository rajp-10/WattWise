CREATE TABLE organizations (
    org_id VARCHAR(64) PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE buildings (
    building_id VARCHAR(64) PRIMARY KEY,
    org_id VARCHAR(64) NOT NULL,
    building_name VARCHAR(120),
    timezone VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_buildings_organization
        FOREIGN KEY (org_id)
        REFERENCES organizations (org_id),

    CONSTRAINT uq_building_id_org
        UNIQUE (building_id, org_id)
);

CREATE TABLE zones (
    zone_id VARCHAR(64) PRIMARY KEY,
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,

    zone_name VARCHAR(120),
    zone_type VARCHAR(32) NOT NULL,
    floor_number SMALLINT,
    floor_area_sqm NUMERIC(10,2) NOT NULL,
    max_occupancy INTEGER NOT NULL,

    rated_hvac_kw NUMERIC(10,3) NOT NULL,
    rated_lighting_kw NUMERIC(10,3) NOT NULL,
    rated_equipment_kw NUMERIC(10,3) NOT NULL,

    scheduled_open_local TIME,
    scheduled_close_local TIME,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_zones_building
        FOREIGN KEY (building_id, org_id)
        REFERENCES buildings (building_id, org_id),

    CONSTRAINT chk_zone_type
        CHECK (zone_type IN (
            'COMPUTER_LAB',
            'CLASSROOM',
            'FACULTY_OFFICE'
        )),

    CONSTRAINT chk_floor_area
        CHECK (floor_area_sqm > 0),

    CONSTRAINT chk_max_occupancy
        CHECK (max_occupancy >= 0),

    CONSTRAINT chk_rated_hvac
        CHECK (rated_hvac_kw >= 0),

    CONSTRAINT chk_rated_lighting
        CHECK (rated_lighting_kw >= 0),

    CONSTRAINT chk_rated_equipment
        CHECK (rated_equipment_kw >= 0),

    CONSTRAINT chk_zone_schedule
        CHECK (
            (scheduled_open_local IS NULL AND scheduled_close_local IS NULL)
            OR
            (scheduled_open_local IS NOT NULL AND scheduled_close_local IS NOT NULL)
        )
);

CREATE TABLE energy_readings (
    reading_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    zone_id VARCHAR(64) NOT NULL,
    timestamp_utc TIMESTAMPTZ NOT NULL,
    interval_minutes SMALLINT NOT NULL,

    energy_kwh NUMERIC(12,4),
    occupancy_count INTEGER,

    schedule_state VARCHAR(32) NOT NULL,
    hvac_mode VARCHAR(24) NOT NULL,
    equipment_state VARCHAR(24) NOT NULL,
    lighting_state VARCHAR(16),

    outdoor_temp_c NUMERIC(5,2),
    outdoor_humidity_pct NUMERIC(5,2),
    indoor_temp_c NUMERIC(5,2),
    setpoint_temp_c NUMERIC(5,2),

    is_holiday BOOLEAN NOT NULL,
    data_quality_flag VARCHAR(24) NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_readings_zone
        FOREIGN KEY (zone_id)
        REFERENCES zones (zone_id),

    CONSTRAINT uq_zone_timestamp
        UNIQUE (zone_id, timestamp_utc),

    CONSTRAINT chk_interval_minutes
        CHECK (interval_minutes > 0),

    CONSTRAINT chk_energy_nonnegative
        CHECK (energy_kwh IS NULL OR energy_kwh >= 0),

    CONSTRAINT chk_occupancy_nonnegative
        CHECK (occupancy_count IS NULL OR occupancy_count >= 0),

    CONSTRAINT chk_schedule_state
        CHECK (schedule_state IN (
            'OCCUPIED_OPERATING',
            'PRE_CONDITIONING',
            'UNOCCUPIED_SETBACK',
            'WEEKEND_CLOSED',
            'HOLIDAY_CLOSED',
            'MAINTENANCE_OVERRIDE'
        )),

    CONSTRAINT chk_hvac_mode
        CHECK (hvac_mode IN (
            'OFF',
            'FAN_ONLY',
            'COOLING',
            'HEATING',
            'ECONOMIZER'
        )),

    CONSTRAINT chk_equipment_state
        CHECK (equipment_state IN (
            'OFF',
            'STANDBY',
            'PARTIAL_LOAD',
            'FULL_LOAD'
        )),

    CONSTRAINT chk_lighting_state
        CHECK (
            lighting_state IS NULL
            OR lighting_state IN ('OFF', 'DIMMED', 'ON')
        ),

    CONSTRAINT chk_data_quality
        CHECK (data_quality_flag IN (
            'VALID',
            'ESTIMATED',
            'SENSOR_FAULT',
            'MISSING_METER_READ'
        )),

    CONSTRAINT chk_required_valid_measurements
        CHECK (
            data_quality_flag NOT IN ('VALID', 'ESTIMATED')
            OR (
                energy_kwh IS NOT NULL
                AND occupancy_count IS NOT NULL
                AND outdoor_temp_c IS NOT NULL
            )
        ),

    CONSTRAINT chk_outdoor_humidity
        CHECK (
            outdoor_humidity_pct IS NULL
            OR outdoor_humidity_pct BETWEEN 0 AND 100
        )
);

CREATE INDEX idx_energy_readings_timestamp
    ON energy_readings (timestamp_utc);

CREATE INDEX idx_energy_readings_zone_timestamp
    ON energy_readings (zone_id, timestamp_utc DESC);

CREATE TABLE interventions (
    intervention_id VARCHAR(64) PRIMARY KEY,
    zone_id VARCHAR(64) NOT NULL,
    measure_type VARCHAR(64) NOT NULL,

    start_timestamp_utc TIMESTAMPTZ NOT NULL,
    end_timestamp_utc TIMESTAMPTZ,

    is_simulated BOOLEAN NOT NULL,
    description TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_interventions_zone
        FOREIGN KEY (zone_id)
        REFERENCES zones (zone_id),

    CONSTRAINT chk_intervention_dates
        CHECK (
            end_timestamp_utc IS NULL
            OR end_timestamp_utc > start_timestamp_utc
        )
);

CREATE INDEX idx_interventions_zone
    ON interventions (zone_id);
