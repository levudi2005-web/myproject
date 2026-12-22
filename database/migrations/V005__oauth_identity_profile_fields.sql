-- Migration V005: OAuth external identity profile metadata for the
-- linked-account UI (provider email, username, avatar) plus an index for
-- active-link lookups. Identity keys stay (provider_code, provider_subject);
-- no provider access/refresh tokens are stored. Idempotent: safe to re-run.

USE `usad`;

ALTER TABLE user_external_identities
  ADD COLUMN IF NOT EXISTS provider_email VARCHAR(254) NULL AFTER provider_subject,
  ADD COLUMN IF NOT EXISTS provider_username VARCHAR(120) NULL AFTER provider_email,
  ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(512) NULL AFTER provider_username,
  ADD COLUMN IF NOT EXISTS updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
    ON UPDATE CURRENT_TIMESTAMP(6) AFTER unlinked_at;

CREATE INDEX IF NOT EXISTS ix_user_external_identities_active
  ON user_external_identities (user_id, unlinked_at, provider_code);

INSERT IGNORE INTO schema_migrations (version, description)
VALUES ('V005', 'OAuth external identity profile fields and active-link index');
