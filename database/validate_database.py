#!/usr/bin/env python3
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent
tables_sql = (ROOT / "02_tables.sql").read_text()
constraints_sql = (ROOT / "03_constraints.sql").read_text()
indexes_sql = (ROOT / "04_indexes.sql").read_text()

errors = []
warnings = []

table_blocks = re.findall(
    r"CREATE TABLE IF NOT EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*?)\)\s*ENGINE=",
    tables_sql,
    re.S,
)
table_names = [name for name, _ in table_blocks]
if len(table_names) != len(set(table_names)):
    errors.append("Duplicate table names found in 02_tables.sql")

missing_inline_pk = [
    name for name, body in table_blocks
    if not re.search(r"\bPRIMARY KEY\s*\(", body)
]
if missing_inline_pk:
    errors.append("Tables missing inline PRIMARY KEY: " + ", ".join(missing_inline_pk))

fk_matches = re.findall(
    r"ADD CONSTRAINT\s+(fk_[A-Za-z0-9_]+)\s+"
    r"FOREIGN KEY\s*\(([^)]*)\)\s*"
    r"REFERENCES\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)",
    constraints_sql,
    re.S,
)
fk_names = [match[0] for match in fk_matches]
if len(fk_names) != len(set(fk_names)):
    errors.append("Duplicate foreign-key constraint names found")

missing_fk_parents = [
    (name, parent)
    for name, _child, parent, _parent_cols in fk_matches
    if parent not in table_names
]
if missing_fk_parents:
    errors.append("Foreign keys with missing parent tables: " + repr(missing_fk_parents))

index_names = re.findall(r"CREATE INDEX\s+([A-Za-z_][A-Za-z0-9_]*)", indexes_sql)
if len(index_names) != len(set(index_names)):
    errors.append("Duplicate secondary-index names found")

share_table = re.search(
    r"CREATE TABLE IF NOT EXISTS project_share_links\s*\((.*?)\)\s*ENGINE=",
    tables_sql,
    re.S,
)
if not share_table or not re.search(r"expires_at DATETIME\(6\) NOT NULL", share_table.group(1)):
    errors.append("project_share_links.expires_at is not mandatory")

seed_sql = (ROOT / "05_seed_data.sql").read_text()
for role in ("owner", "editor", "viewer"):
    if role not in seed_sql:
        errors.append("Seed project role missing: " + role)
if not re.search(r"\('owner',[^;]*1,\s*0\)", seed_sql, re.S):
    errors.append("Seed data does not mark owner as non-shareable")

external_table = re.search(
    r"CREATE TABLE IF NOT EXISTS user_external_identities\s*\((.*?)\)\s*ENGINE=",
    tables_sql,
    re.S,
)
if not external_table:
    errors.append("user_external_identities table is missing")

app_user = (ROOT / "08_app_user.sql").read_text()
if re.search(r"\b(CREATE\s+USER|ALTER\s+USER|IDENTIFIED\s+BY)\b", app_user, re.I):
    executable = re.findall(r"^\s*(CREATE\s+USER|ALTER\s+USER)", app_user, re.I | re.M)
    if executable:
        errors.append("08_app_user.sql contains executable account DDL")

migrations = sorted((ROOT / "migrations").glob("V*.sql"))
if not migrations:
    errors.append("No versioned migrations found")
v001 = ROOT / "migrations" / "V001__remediate_security_and_external_identity.sql"
v002 = ROOT / "migrations" / "V002__add_project_owner_listing_index.sql"
if not v001.exists():
    errors.append("V001 migration is missing")
if not v002.exists():
    errors.append("V002 migration is missing")
if v001.exists():
    v1 = v1_text = v001.read_text()
    for needed in (
        "SET sl.revoked_at",
        "pr.is_shareable <> 1",
        "expires_at > created_at + INTERVAL 30 DAY",
        "ADD CONSTRAINT chk_project_share_links_expiry",
        "CREATE TABLE IF NOT EXISTS user_external_identities",
    ):
        if needed not in v1_text:
            errors.append("V001 missing required remediation clause: " + needed)
    if re.search(r"ADD CONSTRAINT IF NOT EXISTS", v1_text):
        errors.append("V001 uses unsupported/ambiguous constraint IF NOT EXISTS syntax")

view_sql = (ROOT / "06_views.sql").read_text()
if "FROM projects p" not in view_sql or "v_project_storage_usage" not in view_sql:
    errors.append("v_project_storage_usage does not have project-rooted inventory")

print("USaD database static validation")
print("Tables:", len(table_names))
print("Primary-keyed tables:", len(table_blocks) - len(missing_inline_pk), "/", len(table_blocks))
print("Foreign keys:", len(fk_matches))
print("Secondary indexes:", len(index_names))
print("Migrations:", ", ".join(path.name for path in migrations))

if warnings:
    for warning in warnings:
        print("WARNING:", warning)
if errors:
    for error in errors:
        print("ERROR:", error)
    sys.exit(1)
print("STATIC VALIDATION PASSED")
