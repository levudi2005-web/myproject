-- Diagnostic precheck before applying V003. Read-only; alters nothing.

USE `usad`;

SELECT VERSION() AS server_version;

SELECT TABLE_NAME
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'usad'
  AND TABLE_NAME IN ('audit_logs', 'audit_chain', 'admin_mfa_credentials',
                     'notifications', 'notification_types')
ORDER BY TABLE_NAME;

SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'usad'
  AND TABLE_NAME = 'audit_logs'
ORDER BY ORDINAL_POSITION;

-- Column/table probes are guarded so this script also runs cleanly on a
-- database that has not been migrated to V003 yet (no direct references to
-- columns or tables that may not exist).
SET @has_entry_hash := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'usad' AND TABLE_NAME = 'audit_logs' AND COLUMN_NAME = 'entry_hash'
);
SET @sql := IF(@has_entry_hash > 0,
  'SELECT COUNT(*) AS legacy_audit_rows FROM audit_logs WHERE entry_hash IS NULL',
  'SELECT NULL AS legacy_audit_rows');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(@has_entry_hash > 0,
  'SELECT COUNT(*) AS chained_audit_rows FROM audit_logs WHERE entry_hash IS NOT NULL',
  'SELECT NULL AS chained_audit_rows');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT COUNT(*) AS existing_mfa_rows
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'usad'
  AND TABLE_NAME = 'admin_mfa_credentials';

SELECT COUNT(*) AS existing_chain_rows
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'usad'
  AND TABLE_NAME = 'audit_chain';

SELECT TRIGGER_NAME
FROM information_schema.TRIGGERS
WHERE TRIGGER_SCHEMA = 'usad'
  AND EVENT_OBJECT_TABLE IN ('audit_logs', 'audit_chain')
ORDER BY TRIGGER_NAME;

-- Expected before first apply: legacy_audit_rows > 0, the two existence counts
-- are 0, and no audit triggers exist. After apply: audit_chain holds exactly
-- one row with chain_id = 1 and genesis hash
-- 8adcce820826264bad1f2d3575635bc2fc29a064a67c6e207def35f53f7246ea.

SET @has_chain_table := (
  SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = 'usad' AND TABLE_NAME = 'audit_chain'
);
SET @sql := IF(@has_chain_table > 0,
  'SELECT chain_id, last_audit_id, last_entry_hash FROM audit_chain',
  'SELECT NULL AS chain_id, NULL AS last_audit_id, NULL AS last_entry_hash');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
