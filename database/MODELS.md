# USaD Database Models

This document provides the conceptual (MCD), logical (MLD), and physical
(MPD) views, plus ERD and UML views. The SQL files are authoritative for
physical names, types, nullability, constraints, and indexes.

## 1. MCD — Conceptual Data Model

The conceptual model describes business concepts independently of MariaDB
types:

### Identity and access

`User`, `UserProfile`, `UserCredential`, `AccountStatus`,
`AuthenticationChallenge`, `RememberedDevice`, `LoginSession`, `RefreshToken`,
`LoginEvent`, `SecurityEvent`, and `ExternalIdentity`.

`Role`, `Permission`, `UserRole`, `RolePermission`, and `RoleInheritance`
describe global authorization. `ProjectRole` and `ProjectRolePermission`
describe project-scoped roles and their data-driven grants.

### Workspaces and Studios

`Project`, `ProjectMember`, `ProjectStatus`, `ProjectCategory`, `ProjectTag`,
`ProjectTagAssignment`, and `ProjectSettings` describe the project workspace.
`Studio` and `StudioObjectType` define extensible Studio modules and object
types. `ProjectObject` and `ProjectObjectPermission` model generic object
identity, object hierarchy, and optional per-user object grants.

### Files, versions, and sharing

`StorageProvider` and `StorageObject` model the storage abstraction.
`ProjectVersion`, `ProjectSaveState`, and `ProjectAsset` connect projects to
immutable file versions, current autosave state, and uploaded assets.
`ProjectShareLink` expresses delegated project access and
`ProjectActivityLog` records project activity.

### Platform services and governance

`NotificationType`, `Notification`, `NotificationPreference`,
`Announcement`, and `SystemSetting` support platform communication and
configuration. `PolicyVersion` and `UserPolicyAcceptance` retain policy
history and acceptance. `AuditLog` records administrative and cross-module
actions.

The model has exactly one database/schema, `usad`. A project has exactly one
Studio; Studio-specific formats are represented through the Studio/type
catalog and versioned JSON project files, rather than a new database or an
entity table for every shape/chart/diagram element.

## 2. MLD — Logical Data Model

The relational model has 44 entities/tables after the external-identity
remediation. Generated identifiers are logical
surrogate keys; reference catalogs use stable codes. Relationship entities
resolve N:N relations:

- Global RBAC: `USER_ROLE`, `ROLE_PERMISSION`, `ROLE_INHERITANCE`.
- Project authorization: `PROJECT_MEMBER`, `PROJECT_ROLE_PERMISSION`,
  `PROJECT_OBJECT_PERMISSION`, and `PROJECT_SHARE_LINK`.
- Tags: `PROJECT_TAG_ASSIGNMENT`.
- Notification preferences: `NOTIFICATION_PREFERENCE`.
- Policy acceptance: `USER_POLICY_ACCEPTANCE`.
- Project files: `PROJECT_VERSION` and `PROJECT_ASSET` associate project
  records with storage metadata; large file bytes remain outside the model.

The core logical functional dependencies are:

- `user_id` identifies a user and its optional profile/credential record;
  username and email are independently unique.
- `project_id` identifies a project; `(owner_user_id, slug)` is unique.
- `(project_id, user_id)` identifies one project membership.
- `(project_id, object_id)` is unique and supports a composite parent/object
  permission reference. `object_id` remains the object primary key.
- `(project_id, version_number)` is unique; version lineage and save-state
  references are constrained to the same project.
- `(provider_code, storage_key)` identifies a provider-specific file.
- Each bridge table's composite primary key prevents duplicate associations.

Ordinary relational attributes are normalized to 3NF. JSON is retained only
for genuinely variable project/settings/event payloads and is not used to
replace normalized users, permissions, membership, categories, or status
relationships. Application-level validations remain necessary for cross-row
rules that are not simple foreign keys (see `DATA_DICTIONARY.md`).

### MCD/MLD relationship highlights

- One `User` may have zero or one profile and credential record.
- One `User` may own many projects; every project has one owner and one Studio.
- Projects and users have an N:N membership relation through `ProjectMember`,
  each membership having one `ProjectRole`.
- Users and global roles have an N:N relation through `UserRole`; roles and
  permissions have an N:N relation through `RolePermission`.
- Projects and tags have an N:N relation through `ProjectTagAssignment`.
- Studios have many registered object types; a project contains zero or many
  generic objects, each of a registered type within its Studio.
- Projects have many versions and assets, each referring to storage metadata.
  Save state is zero-or-one per project.
- Users and policy versions have an N:N acceptance relation.

## 3. MPD — Physical Data Model

The physical model is implemented as SQL for MariaDB:

- Schema: `usad`, `utf8mb4`, `utf8mb4_unicode_ci`.
- Tables: 44, all `ENGINE=InnoDB`.
- Integer identifiers: `BIGINT UNSIGNED AUTO_INCREMENT` or stable composite
  keys where appropriate.
- Time values: `DATETIME(6)`; server/session timezone should be UTC by
  deployment convention.
- JSON-like values: `LONGTEXT` with `JSON_VALID` checks where applicable.
- IP values: `VARBINARY(16)` for IPv4/IPv6 binary representations.
- SHA-256 digests: 64-character ASCII binary-collated values.
- Key rules: inline primary keys, explicit unique/check/FK constraints and
  secondary indexes in separate ordered scripts.
- Transaction engine: InnoDB.

The physical scripts are `01_create_database.sql`, `02_tables.sql`,
`04_indexes.sql`, `03_constraints.sql`, `05_seed_data.sql`, and
`06_views.sql`. `07_triggers.sql` documents why no trigger is needed.
`08_app_user.sql` is an optional operator-only account creation script and
must have its password placeholder replaced locally before use.

MariaDB 10.6+ is the minimum compatibility target. The audited VPS install
is MariaDB 10.11.14, but the design has not been applied to any live database.
Validate syntax and behavior in isolated staging on MariaDB 10.11 before
production deployment.

## 4. ERD — Entity Relationship Diagrams

The following ERDs are split by domain for readability. `||--o{` represents
one-to-many; a junction table represents an N:N relationship. Optional FKs and
delete actions are documented precisely in `RELATIONSHIPS.md`. Each entity
shows its primary key (`PK`) and foreign key (`FK`) attributes; the exact SQL
types and nullability are in the MPD scripts.

### Identity, sessions, and audit

```mermaid
erDiagram
  ACCOUNT_STATUSES {
    string status_code PK
  }
  USERS {
    bigint user_id PK
    string status_code FK
  }
  USER_PROFILES {
    bigint user_id PK, FK
    bigint avatar_storage_object_id FK
  }
  USER_CREDENTIALS {
    bigint user_id PK, FK
  }
  AUTH_CHALLENGES {
    bigint challenge_id PK
    bigint user_id FK
  }
  REMEMBERED_DEVICES {
    bigint remembered_device_id PK
    bigint user_id FK
  }
  AUTH_SESSIONS {
    bigint session_id PK
    bigint user_id FK
    bigint remembered_device_id FK
  }
  REFRESH_TOKENS {
    bigint refresh_token_id PK
    bigint session_id FK
    bigint replaced_by_token_id FK
  }
  LOGIN_EVENTS {
    bigint login_event_id PK
    bigint user_id FK
  }
  SECURITY_EVENTS {
    bigint security_event_id PK
    bigint user_id FK
    bigint actor_user_id FK
  }
  USER_EXTERNAL_IDENTITIES {
    bigint external_identity_id PK
    bigint user_id FK
    string provider_code
    string provider_subject
  }
  AUDIT_LOGS {
    bigint audit_id PK
    bigint actor_user_id FK
  }
  STORAGE_OBJECTS {
    bigint storage_object_id PK
    string provider_code FK
    bigint created_by_user_id FK
  }
  ACCOUNT_STATUSES ||--o{ USERS : classifies
  USERS ||--o| USER_PROFILES : has
  STORAGE_OBJECTS ||--o{ USER_PROFILES : avatar
  USERS ||--o| USER_CREDENTIALS : authenticates_with
  USERS ||--o{ AUTH_CHALLENGES : verifies
  USERS ||--o{ REMEMBERED_DEVICES : trusts
  USERS ||--o{ AUTH_SESSIONS : opens
  REMEMBERED_DEVICES ||--o{ AUTH_SESSIONS : identifies
  AUTH_SESSIONS ||--o{ REFRESH_TOKENS : rotates
  REFRESH_TOKENS o|--o{ REFRESH_TOKENS : replaces
  USERS ||--o{ LOGIN_EVENTS : records
  USERS ||--o{ SECURITY_EVENTS : subject
  USERS ||--o{ SECURITY_EVENTS : actor
  USERS ||--o{ USER_EXTERNAL_IDENTITIES : links
  USERS ||--o{ AUDIT_LOGS : acts
```

### Global and project authorization

```mermaid
erDiagram
  USERS {
    bigint user_id PK
  }
  ROLES {
    string role_code PK
  }
  PERMISSIONS {
    string permission_code PK
  }
  USER_ROLES {
    bigint user_id PK, FK
    string role_code PK, FK
    bigint granted_by_user_id FK
  }
  ROLE_PERMISSIONS {
    string role_code PK, FK
    string permission_code PK, FK
  }
  ROLE_INHERITANCE {
    string role_code PK, FK
    string inherits_role_code PK, FK
  }
  PROJECT_ROLES {
    string project_role_code PK
    bool is_shareable
  }
  PROJECT_ROLE_PERMISSIONS {
    string project_role_code PK, FK
    string permission_code PK, FK
  }
  PROJECTS {
    bigint project_id PK
    bigint owner_user_id FK
    string studio_code FK
    bigint category_id FK
    string status_code FK
  }
  PROJECT_MEMBERS {
    bigint project_id PK, FK
    bigint user_id PK, FK
    string project_role_code FK
    bigint invited_by_user_id FK
  }
  STUDIOS {
    string studio_code PK
  }
  STUDIO_OBJECT_TYPES {
    string studio_code PK, FK
    string object_type_code PK
  }
  PROJECT_OBJECTS {
    bigint object_id PK
    bigint project_id FK
    string studio_code FK
    string object_type_code FK
    bigint parent_object_id FK
  }
  PROJECT_OBJECT_PERMISSIONS {
    bigint project_id PK, FK
    bigint object_id PK, FK
    bigint user_id PK, FK
    string permission_code PK, FK
    bigint granted_by_user_id FK
  }
  PROJECT_SHARE_LINKS {
    bigint share_link_id PK
    bigint project_id FK
    string permission_role_code FK
    bigint created_by_user_id FK
    datetime expires_at
  }
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : grants
  USERS ||--o{ USER_ROLES : grants_as_actor
  ROLES ||--o{ ROLE_PERMISSIONS : receives
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : granted
  ROLES ||--o{ ROLE_INHERITANCE : inherits
  ROLES ||--o{ ROLE_INHERITANCE : inherited
  PROJECT_ROLES ||--o{ PROJECT_ROLE_PERMISSIONS : receives
  PERMISSIONS ||--o{ PROJECT_ROLE_PERMISSIONS : granted
  PROJECTS ||--o{ PROJECT_MEMBERS : has
  USERS ||--o{ PROJECT_MEMBERS : joins
  USERS ||--o{ PROJECT_MEMBERS : invited_by
  PROJECT_ROLES ||--o{ PROJECT_MEMBERS : assigned
  PROJECT_ROLES ||--o{ PROJECT_ROLE_PERMISSIONS : receives
  PERMISSIONS ||--o{ PROJECT_ROLE_PERMISSIONS : grants
  PROJECT_ROLES ||--o{ PROJECT_SHARE_LINKS : grants
  USERS ||--o{ PROJECT_SHARE_LINKS : creates
  PROJECTS ||--o{ PROJECT_OBJECTS : contains
  STUDIOS ||--o{ STUDIO_OBJECT_TYPES : defines
  STUDIO_OBJECT_TYPES ||--o{ PROJECT_OBJECTS : types
  PROJECT_OBJECTS o|--o{ PROJECT_OBJECTS : parent_of
  PROJECT_OBJECTS ||--o{ PROJECT_OBJECT_PERMISSIONS : secures
  USERS ||--o{ PROJECT_OBJECT_PERMISSIONS : granted_to
  USERS ||--o{ PROJECT_OBJECT_PERMISSIONS : granted_by
  PERMISSIONS ||--o{ PROJECT_OBJECT_PERMISSIONS : grants
```

### Projects and studio storage

```mermaid
erDiagram
  USERS {
    bigint user_id PK
  }
  PROJECT_STATUSES {
    string status_code PK
  }
  PROJECT_CATEGORIES {
    bigint category_id PK
  }
  STUDIOS {
    string studio_code PK
  }
  PROJECT_ROLES {
    string project_role_code PK
  }
  PROJECTS {
    bigint project_id PK
    bigint owner_user_id FK
    string studio_code FK
    bigint category_id FK
    string status_code FK
  }
  PROJECT_MEMBERS {
    bigint project_id PK, FK
    bigint user_id PK, FK
    string project_role_code FK
    bigint invited_by_user_id FK
  }
  PROJECT_TAGS {
    bigint tag_id PK
    bigint owner_user_id FK
  }
  PROJECT_TAG_ASSIGNMENTS {
    bigint project_id PK, FK
    bigint tag_id PK, FK
    bigint assigned_by_user_id FK
  }
  PROJECT_SETTINGS {
    bigint project_id PK, FK
  }
  STORAGE_PROVIDERS {
    string provider_code PK
  }
  STORAGE_OBJECTS {
    bigint storage_object_id PK
    string provider_code FK
    bigint created_by_user_id FK
  }
  PROJECT_VERSIONS {
    bigint version_id PK
    bigint project_id FK
    bigint storage_object_id FK
    bigint based_on_version_id FK
    bigint restored_from_version_id FK
    bigint created_by_user_id FK
  }
  PROJECT_SAVE_STATES {
    bigint project_id PK, FK
    bigint latest_version_id FK
  }
  PROJECT_ASSETS {
    bigint asset_id PK
    bigint project_id FK
    bigint storage_object_id FK
    bigint uploaded_by_user_id FK
  }
  PROJECT_ACTIVITY_LOGS {
    bigint activity_id PK
    bigint project_id FK
    bigint actor_user_id FK
  }
  USERS ||--o{ PROJECTS : owns
  STUDIOS ||--o{ PROJECTS : hosts
  PROJECT_STATUSES ||--o{ PROJECTS : classifies
  PROJECT_CATEGORIES o|--o{ PROJECTS : categorizes
  USERS ||--o{ PROJECT_TAGS : owns
  PROJECTS ||--o{ PROJECT_TAG_ASSIGNMENTS : labeled
  PROJECT_TAGS ||--o{ PROJECT_TAG_ASSIGNMENTS : assigned
  USERS ||--o{ PROJECT_TAG_ASSIGNMENTS : assigned_by
  PROJECTS ||--o| PROJECT_SETTINGS : configures
  STORAGE_PROVIDERS ||--o{ STORAGE_OBJECTS : stores
  USERS ||--o{ STORAGE_OBJECTS : creates
  PROJECTS ||--o{ PROJECT_VERSIONS : versions
  STORAGE_OBJECTS ||--o{ PROJECT_VERSIONS : contains_file
  USERS ||--o{ PROJECT_VERSIONS : creates
  PROJECT_VERSIONS o|--o{ PROJECT_VERSIONS : based_on
  PROJECTS ||--o| PROJECT_SAVE_STATES : autosaves
  PROJECT_VERSIONS o|--o| PROJECT_SAVE_STATES : latest
  PROJECTS ||--o{ PROJECT_ASSETS : attaches
  STORAGE_OBJECTS ||--o{ PROJECT_ASSETS : references
  USERS ||--o{ PROJECT_ASSETS : uploads
  PROJECTS ||--o{ PROJECT_SHARE_LINKS : shares
  PROJECT_ROLES ||--o{ PROJECT_SHARE_LINKS : grants
  USERS ||--o{ PROJECT_SHARE_LINKS : creates
  PROJECTS ||--o{ PROJECT_ACTIVITY_LOGS : records
  USERS ||--o{ PROJECT_ACTIVITY_LOGS : acts
```

### Notifications and policy

```mermaid
erDiagram
  USERS {
    bigint user_id PK
  }
  NOTIFICATION_TYPES {
    string notification_type_code PK
  }
  NOTIFICATIONS {
    bigint notification_id PK
    bigint recipient_user_id FK
    string notification_type_code FK
  }
  NOTIFICATION_PREFERENCES {
    bigint user_id PK, FK
    string notification_type_code PK, FK
  }
  ANNOUNCEMENTS {
    bigint announcement_id PK
    bigint created_by_user_id FK
  }
  SYSTEM_SETTINGS {
    string setting_key PK
    bigint updated_by_user_id FK
  }
  POLICY_VERSIONS {
    bigint policy_version_id PK
    bigint created_by_user_id FK
  }
  USER_POLICY_ACCEPTANCES {
    bigint user_id PK, FK
    bigint policy_version_id PK, FK
  }
  USERS ||--o{ NOTIFICATIONS : receives
  NOTIFICATION_TYPES ||--o{ NOTIFICATIONS : categorizes
  USERS ||--o{ NOTIFICATION_PREFERENCES : configures
  NOTIFICATION_TYPES ||--o{ NOTIFICATION_PREFERENCES : configures
  USERS ||--o{ ANNOUNCEMENTS : authors
  USERS ||--o{ SYSTEM_SETTINGS : updates
  USERS ||--o{ POLICY_VERSIONS : creates
  USERS ||--o{ USER_POLICY_ACCEPTANCES : accepts
  POLICY_VERSIONS ||--o{ USER_POLICY_ACCEPTANCES : accepted_version
```

## 5. UML Class Diagram

This class diagram emphasizes service-level objects and associations. It is
not a replacement for the full relational ERD or the SQL physical model.

```mermaid
classDiagram
  class User {
    +userId: BigInt
    +username: String
    +email: String
    +statusCode: String
  }
  class UserProfile {
    +userId: BigInt
    +displayName: String
    +locale: String
    +timeZone: String
  }
  class UserCredential {
    +userId: BigInt
    +passwordHash: String
    +passwordChangedAt: DateTime
  }
  class Role {
    +roleCode: String
    +displayName: String
    +isActive: Boolean
  }
  class Permission {
    +permissionCode: String
    +scope: String
    +resource: String
    +action: String
  }
  class Project {
    +projectId: BigInt
    +projectName: String
    +slug: String
    +statusCode: String
  }
  class ProjectMember {
    +projectId: BigInt
    +userId: BigInt
    +membershipStatus: String
    +projectRoleCode: String
  }
  class ProjectRole {
    +projectRoleCode: String
    +displayName: String
    +isActive: Boolean
  }
  class Studio {
    +studioCode: String
    +displayName: String
    +isEnabled: Boolean
  }
  class StudioObjectType {
    +studioCode: String
    +objectTypeCode: String
    +schemaVersion: String
  }
  class ProjectObject {
    +objectId: BigInt
    +objectKey: String
    +objectTypeCode: String
  }
  class StorageObject {
    +storageObjectId: BigInt
    +storageKey: String
    +fileSizeBytes: BigInt
    +checksumSha256: String
  }
  class ProjectVersion {
    +versionId: BigInt
    +versionNumber: Integer
    +versionKind: String
    +contentSha256: String
    +comparisonMetadata: JSON
  }
  class ProjectSaveState {
    +projectId: BigInt
    +lastContentSha256: String
    +saveStatus: String
  }
  class ProjectAsset {
    +assetId: BigInt
    +assetKind: String
  }

  User "1" *-- "0..1" UserProfile : profile
  User "1" *-- "0..1" UserCredential : credential
  User "0..*" -- "0..*" Role : assigned through UserRole
  Role "0..*" -- "0..*" Permission : granted through RolePermission
  User "1" --> "0..*" Project : owns
  User "0..*" -- "0..*" Project : collaborates through ProjectMember
  ProjectMember "*" --> "1" ProjectRole : uses
  Project "0..*" --> "1" Studio : belongs to
  Studio "1" *-- "0..*" StudioObjectType : defines
  Project "1" *-- "0..*" ProjectObject : contains
  ProjectObject "*" --> "1" StudioObjectType : typed as
  ProjectObject "0..1" --> "0..*" ProjectObject : parent/children
  Project "1" *-- "0..*" ProjectVersion : versions
  ProjectVersion "*" --> "1" StorageObject : file
  Project "1" *-- "0..1" ProjectSaveState : current save state
  Project "1" *-- "0..*" ProjectAsset : assets
  ProjectAsset "*" --> "1" StorageObject : file
```

Join classes such as `UserRole`,
`RolePermission`, `ProjectRolePermission`, `ProjectTagAssignment`, and
`UserPolicyAcceptance` are omitted from this compact UML view but are fully
specified in the MLD, ERD, SQL, and relationship catalog.
