-- Migration V001
-- For an existing schema created from the pre-remediation baseline.
-- Review and execute only through the approved migration process.
-- This migration does not run against the VPS.

-- MariaDB DDL implicitly commits transactions. This file is a forward data/schema
-- migration, not a transaction-atomic DDL unit. Run only after the precheck.

ALTER TABLE project_roles
  ADD COLUMN is_shareable TINYINT UNSIGNED NOT NULL DEFAULT 0;

UPDATE project_roles
SET is_shareable = 0
WHERE project_role_code = 'owner';

UPDATE project_roles
SET is_shareable = 1
WHERE project_role_code IN ('editor', 'viewer');

ALTER TABLE project_roles
  ADD CONSTRAINT chk_project_roles_shareable
    CHECK (is_shareable IN (0, 1)),
  ADD CONSTRAINT chk_project_roles_owner_not_shareable
    CHECK (project_role_code <> 'owner' OR is_shareable = 0);

-- Existing bearer links with owner privilege or no expiry become invalid.
UPDATE project_share_links sl
JOIN project_roles pr
  ON pr.project_role_code = sl.permission_role_code
SET sl.revoked_at = COALESCE(sl.revoked_at, CURRENT_TIMESTAMP(6))
WHERE pr.project_role_code = 'owner'
   OR pr.is_active <> 1
   OR pr.is_shareable <> 1;

UPDATE project_share_links
SET expires_at = CASE
  WHEN created_at + INTERVAL 7 DAY < CURRENT_TIMESTAMP(6)
    THEN created_at + INTERVAL 7 DAY
  ELSE created_at + INTERVAL 7 DAY
END
WHERE expires_at IS NULL;

UPDATE project_share_links
SET expires_at = created_at + INTERVAL 30 DAY
WHERE expires_at > created_at + INTERVAL 30 DAY;

UPDATE project_share_links
SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP(6))
WHERE expires_at <= CURRENT_TIMESTAMP(6)
  AND revoked_at IS NULL;

ALTER TABLE project_share_links
  MODIFY expires_at DATETIME(6) NOT NULL;

ALTER TABLE project_share_links
  ADD CONSTRAINT chk_project_share_links_expiry
    CHECK (expires_at > created_at AND expires_at <= created_at + INTERVAL 30 DAY);

CREATE TABLE IF NOT EXISTS user_external_identities (
  external_identity_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  provider_code VARCHAR(32) NOT NULL,
  provider_subject VARCHAR(255) NOT NULL,
  linked_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  last_used_at DATETIME(6) NULL,
  unlinked_at DATETIME(6) NULL,
  PRIMARY KEY (external_identity_id),
  CONSTRAINT uq_user_external_identities_provider_subject
    UNIQUE (provider_code, provider_subject),
  CONSTRAINT chk_user_external_identities_provider
    CHECK (CHAR_LENGTH(TRIM(provider_code)) > 0),
  CONSTRAINT chk_user_external_identities_subject
    CHECK (CHAR_LENGTH(TRIM(provider_subject)) > 0),
  CONSTRAINT chk_user_external_identities_lifecycle
    CHECK (unlinked_at IS NULL OR unlinked_at >= linked_at),
  CONSTRAINT fk_user_external_identities_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_user_external_identities_user
  ON user_external_identities (user_id, linked_at);

UPDATE auth_challenges
SET attempt_count = 5
WHERE attempt_count > 5;

ALTER TABLE auth_challenges
  ADD CONSTRAINT chk_auth_challenges_attempt_count
    CHECK (attempt_count <= 5);

