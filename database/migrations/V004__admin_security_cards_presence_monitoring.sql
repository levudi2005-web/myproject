-- Migration V004: admin security card (CSC 4 + MMD 6), user presence/feature
-- usage telemetry for the admin command center, admin broadcast notification
-- type and query indexes for monitoring. Idempotent: safe to re-run.

USE `usad`;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(32) NOT NULL,
  description VARCHAR(255) NULL,
  applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bank-card style second factor for admin accounts. Only HMAC-SHA-256 digests
-- of the 4-digit CSC and 6-digit MMD are stored; values are shown once at
-- issuance/rotation time.
CREATE TABLE IF NOT EXISTS admin_security_cards (
  user_id BIGINT UNSIGNED NOT NULL,
  card_uid VARCHAR(32) NOT NULL,
  csc_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mmd_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  issued_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  last_used_at DATETIME(6) NULL,
  rotated_at DATETIME(6) NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_admin_security_cards_uid (card_uid),
  CONSTRAINT fk_admin_security_cards_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT chk_admin_security_cards_csc CHECK (CHAR_LENGTH(csc_hash) = 64),
  CONSTRAINT chk_admin_security_cards_mmd CHECK (CHAR_LENGTH(mmd_hash) = 64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-user/per-feature heartbeat aggregation. Powers "đang dùng chức năng nào",
-- online presence, used hours and feature statistics in the admin portal.
CREATE TABLE IF NOT EXISTS user_feature_usage (
  user_id BIGINT UNSIGNED NOT NULL,
  feature_code VARCHAR(48) NOT NULL,
  last_path VARCHAR(255) NULL,
  first_seen_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  last_seen_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  total_seconds BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, feature_code),
  KEY ix_user_feature_usage_seen (last_seen_at),
  KEY ix_user_feature_usage_feature (feature_code, last_seen_at),
  CONSTRAINT fk_user_feature_usage_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO notification_types (notification_type_code, display_name, is_active)
VALUES ('admin_message', 'Thông báo từ quản trị viên', 1);

CREATE INDEX IF NOT EXISTS ix_auth_sessions_user_seen
  ON auth_sessions (user_id, last_seen_at);

CREATE INDEX IF NOT EXISTS ix_auth_sessions_active_scope
  ON auth_sessions (session_scope, revoked_at, expires_at, last_seen_at);

CREATE INDEX IF NOT EXISTS ix_login_events_occurred
  ON login_events (occurred_at, outcome_code);

CREATE INDEX IF NOT EXISTS ix_security_events_occurred
  ON security_events (occurred_at, event_code);

CREATE INDEX IF NOT EXISTS ix_notifications_recipient_created
  ON notifications (recipient_user_id, created_at);

CREATE INDEX IF NOT EXISTS ix_audit_logs_action_occurred
  ON audit_logs (action_code, occurred_at);

INSERT IGNORE INTO schema_migrations (version, description)
VALUES ('V004', 'Admin security card (CSC/MMD), user feature presence, monitoring indexes');
