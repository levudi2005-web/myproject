# USaD Migration Guide

## Migration framework

The planned Java backend uses Flyway unless an existing project migration
framework is adopted and approved. Migration history belongs in
`flyway_schema_history`. Existing fresh-install scripts are baseline artifacts,
not upgrade scripts.

## Baseline strategy

- For a new database, run the baseline scripts directly and then create a
  Flyway baseline history entry at version `1`. Do not run V001 or V002
  during that new-install path because the baseline scripts already contain
  the final external identity table and owner listing index.
- For an existing database created from the pre-remediation 43-table schema,
  record that exact schema as Flyway baseline version `1` using a controlled
  baseline command. Run `V001` next, then `V002` if the owner/updated listing
  index is approved by staged workload testing.
- Never set an existing database to baseline version `1` if an applied migration
  history already exists. Inspect `flyway_schema_history` first.
- Never edit a migration that is already present in Flyway history.

## Versioned migration rules

- Use `V<number>__<description>.sql`.
- Never edit an applied migration.
- Add a new migration for corrections.
- Additive changes should precede data backfills.
- Destructive changes require backup, approval, and an explicit data plan.
- Keep secrets outside migration files.

## Applying changes

1. Apply the baseline scripts only to a new schema.
2. Back up the target.
3. Execute Flyway migrations in staging.
4. Inspect migration history and schema diff.
5. Run static and integration validation.
6. Verify backup restore.
7. Apply the same reviewed migration set to production.

Do not SSH to the VPS or apply migrations there as part of repository work.
Do not grant DDL or migration privileges to `usad_app`.

## Fresh-install order

1. `01_create_database.sql`
2. `02_tables.sql`
3. `04_indexes.sql`
4. `03_constraints.sql`
5. `05_seed_data.sql`
6. `06_views.sql`

`07_triggers.sql` is documentation-only. `08_app_user.sql` is an operator
template and is not run unchanged.

## Partial failure

Inspect Flyway history and database state. Restore backup when a migration
cannot be made consistently forward-recoverable. Use a new forward migration
for approved repairs. Never rerun the baseline scripts against an existing
database.
