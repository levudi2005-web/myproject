-- Operational read models. Grant access through the application account only
-- where the application needs these projections.
USE `usad`;

CREATE OR REPLACE VIEW v_project_overview AS
SELECT
  p.project_id,
  p.project_name,
  p.slug,
  p.owner_user_id,
  up.display_name AS owner_display_name,
  p.studio_code,
  s.display_name AS studio_name,
  p.category_id,
  pc.display_name AS category_name,
  p.status_code,
  ps.display_name AS status_name,
  p.created_at,
  p.updated_at,
  (
    SELECT COUNT(*)
    FROM project_members pm
    WHERE pm.project_id = p.project_id
      AND pm.membership_status = 'active'
  ) AS active_member_count,
  pss.latest_version_id,
  pv.version_number AS latest_version_number,
  pss.save_status,
  pss.last_success_at
FROM projects p
JOIN users u ON u.user_id = p.owner_user_id
LEFT JOIN user_profiles up ON up.user_id = u.user_id
JOIN studios s ON s.studio_code = p.studio_code
JOIN project_statuses ps ON ps.status_code = p.status_code
LEFT JOIN project_categories pc ON pc.category_id = p.category_id
LEFT JOIN project_save_states pss ON pss.project_id = p.project_id
LEFT JOIN project_versions pv
  ON pv.project_id = pss.project_id
 AND pv.version_id = pss.latest_version_id
WHERE p.deleted_at IS NULL;

CREATE OR REPLACE VIEW v_user_unread_notification_counts AS
SELECT
  u.user_id,
  COUNT(n.notification_id) AS unread_count
FROM users u
LEFT JOIN notifications n
  ON n.recipient_user_id = u.user_id
 AND n.read_at IS NULL
 AND (n.expires_at IS NULL OR n.expires_at > CURRENT_TIMESTAMP(6))
WHERE u.deleted_at IS NULL
GROUP BY u.user_id;

CREATE OR REPLACE VIEW v_project_storage_usage AS
SELECT
  p.project_id,
  COALESCE(SUM(so.file_size_bytes), 0) AS storage_bytes,
  COUNT(so.storage_object_id) AS storage_object_count
FROM projects p
LEFT JOIN (
  SELECT project_id, storage_object_id
  FROM project_versions
  UNION
  SELECT project_id, storage_object_id
  FROM project_assets
) project_storage ON project_storage.project_id = p.project_id
LEFT JOIN storage_objects so
  ON so.storage_object_id = project_storage.storage_object_id
 AND so.deleted_at IS NULL
GROUP BY p.project_id;
