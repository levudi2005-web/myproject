# USaD Relationships and Cardinalities

Notation: `A 1 — 0..N B` means one `A` can be referenced by zero or many `B`
rows, while each `B` row references exactly one `A`. Optional foreign keys are
called out explicitly. Unless stated otherwise, the relationship is
non-identifying; see the identifying-relationship list below.

## Account and authentication

| Parent → child | Cardinality | Foreign key / behavior |
|---|---|---|
| `account_statuses` → `users` | 1 — 0..N | `users.status_code`; delete restricted, code updates cascade. |
| `users` → `user_profiles` | 1 — 0..1 | `user_profiles.user_id` is both PK and FK; user deletion cascades. |
| `storage_objects` → `user_profiles` as avatar | 1 — 0..N | Optional avatar reference; deleting the storage metadata sets the profile avatar ID to NULL. |
| `users` → `user_credentials` | 1 — 0..1 | `user_credentials.user_id` is both PK and FK; user deletion cascades. Password hash only. |
| `users` → `auth_challenges` | 1 — 0..N | Optional `user_id` supports a challenge before the account is resolved; deleting a user cascades attached challenges. |
| `users` → `remembered_devices` | 1 — 0..N | User deletion cascades. |
| `users` → `auth_sessions` | 1 — 0..N | User deletion cascades. |
| `remembered_devices` → `auth_sessions` | 1 — 0..N | Session reference is optional; deleting a device sets `remembered_device_id` to NULL. |
| `auth_sessions` → `refresh_tokens` | 1 — 0..N | Session deletion cascades tokens. |
| `refresh_tokens` → `refresh_tokens` | 1 — 0..N references | Optional `replaced_by_token_id`; deletion of a replacement sets incoming references to NULL. Application must enforce a valid rotation chain and keep it within one session. |
| `users` → `login_events` | 1 — 0..N | Nullable user reference; deleting a user preserves event and sets user ID NULL. |
| `users` → `security_events` (subject and actor) | 1 — 0..N per role | Both references are nullable and set NULL on user deletion; security events remain. |
| `users` → `user_external_identities` | 1 — 0..N | Each provider link belongs to one user; user deletion cascades links. `(provider_code, provider_subject)` is globally unique. |

## Global roles and permissions

| Parent → child | Cardinality | Foreign key / behavior |
|---|---|---|
| `users` ↔ `roles` | N — N | `user_roles`; user deletion cascades, role deletion is restricted, optional grantor is set NULL. |
| `roles` ↔ `permissions` | N — N | `role_permissions`; deleting either catalog row cascades its mapping. |
| `roles` ↔ `roles` | N — N recursive | `role_inheritance`; deleting either role removes the inheritance edge. The application must prevent longer inheritance cycles. |
| `users` → `user_roles` as grantor | 1 — 0..N | Optional `granted_by_user_id`; set NULL on user deletion. |

## Project roles, projects, and studios

| Parent → child | Cardinality | Foreign key / behavior |
|---|---|---|
| `project_roles` ↔ `permissions` | N — N | `project_role_permissions`; project-role deletion cascades, permission deletion is restricted. |
| `users` → `projects` as owner | 1 — 0..N | Required owner; hard deletion of an owner is restricted while projects exist. |
| `studios` → `projects` | 1 — 0..N | Required Studio; Studio deletion is restricted while referenced. |
| `project_categories` → `projects` | 1 — 0..N | Optional category; category deletion sets project category to NULL. |
| `project_statuses` → `projects` | 1 — 0..N | Required status; status deletion is restricted. |
| `studios` → `studio_object_types` | 1 — 0..N | The Studio code is part of the child primary key. |
| `studio_object_types` → `project_objects` | 1 — 0..N | Composite Studio/type FK; deleting a used type is restricted. |
| `projects` → `project_members` | 1 — 0..N | Project deletion cascades membership rows. |
| `users` → `project_members` | 1 — 0..N | User deletion cascades membership rows. |
| `project_roles` → `project_members` | 1 — 0..N | Member must have one project role; role deletion is restricted while used. |
| `users` → `project_members` as inviter | 1 — 0..N | Optional inviter; set NULL on user deletion. |
| `users` → `project_tags` as owner | 1 — 0..N | User deletion cascades personal tags. |
| `projects` ↔ `project_tags` | N — N | `project_tag_assignments`; either side deletion cascades assignments. |
| `users` → `project_tag_assignments` as actor | 1 — 0..N | Optional assigning user; set NULL on user deletion. |
| `projects` → `project_settings` | 1 — 0..1 | `project_settings.project_id` is both PK and FK; project deletion cascades. |
| `projects` → `project_objects` | 1 — 0..N | Composite project/Studio FK ensures object Studio matches project Studio; project deletion cascades. |
| `project_objects` → `project_objects` | 1 — 0..N children | Optional parent constrained to the same project; parent deletion cascades descendants. The application must prevent indirect hierarchy cycles. |
| `project_objects` ↔ `users` | N — N with permission dimension | `project_object_permissions` links an object, user, and permission; object/user deletion cascades, permission deletion is restricted, optional grantor is set NULL. |
| `users` → `project_object_permissions` as grantor | 1 — 0..N | Optional `granted_by_user_id`; set NULL on user deletion. |

The database ensures a project object's Studio matches its project and its
type belongs to that Studio. It does not enforce that a tag is only assigned
to a project owned by the tag owner, or that a project's declared owner also
has a membership row with the `owner` project role; the application must keep
those business rules consistent.

## File storage, versions, and sharing

| Parent → child | Cardinality | Foreign key / behavior |
|---|---|---|
| `storage_providers` → `storage_objects` | 1 — 0..N | Provider deletion restricted while objects exist. |
| `users` → `storage_objects` as creator | 1 — 0..N | Optional creator; set NULL on user deletion. |
| `projects` → `project_versions` | 1 — 0..N | Project deletion cascades versions; storage-object deletion is restricted while referenced. |
| `storage_objects` → `project_versions` | 1 — 0..N | Required file reference. |
| `project_versions` → `project_versions` as base/restoration source | 1 — 0..N references | Optional composite same-project links; deletion is restricted until references are cleared. |
| `users` → `project_versions` as creator | 1 — 0..N | Optional creator; set NULL on user deletion. |
| `projects` → `project_save_states` | 1 — 0..1 | Save state has project PK/FK and is deleted with the project. |
| `project_versions` → `project_save_states` as latest version | 1 — 0..1 current-state references | Optional same-project composite reference; deletion is restricted until the save-state link is cleared. |
| `projects` ↔ `storage_objects` through `project_assets` | N — N | Each project/storage pair may occur once; deleting project cascades the association, while deleting referenced storage is restricted. |
| `users` → `project_assets` as uploader | 1 — 0..N | Optional uploader; set NULL on user deletion. |
| `projects` → `project_share_links` | 1 — 0..N | Project deletion cascades links. |
| `project_roles` → `project_share_links` | 1 — 0..N | Each link grants one role and requires `expires_at`; role deletion restricted while used. Owner links are prohibited; service validation must require `is_shareable=1` and a lifetime no longer than 30 days. |
| `users` → `project_share_links` as creator | 1 — 0..N | Optional creator; set NULL on user deletion. |
| `projects` → `project_activity_logs` | 1 — 0..N | Project deletion cascades activity rows. |
| `users` → `project_activity_logs` as actor | 1 — 0..N | Optional actor; set NULL on user deletion. |

Storage rows represent provider-managed file identities, not file contents.
Project-version pointers use same-project foreign keys for version lineage.
When deleting a project or version, application cleanup must coordinate database
deletion with the external storage provider; foreign keys cannot remove files.

## Notifications, policies, and administration

| Parent → child | Cardinality | Foreign key / behavior |
|---|---|---|
| `users` → `notifications` as recipient | 1 — 0..N | User deletion cascades notifications. |
| `notification_types` → `notifications` | 1 — 0..N | Type deletion restricted while used. |
| `users` ↔ `notification_types` | N — N | `notification_preferences`; either referenced row deletion cascades preferences. |
| `users` → `announcements` as author | 1 — 0..N | Optional author; set NULL on user deletion. |
| `users` → `system_settings` as updater | 1 — 0..N | Optional updater; set NULL on user deletion. |
| `users` → `policy_versions` as creator | 1 — 0..N | Optional creator; set NULL on user deletion. |
| `users` ↔ `policy_versions` | N — N | `user_policy_acceptances`; user deletion cascades acceptance rows, policy deletion is restricted. |
| `users` → `audit_logs` as actor | 1 — 0..N | Optional actor; set NULL on user deletion so audit records can remain. |

## Identifying relationships

The child's primary key contains the parent key for these relationships, so
model them as identifying in the logical/PowerDesigner model:

- `users` → `user_profiles`, `user_credentials`
- `projects` → `project_settings`, `project_save_states`
- `roles`/`permissions` → `role_permissions`
- `roles` → `role_inheritance` (both role references)
- `project_roles`/`permissions` → `project_role_permissions`
- `projects`/`users` → `project_members`
- `projects`/`project_tags` → `project_tag_assignments`
- `project_objects`/`users`/`permissions` → `project_object_permissions`
- `users`/`notification_types` → `notification_preferences`
- `users`/`policy_versions` → `user_policy_acceptances`

All other listed relationships are non-identifying: the child has its own
primary key independent of the parent's key.

## Deletion summary

- **CASCADE:** dependent membership/mapping/state rows where they have no
  independent meaning; session secrets/challenges; project-owned operational
  rows; user-owned preference/profile/auth rows.
- **SET NULL:** optional human actor/creator links and removable optional
  category/device references, preserving the dependent record.
- **RESTRICT:** required catalog references, project ownership, storage
  references, policy acceptance history, and version lineage references.
- **Soft delete:** `users`, `projects`, and `storage_objects` have `deleted_at`.
  Soft deletion is an application state change, not an FK action. Design
  retention and eventual physical-file deletion explicitly.
