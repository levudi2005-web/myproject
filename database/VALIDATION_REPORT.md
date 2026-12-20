# USaD Database Remediation Validation Report

**Validation date:** 2026-12-20

## Summary

Remediation SQL, migration guidance, backend specifications, and database
documentation were updated locally. Static validation was performed without
connecting to the VPS or executing SQL on any database.

## Files changed or created

Modified:

- `02_tables.sql`
- `03_constraints.sql`
- `04_indexes.sql`
- `05_seed_data.sql`
- `06_views.sql`
- `08_app_user.sql`
- `README.md`
- `DATA_DICTIONARY.md`
- `RELATIONSHIPS.md`
- `MODELS.md`
- `POWERDESIGNER_GUIDE.md`
- `REMEDIATION_PLAN.md`
- `AUDIT_REPORT.md`

Created:

- `BACKEND_AUTHORIZATION_SPEC.md`
- `SECURITY_REQUIREMENTS.md`
- `RETENTION_POLICY.md`
- `MIGRATION_GUIDE.md`
- `migrations/README.md`
- `migrations/V001__remediate_security_and_external_identity.sql`
- `VALIDATION_REPORT.md`

## Findings

| Finding | Status | Resolution |
|---|---|---|
| H-01 | Partial; backend implementation required | SQL caps attempts at five; keyed HMAC, TTL, cooldown, rate limiting, key rotation and challenge consumption are specified in security/backend docs. |
| H-02 | Resolved in SQL and documented | Share expiry is required and bounded to 30 days; owner is non-shareable; seed editor/viewer shareability is explicit. |
| H-03 | Specified; Java implementation required | Central authorization policy and test matrix are defined; no backend code exists yet. |
| M-01 | Specified; Java implementation required | Hard-purge ordering, external cleanup and soft-delete behavior are documented. |
| M-02 | Specified; Java implementation required | Parent-row locking/save-state initialization, duplicate retry and first-save tests are specified. |
| M-03 | Resolved in schema | External identity table, provider/subject uniqueness and user FK/index were added. |
| M-04 | Specified; Java implementation required | Account-state policy, session revocation and restore behavior are documented. |
| M-05 | Resolved in documentation | Nullable relationships and external identity cardinality are reconciled in relationship/model docs. |
| M-06 | Resolved by retained composite lookup contract | The composite remembered-device uniqueness remains and lookup scoping is documented as user-specific. |
| M-07 | Specified; Java implementation required | Ownership, tag, permission-scope and membership invariants are documented. |
| M-08 | Specified; policy approval required | Retention/anonymization policy is documented without silently retaining personal information. |
| M-09 | Resolved as strategy | Flyway forward-migration rules, baseline separation and recovery guidance were added. |
| M-10 | Resolved where workload evidence supports it | Owner/updated listing index was added; retention and staged `EXPLAIN` validation are specified. |
| L-01 | Resolved | Standalone project-tags owner index was removed. |
| L-02 | Resolved | ProjectShareLink is documented as an entity/delegated grant, not an N:N bridge; MariaDB 10.11.14 context is synchronized. |
| L-03 | Resolved | App-user file is now a non-runnable operator template with no placeholder password/account statement. |
| L-04 | Resolved | Java `BIGINT UNSIGNED` mapping policy is documented. |
| L-05 | Resolved | Storage usage view starts from projects and returns zero for projects with no files. |

## Static validation

Command:

```text
python3 - <<'PY'
... count CREATE TABLE IF NOT EXISTS, FK constraints and CREATE INDEX ...
PY
```

Results:

- 44 base tables after external identity remediation.
- 70 foreign-key constraints.
- 61 secondary indexes.
- `user_external_identities` exists.
- `project_share_links.expires_at` is `NOT NULL`.
- Standalone `ix_project_tags_owner` is absent.
- No `NOT NOT` typo or 43-table implementation count was found in SQL.
- Search checks confirmed shareability, required expiry, external identity and
  zero-storage view behavior.

No SQL syntax parser or isolated MariaDB instance was used to claim runtime
compatibility.

## Remaining risks and manual checks

1. Start an isolated MariaDB 10.11 staging instance and apply fresh-install
   scripts in documented order.
2. Confirm each constraint/index against runtime metadata.
3. Confirm share-expiry migration behavior against the old 43-table schema.
4. Implement and integration-test the Java authorization, OTP, session,
   autosave, deletion and external-file reconciliation policies.
5. Approve retention periods and policy-acceptance anonymization.
6. Capture real project-list queries and run `EXPLAIN` before deploying indexes.
7. Run migration `V001` only in staging, then verify recovery and rollback.

## VPS/database restrictions

- No VPS connection was made.
- No SSH command was run.
- No VPS MariaDB server was queried.
- No database or schema was created.
- No SQL was executed.
- No MariaDB user or password was changed.
- No Nginx/deployment configuration was changed.
- No real credential or secret was added.
