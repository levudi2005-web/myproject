# USaD Database Migrations

## Strategy

Use Flyway with forward-only, immutable migrations for the Java application:

- Baseline location: `database/`
- Future migrations: `database/migrations/V###__description.sql`
- Flyway may create and maintain `flyway_schema_history` in `usad`.
- An administrator or short-lived migration identity applies migrations.
- The `usad_app` account must not apply migrations.
- `02_tables.sql`, `03_constraints.sql`, `04_indexes.sql`, and `05_seed_data.sql`
  remain fresh-install baselines only.
- Never edit an applied migration; add a later migration to correct it.

## Baseline versions

- New database: apply the baseline scripts and record Flyway baseline version
  `1`; do not run V001 or V002.
- Existing pre-remediation 43-table database: record its approved old schema as
  baseline version `1`, then run V001, V002 (optional), V003, V004, V005, V006 and V007.
- V007 (data-only: refreshes `policy_versions.content_sha256` for the published
  Cookie Policy `2026-12-21` after `cookies.html` documented the essential
  `usad_refresh` cookie; run `V007_PRECHECK.sql` first) has been applied on the
  live VPS database `usad`.
- V006 (Legal Center: `consent_records`, `consent_history`, `data_deletion_requests` and published policy versions `2026-12-21`; run `V006_PRECHECK.sql` first) has been applied on the live VPS database `usad`.
- V005 (OAuth external identity profile fields `provider_email`,
  `provider_username`, `avatar_url`, `updated_at` and active-link index; run
  `V005_PRECHECK.sql` first) has been applied on the live VPS database `usad`.
- V004 (admin security cards CSC/MMD, user presence heartbeat, monitoring
  indexes, `schema_migrations` ledger, `admin_message` notification type) has
  been applied on the live VPS database `usad`.
- Existing database with unknown schema state: run the precheck and stop if
  columns, constraints, or Flyway history do not match the documented baseline.

## Fresh installation

1. Apply `01_create_database.sql`.
2. Apply `02_tables.sql`.
3. Apply `04_indexes.sql`.
4. Apply `03_constraints.sql`.
5. Apply `05_seed_data.sql`.
6. Apply `06_views.sql`.
7. Optionally review and deliberately apply `08_app_user.sql`.

`07_triggers.sql` is informational only and contains no trigger definitions.

## Upgrades

Take and verify a backup. Run migrations in staging, compare schema metadata,
run validation queries, and test recovery. Only then deploy the same migration
set to production. No migration is to be applied to the VPS by this repository
or by the audit process.

## Partial-failure recovery

Keep migrations transactionally scoped where MariaDB DDL behavior permits.
Inspect `flyway_schema_history` to identify the exact failed migration. Restore
from backup if the failure is unclear or data may be inconsistent. Correct the
schema with a new forward migration rather than editing the failed migration.
Do not rerun baseline scripts on an existing database.
