# USaD — Database Schema Audit & Validation

**Audit date:** 2026-12-20  
**Scope:** Static review of every file in `database/`; no schema or application
changes were made.

## 1. Executive summary

The design is a coherent MariaDB baseline with normalized identity, RBAC,
project, Studio registry, storage metadata, versioning, notifications, and
audit domains. Static checks found **43 tables, 43 primary keys, 69 foreign
keys, and 60 secondary indexes**. Every FK table/column reference matched a
declared column; FK column types (including unsignedness), referenced unique
keys, and child-side index coverage were consistent.

**Overall rating: promising design, not ready for production deployment yet.**
No confirmed Critical defect was found. There are **three High-priority
security/production gates**: low-entropy OTP digests, share links capable of
granting the full owner role without expiry, and project isolation depending
entirely on future backend checks. Several Medium findings need design or
operational decisions before implementation.

### Validation limits

MariaDB 10.11.14 is installed on the VPS and is within the stated MariaDB
10.6+ target. Per the task constraints, **no SQL was executed on the VPS or
against any database**, no database was created, and no server configuration
or data was changed. SQL syntax and deployment order were reviewed statically;
there is no runtime proof from applying these scripts to an isolated instance.

## 2. Files reviewed

All 13 files present in `database/` were read and cross-checked:

- [`01_create_database.sql`](./01_create_database.sql)
- [`02_tables.sql`](./02_tables.sql)
- [`03_constraints.sql`](./03_constraints.sql)
- [`04_indexes.sql`](./04_indexes.sql)
- [`05_seed_data.sql`](./05_seed_data.sql)
- [`06_views.sql`](./06_views.sql)
- [`07_triggers.sql`](./07_triggers.sql)
- [`08_app_user.sql`](./08_app_user.sql)
- [`DATA_DICTIONARY.md`](./DATA_DICTIONARY.md)
- [`MODELS.md`](./MODELS.md)
- [`RELATIONSHIPS.md`](./RELATIONSHIPS.md)
- [`POWERDESIGNER_GUIDE.md`](./POWERDESIGNER_GUIDE.md)
- [`README.md`](./README.md)

No other SQL or database-design document was present at audit time.

## 3. Critical findings

**None confirmed.**

## 4. High findings

### H-01 — OTP challenge digests are vulnerable to offline guessing

- **Location:** [`02_tables.sql`](./02_tables.sql#L50), [`03_constraints.sql`](./03_constraints.sql#L72), [`DATA_DICTIONARY.md`](./DATA_DICTIONARY.md#L19)
- **Issue:** `auth_challenges` uses a plain SHA-256 digest for several purposes,
  including `login_otp` and `email_otp`. A short numeric OTP has very low
  entropy; someone with a database dump can cheaply enumerate its possible
  values. `attempt_count` is present, but the schema does not cap it or enforce
  rate limits.
- **Impact:** A leaked database can expose valid OTPs before they expire,
  enabling account verification or recovery abuse if the challenge is still
  usable.
- **Recommendation:** Store a keyed HMAC digest for low-entropy OTPs using a
  key held outside the database (secret manager/environment), enforce a short
  expiry and strict attempt ceiling in the authentication service, and
  rate-limit by account and source. High-entropy reset tokens may use a
  cryptographic digest, but document the distinction. Do not store the HMAC
  key in SQL or Git.

### H-02 — Share links can be assigned the full owner role and never expire

- **Location:** [`02_tables.sql`](./02_tables.sql#L359), [`03_constraints.sql`](./03_constraints.sql#L180), [`05_seed_data.sql`](./05_seed_data.sql#L55)
- **Issue:** A share link references any `project_roles` row. The seed gives
  `owner` project deletion, member-management, sharing, and object permissions;
  meanwhile `expires_at` is nullable.
- **Impact:** If the future backend resolves a share token directly to its
  configured role, a mistakenly created or leaked permanent link can grant
  owner-level access to a project.
- **Recommendation:** Treat public/bearer sharing as a separate, restricted
  permission path. Prohibit `owner` for share links; allow only an explicit
  share-role allowlist (normally viewer, optionally editor), require a bounded
  expiry, check `revoked_at` and expiry on every request, and audit creation
  and revocation. Add database constraints only if the chosen rule can be
  represented without weakening role flexibility.

### H-03 — Cross-project authorization is a backend responsibility, not a DB guarantee

- **Location:** [`02_tables.sql`](./02_tables.sql#L243), [`02_tables.sql`](./02_tables.sql#L258), [`02_tables.sql`](./02_tables.sql#L308), [`README.md`](./README.md#L131)
- **Issue:** The schema records owners, memberships, roles, object grants, and
  share links, but MariaDB does not enforce row-level project isolation for
  the shared application account. A query without the correct ownership,
  membership, role, or share-link predicate can read or mutate another
  user's project.
- **Impact:** A missing authorization check in a Java endpoint or repository
  query can become a cross-tenant data exposure or modification.
- **Recommendation:** Before production use, centralize authorization in the
  service/repository layer and require it for every project, version, asset,
  object, export, and share operation. Add integration tests for owner,
  member, viewer, revoked/expired link, unrelated user, and deleted account
  cases. Do not treat possession of a `project_id` as authorization.

## 5. Medium findings

### M-01 — Project hard-delete cascades conflict with restrictive version links

- **Location:** [`03_constraints.sql`](./03_constraints.sql#L393), [`03_constraints.sql`](./03_constraints.sql#L399), [`03_constraints.sql`](./03_constraints.sql#L412), [`03_constraints.sql`](./03_constraints.sql#L415), [`RELATIONSHIPS.md`](./RELATIONSHIPS.md#L72)
- **Issue:** Project deletion cascades to `project_versions` and
  `project_save_states`, while version-to-version lineage and the save-state
  latest-version FK use `ON DELETE RESTRICT`.
- **Impact:** A project with version lineage or a save state pointing at a
  version may not be hard-deletable through the project cascade; behavior
  must not depend on cascade execution order.
- **Recommendation:** Define and test an explicit deletion sequence that first
  clears `latest_version_id`, `based_on_version_id`, and
  `restored_from_version_id` for the project, then deletes relational rows,
  and finally schedules external-file cleanup. Alternatively, revise the FK
  actions after deciding the required version-retention semantics.

### M-02 — Autosave locking assumes a save-state row already exists

- **Location:** [`README.md`](./README.md#L106), [`02_tables.sql`](./02_tables.sql#L336), [`MODELS.md`](./MODELS.md#L95)
- **Issue:** `project_save_states` is optional (zero-or-one row per project),
  but the documented autosave algorithm says to lock that row. A new project
  may have no row to lock, so concurrent first saves can allocate the same
  next version number.
- **Impact:** The unique `(project_id, version_number)` key prevents duplicate
  numbers but one save may fail or require retry; hash comparison is not
  serialized for the first save.
- **Recommendation:** Create the save-state row transactionally when creating
  a project, or lock the parent project row / use an atomic upsert before
  comparing hashes. Retry on the version-number unique-key conflict and test
  concurrent first saves.

### M-03 — No external identity mapping exists for future OAuth/account linking

- **Location:** [`02_tables.sql`](./02_tables.sql#L17), [`02_tables.sql`](./02_tables.sql#L40), [`DATA_DICTIONARY.md`](./DATA_DICTIONARY.md#L18)
- **Issue:** The schema has local users and password credentials but no
  provider/subject mapping for Google, GitHub, or another external identity.
- **Impact:** Future account linking cannot reliably distinguish a provider
  identity from an email address, prevent one provider identity being linked
  to multiple accounts, or unlink providers safely.
- **Recommendation:** Before implementing OAuth, add an external-identity
  relation with `user_id`, provider code, immutable provider subject, created
  and last-used timestamps, and a unique `(provider_code, provider_subject)`
  key. Avoid storing provider access/refresh tokens unless required; if
  required, encrypt them using keys outside the database.

### M-04 — Soft deletion and authentication/session state can disagree

- **Location:** [`02_tables.sql`](./02_tables.sql#L17), [`02_tables.sql`](./02_tables.sql#L25), [`02_tables.sql`](./02_tables.sql#L75), [`03_constraints.sql`](./03_constraints.sql#L244)
- **Issue:** `users.status_code` and `users.deleted_at` are independent, and
  soft-deleting a user does not revoke their sessions or remembered devices.
  The database also does not enforce that a terminal account status matches
  `deleted_at`.
- **Impact:** A stale session can remain usable if an endpoint checks only
  session expiry and not the current user's status/deletion state.
- **Recommendation:** Define one authoritative account-state policy. On
  disable/delete, revoke sessions and remembered devices in the same service
  transaction; check status and `deleted_at` on authenticated requests. Add
  consistency tests for soft delete, restore, disable, and session revocation.

### M-05 — Relationship documentation overstates mandatory cardinality

- **Location:** [`RELATIONSHIPS.md`](./RELATIONSHIPS.md#L3), [`MODELS.md`](./MODELS.md#L129)
- **Issue:** The relationship legend says every child row references exactly
  one parent, but several FK columns are nullable (`auth_challenges.user_id`,
  event actors, `remembered_device_id`, category, latest version, and others).
  Some Mermaid edges also draw these as mandatory.
- **Impact:** A PowerDesigner model copied literally from the diagrams may
  incorrectly mark optional relationships mandatory.
- **Recommendation:** State optionality per child FK in the cardinality legend
  and diagrams (or mark the diagram as high-level only). Reconcile all nullable
  FK columns with the ERD before importing the model.

### M-06 — Remembered-device token hash is only unique per user

- **Location:** [`03_constraints.sql`](./03_constraints.sql#L13), [`02_tables.sql`](./02_tables.sql#L63)
- **Issue:** The unique key is `(user_id, device_token_hash)`, not
  `device_token_hash` alone.
- **Impact:** If a remembered-device token is used to identify an account
  before login, a token hash is not guaranteed to resolve to exactly one
  account. Random collision is unlikely, but the schema permits duplicate
  mappings.
- **Recommendation:** If device tokens are looked up without a known user,
  make the digest globally unique. Otherwise, document and enforce a lookup
  that always includes the authenticated user ID.

### M-07 — Important cross-row authorization rules remain service invariants

- **Location:** [`RELATIONSHIPS.md`](./RELATIONSHIPS.md#L60), [`DATA_DICTIONARY.md`](./DATA_DICTIONARY.md#L90)
- **Issue:** The schema cannot ensure that a project owner has an owner
  membership, that a tag is assigned only to a project owned by the tag
  owner, or that a permission's `permission_scope` matches the RBAC mapping
  table where it is used.
- **Impact:** Inconsistent authorization rows can cause users to lose access
  to their own projects or receive broader/narrower access than intended.
- **Recommendation:** Specify these invariants in the Java domain/service
  layer, update related rows atomically, and add tests for conflicting owner,
  tag, and scope combinations. Keep the existing FKs as referential checks.

### M-08 — Hard deletion removes policy acceptance evidence

- **Location:** [`03_constraints.sql`](./03_constraints.sql#L482), [`RELATIONSHIPS.md`](./RELATIONSHIPS.md#L99)
- **Issue:** Deleting a user cascades their `user_policy_acceptances`.
- **Impact:** If policy acceptance must be retained for compliance or dispute
  resolution, hard deletion removes that evidence.
- **Recommendation:** Decide retention/privacy requirements before launch.
  If acceptance evidence must survive account deletion, use a reviewed
  anonymization/pseudonymization strategy or a retention-safe audit record;
  do not rely on the current cascading row.

### M-09 — Baseline DDL is not recoverable by simply rerunning after partial failure

- **Location:** [`README.md`](./README.md#L70), [`03_constraints.sql`](./03_constraints.sql#L2), [`04_indexes.sql`](./04_indexes.sql#L1)
- **Issue:** `03_constraints.sql` and `04_indexes.sql` use plain `ALTER TABLE`
  and `CREATE INDEX`; a second run fails when prior objects exist. DDL may
  leave a partially applied schema if a statement fails.
- **Impact:** An interrupted deployment can leave an unclear state that cannot
  safely be repaired by rerunning the whole sequence.
- **Recommendation:** Keep these as fresh-install baselines, as documented.
  Before production, add versioned forward migrations with an applied-version
  ledger, test partial-failure recovery on staging, and record which statements
  succeeded. Do not apply these scripts to an existing schema as an upgrade.

### M-10 — Growth and common owner-list queries need workload validation

- **Location:** [`02_tables.sql`](./02_tables.sql#L243), [`04_indexes.sql`](./04_indexes.sql#L41), [`04_indexes.sql`](./04_indexes.sql#L123)
- **Issue:** The index set covers FKs and several access paths, but there is no
  `(owner_user_id, updated_at)` project-list index for the common
  “my projects ordered by recently updated” query. Audit/login/security and
  activity/version tables also grow without a defined retention, archive, or
  partition strategy.
- **Impact:** Owner project listing may require extra sorting as projects
  grow; unbounded histories can increase storage, backups, and retention-query
  cost.
- **Recommendation:** Capture expected Java query patterns and run
  `EXPLAIN`/load tests in staging. Add an owner/sort index only if that query is
  a real workload, and define retention/archive jobs for event/history tables
  before production.

## 6. Low findings

### L-01 — Redundant owner index on project tags

- **Location:** [`03_constraints.sql`](./03_constraints.sql#L34), [`04_indexes.sql`](./04_indexes.sql#L53)
- **Issue:** `ix_project_tags_owner(owner_user_id)` is prefix-covered by the
  unique index `(owner_user_id, tag_name)`.
- **Impact:** Extra storage and write cost without a distinct leading-column
  access path.
- **Recommendation:** Consider removing the standalone index in a reviewed
  migration after confirming the engine uses the unique-index prefix for the
  FK and owner lookup.

### L-02 — Model documentation has inconsistencies and stale server version

- **Location:** [`MODELS.md`](./MODELS.md#L58), [`MODELS.md`](./MODELS.md#L123)
- **Issue:** `ProjectShareLink` is listed as an N:N bridge even though it
  represents a project-to-bearer-link grant and has no user endpoint. The MPD
  summary also says the VPS version is unconfirmed, although it is now
  MariaDB 10.11.14.
- **Impact:** Readers may misunderstand the conceptual relationship or rely
  on outdated deployment assumptions.
- **Recommendation:** Correct the conceptual classification and synchronize
  the version statement with `README.md`.

### L-03 — The app-user script contains a runnable public placeholder

- **Location:** [`08_app_user.sql`](./08_app_user.sql#L7)
- **Issue:** Running the optional script unchanged creates `usad_app` with a
  publicly visible placeholder password. The warning is clear, but the SQL
  itself cannot prevent accidental execution with that value.
- **Impact:** If run unchanged and exposed to a reachable application
  environment, the application account would have a predictable credential.
- **Recommendation:** Keep it out of automated baseline execution. Have an
  operator substitute a locally generated secret through a protected
  deployment process, verify the value before execution, and rotate it if the
  placeholder was ever used.

### L-04 — MariaDB unsigned IDs need an explicit Java mapping convention

- **Location:** [`02_tables.sql`](./02_tables.sql#L18), [`MODELS.md`](./MODELS.md#L111)
- **Issue:** `BIGINT UNSIGNED` has a larger range than Java `Long`.
- **Impact:** Values above `Long.MAX_VALUE` cannot be represented directly by
  a signed Java `long`, though reaching that range is unlikely for this
  application.
- **Recommendation:** Standardize on `BigInteger` for unsigned BIGINTs, or
  intentionally constrain generated IDs to the signed range and document the
  mapping in the Java/JDBC layer.

### L-05 — The storage-usage view omits projects with no referenced files

- **Location:** [`06_views.sql`](./06_views.sql#L54)
- **Issue:** The view starts from a `UNION` of versions and assets, so a
  project with no files produces no row rather than a zero-byte row.
- **Impact:** A monitoring page that expects one row per project may treat a
  missing row as unknown instead of zero.
- **Recommendation:** Have consumers left-join the view to projects, or
  revise the view to start from projects if a complete per-project inventory
  is required.

## 7. Normalization and structural assessment

- Ordinary catalogs, identity attributes, memberships, permissions, and
  status relationships are relational and broadly consistent with 3NF.
- JSON is used for variable settings, event details, object metadata, and
  comparison summaries; it is not replacing users, membership, permissions,
  or other core relations. The application must validate each JSON schema and
  version.
- A few repeated `project_id`/`studio_code` values support composite FKs that
  enforce same-project/same-Studio links. This is deliberate denormalization
  for integrity; document it in the Java model and avoid treating those
  repeated fields as independent values.
- `user_roles` and `project_members` each allow one row per pair. Re-grants or
  re-invitations update/reactivate the same row, so they are not complete
  historical ledgers. Preserve lifecycle events separately if full history is
  required.
- External JSON/GZIP storage, object checksums, provider abstraction,
  version metadata, and asset associations are appropriate for large studio
  documents. File/database consistency still needs an application
  reconciliation and garbage-collection process.

## 8. Requirements that are met

- One schema named `usad`; all 43 tables use InnoDB and `utf8mb4`.
- PKs exist on every table; static FK checks found no missing referenced
  columns, mismatched type families/unsignedness, missing parent candidate
  keys, or missing child index prefixes.
- Explicit unique keys, check constraints, defaults, and FK delete/update
  actions cover key invariants. No native `ENUM` or MySQL-only JSON column is
  used.
- N:N associations are represented with bridge tables and composite keys.
- Passwords are represented as `password_hash`; session, refresh, share, and
  challenge values are represented by digests. Seed data contains no users or
  credentials.
- The database account design separates `usad_app` from MariaDB root and
  grants only DML privileges on `usad`; its secret is a deployment placeholder,
  not a committed real credential.
- Studio catalog and generic object design can add Studios/types without
  adding a database per Studio or a relational table per drawing primitive.
- Project files/assets are modeled as external storage metadata; autosave,
  version, recovery, GZIP, checksum, and schema-version concepts are present.
- Script order is coherent for a new schema: database, tables, indexes,
  constraints, seed rows, views; the trigger file is intentionally comments
  only and the app-user file is optional.

## 9. Studio extensibility

The `studios` → `studio_object_types` → `project_objects` catalog supports
Database, Diagram, Vector, and Chart Studios. Versioned project files can hold
the detailed model/diagram geometry, layers/groups, vector paths, chart data,
and display settings; SQL holds project/object identity and metadata. This is
a reasonable scale boundary for JSON.GZ documents.

The initial seed has only generic types (for example diagram node/edge,
vector shape/path, chart series/annotation), and the seeded JSON schemas are
NULL. Therefore support for detailed BPMN/UML variations, vector layers and
groups, image/text objects, and concrete chart types depends on future type
catalog entries and application-side JSON schema validation. This is
extensible, but not fully specified by the current seed data.

## 10. MariaDB compatibility

The installed server version **10.11.14-MariaDB-0ubuntu0.24.04.1** satisfies
the documented 10.6+ target. Static review found MariaDB-supported
`DATETIME(6)`, fractional `CURRENT_TIMESTAMP`, `CHECK`, `JSON_VALID`,
`CREATE OR REPLACE VIEW`, `CREATE USER IF NOT EXISTS`, and standard InnoDB FK
syntax. No unsupported PostgreSQL syntax or suspicious MySQL-only feature was
identified.

This is not a runtime syntax guarantee: the scripts were not executed, as
required. The exact SQL mode and full behavior (especially DDL/cascade
interactions and the views) remain to be confirmed in an isolated staging
database after approval.

## 11. PowerDesigner assessment

The entities, keys, associations, cardinalities, and MariaDB physical
attributes can be represented in PowerDesigner. The guide separates MCD, MLD,
and MPD steps and calls out composite and identifying relationships.
`MODELS.md` contains Mermaid ERD/UML references with key markers.

There are **no native PowerDesigner CDM/LDM/PDM model files** in the directory.
Mermaid is not a native PowerDesigner import format, and the diagrams show
key attributes rather than every physical column. Creating native models will
require manual construction or reverse-engineering the complete SQL baseline,
then reconciling the MCD/MLD. JSON payload internals are intentionally outside
the relational model and cannot be shown as fully typed relational
attributes.

## 12. Prioritized remediation

1. **Before production:** replace OTP SHA-256 storage with keyed protection
   and enforce attempt/rate limits (H-01).
2. **Before enabling shares:** prevent owner-level bearer links, require
   controlled expiry, and test revocation (H-02).
3. **Before building endpoints:** implement and test tenant/project
   authorization for every read/write/export (H-03).
4. Define safe project hard-delete ordering around version/save-state FKs and
   external-file cleanup (M-01).
5. Initialize/lock autosave state correctly for concurrent first saves
   (M-02).
6. Add external identity mapping before OAuth/account linking is introduced
   (M-03).
7. Define soft-delete/session invalidation, remembered-token uniqueness,
   optional relationship cardinalities, and policy-acceptance retention
   (M-04–M-08).
8. Add versioned migration/recovery procedures and validate query plans and
   retention against expected workload before deployment (M-09–M-10).
9. Clean up the redundant index and correct the documented model/version
   mismatches (L-01–L-02).
10. Keep the app-user placeholder out of automated execution and document the
    Java unsigned-ID mapping (L-03–L-04).

## 13. Conclusion

**Not yet approved for production deployment.** The relational foundation,
MariaDB target, FK/type/index coverage, and extensible file-backed Studio
approach are sound as a first baseline. Resolve the High findings and agree
on the Medium lifecycle/security rules first. Then apply the reviewed scripts
only to an isolated MariaDB 10.11 staging schema, verify all DDL and views,
exercise deletion/autosave/authorization edge cases, and create forward
migrations before considering production deployment.

## 14. Remediation addendum

The repository remediation implementation updated fresh-install SQL and added
backend, migration, security, and retention specifications. H-01 remains an
application implementation requirement; the SQL now rejects more than five
challenge attempts and documents keyed-HMAC behavior. H-02 now has a required
share expiry, shareable-role flag, owner-role prohibition, and bounded
30-day constraint. H-03 is specified centrally but no application authorization
code exists.

M-03 is represented by `user_external_identities`. M-02 and M-01 are
backend-transaction specifications, not database triggers. M-09 uses Flyway
forward migrations and retains baseline scripts separately. L-05 is corrected
in `v_project_storage_usage`, L-01 is removed from the index baseline, L-03
uses a non-runnable operator template, and L-04 is documented for Java.

### 14.1 Hardening addendum — V003 audit/MFA/storage migration (2026-12-20)

- **Migration:** `database/migrations/V003__hardening_audit_mfa_storage.sql` adds
  `admin_mfa_credentials`, the hash-chained audit columns/table/triggers, storage
  quota/pool metadata, and is safe to re-apply (verified via `V003_PRECHECK.sql`,
  exit 0, 5 triggers present).
- **`mfa_failed` login outcome:** `chk_login_events_outcome` now permits
  `'mfa_failed'` in both `database/03_constraints.sql` and V003 §7; confirmed in
  `information_schema.CHECK_CONSTRAINTS` after application.
- **Removed `fk_audit_logs_actor`:** the foreign key
  `audit_logs.actor_user_id → users(user_id)` was dropped in V003 §8 and is
  intentionally absent from `03_constraints.sql`. `actor_user_id` is part of the
  SHA-256 hash preimage for chained audit rows; any referential action
  (`ON DELETE SET NULL`/`CASCADE`) rewrites historical rows and breaks
  `verifyChain()`. Actor ids are therefore immutable historical identifiers
  resolved with a `LEFT JOIN` to `users`; accounts are soft-deleted in normal use.
  This was confirmed by repairing the chain (historical rows had `actor_user_id`
  nulled by `ON DELETE SET NULL`), re-applying V003, and then registering and
  hard-deleting a test account without invalidating the chain.
- **Audit chain state:** 54 legacy rows without `entry_hash` (ids 17–72) plus
  24 chained rows (ids 73–96, hash chain in `audit_chain` row `chain_id=1`);
  `auditService.verifyChain()` returns `valid: true`, `checkedEntries: 24`,
  `legacyEntries: 54`, `lastAuditId: 96`, `chainHeadMatches: true`.
  Retained rows 73–96 include deliberate test actions (`chain_smoke_test` at 73,
  `chain_test_seq_1`/`seq_2` at 74–75, `chain_test_concurrent_a`/`b` at 76–77)
  and rows whose actor ids 12, 13 and 14 belonged to smoke/test accounts that
  were removed; those ids are intentionally orphaned references and must not be
  re-linked.
- **Schema shape:** 47 base tables plus 3 views (`v_project_overview`,
  `v_project_storage_usage`, `v_user_unread_notification_counts`).
- **Workspace storage pool:** one shared 20 GB pool (`USAD_WORKSPACE_TOTAL_GB=20`,
  default 100 MB per normal account). Quota changes enforce a 16 MB minimum,
  grow-only resize of the ext4 image, and reject allocations beyond the pool
  (HTTP 507). Threshold notifications use 70/80/90/100 % of the shared pool;
  no `storage_quota_alert` notifications remain after smoke cleanup.
- **Rollback point:** `/var/backups/usad/usad_pre_hardening_2026-12-20_234025.sql.gz`
  (stored root-only outside the webroot; `/backups/*` is denied by Nginx)
  (gzip integrity checked). The backup predates the hardening changes and is the
  restore point for rollback.
