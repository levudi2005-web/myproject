# USaD — Final Database Remediation Summary

## Final schema

- MariaDB target: 10.11.14 and compatible 10.6+ syntax
- Database: `usad`
- Engine: InnoDB
- Character set/collation: `utf8mb4` / `utf8mb4_unicode_ci`
- Tables: 44
- Primary keys: 44
- Foreign keys: 70
- Secondary indexes: 61
- Views: 3

## Migration sequence

### Fresh installation

1. `01_create_database.sql`
2. `02_tables.sql`
3. `04_indexes.sql`
4. `03_constraints.sql`
5. `05_seed_data.sql`
6. `06_views.sql`
7. Review/apply `08_app_user.sql` only as an operator template

Create the Flyway baseline history entry at version `1`. Do not run V001 or
V002 for a fresh install because the baseline scripts already contain the final
objects.

### Existing pre-remediation installation

1. Back up and verify restore.
2. Run `migrations/UPGRADE_PRECHECK.sql`.
3. Inspect `flyway_schema_history`.
4. Record the approved old schema as Flyway baseline version `1`.
5. Apply V001.
6. Apply V002 only after staged workload approval.
7. Run metadata, data, and authorization predeployment checks.

V001:

- share-link remediation
- external identity table
- challenge attempt normalization

V002:

- owner/updated project listing index

## Installation procedure

Use the baseline scripts on a disposable or approved new MariaDB instance.
Validate metadata and run `validate_database.py`; do not run baseline scripts
as upgrade scripts.

## Upgrade procedure

Use Flyway history and V001/V002. Never edit a migration that is already in
history. Use a forward migration for a partial-failure repair. The migration
process must be reviewed in isolated staging before production.

## Known limitations

- Ordinary account registration is implemented only as a static frontend demo.
  It does not create users, store passwords or send real OTP email.
- Java account registration, duplicate-account enforcement, keyed-HMAC OTP
  delivery and policy acceptance must be implemented before launch.
- H-01 keyed HMAC and rate limiting are pending Java implementation.
- H-03 centralized project authorization is pending Java implementation.
- M-01, M-02, M-04, M-07 and M-08 contain backend or policy work.
- Runtime Flyway execution has not been performed; only the SQL was tested in a
  disposable MariaDB instance.
- Real workload, retention, legal, and policy decisions remain unresolved.

## Next steps before production

1. Implement the Java OTP and account-security logic.
2. Implement and test centralized project authorization.
3. Implement share-link validation and audit.
4. Approve retention and policy evidence periods.
5. Run V001/V002 against staging with a real backup and Flyway history.
6. Run load/EXPLAIN tests and approve M-10.
7. Verify restore and migration recovery.

## Final verdict

**APPROVED WITH CONDITIONS**
