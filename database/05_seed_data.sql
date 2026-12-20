-- Idempotent reference data only. No user accounts, credentials, tokens,
-- deployment paths, or secrets are inserted here.
USE `usad`;

INSERT IGNORE INTO account_statuses
  (status_code, display_name, can_authenticate, is_terminal)
VALUES
  ('pending_verification', 'Pending verification', 0, 0),
  ('active', 'Active', 1, 0),
  ('suspended', 'Suspended', 0, 0),
  ('locked', 'Locked', 0, 0),
  ('disabled', 'Disabled', 0, 1),
  ('deleted', 'Deleted', 0, 1);

INSERT IGNORE INTO roles
  (role_code, display_name, description, is_system_role, is_active)
VALUES
  ('user', 'User', 'Standard authenticated account role.', 1, 1),
  ('admin', 'Admin', 'Administrative role; permissions are granted through RBAC data.', 1, 1),
  ('super_admin', 'Super Admin', 'Highest administrative role; permissions remain data-driven.', 1, 1);

INSERT IGNORE INTO permissions
  (permission_code, permission_scope, resource_code, action_code, description)
VALUES
  ('projects.create', 'global', 'projects', 'create', 'Create projects.'),
  ('projects.read', 'project', 'projects', 'read', 'Read project metadata and content.'),
  ('projects.update', 'project', 'projects', 'update', 'Update project metadata and settings.'),
  ('projects.delete', 'project', 'projects', 'delete', 'Delete or archive a project.'),
  ('projects.share', 'project', 'projects', 'share', 'Create or revoke project sharing links.'),
  ('projects.manage_members', 'project', 'projects', 'manage_members', 'Manage project membership.'),
  ('objects.create', 'object', 'objects', 'create', 'Create a studio object.'),
  ('objects.read', 'object', 'objects', 'read', 'Read a studio object.'),
  ('objects.update', 'object', 'objects', 'update', 'Update a studio object.'),
  ('objects.delete', 'object', 'objects', 'delete', 'Delete a studio object.'),
  ('admin.overview.read', 'global', 'overview', 'read', 'View the admin overview dashboard.'),
  ('admin.users.read', 'global', 'users', 'read', 'View user administration data.'),
  ('admin.users.create', 'global', 'users', 'create', 'Create standard user accounts.'),
  ('admin.users.status', 'global', 'users', 'status', 'Change user account status.'),
  ('admin.users.password', 'global', 'users', 'password', 'Reset a user password.'),
  ('admin.users.quota', 'global', 'users', 'quota', 'Adjust a user workspace quota.'),
  ('admin.users.manage', 'global', 'users', 'manage', 'Manage user account status and roles.'),
  ('admin.workspaces.manage', 'global', 'workspaces', 'manage', 'Start, stop and restart user workspaces.'),
  ('admin.projects.manage', 'global', 'projects', 'manage', 'Administer projects.'),
  ('admin.storage.read', 'global', 'storage', 'read', 'View storage usage and metadata.'),
  ('admin.security.read', 'global', 'security', 'read', 'Review security events.'),
  ('admin.audit.read', 'global', 'audit', 'read', 'Read the immutable audit log.'),
  ('admin.mfa.manage', 'global', 'mfa', 'manage', 'Configure MFA for the current admin account.');

INSERT IGNORE INTO role_inheritance (role_code, inherits_role_code)
VALUES
  ('admin', 'user'),
  ('super_admin', 'admin');

INSERT IGNORE INTO role_permissions (role_code, permission_code)
VALUES
  ('user', 'projects.create'),
  ('admin', 'admin.overview.read'),
  ('admin', 'admin.users.read'),
  ('admin', 'admin.users.create'),
  ('admin', 'admin.users.status'),
  ('admin', 'admin.users.password'),
  ('admin', 'admin.users.quota'),
  ('admin', 'admin.users.manage'),
  ('admin', 'admin.workspaces.manage'),
  ('admin', 'admin.projects.manage'),
  ('admin', 'admin.storage.read'),
  ('admin', 'admin.security.read'),
  ('admin', 'admin.audit.read'),
  ('admin', 'admin.mfa.manage');

INSERT IGNORE INTO project_roles
  (project_role_code, display_name, description, is_active, is_shareable)
VALUES
  ('owner', 'Owner', 'Full project control, including membership and sharing.', 1, 0),
  ('editor', 'Editor', 'Can edit project content when the project owner explicitly allows it.', 1, 1),
  ('viewer', 'Viewer', 'Can view project content through a bounded share link.', 1, 1);

INSERT INTO project_roles
  (project_role_code, display_name, description, is_active, is_shareable)
VALUES
  ('owner', 'Owner', 'Full project control, including membership and sharing.', 1, 0),
  ('editor', 'Editor', 'Can edit project content when the project owner explicitly allows it.', 1, 1),
  ('viewer', 'Viewer', 'Can view project content through a bounded share link.', 1, 1)
ON DUPLICATE KEY UPDATE
  display_name = VALUES(display_name),
  description = VALUES(description),
  is_active = VALUES(is_active),
  is_shareable = VALUES(is_shareable);

INSERT IGNORE INTO project_role_permissions (project_role_code, permission_code)
VALUES
  ('owner', 'projects.read'),
  ('owner', 'projects.update'),
  ('owner', 'projects.delete'),
  ('owner', 'projects.share'),
  ('owner', 'projects.manage_members'),
  ('owner', 'objects.create'),
  ('owner', 'objects.read'),
  ('owner', 'objects.update'),
  ('owner', 'objects.delete'),
  ('editor', 'projects.read'),
  ('editor', 'projects.update'),
  ('editor', 'objects.create'),
  ('editor', 'objects.read'),
  ('editor', 'objects.update'),
  ('viewer', 'projects.read'),
  ('viewer', 'objects.read');

INSERT IGNORE INTO project_statuses (status_code, display_name, is_terminal)
VALUES
  ('active', 'Active', 0),
  ('archived', 'Archived', 0),
  ('deleted', 'Deleted', 1);

INSERT IGNORE INTO project_categories
  (category_code, display_name, description, is_active)
VALUES
  ('general', 'General', 'General-purpose projects.', 1),
  ('prototype', 'Prototype', 'Experimental or prototype projects.', 1),
  ('template', 'Template', 'Reusable starter projects.', 1);

INSERT IGNORE INTO studios (studio_code, display_name, description, is_enabled)
VALUES
  ('database', 'Database Studio', 'Database modeling and SQL workflows.', 1),
  ('diagram', 'Diagram Studio', 'Flowcharts, UML, and other diagrams.', 1),
  ('vector', 'Vector Studio', 'Vector graphics and visual assets.', 1),
  ('chart', 'Chart Studio', 'Data visualization and charts.', 1);

INSERT IGNORE INTO studio_object_types
  (studio_code, object_type_code, display_name, schema_version, is_active)
VALUES
  ('database', 'schema', 'Database schema', '1', 1),
  ('database', 'entity', 'Database entity', '1', 1),
  ('database', 'relationship', 'Database relationship', '1', 1),
  ('diagram', 'diagram', 'Diagram', '1', 1),
  ('diagram', 'node', 'Diagram node', '1', 1),
  ('diagram', 'edge', 'Diagram edge', '1', 1),
  ('vector', 'canvas', 'Vector canvas', '1', 1),
  ('vector', 'shape', 'Vector shape', '1', 1),
  ('vector', 'path', 'Vector path', '1', 1),
  ('chart', 'chart', 'Chart', '1', 1),
  ('chart', 'series', 'Chart series', '1', 1),
  ('chart', 'annotation', 'Chart annotation', '1', 1);

INSERT IGNORE INTO storage_providers
  (provider_code, display_name, provider_config_json, is_enabled)
VALUES
  ('local_filesystem', 'Local filesystem', '{}', 1);

INSERT IGNORE INTO notification_types (notification_type_code, display_name, is_active)
VALUES
  ('system', 'System notification', 1),
  ('project_invitation', 'Project invitation', 1),
  ('project_shared', 'Project shared', 1),
  ('security_alert', 'Security alert', 1),
  ('storage_quota_alert', 'Cảnh báo ngưỡng dung lượng lưu trữ', 1),
  ('admin_message', 'Thông báo từ quản trị viên', 1);

-- Genesis head for the hash-chained audit log (SHA-256 of "USAD_AUDIT_GENESIS").
INSERT IGNORE INTO audit_chain (chain_id, last_audit_id, last_entry_hash)
VALUES (1, NULL, '8adcce820826264bad1f2d3575635bc2fc29a064a67c6e207def35f53f7246ea');
