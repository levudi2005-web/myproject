# USaD Database Design

## Purpose and scope

This directory contains a deployment-oriented relational design for the USaD
application database named `usad`, using MariaDB and InnoDB. MariaDB is
installed on the VPS, and local administrator socket access has been confirmed.

Status on the VPS (applied by the operator): the `usad` schema has been created
from the baseline scripts in the documented order (44 base tables, 70 foreign
keys, 3 views) plus `09_policy_versions.sql`, and the Node.js backend in
`../server/` uses this schema for registration, OTP verification, sign-in,
sessions, and password recovery. The backend connects as `root@localhost`
without a password over the local Unix socket
(`/run/mysqld/mysqld.sock`), matching the `unix_socket` authentication root
already has on this VPS. That root connection is an operator decision for the
current single-VPS deployment and stays local: root authentication was not
changed, and no remote root login was enabled. Replacing it with the dedicated
`usad_app` account from `08_app_user.sql` is still recommended before real
production use.

The design covers identity and authentication metadata, data-driven RBAC,
projects and studio content metadata, project file and asset references,
versions and autosave state, notifications, policies, and audit records. It
keeps large project documents and binary assets on managed storage rather than
placing their contents in relational rows.

## Compatibility assumptions

- Target syntax: MariaDB 10.6 or newer, InnoDB, `utf8mb4`, and
  `utf8mb4_unicode_ci`.
- The VPS currently has MariaDB **10.11.14-MariaDB-0ubuntu0.24.04.1** installed.
  The design targets MariaDB 10.6+; test the scripts against this server
  version in an isolated staging schema before applying them to `usad`.
- The scripts use MariaDB-supported `CHECK`, `JSON_VALID`, `DATETIME(6)`,
  `CURRENT_TIMESTAMP(6)`, `CREATE OR REPLACE VIEW`, and `CREATE USER` syntax.
  `JSON` is intentionally represented as validated `LONGTEXT` for portable
  MariaDB behavior.
- No SQL from this design has been run against the VPS or any live database.
- No PostgreSQL-specific syntax or Docker dependency is used.

## VPS administrator connection

The local MariaDB administrator connection was verified using the operating
system's root account over the Unix socket. From an authorized VPS shell, use:

```sh
sudo mariadb --protocol=socket
```

No MariaDB password is entered for this local socket-authenticated connection.
This is **not** a blank-password remote root account: keep root access local,
do not change its authentication method, and do not use root in application
configuration. MariaDB currently listens on `127.0.0.1:3306`; the application
account design is separate and documented in `08_app_user.sql`.

## Files and execution order

On a new, empty target, review and execute:

1. `01_create_database.sql` — create the single `usad` schema if absent.
2. `02_tables.sql` — create the 44 InnoDB base tables.
3. `04_indexes.sql` — create explicit secondary and FK-supporting indexes.
4. `03_constraints.sql` — add UNIQUE, CHECK, and FOREIGN KEY constraints.
5. `05_seed_data.sql` — add safe reference data and starter RBAC definitions.
6. `06_views.sql` — add operational read views.
7. `07_triggers.sql` — documentation only; there are intentionally no triggers.
8. `08_app_user.sql` — operator template only. Do not run it unchanged.
   It contains no executable `CREATE USER` or password statement.
9. `09_policy_versions.sql` — idempotent policy version reference rows
   (`terms`, `privacy`, `cookies`, label `2026-01`, status `draft`) whose
   `content_sha256` matches the deployed policy pages; required so registration
   can record `user_policy_acceptances`.
10. `10_seed_accounts.sql` — idempotent bootstrap for the two real accounts
    `admin` (role `admin`) and `demo_user` (role `user`) with bcrypt hashes,
    profiles, credentials, policy acceptances and no plaintext passwords.
    Passwords are stored outside the repository on the VPS
    (`/etc/usad/admin-credentials.txt`, `/etc/usad/demo-credentials.txt`).
11. `11_workspaces_and_admin.sql` — forward migration adding
    `auth_sessions.session_scope` (`user`/`admin`) and the `user_workspaces`
    table used by the per-user 100 MB Docker workspace (container name, volume,
    ext4 image path, loop symlink, quota, status). Safe to re-run.
12. `11_workspaces_and_admin.sql` also represents the schema change for fresh
    installs; `02_tables.sql` and `03_constraints.sql` have been updated with
    the same columns/table/indexes for new databases.

Create `usad_app` separately from a protected operator process only after
reviewing the host and privileges. Grant only `SELECT`, `INSERT`, `UPDATE`, and
`DELETE` on `usad`; never grant DDL, `FILE`, `GRANT`, or server-wide privileges.
Existing-account password rotation is a separate controlled operator action.

### Important deployment limitation

The initial table and seed scripts are safe to re-run in limited ways, but
`03_constraints.sql` and `04_indexes.sql` are deliberately one-time steps and
will fail if their named constraints/indexes already exist. These files are a
fresh-install baseline, not a versioned migration system. Before upgrading a
deployed schema, create reviewed forward-only migrations, take a verified
backup, and test the migration and rollback/recovery plan in staging. Do not
re-run the baseline scripts as an upgrade mechanism.

## Design overview

- **One database:** all Studio modules share the `usad` database.
- **Normalized relations:** account status, studio, object type, permission,
  notification type, project status/category, and role catalogs are modeled
  relationally. Many-to-many relations use explicit join tables.
- **Extensible studios:** `studios` and `studio_object_types` describe the
  available Studios and supported generic object types. A project belongs to
  one Studio. `project_objects` records generic object identities, hierarchy,
  and small metadata; Studio-specific payloads remain in versioned project
  documents.
- **Data-driven access control:** roles, permissions, role assignments,
  permission mappings, and role inheritance are data, not application
  assumptions about a hard-coded role name. Project membership, project roles,
  share links, and object-level grants provide narrower access scopes.
- **File-backed storage:** `storage_providers` and `storage_objects` hold
  storage identity, key/path, size, checksum, compression, and lifecycle
  metadata. `project_versions` and `project_assets` reference those records.
  The application must keep filesystem/object-store changes coordinated with
  database transactions and define cleanup/reconciliation behavior.
- **Import/export:** serialize project documents as versioned JSON, validate
  the schema version on import, and record compressed `.json.gz` files with
  `compression_code = 'gzip'`. Imported documents can be recorded with
  `version_kind = 'import'`; exports may read an immutable version and stream
  JSON or GZIP without creating another project version. Persist any
  comparison summary as validated `comparison_metadata_json` on a version.
- **Autosave deduplication:** lock the parent `projects` row and ensure/create
  the `project_save_states` row in a transaction, compare the incoming canonical
  content SHA-256 with the stored
  hash, and avoid writing a new version when unchanged. For changed content,
  write/verify the compressed file, insert the storage object and version,
  update save state, and commit. Retry/version allocation must be serialized
  per project. There is no trigger because the database cannot atomically
  manage external files.
- **Secrets:** only password hashes and hashes of authentication/session/share
  tokens are stored. Hash tokens before insertion; never persist raw bearer
  tokens. Use a modern password hashing scheme such as Argon2id or bcrypt with
  library-managed salts and parameters.
- **Deletion and retention:** user-facing entities use `deleted_at` where
  appropriate. Hard deletion policies are explicit in foreign keys. Security,
  login, and audit data have retention/privacy implications; define and
  enforce a retention schedule before production use.

## Included read views

- `v_project_overview` returns active project metadata, Studio/category/status
  labels, active member count, and latest save-state/version data.
- `v_user_unread_notification_counts` counts non-expired unread notifications
  for non-deleted accounts.
- `v_project_storage_usage` sums each distinct storage object referenced by a
  project's versions or assets, avoiding double counting within a project.

These are convenience projections, not authorization boundaries. The
application must still enforce access checks on every query and must not
expose a view merely because it exists.

## Model and reference documents

- [DATA_DICTIONARY.md](./DATA_DICTIONARY.md) describes the entities and their
  important attributes.
- [RELATIONSHIPS.md](./RELATIONSHIPS.md) lists cardinality, identifying status,
  and deletion behavior.
- [MODELS.md](./MODELS.md) contains the MCD, MLD, MPD summary, ERD, and UML
  class-diagram view.
- [POWERDESIGNER_GUIDE.md](./POWERDESIGNER_GUIDE.md) describes how to build
  corresponding PowerDesigner models.

The SQL table definitions and constraints are authoritative for exact column
types, nullability, defaults, keys, and names. The model documents explain the
business meaning and are intended to remain synchronized with the SQL.

## Review checklist before approval

- Confirm the SQL mode and re-check the MariaDB version before deployment.
- Review every retention, privacy, and hard-delete policy, especially for
  authentication history, audit records, projects, and external files.
- Define application-side validation for email normalization, role-inheritance
  cycles, project ownership/tag consistency, token lifecycle, JSON schema
  versions, and cross-file/database consistency.
- Review the seeded RBAC matrix; it is starter data, not a finished production
  security policy.
- In staging, apply the scripts in order, verify all FKs and indexes, run
  representative transaction and recovery tests, and check query plans for
  expected workloads.
- Back up and verify restore before deploying any approved schema.
