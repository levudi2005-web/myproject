-- Relational, uniqueness, and domain constraints.
-- Run once after 04_indexes.sql on a fresh usad schema.
USE `usad`;

-- UNIQUE constraints
ALTER TABLE users
  ADD CONSTRAINT uq_users_username UNIQUE (username),
  ADD CONSTRAINT uq_users_email UNIQUE (email);

ALTER TABLE auth_challenges
  ADD CONSTRAINT uq_auth_challenges_hash UNIQUE (challenge_hash);

ALTER TABLE user_external_identities
  ADD CONSTRAINT uq_user_external_identities_provider_subject
    UNIQUE (provider_code, provider_subject);

ALTER TABLE remembered_devices
  ADD CONSTRAINT uq_remembered_devices_token UNIQUE (user_id, device_token_hash);

ALTER TABLE auth_sessions
  ADD CONSTRAINT uq_auth_sessions_token_hash UNIQUE (session_token_hash);

ALTER TABLE user_workspaces
  ADD CONSTRAINT uq_user_workspaces_container UNIQUE (container_name),
  ADD CONSTRAINT uq_user_workspaces_volume UNIQUE (volume_name);

ALTER TABLE refresh_tokens
  ADD CONSTRAINT uq_refresh_tokens_hash UNIQUE (token_hash);

ALTER TABLE project_categories
  ADD CONSTRAINT uq_project_categories_code UNIQUE (category_code);

ALTER TABLE permissions
  ADD CONSTRAINT uq_permissions_scope_resource_action
  UNIQUE (permission_scope, resource_code, action_code);

ALTER TABLE projects
  ADD CONSTRAINT uq_projects_owner_slug UNIQUE (owner_user_id, slug),
  ADD CONSTRAINT uq_projects_id_studio UNIQUE (project_id, studio_code);

ALTER TABLE project_tags
  ADD CONSTRAINT uq_project_tags_owner_name UNIQUE (owner_user_id, tag_name);

ALTER TABLE project_objects
  ADD CONSTRAINT uq_project_objects_key UNIQUE (project_id, object_key),
  ADD CONSTRAINT uq_project_objects_project_id UNIQUE (project_id, object_id);

ALTER TABLE storage_objects
  ADD CONSTRAINT uq_storage_objects_key UNIQUE (provider_code, storage_key);

ALTER TABLE project_versions
  ADD CONSTRAINT uq_project_versions_number UNIQUE (project_id, version_number),
  ADD CONSTRAINT uq_project_versions_project_id UNIQUE (project_id, version_id);

ALTER TABLE project_assets
  ADD CONSTRAINT uq_project_assets_storage_object UNIQUE (project_id, storage_object_id);

ALTER TABLE project_share_links
  ADD CONSTRAINT uq_project_share_links_hash UNIQUE (token_hash);

ALTER TABLE policy_versions
  ADD CONSTRAINT uq_policy_versions_type_label UNIQUE (policy_type, version_label);

-- CHECK constraints
ALTER TABLE account_statuses
  ADD CONSTRAINT chk_account_statuses_can_authenticate CHECK (can_authenticate IN (0, 1)),
  ADD CONSTRAINT chk_account_statuses_terminal CHECK (is_terminal IN (0, 1));

ALTER TABLE users
  ADD CONSTRAINT chk_users_username_length CHECK (CHAR_LENGTH(username) BETWEEN 3 AND 32);

ALTER TABLE user_profiles
  ADD CONSTRAINT chk_user_profiles_locale CHECK (CHAR_LENGTH(locale) BETWEEN 2 AND 16),
  ADD CONSTRAINT chk_user_profiles_time_zone CHECK (CHAR_LENGTH(time_zone) BETWEEN 1 AND 64);

ALTER TABLE user_credentials
  ADD CONSTRAINT chk_user_credentials_must_reset CHECK (must_reset_password IN (0, 1));

ALTER TABLE auth_challenges
  ADD CONSTRAINT chk_auth_challenges_purpose
    CHECK (purpose_code IN ('email_verification', 'password_reset', 'login_otp', 'email_otp')),
  ADD CONSTRAINT chk_auth_challenges_hash_length CHECK (CHAR_LENGTH(challenge_hash) = 64),
  ADD CONSTRAINT chk_auth_challenges_expiry CHECK (expires_at > created_at),
  ADD CONSTRAINT chk_auth_challenges_attempt_count CHECK (attempt_count <= 5);

ALTER TABLE user_external_identities
  ADD CONSTRAINT chk_user_external_identities_provider
    CHECK (CHAR_LENGTH(TRIM(provider_code)) > 0),
  ADD CONSTRAINT chk_user_external_identities_subject
    CHECK (CHAR_LENGTH(TRIM(provider_subject)) > 0),
  ADD CONSTRAINT chk_user_external_identities_lifecycle
    CHECK (unlinked_at IS NULL OR unlinked_at >= linked_at);

ALTER TABLE remembered_devices
  ADD CONSTRAINT chk_remembered_devices_hash_length CHECK (CHAR_LENGTH(device_token_hash) = 64),
  ADD CONSTRAINT chk_remembered_devices_expiry CHECK (expires_at > created_at);

ALTER TABLE auth_sessions
  ADD CONSTRAINT chk_auth_sessions_hash_length CHECK (CHAR_LENGTH(session_token_hash) = 64),
  ADD CONSTRAINT chk_auth_sessions_expiry CHECK (expires_at > created_at),
  ADD CONSTRAINT chk_auth_sessions_scope CHECK (session_scope IN ('user', 'admin'));

ALTER TABLE user_workspaces
  ADD CONSTRAINT chk_user_workspaces_quota CHECK (quota_bytes > 0),
  ADD CONSTRAINT chk_user_workspaces_status
    CHECK (status IN ('provisioning', 'running', 'stopped', 'error'));

ALTER TABLE refresh_tokens
  ADD CONSTRAINT chk_refresh_tokens_hash_length CHECK (CHAR_LENGTH(token_hash) = 64),
  ADD CONSTRAINT chk_refresh_tokens_expiry CHECK (expires_at > created_at);

ALTER TABLE login_events
  ADD CONSTRAINT chk_login_events_outcome
    CHECK (outcome_code IN ('success', 'invalid_credentials', 'locked', 'throttled', 'rejected', 'error', 'mfa_failed'));

ALTER TABLE security_events
  ADD CONSTRAINT chk_security_events_json
    CHECK (details_json IS NULL OR JSON_VALID(details_json) = 1);

ALTER TABLE roles
  ADD CONSTRAINT chk_roles_system CHECK (is_system_role IN (0, 1)),
  ADD CONSTRAINT chk_roles_active CHECK (is_active IN (0, 1)),
  ADD CONSTRAINT chk_roles_code CHECK (CHAR_LENGTH(TRIM(role_code)) > 0);

ALTER TABLE permissions
  ADD CONSTRAINT chk_permissions_scope CHECK (permission_scope IN ('global', 'project', 'object')),
  ADD CONSTRAINT chk_permissions_codes_nonempty
    CHECK (
      CHAR_LENGTH(TRIM(permission_code)) > 0
      AND CHAR_LENGTH(TRIM(resource_code)) > 0
      AND CHAR_LENGTH(TRIM(action_code)) > 0
    );

ALTER TABLE project_roles
  ADD CONSTRAINT chk_project_roles_active CHECK (is_active IN (0, 1)),
  ADD CONSTRAINT chk_project_roles_shareable CHECK (is_shareable IN (0, 1)),
  ADD CONSTRAINT chk_project_roles_owner_not_shareable
    CHECK (project_role_code <> 'owner' OR is_shareable = 0);

ALTER TABLE project_statuses
  ADD CONSTRAINT chk_project_statuses_terminal CHECK (is_terminal IN (0, 1));

ALTER TABLE project_categories
  ADD CONSTRAINT chk_project_categories_active CHECK (is_active IN (0, 1));

ALTER TABLE studios
  ADD CONSTRAINT chk_studios_enabled CHECK (is_enabled IN (0, 1));

ALTER TABLE studio_object_types
  ADD CONSTRAINT chk_studio_object_types_active CHECK (is_active IN (0, 1)),
  ADD CONSTRAINT chk_studio_object_types_schema_json
    CHECK (schema_json IS NULL OR JSON_VALID(schema_json) = 1);

ALTER TABLE storage_providers
  ADD CONSTRAINT chk_storage_providers_enabled CHECK (is_enabled IN (0, 1)),
  ADD CONSTRAINT chk_storage_providers_config_json
    CHECK (provider_config_json IS NULL OR JSON_VALID(provider_config_json) = 1);

ALTER TABLE storage_objects
  ADD CONSTRAINT chk_storage_objects_checksum_length CHECK (CHAR_LENGTH(checksum_sha256) = 64),
  ADD CONSTRAINT chk_storage_objects_compression CHECK (compression_code IN ('none', 'gzip'));

ALTER TABLE projects
  ADD CONSTRAINT chk_projects_slug CHECK (CHAR_LENGTH(slug) BETWEEN 1 AND 120);

ALTER TABLE project_members
  ADD CONSTRAINT chk_project_members_status
    CHECK (membership_status IN ('invited', 'active', 'suspended', 'removed'));

ALTER TABLE project_tags
  ADD CONSTRAINT chk_project_tags_name CHECK (CHAR_LENGTH(TRIM(tag_name)) > 0),
  ADD CONSTRAINT chk_project_tags_color
    CHECK (color_code IS NULL OR color_code REGEXP '^#[0-9A-Fa-f]{6}$');

ALTER TABLE project_settings
  ADD CONSTRAINT chk_project_settings_json CHECK (JSON_VALID(settings_json) = 1);

ALTER TABLE project_objects
  ADD CONSTRAINT chk_project_objects_metadata_json
    CHECK (metadata_json IS NULL OR JSON_VALID(metadata_json) = 1);

ALTER TABLE project_versions
  ADD CONSTRAINT chk_project_versions_number CHECK (version_number > 0),
  ADD CONSTRAINT chk_project_versions_kind
    CHECK (version_kind IN ('manual', 'autosave', 'recovery', 'import', 'restore')),
  ADD CONSTRAINT chk_project_versions_comparison_json
    CHECK (comparison_metadata_json IS NULL OR JSON_VALID(comparison_metadata_json) = 1),
  ADD CONSTRAINT chk_project_versions_checksum CHECK (CHAR_LENGTH(content_sha256) = 64),
  ADD CONSTRAINT chk_project_versions_recovery CHECK (is_recovery_point IN (0, 1));

ALTER TABLE project_save_states
  ADD CONSTRAINT chk_project_save_states_status CHECK (save_status IN ('idle', 'saving', 'saved', 'error')),
  ADD CONSTRAINT chk_project_save_states_checksum
    CHECK (last_content_sha256 IS NULL OR CHAR_LENGTH(last_content_sha256) = 64);

ALTER TABLE project_assets
  ADD CONSTRAINT chk_project_assets_metadata_json
    CHECK (metadata_json IS NULL OR JSON_VALID(metadata_json) = 1);

ALTER TABLE project_share_links
  ADD CONSTRAINT chk_project_share_links_hash_length CHECK (CHAR_LENGTH(token_hash) = 64),
  ADD CONSTRAINT chk_project_share_links_expiry
    CHECK (expires_at > created_at AND expires_at <= created_at + INTERVAL 30 DAY);

ALTER TABLE project_activity_logs
  ADD CONSTRAINT chk_project_activity_logs_json
    CHECK (details_json IS NULL OR JSON_VALID(details_json) = 1);

ALTER TABLE notification_types
  ADD CONSTRAINT chk_notification_types_active CHECK (is_active IN (0, 1));

ALTER TABLE notifications
  ADD CONSTRAINT chk_notifications_payload_json
    CHECK (payload_json IS NULL OR JSON_VALID(payload_json) = 1),
  ADD CONSTRAINT chk_notifications_expiry CHECK (expires_at IS NULL OR expires_at > created_at);

ALTER TABLE notification_preferences
  ADD CONSTRAINT chk_notification_preferences_in_app CHECK (in_app_enabled IN (0, 1)),
  ADD CONSTRAINT chk_notification_preferences_email CHECK (email_enabled IN (0, 1)),
  ADD CONSTRAINT chk_notification_preferences_push CHECK (push_enabled IN (0, 1));

ALTER TABLE announcements
  ADD CONSTRAINT chk_announcements_status CHECK (status_code IN ('draft', 'scheduled', 'published', 'archived')),
  ADD CONSTRAINT chk_announcements_dates CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at);

ALTER TABLE system_settings
  ADD CONSTRAINT chk_system_settings_json CHECK (JSON_VALID(setting_value_json) = 1);

ALTER TABLE policy_versions
  ADD CONSTRAINT chk_policy_versions_type CHECK (policy_type IN ('terms', 'privacy', 'cookies')),
  ADD CONSTRAINT chk_policy_versions_status CHECK (status_code IN ('draft', 'published', 'retired')),
  ADD CONSTRAINT chk_policy_versions_hash CHECK (CHAR_LENGTH(content_sha256) = 64);

ALTER TABLE audit_logs
  ADD CONSTRAINT chk_audit_logs_json CHECK (metadata_json IS NULL OR JSON_VALID(metadata_json) = 1);

ALTER TABLE admin_mfa_credentials
  ADD CONSTRAINT fk_admin_mfa_credentials_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT chk_admin_mfa_credentials_cipher CHECK (LENGTH(secret_cipher) > 0),
  ADD CONSTRAINT chk_admin_mfa_credentials_iv CHECK (LENGTH(secret_iv) = 12),
  ADD CONSTRAINT chk_admin_mfa_credentials_tag CHECK (LENGTH(secret_tag) = 16);

-- FOREIGN KEY constraints
ALTER TABLE users
  ADD CONSTRAINT fk_users_account_status
    FOREIGN KEY (status_code) REFERENCES account_statuses (status_code)
    ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE user_profiles
  ADD CONSTRAINT fk_user_profiles_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_user_profiles_avatar
    FOREIGN KEY (avatar_storage_object_id) REFERENCES storage_objects (storage_object_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE user_credentials
  ADD CONSTRAINT fk_user_credentials_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE auth_challenges
  ADD CONSTRAINT fk_auth_challenges_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE remembered_devices
  ADD CONSTRAINT fk_remembered_devices_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE auth_sessions
  ADD CONSTRAINT fk_auth_sessions_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_auth_sessions_remembered_device
    FOREIGN KEY (remembered_device_id) REFERENCES remembered_devices (remembered_device_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE refresh_tokens
  ADD CONSTRAINT fk_refresh_tokens_session
    FOREIGN KEY (session_id) REFERENCES auth_sessions (session_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_refresh_tokens_replacement
    FOREIGN KEY (replaced_by_token_id) REFERENCES refresh_tokens (refresh_token_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE login_events
  ADD CONSTRAINT fk_login_events_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE security_events
  ADD CONSTRAINT fk_security_events_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL,
  ADD CONSTRAINT fk_security_events_actor
    FOREIGN KEY (actor_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE user_external_identities
  ADD CONSTRAINT fk_user_external_identities_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE user_roles
  ADD CONSTRAINT fk_user_roles_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_user_roles_role
    FOREIGN KEY (role_code) REFERENCES roles (role_code)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_user_roles_granted_by
    FOREIGN KEY (granted_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE role_permissions
  ADD CONSTRAINT fk_role_permissions_role
    FOREIGN KEY (role_code) REFERENCES roles (role_code)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_role_permissions_permission
    FOREIGN KEY (permission_code) REFERENCES permissions (permission_code)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE role_inheritance
  ADD CONSTRAINT fk_role_inheritance_role
    FOREIGN KEY (role_code) REFERENCES roles (role_code)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_role_inheritance_parent
    FOREIGN KEY (inherits_role_code) REFERENCES roles (role_code)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE project_role_permissions
  ADD CONSTRAINT fk_project_role_permissions_role
    FOREIGN KEY (project_role_code) REFERENCES project_roles (project_role_code)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_role_permissions_permission
    FOREIGN KEY (permission_code) REFERENCES permissions (permission_code)
    ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE projects
  ADD CONSTRAINT fk_projects_owner
    FOREIGN KEY (owner_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_projects_studio
    FOREIGN KEY (studio_code) REFERENCES studios (studio_code)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_projects_category
    FOREIGN KEY (category_id) REFERENCES project_categories (category_id)
    ON UPDATE CASCADE ON DELETE SET NULL,
  ADD CONSTRAINT fk_projects_status
    FOREIGN KEY (status_code) REFERENCES project_statuses (status_code)
    ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE project_members
  ADD CONSTRAINT fk_project_members_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_members_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_members_role
    FOREIGN KEY (project_role_code) REFERENCES project_roles (project_role_code)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_members_inviter
    FOREIGN KEY (invited_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE project_tags
  ADD CONSTRAINT fk_project_tags_owner
    FOREIGN KEY (owner_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE project_tag_assignments
  ADD CONSTRAINT fk_project_tag_assignments_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_tag_assignments_tag
    FOREIGN KEY (tag_id) REFERENCES project_tags (tag_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_tag_assignments_actor
    FOREIGN KEY (assigned_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE project_settings
  ADD CONSTRAINT fk_project_settings_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE project_objects
  ADD CONSTRAINT fk_project_objects_project_studio
    FOREIGN KEY (project_id, studio_code) REFERENCES projects (project_id, studio_code)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_objects_type
    FOREIGN KEY (studio_code, object_type_code)
    REFERENCES studio_object_types (studio_code, object_type_code)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_objects_parent
    FOREIGN KEY (project_id, parent_object_id)
    REFERENCES project_objects (project_id, object_id)
    ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE project_object_permissions
  ADD CONSTRAINT fk_project_object_permissions_object
    FOREIGN KEY (project_id, object_id)
    REFERENCES project_objects (project_id, object_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_object_permissions_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_object_permissions_permission
    FOREIGN KEY (permission_code) REFERENCES permissions (permission_code)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_object_permissions_granter
    FOREIGN KEY (granted_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE storage_objects
  ADD CONSTRAINT fk_storage_objects_provider
    FOREIGN KEY (provider_code) REFERENCES storage_providers (provider_code)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_storage_objects_creator
    FOREIGN KEY (created_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE project_versions
  ADD CONSTRAINT fk_project_versions_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_versions_storage
    FOREIGN KEY (storage_object_id) REFERENCES storage_objects (storage_object_id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_versions_parent
    FOREIGN KEY (project_id, based_on_version_id)
    REFERENCES project_versions (project_id, version_id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_versions_restored_from
    FOREIGN KEY (project_id, restored_from_version_id)
    REFERENCES project_versions (project_id, version_id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_versions_creator
    FOREIGN KEY (created_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE project_save_states
  ADD CONSTRAINT fk_project_save_states_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_save_states_latest_version
    FOREIGN KEY (project_id, latest_version_id)
    REFERENCES project_versions (project_id, version_id)
    ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE project_assets
  ADD CONSTRAINT fk_project_assets_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_assets_storage
    FOREIGN KEY (storage_object_id) REFERENCES storage_objects (storage_object_id)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_assets_uploader
    FOREIGN KEY (uploaded_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE project_share_links
  ADD CONSTRAINT fk_project_share_links_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_share_links_role
    FOREIGN KEY (permission_role_code) REFERENCES project_roles (project_role_code)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT fk_project_share_links_creator
    FOREIGN KEY (created_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE project_activity_logs
  ADD CONSTRAINT fk_project_activity_logs_project
    FOREIGN KEY (project_id) REFERENCES projects (project_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_project_activity_logs_actor
    FOREIGN KEY (actor_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE notifications
  ADD CONSTRAINT fk_notifications_recipient
    FOREIGN KEY (recipient_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_notifications_type
    FOREIGN KEY (notification_type_code) REFERENCES notification_types (notification_type_code)
    ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE notification_preferences
  ADD CONSTRAINT fk_notification_preferences_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_notification_preferences_type
    FOREIGN KEY (notification_type_code) REFERENCES notification_types (notification_type_code)
    ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE announcements
  ADD CONSTRAINT fk_announcements_creator
    FOREIGN KEY (created_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE system_settings
  ADD CONSTRAINT fk_system_settings_updater
    FOREIGN KEY (updated_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE policy_versions
  ADD CONSTRAINT fk_policy_versions_creator
    FOREIGN KEY (created_by_user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE user_policy_acceptances
  ADD CONSTRAINT fk_user_policy_acceptances_user
    FOREIGN KEY (user_id) REFERENCES users (user_id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  ADD CONSTRAINT fk_user_policy_acceptances_version
    FOREIGN KEY (policy_version_id) REFERENCES policy_versions (policy_version_id)
    ON UPDATE CASCADE ON DELETE RESTRICT;

-- `audit_logs.actor_user_id` is intentionally NOT a foreign key.
-- It is part of the hash-chain preimage, so an `ON DELETE SET NULL` /
-- `ON UPDATE CASCADE` referential action would retroactively alter history
-- and break chain verification; deletion of accounts must be a soft delete
-- and historical actor ids are preserved as-is (resolved with a LEFT JOIN).
