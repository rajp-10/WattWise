-- Phase 11: Counterfactual savings verification persistence.

CREATE TABLE savings_verifications (
    verification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    intervention_id VARCHAR(64),

    baseline_start_utc TIMESTAMPTZ,
    baseline_end_utc TIMESTAMPTZ,
    reporting_start_utc TIMESTAMPTZ NOT NULL,
    reporting_end_utc TIMESTAMPTZ NOT NULL,

    confidence_level NUMERIC(5,4) NOT NULL DEFAULT 0.9000,
    min_scoreable_intervals INTEGER NOT NULL DEFAULT 24,
    autocorrelation_rho NUMERIC(4,2) NOT NULL DEFAULT 0.45,

    tariff_per_kwh NUMERIC(10,4),
    currency_code VARCHAR(8),

    total_zones INTEGER NOT NULL,
    scoreable_zones INTEGER NOT NULL,
    scoreable_intervals INTEGER NOT NULL,
    actual_kwh NUMERIC(14,4) NOT NULL,
    expected_kwh NUMERIC(14,4) NOT NULL,
    savings_kwh NUMERIC(14,4) NOT NULL,
    savings_pct NUMERIC(8,2),
    uncertainty_kwh NUMERIC(14,4),
    lower_bound_kwh NUMERIC(14,4),
    upper_bound_kwh NUMERIC(14,4),
    fractional_savings_uncertainty_pct NUMERIC(8,2),

    estimated_cost_savings NUMERIC(14,2),
    cost_savings_lower_bound NUMERIC(14,2),
    cost_savings_upper_bound NUMERIC(14,2),

    status VARCHAR(32) NOT NULL,
    model_version VARCHAR(120) NOT NULL,
    data_classification VARCHAR(64) NOT NULL,
    request_id VARCHAR(64) NOT NULL,
    initiated_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_savings_building
        FOREIGN KEY (building_id, org_id)
        REFERENCES buildings (building_id, org_id),

    CONSTRAINT fk_savings_intervention
        FOREIGN KEY (intervention_id)
        REFERENCES interventions (intervention_id),

    CONSTRAINT fk_savings_initiator
        FOREIGN KEY (initiated_by)
        REFERENCES users (user_id),

    CONSTRAINT chk_savings_reporting_dates
        CHECK (reporting_end_utc > reporting_start_utc),

    CONSTRAINT chk_savings_baseline_dates
        CHECK (
            (baseline_start_utc IS NULL AND baseline_end_utc IS NULL)
            OR
            (baseline_start_utc IS NOT NULL AND baseline_end_utc IS NOT NULL AND baseline_end_utc > baseline_start_utc AND baseline_end_utc <= reporting_start_utc)
        ),

    CONSTRAINT chk_savings_tariff
        CHECK (tariff_per_kwh IS NULL OR tariff_per_kwh > 0),

    CONSTRAINT chk_savings_status
        CHECK (status IN ('VERIFIED_SAVINGS', 'INCREASED_USAGE', 'INCONCLUSIVE', 'INSUFFICIENT_DATA'))
);

CREATE UNIQUE INDEX uq_savings_verification_dedup
    ON savings_verifications (
        building_id,
        COALESCE(intervention_id, ''),
        reporting_start_utc,
        reporting_end_utc,
        confidence_level,
        model_version
    );

CREATE INDEX idx_savings_org_building
    ON savings_verifications (org_id, building_id, created_at DESC);


CREATE TABLE savings_verification_zones (
    zone_verification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    verification_id UUID NOT NULL,
    org_id VARCHAR(64) NOT NULL,
    building_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64) NOT NULL,

    total_intervals INTEGER NOT NULL,
    scoreable_intervals INTEGER NOT NULL,
    excluded_intervals INTEGER NOT NULL,
    actual_kwh NUMERIC(14,4) NOT NULL,
    expected_kwh NUMERIC(14,4) NOT NULL,
    savings_kwh NUMERIC(14,4) NOT NULL,
    savings_pct NUMERIC(8,2),
    uncertainty_kwh NUMERIC(14,4),
    lower_bound_kwh NUMERIC(14,4),
    upper_bound_kwh NUMERIC(14,4),
    fractional_savings_uncertainty_pct NUMERIC(8,2),
    estimated_cost_savings NUMERIC(14,2),
    status VARCHAR(32) NOT NULL,
    summary TEXT NOT NULL,

    CONSTRAINT fk_savings_zone_verification
        FOREIGN KEY (verification_id)
        REFERENCES savings_verifications (verification_id)
        ON DELETE CASCADE,

    CONSTRAINT fk_savings_zone_ref
        FOREIGN KEY (zone_id, building_id, org_id)
        REFERENCES zones (zone_id, building_id, org_id),

    CONSTRAINT uq_savings_zone_per_run
        UNIQUE (verification_id, zone_id)
);
