-- Migration: per-user Docker workspace metadata and separate admin sessions.
-- Safe to run more than once on MariaDB 10.6+.
USE `usad`;

-- Session scope separates cookies issued at the user portal from the admin portal.
ALTER TABLE auth_sessions
  ADD COLUMN IF NOT EXISTS session_scope VARCHAR(16) NOT NULL DEFAULT 'user' AFTER remembered_device_id;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_scope ON auth_sessions (session_scope);

CREATE TABLE IF NOT EXISTS user_workspaces (
  user_id BIGINT UNSIGNED NOT NULL,
  container_name VARCHAR(80) NOT NULL,
  volume_name VARCHAR(80) NOT NULL,
  volume_image_path VARCHAR(255) NOT NULL,
  loop_symlink_path VARCHAR(255) NOT NULL,
  quota_bytes BIGINT UNSIGNED NOT NULL DEFAULT 104857600,
  status VARCHAR(16) NOT NULL DEFAULT 'provisioning',
  container_id VARCHAR(64) NULL,
  last_started_at DATETIME(6) NULL,
  last_error VARCHAR(500) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_user_workspaces_container (container_name),
  UNIQUE KEY uq_user_workspaces_volume (volume_name),
  CONSTRAINT fk_user_workspaces_user
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE,
  CONSTRAINT chk_user_workspaces_quota CHECK (quota_bytes > 0),
  CONSTRAINT chk_user_workspaces_status
    CHECK (status IN ('provisioning', 'running', 'stopped', 'error'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
