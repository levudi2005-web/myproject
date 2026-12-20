# USaD Data Dictionary

The fresh schema contains 44 InnoDB tables after the external-identity
remediation. Exact SQL types, column nullability,
defaults, keys, and constraints are defined in `02_tables.sql`,
`03_constraints.sql`, and `04_indexes.sql`; this document describes the
business meaning of each table and its key attributes. IDs use unsigned
`BIGINT` where generated; reference codes use bounded `VARCHAR`; timestamps use
UTC `DATETIME(6)` by application convention. JSON documents are stored as
`LONGTEXT` and validated with `JSON_VALID` where appropriate.

## Account and authentication

| Entity | Primary key / foreign keys | Meaning and important attributes |
|---|---|---|
| `account_statuses` | PK `status_code` | Account lifecycle catalog; `can_authenticate` and `is_terminal` guide policy. |
| `users` | PK `user_id`; FK `status_code` | Login identity and account lifecycle. `username` and `email` are unique; `email_verified_at`, timestamps, and `deleted_at` track verification and soft deletion. |
| `user_profiles` | PK/FK `user_id`; optional FK `avatar_storage_object_id` | One-to-zero-or-one public profile; `display_name`, locale, time zone, optional avatar file reference. |
| `user_credentials` | PK/FK `user_id` | One-to-zero-or-one credential record; `password_hash` only, password change time, reset-required flag. Never store plaintext passwords. |
| `auth_challenges` | PK `challenge_id`; nullable FK `user_id` | Email verification, password reset, and OTP challenges. Stores purpose, destination, keyed HMAC or cryptographic digest, expiry, consumption and attempt state. Low-entropy OTPs require HMAC with an external key. The database caps `attempt_count` at 5, but TTL and rate limiting remain backend policies. |
| `user_external_identities` | PK `external_identity_id`; FK `user_id`; unique `(provider_code, provider_subject)` | Optional OAuth/external provider link. Provider subject is immutable and is not inferred from email. No provider access or refresh tokens are stored. |
| `remembered_devices` | PK `remembered_device_id`; FK `user_id`; unique `(user_id, device_token_hash)` | Trusted-device records with a user-scoped token digest, label, expiry, last-use, and revocation timestamps. All remembered-device lookup and verification must include `user_id`; a token is never looked up globally. |
| `auth_sessions` | PK `session_id`; FK `user_id`; optional FK `remembered_device_id` | Authenticated session metadata; stores only session-token hash, IP bytes, user-agent, expiry and revocation state. |
| `refresh_tokens` | PK `refresh_token_id`; FK `session_id`; optional self-FK `replaced_by_token_id` | Refresh-token rotation chain; token hash, expiry, consumption and revocation times. Store no raw bearer token. |
| `login_events` | PK `login_event_id`; nullable FK `user_id` | Append-oriented login outcomes, attempted identifier, IP, user-agent and event time. Retention and identifier privacy must be defined. |
| `security_events` | PK `security_event_id`; nullable FKs `user_id`, `actor_user_id` | Security-relevant events with code, optional structured JSON details and timestamp. |

## Roles and permissions

| Entity | Primary key / foreign keys | Meaning and important attributes |
|---|---|---|
| `roles` | PK `role_code` | Extensible global roles; display name, description, active/system flags. Role names are catalog values, not application authorization logic. |
| `permissions` | PK `permission_code`; unique `(permission_scope, resource_code, action_code)` | Permission catalog; scope is `global`, `project`, or `object`; resource and action identify the capability. |
| `user_roles` | Composite PK `(user_id, role_code)`; FKs to users, roles, optional grantor user | One current assignment row per user/role pair, with grant time and optional revocation time. Re-granting reactivates/updates that row; preserve each grant/revoke event separately in audit/security logs if full history is required. |
| `role_permissions` | Composite PK `(role_code, permission_code)`; FKs to roles and permissions | Global role grants. |
| `role_inheritance` | Composite PK `(role_code, inherits_role_code)`; two FKs to roles | Directed inheritance edge; application must prevent indirect cycles and define evaluation order. |
| `project_roles` | PK `project_role_code` | Project-specific role catalog, e.g. owner/editor/viewer. `is_shareable=1` marks roles that may be used for bearer links; owner is never shareable. |
| `project_role_permissions` | Composite PK `(project_role_code, permission_code)`; FKs to project roles and permissions | Maps project roles to project/object-scoped permissions. Review starter grants before production. |

## Projects and studio object metadata

| Entity | Primary key / foreign keys | Meaning and important attributes |
|---|---|---|
| `project_statuses` | PK `status_code` | Project lifecycle catalog and terminal-state flag. |
| `project_categories` | PK `category_id`; unique `category_code` | Optional project classification and active flag. |
| `studios` | PK `studio_code` | Studio catalog; seeded with Database, Diagram, Vector, and Chart. New studios are catalog additions, not new databases. |
| `studio_object_types` | Composite PK `(studio_code, object_type_code)`; FK `studio_code` | Extensible type registry with display name, schema version, optional JSON schema and active flag. |
| `projects` | PK `project_id`; FKs owner user, Studio, optional category, status; unique owner/slug and project/Studio pair | Project identity and metadata; name, slug, description, lifecycle timestamps and soft deletion. Each project has one Studio. |
| `project_members` | Composite PK `(project_id, user_id)`; FKs project, user, project role, optional inviter | Project membership, invitation/acceptance/removal state and role. |
| `project_tags` | PK `tag_id`; FK owner user; unique owner/name | User-owned tag name and optional color. |
| `project_tag_assignments` | Composite PK `(project_id, tag_id)`; FKs project, tag, optional assigning user | Many-to-many project/tag association with assignment time. |
| `project_settings` | PK/FK `project_id` | Optional one-to-one project settings JSON; database validates JSON syntax, application validates setting schema. |
| `project_objects` | PK `object_id`; FKs `(project_id, studio_code)`, `(studio_code, object_type_code)`, optional same-project parent | Generic object identity, stable project-local key, optional parent, display name and small metadata JSON. Large object payload belongs in versioned project files. |
| `project_object_permissions` | Composite PK `(project_id, object_id, user_id, permission_code)`; FKs object, user, permission and optional grantor | Object-level user permission overrides/grants. |

## Storage, project versions, and sharing

| Entity | Primary key / foreign keys | Meaning and important attributes |
|---|---|---|
| `storage_providers` | PK `provider_code` | Storage backend catalog; optional non-secret JSON configuration. Keep credentials outside this table. |
| `storage_objects` | PK `storage_object_id`; FKs provider and optional creator; unique `(provider_code, storage_key)` | File metadata: opaque storage key/path, original name, media type, byte size, SHA-256 checksum, compression, lifecycle timestamps. No file bytes are required here. |
| `project_versions` | PK `version_id`; FKs project, storage object, optional same-project base/restoration versions, optional creator; unique project/version number | Immutable version metadata; schema version, manual/autosave/recovery/import/restore kind, description, optional JSON comparison summary, checksum, recovery marker and timestamp. |
| `project_save_states` | PK/FK `project_id`; optional same-project FK latest version | One-to-zero-or-one save coordinator per project; latest content hash, save state, attempt/success times and application error code. |
| `project_assets` | PK `asset_id`; FKs project, storage object, optional uploader; unique project/storage pair | Project-to-file association with asset kind and optional metadata. |
| `project_share_links` | PK `share_link_id`; FKs project, permission role, optional creator; unique token hash | Required bounded expiry, granted project role, creation metadata and revocation. Never store the raw share token. Owner links are forbidden by backend policy and a database owner-shareability check. |
| `project_activity_logs` | PK `activity_id`; FKs project and optional actor | Project-scoped activity event code, optional JSON details and occurrence time. |

## Notifications, policies, and administration

| Entity | Primary key / foreign keys | Meaning and important attributes |
|---|---|---|
| `notification_types` | PK `notification_type_code` | Notification type catalog and active state. |
| `notifications` | PK `notification_id`; FKs recipient user and notification type | In-app message title/body, optional JSON payload, creation/read/expiry timestamps. |
| `notification_preferences` | Composite PK `(user_id, notification_type_code)`; FKs user and type | Per-user in-app, email, and push channel preferences. Delivery mechanisms are outside this schema. |
| `announcements` | PK `announcement_id`; optional FK author | Admin-authored message, draft/scheduled/published/archived state and optional display interval. |
| `system_settings` | PK `setting_key`; optional FK updater | System-level JSON setting value, description, update actor and timestamp. Do not put credentials in the JSON value. |
| `policy_versions` | PK `policy_version_id`; optional FK creator; unique policy type/version label | Immutable policy version metadata, external content path, content digest, publication state and effective/publication times. |
| `user_policy_acceptances` | Composite PK `(user_id, policy_version_id)`; FKs user and policy version | Acceptance timestamp, optional source IP and user-agent for a specific immutable policy version. |
| `audit_logs` | PK `audit_id`; optional FK actor | Cross-module audit action, subject type/id, request correlation ID, optional JSON metadata, IP and timestamp. Preserve per approved retention policy. |

## Important domains and implementation notes

- Token/checksum columns are fixed-length ASCII 64-character hex strings. They
  hold keyed HMAC or cryptographic digests, not original secrets or file
  contents. Low-entropy OTP values must use keyed HMAC with an external secret.
- IP addresses use `VARBINARY(16)` so IPv4 and IPv6 can be represented. Convert
  with application networking utilities; do not assume text formatting.
- JSON columns are `LONGTEXT` plus syntax checks, not a substitute for core
  relational attributes. Use versioned application validation schemas.
- `deleted_at` is present on users, projects, and storage objects. A soft
  delete does not automatically cascade; application queries must explicitly
  exclude deleted records where appropriate.
- The database does not guarantee role inheritance is acyclic or non-self,
  a tag/project
  ownership match, project-object parent is not itself or acyclic,
  project owner membership, version file presence, external
  storage existence, or allowed JSON schema versions. These are service-layer
  invariants and need integration tests.
- Enforce `permission_scope` semantics in authorization services: global role
  grants should use global permissions, project-role grants should use project
  or object permissions, and object-level grants should use object-scoped
  permissions. The foreign keys guarantee that permission codes exist, but
  they do not compare a referenced permission's scope.
