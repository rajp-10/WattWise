ALTER TABLE organizations
    ADD COLUMN org_name VARCHAR(120);

CREATE TABLE users (
    user_id UUID PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_users_email_lower
    ON users (LOWER(email));
CREATE TABLE memberships (
    membership_id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    org_id VARCHAR(64) NOT NULL,
    role VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_memberships_user
        FOREIGN KEY (user_id)
        REFERENCES users (user_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_memberships_organization
        FOREIGN KEY (org_id)
        REFERENCES organizations (org_id)
        ON DELETE CASCADE,

    CONSTRAINT uq_membership_user_org
        UNIQUE (user_id, org_id),

    CONSTRAINT chk_membership_role
        CHECK (role IN ('ADMIN', 'OPERATOR', 'ANALYST', 'VIEWER'))
);

CREATE INDEX idx_memberships_org
    ON memberships (org_id);

CREATE INDEX idx_memberships_user
    ON memberships (user_id);

CREATE TABLE refresh_tokens (
    refresh_token_id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_refresh_tokens_user
        FOREIGN KEY (user_id)
        REFERENCES users (user_id)
        ON DELETE CASCADE
);

CREATE INDEX idx_refresh_tokens_user
    ON refresh_tokens (user_id);