# USaD — Independent Database Remediation Review

**Review date:** 2026-12-20  
**Scope:** Static review of the remediation implementation. No files were
edited for remediation, no SQL was executed, and no database or VPS was
contacted.

## 1. Executive verdict

The remediation substantially improves the baseline, but it is **not yet ready
for upgrade execution or production deployment**.

Confirmed implementation strengths:

- The 44-table baseline has inline primary keys for every table.
- Static cross-checking found 70 foreign-key constraints with no missing parent
  table and 61 named secondary indexes with unique names.
- External identity mapping was implemented.
- Share-link expiry is mandatory in the baseline and capped at 30 days.
- The storage usage view now includes projects with no file references.
- The app-user placeholder is no longer executable.
- Backend, migration, retention, and security requirements are documented.

Blocking issues:

- `V001` does not normalize or revoke every existing share link that would
  violate the new 30-day or shareable-role rules. It may fail when `CHECK`
  constraints are added to existing rows whose expiry is longer than 30 days.
- `V001` is not an atomic MariaDB migration despite `START TRANSACTION`;
  MariaDB DDL causes implicit commits.
- OTP HMAC, rate limiting, challenge invalidation, and account/session policies
  are not implemented; they remain future Java behavior.
- The authorization specification is complete in scope but no backend
  authorization implementation or tests exist.

Verdict: **NOT APPROVED — CORRECTIONS REQUIRED**

## 2. Migration review

### Fresh-install and migration separation

The fresh-install order in `README.md`, `MIGRATION_GUIDE.md`, and
`migrations/README.md` is consistent:

1. create database
2. create tables
3. create indexes
4. create constraints
5. seed data
6. create views

The baseline is correctly separated from future migrations. The new table,
column, index, constraints, and view are not silently installed twice:
`IF NOT EXISTS` is used in V001 where MariaDB supports it, while fresh installs
create the final objects directly.

V001 is appropriate for the pre-remediation 43-table schema only with
additional link normalization. It is not needed for a fresh 44-table install
and the migration documentation says so.

### Migration defects

1. **Existing overlong share expiry can prevent migration completion.**
   V001 sets null expiry to a 7-day period but does not shorten or revoke
   existing non-null expiries longer than 30 days. The subsequent
   `chk_project_share_links_expiry` check rejects such existing rows. Because
   the original baseline allowed any non-null expiry after `created_at`, such
   rows are a valid upgrade input.

2. **Existing non-shareable/custom-role links are not revoked.**
   V001 sets viewer/editor shareable and owner non-shareable, but it revokes
   only owner links. A pre-existing link whose role was custom or later marked
   non-shareable remains usable until future Java code rejects it. A database
   migration cannot transfer that policy if the role is unknown.

3. **The migration is not transactionally atomic on MariaDB.**
   `START TRANSACTION` and `COMMIT` do not make the DDL statements atomic;
   MariaDB DDL has implicit commit behavior. The migration README accurately
   says DDL transactions depend on behavior, but V001 still presents no explicit
   preflight or post-migration verification. Partial migration recovery must be
   defined and tested by applying the migration in staging.

4. **V001 does not add the owner/updated project index.**
   This is optional if the workload is not demonstrated, and the migration
   documentation does not claim that M-10 is mandatory. The baseline index
   exists, while an existing installation is left without it until another
   migration or workload-driven decision is made.

### Migration required corrections

Before V001 is approved:

- Preflight existing share links.
- Set all null expiry values to a bounded period.
- Cap non-owner, non-null expiries at 30 days or revoke links that cannot be
  reviewed safely.
- Revoke owner links and links whose role is not explicitly viewer/editor or
  whose role is not marked shareable.
- Record every revocation/change for audit review.
- Verify that every remaining link satisfies expiry and role checks.
- Provide explicit rollback or forward-recovery behavior for partial DDL
  failure.

No runtime migration compatibility can be claimed until this is validated in a
separate MariaDB 10.11 staging instance.

## 3. Security review

### H-01 — OTP

Status: **PARTIALLY RESOLVED**.

SQL now:

- Defines a 64-character challenge digest.
- Enforces a 5-attempt maximum.
- Requires `expires_at > created_at`.

Documentation requires keyed HMAC-SHA-256 with an external secret, 5-minute
TTL, 60-second resend cooldown, account/source rate limiting, successful
challenge consumption, key rotation, and invalidation.

Not implemented:

- HMAC generation or verification.
- Secret storage and secret-manager integration.
- Atomic attempt handling.
- Resend and distributed rate limiting.
- Key identifiers and rotation overlap.
- Successful-use invalidation.

The schema does not prove that an application stores HMAC rather than plain
SHA-256. Therefore H-01 cannot be considered fully resolved.

### H-02 — Share links

Status: **PARTIALLY RESOLVED**.

Positive implementation:

- `project_share_links.expires_at` is `NOT NULL`.
- The baseline check enforces expiry after creation and at no more than 30
  days.
- `project_roles.is_shareable` exists with a boolean check.
- Owner is prohibited by a CHECK in the project-role catalog.
- Seed data marks owner non-shareable and viewer/editor shareable.
- V001 revokes owner links in existing data.

Remaining implementation gaps:

- The schema does not enforce that a link role is shareable; no cross-table
  constraint proves `project_share_links.permission_role_code` references a
  shareable project role.
- Revocation, project status, token validity, and expiry on every request remain
  Java requirements.
- V001 must normalize existing overlong expiries and custom-role links.
- A backend role allowlist must still be tested.

The owner-role SQL protection is useful, but it does not by itself guarantee
bearer-link security.

### Account and session security

The implementation does not add a database consistency rule linking
`users.status_code`, `deleted_at`, sessions, refresh tokens, and remembered
devices. `users.status_code` and `deleted_at` remain independent. This is
correctly documented as a backend invariant, but not resolved in executable
security code.

## 4. SQL integrity review

Static inspection found no duplicate table names, no missing FK parent tables,
and no duplicate secondary-index names.

### Tables and keys

- 44 tables.
- 44 inline primary keys.
- 70 foreign-key constraints.
- 61 secondary indexes.
- Unique constraints include the external identity provider/subject pair.
- `BIGINT UNSIGNED` and nullable relationships remain consistent with the
  documented baseline.

### External identity

`user_external_identities` is internally consistent:

- Immutable provider subject is represented as a required string.
- `(provider_code, provider_subject)` is globally unique.
- `user_id` is required and cascades on user deletion.
- `linked_at`, `last_used_at`, and `unlinked_at` are defined.
- Provider-code and subject checks reject empty values.

The design does not store provider tokens.

### Project deletion and autosave

SQL actions remain unchanged for the restrictive lineage/save-state FKs.
The implementation correctly leaves purge ordering and external-file cleanup to
the backend rather than introducing a destructive FK change.

The baseline save state remains optional. The README now documents parent-row
locking or transactionally creating the save state; this remains an
implementation requirement.

### Views

`v_project_storage_usage` starts from `projects`, left joins the union of
version and asset references, and left joins storage objects. It returns one
row per project and zeroes for projects with no active storage references.
`UNION` avoids counting one project/storage pair twice.

The view is not an authorization boundary.

### App-user script

The executable DDL removal is effective: the script contains no `CREATE USER`,
`ALTER USER`, or password statement. It is now only an operator template.

## 5. Backend implementation gaps

The authorization specification covers:

- Read and update
- Soft delete and hard purge
- Membership and sharing
- Settings
- Objects
- Versions and recovery
- Saves and assets/files
- Imports and exports
- Tags
- Activity
- Viewer/editor/member/share/admin/unrelated/unauthenticated roles
- 401, 403, and 404 behavior

It does not specify an implementation for all repository methods or provide
runtime enforcement. It also does not include separate tests or guarantees for
automatically redirecting project objects to object-specific authorization.
The test matrix is appropriately broad but not executable evidence.

The backend gaps include:

- Central authorization service implementation.
- Repository-level project predicates.
- Share-link creation and request validation.
- OTP HMAC and rate-limit implementation.
- Session and remembered-device revocation transitions.
- Autosave locking and retry.
- Hard-purge transaction and external-file reconciliation.
- OAuth linking implementation.
- Policy retention automation.

No Java implementation should be claimed until these are delivered and tested.

## 6. Documentation consistency

### Consistent areas

- Fresh-install order is consistent across database docs.
- Baseline is documented as not for existing upgrades.
- External identity is represented in table and relationship docs.
- Share role/shareability and mandatory expiry are consistent in SQL-facing
  docs.
- The independent verification report separates static validation from runtime
  SQL validation.

### Inconsistencies requiring correction

1. **README app-user description is stale.**
   `database/README.md` says executing `08_app_user.sql` creates
   `usad_app` and replaces a password placeholder. The implementation now
   contains no executable account statement and is only a template. This
   section must be rewritten to match the actual file.

2. **Remembered-device lookup contract is undocumented outside the review
   report.**
   SQL retains `(user_id, device_token_hash)` uniqueness. The backend lookup
   contract is not clearly stated in `DATA_DICTIONARY.md`,
   `RELATIONSHIPS.md`, or `SECURITY_REQUIREMENTS.md`. This should be stated
   explicitly or the schema should switch to a global unique digest.

3. **MariaDB server-version wording is stale in `MODELS.md`.**
   `MODELS.md` says “MariaDB 10.6+ is the compatibility target, not a confirmed
   VPS server version.” Other documents confirm MariaDB 10.11.14. This wording
   should be synchronized or narrowed to “target 10.6+; isolated validation
   against 10.11.14 required.”

4. **PowerDesigner count is now 44 but the original audit remains 43.**
   The audit/report is historical by design and should remain the original
   baseline. Its addendum and fresh-design docs explain the 44-table result.
   This is acceptable only if it is clearly labeled as historical.

## 7. H/M/L finding-by-finding status

| Finding | Status | Evidence |
|---|---|---|
| H-01 | PARTIALLY RESOLVED | Attempt/expiry SQL exists; HMAC/key/rate-limit/backend behavior remains. |
| H-02 | PARTIALLY RESOLVED | Owner/shareability/expiry SQL exists; cross-table link safety, revocation, migration normalization, and Java checks remain. |
| H-03 | DOCUMENTED — BACKEND REQUIRED | Backend authorization spec exists; no Java enforcement exists. |
| M-01 | DOCUMENTED — BACKEND REQUIRED | Safe soft/hard purge lifecycle and file cleanup are specified; no executable code exists. |
| M-02 | DOCUMENTED — BACKEND REQUIRED | Parent-row locking/save-state and retry behavior are specified; no autosave code exists. |
| M-03 | RESOLVED | External identity table, index, FK, unique provider/subject and lifecycle checks exist. |
| M-04 | DOCUMENTED — BACKEND REQUIRED | Account-state/session revoke and restore behavior are specified, but no enforcement exists. |
| M-05 | RESOLVED | Relationship and model documentation distinguish nullable relationships and identifying status. |
| M-06 | PARTIALLY RESOLVED | Composite uniqueness remains, but the user-scoped lookup contract is not explicit in the SQL data documentation. |
| M-07 | DOCUMENTED — BACKEND REQUIRED | Ownership, tag, scope and membership invariants are specified but not implemented. |
| M-08 | DEFERRED | Retention/anonymization policy is not approved; acceptance cascade remains unchanged. |
| M-09 | PARTIALLY RESOLVED | Flyway and baseline/migration separation are documented, but V001 has migration edge cases and no runtime validation exists. |
| M-10 | PARTIALLY RESOLVED | Owner/updated index was added to baseline; migration coverage and real workload/retention decisions remain incomplete. |
| L-01 | RESOLVED | Standalone project-tags owner index was removed. |
| L-02 | PARTIALLY RESOLVED | Share-link classification is corrected, but the MPD/version wording remains stale in `MODELS.md`. |
| L-03 | RESOLVED | App-user placeholder no longer creates an account or contains a real credential statement. |
| L-04 | RESOLVED | Java unsigned-BIGINT mapping strategy is documented. |
| L-05 | RESOLVED | Storage usage view returns a zero-valued row for projects with no files. |

## 8. Critical defects discovered

1. **V001 can fail on existing overlong share expiries.**
   Existing values greater than `created_at + 30 DAY` violate the new check.
   The migration neither caps nor revokes them before adding the check.

2. **V001 does not revoke custom/non-shareable role links.**
   Owner is handled, but any existing custom or deactivated share role is not
   guaranteed non-shareable until backend code rejects it.

3. **V001 DDL is not transaction-atomic.**
   It can leave a partially upgraded schema after a failed statement.

4. **H-01 and project authorization remain backend-only.**
   SQL constraints are defensive but cannot implement HMAC, rate limiting,
   atomic challenge attempts, tenant isolation, or request authorization.

5. **README documents a non-existent executable app-user behavior.**
   Operators could follow stale instructions that conflict with the safe
   operator template.

## 9. Recommended corrections in priority order

1. Correct V001:
   - normalize or revoke every existing link;
   - cap expiry at 30 days;
   - revoke owner and non-shareable/custom role links;
   - verify all remaining rows satisfy constraints;
   - document forward-recovery and staging test results.

2. Add a SQL or migration preflight/report for share-link rows that require
   revocation or expiry changes. Preserve audit evidence of the migration.

3. Implement keyed-HMAC OTP handling and atomic attempt/rate-limit enforcement
   before authentication use.

4. Implement and integration-test centralized project authorization for every
   resource and operation in the backend specification.

5. Add explicit remembered-device lookup contract to SQL documentation.

6. Rewrite the app-user section in `database/README.md` to match the current
   non-runnable template.

7. Synchronize `MODELS.md` MariaDB 10.11.14 wording with the README and
   PowerDesigner guide.

8. Approve retention periods and policy-acceptance evidence handling.

9. Add a workload-driven migration for M-10 only if project listing query plans
   justify the owner/updated index in existing installations.

10. Run fresh-install and upgrade scripts in isolated MariaDB 10.11 staging
    only after corrections. Do not report runtime compatibility until execution
    and metadata verification are complete.

**Final verdict: NOT APPROVED — CORRECTIONS REQUIRED**

## Remediation correction addendum

The independent review findings about V001 were corrected in the follow-up
implementation:

- V001 now normalizes null and over-30-day expiries before applying the expiry
  check.
- V001 revokes owner, inactive, and non-shareable links.
- V001 normalizes challenge attempts above five.
- A separate V002 adds the owner/updated project index.
- A Flyway baseline strategy now distinguishes fresh installation from existing
  43-table upgrades.
- The invalid MariaDB PK-column CHECK patterns found in this review were moved
  to backend invariants.

The corrected SQL and migrations were subsequently executed only in an isolated
MariaDB 10.11.14 disposable instance. No VPS or production database was
contacted.
