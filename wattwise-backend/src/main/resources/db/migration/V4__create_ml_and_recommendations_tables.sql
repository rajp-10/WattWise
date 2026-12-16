-- Phase 7 & Phase 8: ML predictions, anomaly detection results, recommendations, and audit log.

CREATE TABLE ml_predictions (
    prediction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64) NOT NULL,
    timestamp_utc TIMESTAMPTZ NOT NULL,

    actual_energy_kwh NUMERIC(12,4),
    expected_kwh NUMERIC(12,4),
    residual_scale_kwh NUMERIC(12,4),

    model_used VARCHAR(120) NOT NULL,
    model_version VARCHAR(120) NOT NULL,
    prediction_status VARCHAR(32) NOT NULL,
    data_quality VARCHAR(32) NOT NULL,
    data_quality_reasons TEXT NOT NULL DEFAULT '[]',

    request_id VARCHAR(64) NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_ml_predictions_zone
        FOREIGN KEY (zone_id, building_id, org_id)
        REFERENCES zones (zone_id, building_id, org_id),

    CONSTRAINT uq_ml_prediction_zone_ts_model
        UNIQUE (zone_id, timestamp_utc, model_version)
);

CREATE INDEX idx_ml_predictions_org_building_ts
    ON ml_predictions (org_id, building_id, timestamp_utc DESC);

CREATE INDEX idx_ml_predictions_zone_ts
    ON ml_predictions (zone_id, timestamp_utc DESC);


CREATE TABLE ml_anomalies (
    anomaly_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64) NOT NULL,
    timestamp_utc TIMESTAMPTZ NOT NULL,

    actual_energy_kwh NUMERIC(12,4),
    expected_energy_kwh NUMERIC(12,4),
    residual_kwh NUMERIC(12,4),
    threshold_kwh NUMERIC(12,4),
    z_score NUMERIC(10,4),
    direction VARCHAR(32),

    anomaly_status VARCHAR(32) NOT NULL,
    anomaly_detected BOOLEAN NOT NULL,
    severity VARCHAR(32),
    persistence_intervals INTEGER NOT NULL DEFAULT 0,

    data_quality VARCHAR(32) NOT NULL,
    data_quality_reasons TEXT NOT NULL DEFAULT '[]',
    model_used VARCHAR(120) NOT NULL,
    model_version VARCHAR(120) NOT NULL,
    prediction_status VARCHAR(32) NOT NULL,
    evidence TEXT NOT NULL DEFAULT '[]',

    request_id VARCHAR(64) NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_ml_anomalies_zone
        FOREIGN KEY (zone_id, building_id, org_id)
        REFERENCES zones (zone_id, building_id, org_id),

    CONSTRAINT uq_ml_anomaly_zone_ts
        UNIQUE (zone_id, timestamp_utc),

    CONSTRAINT chk_ml_anomaly_persistence
        CHECK (persistence_intervals >= 0)
);

CREATE INDEX idx_ml_anomalies_org_building_ts
    ON ml_anomalies (org_id, building_id, timestamp_utc DESC);

CREATE INDEX idx_ml_anomalies_status
    ON ml_anomalies (org_id, anomaly_status, timestamp_utc DESC);


CREATE TABLE recommendations (
    recommendation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64) NOT NULL,
    anomaly_id UUID NOT NULL,

    policy_id VARCHAR(64) NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    reason TEXT NOT NULL,
    action_summary TEXT NOT NULL,
    expected_benefit TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    reviewed_by UUID,
    reviewed_at TIMESTAMPTZ,
    rejection_reason TEXT,

    CONSTRAINT fk_recommendations_zone
        FOREIGN KEY (zone_id, building_id, org_id)
        REFERENCES zones (zone_id, building_id, org_id),

    CONSTRAINT fk_recommendations_anomaly
        FOREIGN KEY (anomaly_id)
        REFERENCES ml_anomalies (anomaly_id),

    CONSTRAINT fk_recommendations_reviewer
        FOREIGN KEY (reviewed_by)
        REFERENCES users (user_id),

    CONSTRAINT uq_recommendation_anomaly_policy
        UNIQUE (anomaly_id, policy_id),

    CONSTRAINT chk_recommendation_status
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),

    CONSTRAINT chk_recommendation_review_state
        CHECK (
            (status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL AND rejection_reason IS NULL)
            OR
            (status = 'APPROVED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NULL)
            OR
            (status = 'REJECTED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NOT NULL AND length(trim(rejection_reason)) > 0)
        )
);

CREATE INDEX idx_recommendations_org_status
    ON recommendations (org_id, status, created_at DESC);

CREATE INDEX idx_recommendations_building
    ON recommendations (building_id, created_at DESC);


CREATE TABLE recommendation_audit_log (
    audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recommendation_id UUID NOT NULL,
    org_id VARCHAR(64) NOT NULL,
    actor_user_id UUID NOT NULL,

    action VARCHAR(32) NOT NULL,
    previous_status VARCHAR(20),
    new_status VARCHAR(20) NOT NULL,
    reason TEXT,
    correlation_id VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_audit_recommendation
        FOREIGN KEY (recommendation_id)
        REFERENCES recommendations (recommendation_id),

    CONSTRAINT fk_audit_organization
        FOREIGN KEY (org_id)
        REFERENCES organizations (org_id),

    CONSTRAINT fk_audit_actor
        FOREIGN KEY (actor_user_id)
        REFERENCES users (user_id),

    CONSTRAINT chk_audit_action
        CHECK (action IN ('CREATED', 'APPROVED', 'REJECTED')),

    CONSTRAINT chk_audit_new_status
        CHECK (new_status IN ('PENDING', 'APPROVED', 'REJECTED'))
);

CREATE INDEX idx_recommendation_audit_rec
    ON recommendation_audit_log (recommendation_id, created_at ASC);
