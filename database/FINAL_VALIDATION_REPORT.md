# USaD — Final Database Remediation Validation Report

**Date:** 2026-12-20  
**Scope:** Database remediation implementation and static/isolated validation.
No production database or VPS service was accessed.

## 1. Verification summary

- Static validator: passed.
- Isolated MariaDB: 10.11.14.
- Fresh install: passed in the isolated instance.
- Representative upgrade: passed in the isolated instance.
- Production SQL execution: not performed.
- VPS database connection: not performed.

## 2. Final finding status

| Finding | Severity | Final status | Evidence |
|---|---|---|---|
| H-01 | High | PARTIALLY RESOLVED | Attempt ceiling, expiry and challenge schema exist; keyed HMAC, cooldown, rate limiting, key rotation and successful-use invalidation remain Java work. |
| H-02 | High | PARTIALLY RESOLVED | Share expiry, 30-day limit, is-shareable role catalog and migration revocation exist; secure token generation and every-request Java authorization remain pending. |
| H-03 | High | NOT RESOLVED | Backend authorization contract exists, but no Java implementation or executable test suite exists. |
| M-01 | Medium | PARTIALLY RESOLVED | Deletion lifecycle is specified; implementation and hard-purge transaction remain backend work. |
| M-02 | Medium | PARTIALLY RESOLVED | Parent-row locking/save-state design is specified; Java autosave implementation and concurrency tests remain pending. |
| M-03 | Medium | RESOLVED | `user_external_identities` table, FK, unique provider/subject key and index exist. |
| M-04 | Medium | NOT RESOLVED | Account/session revocation policy is documented but not implemented. |
| M-05 | Medium | RESOLVED | Nullable relationship documentation was reconciled. |
| M-06 | Medium | RESOLVED | Composite uniqueness is retained and user-scoped lookup is explicitly specified. |
| M-07 | Medium | NOT RESOLVED | Cross-row invariants are specified but no Java enforcement exists. |
| M-08 | Medium | NOT RESOLVED | Policy retention/anonymization decisions remain unapproved and executable purge behavior is absent. |
| M-09 | Medium | RESOLVED | Flyway baseline, V001/V002 sequence, precheck and recovery procedure are documented and migration objects passed isolated testing. |
| M-10 | Medium | PARTIALLY RESOLVED | Owner/updated index is in baseline and V002; retention and staged workload validation remain required. |
| L-01 | Low | RESOLVED | Standalone project-tags owner index was removed. |
| L-02 | Low | RESOLVED | ProjectShareLink is classified correctly and model/MariaDB version wording was corrected. |
| L-03 | Low | RESOLVED | App-user file is no longer executable and contains no real credential. |
| L-04 | Low | RESOLVED | Java unsigned-BIGINT mapping policy is documented. |
| L-05 | Low | RESOLVED | Storage usage view is project-rooted and returns zero for projects without files. |

## 3. Files changed

Modified relative to the pre-remediation backup:

- `03_constraints.sql`
- `07_triggers.sql`
- `BACKEND_AUTHORIZATION_SPEC.md`
- `DATA_DICTIONARY.md`
- `INDEPENDENT_REVIEW_REPORT.md`
- `MIGRATION_GUIDE.md`
- `MODELS.md`
- `README.md`
- `REMEDIATION_PLAN.md`
- `SECURITY_REQUIREMENTS.md`
- `migrations/README.md`
- `migrations/V001__remediate_security_and_external_identity.sql`

Created:

- `migrations/UPGRADE_PRECHECK.sql`
- `migrations/V002__add_project_owner_listing_index.sql`
- `validate_database.py`
- `FINAL_VALIDATION_REPORT.md`
- `FINAL_REMEDIATION_SUMMARY.md`

## 4. SQL corrections

The isolated test identified and corrected two invalid MariaDB 10.11 CHECK
patterns:

- `project_objects.parent_object_id <> object_id`
- `role_inheritance.role_code <> inherits_role_code`

These are now backend invariants rather than MariaDB CHECK constraints.

V001 now:

- adds `project_roles.is_shareable`;
- sets owner/editor/viewer shareability;
- revokes owner, inactive, and non-shareable links;
- normalizes null expiry to 7 days and over-30-day expiry to 30 days;
- revokes already-expired links;
- makes `project_share_links.expires_at` mandatory;
- creates `user_external_identities`;
- caps challenge attempts at five.

V002 adds the owner/updated project listing index for existing installations.

## 5. Tests performed

### Static

`python3 database/validate_database.py` passed:

- 44 tables
- 44 primary-keyed tables
- 70 foreign keys
- 61 secondary indexes
- V001 and V002 present

### Frontend registration

`node --check js/github-auth.js && node --test tests/footer.test.js tests/registration.test.js`
passed 8 tests. The tests verify the signup fields, two-step OTP demo, resend
cooldown, duplicate-account demo data, password non-storage, and registration
security specification.

### Isolated fresh install

An isolated local instance of MariaDB 10.11.14 was initialized under `/tmp`.
The documented sequence was applied:

1. `01_create_database.sql`
2. `02_tables.sql`
3. `04_indexes.sql`
4. `03_constraints.sql`
5. `05_seed_data.sql`
6. `06_views.sql`

Result:

- 44 base tables
- 44 primary-keyed tables
- 70 foreign-key constraints
- SQL completed successfully

### Representative upgrade

A representative old 43-table schema was reconstructed from the final baseline
by reversing only remediation objects. It received:

- owner, viewer, editor, and custom share links
- null, over-30-day, and expired expiries
- an auth challenge with 99 attempts

V001 and V002 were then applied.

Result:

- 44 base tables
- 70 foreign keys
- owner and custom links revoked
- null expiry normalized and revoked because it was already expired
- editor expiry capped to 30 days
- challenge attempts capped to 5
- owner/updated listing index present

No SQL was run against the production database or VPS MariaDB server.

## 6. Tests not performed

- Flyway application to an existing real schema history.
- Full Java authentication and authorization integration tests.
- HMAC and rate-limit concurrency tests.
- Account disable/delete and restore transaction tests.
- Hard purge/external-file cleanup tests.
- Real workload `EXPLAIN` and load testing.
- Policy retention automation tests.

## 7. Remaining implementation requirements

- Implement keyed HMAC OTP handling and external secret management.
- Implement resend cooldown and account/source distributed rate limiting.
- Implement challenge key rotation and consumption.
- Implement the centralized Java project authorization service.
- Implement every-request share-link verification and audit.
- Implement account/session/remembered-device revoke transactions.
- Implement autosave locking and retry.
- Implement purge and external-file reconciliation.
- Implement OAuth linking only after reviewed linking rules.
- Approve policy-retention and anonymization periods.

## 8. Remaining staging requirements

- Restore data snapshots in staging and run V001/V002.
- Verify Flyway history baseline and no duplicate objects.
- Run SQL metadata and constraint queries.
- Run Java authorization and security integration tests.
- Run `EXPLAIN` on actual project-list queries.
- Test partial migration failure/recovery.
- Verify backup restore.

## 9. Unresolved risks

- Runtime backend security remains absent.
- V001's `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX` behavior requires
  staged precondition verification for unknown schema states.
- The migration is not atomically recoverable under MariaDB DDL implicit commit
  behavior.
- The owner/updated index remains a workload-dependent optimization.
- Policy acceptance retention requires a legal/product decision.

## Final verdict

**APPROVED WITH CONDITIONS**
