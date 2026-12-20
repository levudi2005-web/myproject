-- Migration V003: hardening for hash-chained audit logs, admin MFA credentials,
-- and storage quota alert notification type.
--
-- Companion precheck: database/migrations/V003_PRECHECK.sql
-- Rollback point: verified backup taken before applying this migration.
--
-- MariaDB DDL implicitly commits. Each statement below is idempotent so the
-- migration can be re-run safely after a partial failure. Existing legacy
-- audit rows keep prev_hash/entry_hash NULL and are reported as legacy by
-- server/audit-service.js verifyChain().

USE `usad`;

-- 1. Hash-chain columns on audit_logs (legacy rows remain NULL).
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS prev_hash CHAR(64) NULL AFTER ip_address,
  ADD COLUMN IF NOT EXISTS entry_hash CHAR(64) NULL AFTER prev_hash;

CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_logs_entry_hash
  ON audit_logs (entry_hash);

-- 2. Single-row chain head table. The application locks this row with
-- SELECT ... FOR UPDATE and updates it in the same transaction as the insert.
CREATE TABLE IF NOT EXISTS audit_chain (
  chain_id TINYINT UNSIGNED NOT NULL,
  last_audit_id BIGINT UNSIGNED NULL,
  last_entry_hash CHAR(64) NOT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (chain_id),
  CONSTRAINT chk_audit_chain_singleton CHECK (chain_id = 1),
  CONSTRAINT chk_audit_chain_hash CHECK (CHAR_LENGTH(last_entry_hash) = 64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- SHA-256 of the ASCII string "USAD_AUDIT_GENESIS"; must match GENESIS_HASH in
-- server/audit-service.js.
INSERT IGNORE INTO audit_chain (chain_id, last_audit_id, last_entry_hash)
VALUES (1, NULL, '8adcce820826264bad1f2d3575635bc2fc29a064a67c6e207def35f53f7246ea');

-- 3. Admin TOTP credentials. The shared secret is encrypted by the application
-- (AES-256-GCM); only ciphertext, IV, and auth tag are stored.
CREATE TABLE IF NOT EXISTS admin_mfa_credentials (
  user_id BIGINT UNSIGNED NOT NULL,
  secret_cipher VARBINARY(128) NOT NULL,
  secret_iv VARBINARY(16) NOT NULL,
  secret_tag VARBINARY(32) NOT NULL,
  pending_at DATETIME(6) NULL,
  enabled_at DATETIME(6) NULL,
  last_used_step BIGINT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id),
  CONSTRAINT fk_admin_mfa_credentials_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT chk_admin_mfa_credentials_cipher CHECK (LENGTH(secret_cipher) > 0),
  CONSTRAINT chk_admin_mfa_credentials_iv CHECK (LENGTH(secret_iv) = 12),
  CONSTRAINT chk_admin_mfa_credentials_tag CHECK (LENGTH(secret_tag) = 16)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Notification type used by workspace quota threshold alerts.
INSERT IGNORE INTO notification_types (notification_type_code, display_name, is_active)
VALUES ('storage_quota_alert', 'Cảnh báo ngưỡng dung lượng lưu trữ', 1);

-- 5. Append-only enforcement for audit_logs.
-- Existing rows written before this migration have NULL hash columns and are
-- not modified here; every new row must extend the hash chain.
DROP TRIGGER IF EXISTS trg_audit_logs_no_update;
DROP TRIGGER IF EXISTS trg_audit_logs_no_delete;
DROP TRIGGER IF EXISTS trg_audit_logs_require_chain;

DELIMITER $$

CREATE TRIGGER trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_logs is append-only: UPDATE is not allowed';
END$$

CREATE TRIGGER trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_logs is append-only: DELETE is not allowed';
END$$

CREATE TRIGGER trg_audit_logs_require_chain
BEFORE INSERT ON audit_logs
FOR EACH ROW
BEGIN
  DECLARE head_hash CHAR(64) DEFAULT NULL;
  IF NEW.prev_hash IS NULL OR NEW.entry_hash IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_logs insert rejected: prev_hash and entry_hash are required';
  END IF;
  IF NEW.prev_hash NOT REGEXP '^[0-9a-f]{64}$'
     OR NEW.entry_hash NOT REGEXP '^[0-9a-f]{64}$' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_logs insert rejected: hash fields must be 64 lowercase hex characters';
  END IF;
  -- Locking read: always compare against the latest committed head, even when
  -- the caller transaction already holds a repeatable-read snapshot.
  SELECT last_entry_hash INTO head_hash
    FROM audit_chain WHERE chain_id = 1 FOR UPDATE;
  IF head_hash IS NULL OR head_hash <> NEW.prev_hash THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_logs insert rejected: prev_hash does not match audit_chain head';
  END IF;
END$$

-- The chain head row must never be removed, and its identity cannot move.
DROP TRIGGER IF EXISTS trg_audit_chain_no_delete$$
DROP TRIGGER IF EXISTS trg_audit_chain_guard_update$$

CREATE TRIGGER trg_audit_chain_no_delete
BEFORE DELETE ON audit_chain
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_chain is append-only: DELETE is not allowed';
END$$

CREATE TRIGGER trg_audit_chain_guard_update
BEFORE UPDATE ON audit_chain
FOR EACH ROW
BEGIN
  IF NEW.chain_id <> 1
     OR NEW.last_entry_hash NOT REGEXP '^[0-9a-f]{64}$' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'audit_chain update rejected: invalid chain head';
  END IF;
END$$

DELIMITER ;

-- 6. Operational note: MariaDB triggers do not fire for TRUNCATE TABLE.
-- The application database identity must not hold DROP or TRUNCATE privileges;
-- keep it limited to SELECT, INSERT, UPDATE, DELETE on `usad`.*.

-- 7. Admin MFA verification failures are recorded in login_events.
ALTER TABLE login_events DROP CONSTRAINT IF EXISTS chk_login_events_outcome;
ALTER TABLE login_events
  ADD CONSTRAINT chk_login_events_outcome
    CHECK (outcome_code IN ('success', 'invalid_credentials', 'locked', 'throttled', 'rejected', 'error', 'mfa_failed'));

-- 8. Never mutate audit actor identifiers: `actor_user_id` is part of the
--    hashed preimage, so a referential action (ON DELETE SET NULL / ON UPDATE
--    CASCADE) would retroactively rewrite history and break chain verification.
--    Drop the FK; audit actors are preserved as immutable historical ids and
--    resolved with a LEFT JOIN (accounts must be soft-deleted).
ALTER TABLE audit_logs DROP FOREIGN KEY IF EXISTS fk_audit_logs_actor;
