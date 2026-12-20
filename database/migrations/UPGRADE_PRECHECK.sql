-- Run against an existing pre-remediation schema before V001.
-- This file is diagnostic only; it does not alter data or schema.

USE `usad`;

SELECT TABLE_NAME
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'usad'
  AND TABLE_NAME IN (
    'account_statuses','users','auth_challenges','project_roles',
    'project_share_links','project_versions','project_save_states'
  )
ORDER BY TABLE_NAME;

SELECT COUNT(*) AS owner_links
FROM project_share_links sl
JOIN project_roles pr ON pr.project_role_code = sl.permission_role_code
WHERE pr.project_role_code = 'owner';

SELECT COUNT(*) AS links_without_expiry
FROM project_share_links
WHERE expires_at IS NULL;

SELECT COUNT(*) AS links_over_30_days
FROM project_share_links
WHERE expires_at > created_at + INTERVAL 30 DAY;

SELECT COUNT(*) AS custom_or_nonshareable_links
FROM project_share_links sl
LEFT JOIN project_roles pr ON pr.project_role_code = sl.permission_role_code
WHERE pr.project_role_code IS NULL
   OR pr.project_role_code NOT IN ('viewer', 'editor');

SELECT COUNT(*) AS external_identity_table_count
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'usad'
  AND TABLE_NAME = 'user_external_identities';
