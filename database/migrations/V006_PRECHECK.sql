-- Precheck for migration V006 (legal center: cookie consent ledger +
-- personal-data deletion requests). Read-only; run before applying V006.

USE `usad`;

SELECT 'existing_v006_tables' AS check_name, COUNT(*) AS found
  FROM information_schema.TABLES
 WHERE TABLE_SCHEMA = 'usad'
   AND TABLE_NAME IN ('consent_records', 'consent_history', 'data_deletion_requests');

SELECT 'schema_migrations_has_v006' AS check_name, COUNT(*) AS found
  FROM schema_migrations
 WHERE version = 'V006';

SELECT 'latest_policy_versions' AS check_name, policy_type, version_label, status_code
  FROM policy_versions
 WHERE policy_version_id IN (
   SELECT MAX(policy_version_id) FROM policy_versions GROUP BY policy_type
 )
 ORDER BY policy_type;

SELECT 'users_total' AS check_name, COUNT(*) AS total,
       SUM(deleted_at IS NULL) AS active_or_pending
  FROM users;
