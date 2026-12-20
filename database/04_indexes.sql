-- Query and foreign-key indexes not supplied by PRIMARY/UNIQUE keys.
-- Run before 03_constraints.sql so the foreign keys can use these indexes.
USE `usad`;

CREATE INDEX ix_users_status
  ON users (status_code);
CREATE INDEX ix_user_profiles_avatar
  ON user_profiles (avatar_storage_object_id);
CREATE INDEX ix_auth_challenges_user_purpose_expiry
  ON auth_challenges (user_id, purpose_code, expires_at);
CREATE INDEX ix_remembered_devices_user_expiry
  ON remembered_devices (user_id, expires_at);
CREATE INDEX ix_auth_sessions_user_expiry_revoked
  ON auth_sessions (user_id, expires_at, revoked_at);
CREATE INDEX ix_auth_sessions_remembered_device
  ON auth_sessions (remembered_device_id);
CREATE INDEX ix_refresh_tokens_session_expiry
  ON refresh_tokens (session_id, expires_at);
CREATE INDEX ix_refresh_tokens_replacement
  ON refresh_tokens (replaced_by_token_id);
CREATE INDEX ix_login_events_user_time
  ON login_events (user_id, occurred_at);
CREATE INDEX ix_login_events_identifier_time
  ON login_events (identifier_attempted, occurred_at);
CREATE INDEX ix_security_events_user_time
  ON security_events (user_id, occurred_at);
CREATE INDEX ix_security_events_actor_time
  ON security_events (actor_user_id, occurred_at);
CREATE INDEX ix_user_external_identities_user
  ON user_external_identities (user_id, linked_at);

CREATE INDEX ix_user_roles_role
  ON user_roles (role_code, user_id);
CREATE INDEX ix_user_roles_granted_by
  ON user_roles (granted_by_user_id);
CREATE INDEX ix_role_permissions_permission
  ON role_permissions (permission_code, role_code);
CREATE INDEX ix_role_inheritance_inherited
  ON role_inheritance (inherits_role_code, role_code);
CREATE INDEX ix_project_role_permissions_permission
  ON project_role_permissions (permission_code, project_role_code);

CREATE INDEX ix_projects_studio_status_updated
  ON projects (studio_code, status_code, updated_at);
CREATE INDEX ix_projects_owner_updated
  ON projects (owner_user_id, updated_at);
CREATE INDEX ix_projects_category
  ON projects (category_id);
CREATE INDEX ix_projects_status
  ON projects (status_code, updated_at);
CREATE INDEX ix_project_members_user_status
  ON project_members (user_id, membership_status);
CREATE INDEX ix_project_members_role
  ON project_members (project_role_code);
CREATE INDEX ix_project_members_inviter
  ON project_members (invited_by_user_id);
CREATE INDEX ix_project_tag_assignments_tag
  ON project_tag_assignments (tag_id, project_id);
CREATE INDEX ix_project_tag_assignments_actor
  ON project_tag_assignments (assigned_by_user_id);
CREATE INDEX ix_project_objects_parent
  ON project_objects (project_id, parent_object_id);
CREATE INDEX ix_project_objects_project_studio
  ON project_objects (project_id, studio_code);
CREATE INDEX ix_project_objects_type
  ON project_objects (studio_code, object_type_code);
CREATE INDEX ix_project_object_permissions_user
  ON project_object_permissions (user_id, project_id);
CREATE INDEX ix_project_object_permissions_permission
  ON project_object_permissions (permission_code);
CREATE INDEX ix_project_object_permissions_granter
  ON project_object_permissions (granted_by_user_id);

CREATE INDEX ix_storage_objects_creator
  ON storage_objects (created_by_user_id);
CREATE INDEX ix_storage_objects_checksum
  ON storage_objects (checksum_sha256);
CREATE INDEX ix_project_versions_storage
  ON project_versions (storage_object_id);
CREATE INDEX ix_project_versions_creator
  ON project_versions (created_by_user_id);
CREATE INDEX ix_project_versions_project_created
  ON project_versions (project_id, created_at);
CREATE INDEX ix_project_versions_project_kind
  ON project_versions (project_id, version_kind, created_at);
CREATE INDEX ix_project_versions_based_on
  ON project_versions (project_id, based_on_version_id);
CREATE INDEX ix_project_versions_restored_from
  ON project_versions (project_id, restored_from_version_id);
CREATE INDEX ix_project_save_states_latest_version
  ON project_save_states (project_id, latest_version_id);
CREATE INDEX ix_project_assets_storage
  ON project_assets (storage_object_id);
CREATE INDEX ix_project_assets_uploader
  ON project_assets (uploaded_by_user_id);
CREATE INDEX ix_project_share_links_role
  ON project_share_links (permission_role_code);
CREATE INDEX ix_project_share_links_project_created
  ON project_share_links (project_id, created_at);
CREATE INDEX ix_project_share_links_creator
  ON project_share_links (created_by_user_id);
CREATE INDEX ix_project_activity_logs_project_time
  ON project_activity_logs (project_id, occurred_at);
CREATE INDEX ix_project_activity_logs_actor_time
  ON project_activity_logs (actor_user_id, occurred_at);

CREATE INDEX ix_notifications_recipient_read_time
  ON notifications (recipient_user_id, read_at, created_at);
CREATE INDEX ix_notifications_type
  ON notifications (notification_type_code);
CREATE INDEX ix_notification_preferences_type
  ON notification_preferences (notification_type_code, user_id);
CREATE INDEX ix_announcements_status_schedule
  ON announcements (status_code, starts_at, ends_at);
CREATE INDEX ix_announcements_creator
  ON announcements (created_by_user_id);
CREATE INDEX ix_system_settings_updater
  ON system_settings (updated_by_user_id);
CREATE INDEX ix_policy_versions_type_status_effective
  ON policy_versions (policy_type, status_code, effective_at);
CREATE INDEX ix_policy_versions_creator
  ON policy_versions (created_by_user_id);
CREATE INDEX ix_user_policy_acceptances_policy
  ON user_policy_acceptances (policy_version_id, user_id);
CREATE INDEX ix_audit_logs_actor_time
  ON audit_logs (actor_user_id, occurred_at);
CREATE INDEX ix_audit_logs_subject
  ON audit_logs (subject_type, subject_id, occurred_at);
CREATE INDEX ix_audit_logs_request
  ON audit_logs (request_id);
CREATE UNIQUE INDEX uq_audit_logs_entry_hash
  ON audit_logs (entry_hash);
