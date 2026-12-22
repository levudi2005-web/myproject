-- Diagnostic precheck before applying V005. Read-only; alters nothing.

USE `usad`;

SELECT VERSION() AS server_version;

SELECT COUNT(*) AS external_identity_table_exists
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'usad' AND TABLE_NAME = 'user_external_identities';

SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'usad' AND TABLE_NAME = 'user_external_identities'
ORDER BY ORDINAL_POSITION;

SET @has_table := (
  SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = 'usad' AND TABLE_NAME = 'user_external_identities'
);
SET @sql := IF(@has_table > 0,
  'SELECT COUNT(*) AS total_identities, SUM(unlinked_at IS NULL) AS active_identities, SUM(unlinked_at IS NOT NULL) AS unlinked_identities FROM user_external_identities',
  'SELECT NULL AS total_identities, NULL AS active_identities, NULL AS unlinked_identities');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_email := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'usad' AND TABLE_NAME = 'user_external_identities'
    AND COLUMN_NAME = 'provider_email'
);
SET @sql := IF(@has_email > 0,
  'SELECT provider_code, COUNT(*) AS identity_rows FROM user_external_identities GROUP BY provider_code ORDER BY provider_code',
  'SELECT NULL AS provider_code, NULL AS identity_rows');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT version, description, applied_at
FROM schema_migrations
ORDER BY applied_at;

-- Expected before first apply: external_identity_table_exists = 1,
-- provider_email/provider_username/avatar_url/updated_at are absent from the
-- column list, schema_migrations has no V005 row. After apply the four columns
-- exist and schema_migrations holds V005.
