-- Phase 9: Simulated equipment commands and immutable audit history.

CREATE TABLE equipment_commands (
    command_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64) NOT NULL,
    equipment_id UUID NOT NULL,
    recommendation_id UUID NOT NULL,

    policy_id VARCHAR(64) NOT NULL,
    command_action VARCHAR(64) NOT NULL,
    command_payload TEXT NOT NULL DEFAULT '{}',

    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
    initiated_by UUID NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    executed_at TIMESTAMPTZ,
    result_summary TEXT,
    failure_reason TEXT,
    correlation_id VARCHAR(64),

    CONSTRAINT fk_eq_commands_zone
        FOREIGN KEY (zone_id, building_id, org_id)
        REFERENCES zones (zone_id, building_id, org_id),

    CONSTRAINT fk_eq_commands_equipment
        FOREIGN KEY (equipment_id)
        REFERENCES equipment (equipment_id),

    CONSTRAINT fk_eq_commands_recommendation
        FOREIGN KEY (recommendation_id)
        REFERENCES recommendations (recommendation_id),

    CONSTRAINT fk_eq_commands_initiator
        FOREIGN KEY (initiated_by)
        REFERENCES users (user_id),

    CONSTRAINT uq_eq_command_rec_eq_action
        UNIQUE (recommendation_id, equipment_id, command_action),

    CONSTRAINT chk_eq_command_status
        CHECK (status IN ('PENDING', 'SIMULATED', 'FAILED')),

    CONSTRAINT chk_eq_command_simulated_only
        CHECK (is_simulated = TRUE),

    CONSTRAINT chk_eq_command_action
        CHECK (command_action IN ('ENABLE_WORKSTATION_SLEEP', 'APPLY_HVAC_SETBACK'))
);

CREATE INDEX idx_eq_commands_org_building
    ON equipment_commands (org_id, building_id, created_at DESC);

CREATE INDEX idx_eq_commands_rec
    ON equipment_commands (recommendation_id);


CREATE TABLE equipment_command_audit_log (
    audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    command_id UUID NOT NULL,
    org_id VARCHAR(64) NOT NULL,
    actor_user_id UUID NOT NULL,

    action VARCHAR(32) NOT NULL,
    previous_status VARCHAR(20),
    new_status VARCHAR(20) NOT NULL,
    details TEXT,
    correlation_id VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_eq_cmd_audit_command
        FOREIGN KEY (command_id)
        REFERENCES equipment_commands (command_id),

    CONSTRAINT fk_eq_cmd_audit_org
        FOREIGN KEY (org_id)
        REFERENCES organizations (org_id),

    CONSTRAINT fk_eq_cmd_audit_actor
        FOREIGN KEY (actor_user_id)
        REFERENCES users (user_id),

    CONSTRAINT chk_eq_cmd_audit_action
        CHECK (action IN ('CREATED', 'SIMULATED', 'FAILED')),

    CONSTRAINT chk_eq_cmd_audit_status
        CHECK (new_status IN ('PENDING', 'SIMULATED', 'FAILED'))
);

CREATE INDEX idx_eq_cmd_audit_command
    ON equipment_command_audit_log (command_id, created_at ASC);
