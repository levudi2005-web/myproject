-- Migration V006: USaD Legal Center support — append-only cookie consent
-- ledger (consent_records + consent_history) and personal-data deletion
-- requests (data_deletion_requests) processed by the admin portal, plus the
-- new published policy versions. Idempotent: safe to re-run.

USE `usad`;

CREATE TABLE IF NOT EXISTS consent_records (
  consent_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  policy_version VARCHAR(32) NOT NULL,
  essential_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 1,
  preferences_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
  analytics_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
  marketing_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
  first_consented_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  last_changed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (consent_id),
  KEY ix_consent_records_user (user_id, last_changed_at),
  CONSTRAINT fk_consent_records_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT chk_consent_records_essential CHECK (essential_allowed = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS consent_history (
  event_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  consent_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  policy_version VARCHAR(32) NOT NULL,
  essential_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 1,
  preferences_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
  analytics_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
  marketing_allowed TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
  action_code VARCHAR(16) NOT NULL DEFAULT 'granted',
  source_code VARCHAR(24) NOT NULL DEFAULT 'api',
  ip_address VARBINARY(16) NULL,
  user_agent VARCHAR(512) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (event_id),
  KEY ix_consent_history_consent (consent_id, created_at),
  KEY ix_consent_history_user (user_id, created_at),
  CONSTRAINT fk_consent_history_consent
    FOREIGN KEY (consent_id) REFERENCES consent_records (consent_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_consent_history_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS data_deletion_requests (
  request_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  request_scope VARCHAR(24) NOT NULL,
  status_code VARCHAR(16) NOT NULL DEFAULT 'pending',
  request_note VARCHAR(500) NULL,
  resolution_note VARCHAR(500) NULL,
  requested_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  processed_at DATETIME(6) NULL,
  processed_by_user_id BIGINT UNSIGNED NULL,
  source_ip VARBINARY(16) NULL,
  user_agent VARCHAR(512) NULL,
  PRIMARY KEY (request_id),
  KEY ix_deletion_user_status (user_id, status_code, requested_at),
  KEY ix_deletion_status_requested (status_code, requested_at),
  CONSTRAINT fk_deletion_requests_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_deletion_requests_processor
    FOREIGN KEY (processed_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version, description)
VALUES ('V006', 'Legal center: consent ledger, consent history, data deletion requests');

-- Published legal-center policy versions (version label equals USAD_POLICY_VERSION
-- and POLICY_VERSION in js/consent.js). Hashes are SHA-256 of the published HTML.
INSERT INTO policy_versions
  (policy_type, version_label, title, content_path, content_sha256, status_code, effective_at, published_at)
SELECT 'terms', '2026-12-21', 'Điều khoản sử dụng', 'terms.html',
       '5e0dc4c5ec8567a07b0bfb3b966de9fd5ecd1951b181460b93d462ca60ed4563', 'published', NOW(6), NOW(6)
  FROM DUAL
 WHERE NOT EXISTS (
   SELECT 1 FROM policy_versions WHERE policy_type = 'terms' AND version_label = '2026-12-21'
 );

INSERT INTO policy_versions
  (policy_type, version_label, title, content_path, content_sha256, status_code, effective_at, published_at)
SELECT 'privacy', '2026-12-21', 'Chính sách quyền riêng tư', 'privacy.html',
       '6eb24e013d56ef5dc012a28f849e0ff902b2aef2a141e55911a996a6a4e67835', 'published', NOW(6), NOW(6)
  FROM DUAL
 WHERE NOT EXISTS (
   SELECT 1 FROM policy_versions WHERE policy_type = 'privacy' AND version_label = '2026-12-21'
 );

INSERT INTO policy_versions
  (policy_type, version_label, title, content_path, content_sha256, status_code, effective_at, published_at)
SELECT 'cookies', '2026-12-21', 'Chính sách Cookie', 'cookies.html',
       'ec30d92b4d089911ed7a433990562480eaee30b7824cc0a4a94cf961f893a1e4', 'published', NOW(6), NOW(6)
  FROM DUAL
 WHERE NOT EXISTS (
   SELECT 1 FROM policy_versions WHERE policy_type = 'cookies' AND version_label = '2026-12-21'
 );

-- `policy_versions` keeps CHECK (policy_type IN ('terms','privacy','cookies'))
-- from the baseline schema, so the Session & Security Policy and the Personal
-- Data Deletion page share the published policy version 2026-12-21 without
-- own policy_versions rows. Their published HTML hashes are recorded here:
--   security-policy.html : 7461eb03a4313453ebeccc41e505b31e11df6d7cce12431565478befce82b99d
--   data-deletion.html   : 630ea0db7f2a1322b88ce53528013d8b986202da0a00dca6fd7ee3c15dbda9e9
