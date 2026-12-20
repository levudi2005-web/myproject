-- SQLite fixture — INTEGER PRIMARY KEY AUTOINCREMENT, quoted identifiers, composite keys
PRAGMA foreign_keys = ON;

CREATE TABLE "tenants" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "code" VARCHAR(32) NOT NULL UNIQUE,
  "name" VARCHAR(120) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT 1,
  "created_at" DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "users" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "tenant_id" INTEGER NOT NULL,
  "email" VARCHAR(255) NOT NULL,
  "display name" VARCHAR(120) DEFAULT 'Anonymous',
  "manager_id" INTEGER,
  CONSTRAINT "uq_users_tenant_email" UNIQUE ("tenant_id", "email"),
  CONSTRAINT "uq_users_tenant_id" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "fk_users_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE CASCADE,
  CONSTRAINT "fk_users_manager" FOREIGN KEY ("manager_id") REFERENCES "users" ("id") ON DELETE SET NULL
);

CREATE TABLE "roles" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "code" VARCHAR(32) NOT NULL UNIQUE,
  "description" TEXT
);

CREATE TABLE "user_roles" (
  "tenant_id" INTEGER NOT NULL,
  "user_id" INTEGER NOT NULL,
  "role_id" INTEGER NOT NULL,
  "granted_at" DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("tenant_id", "user_id", "role_id"),
  CONSTRAINT "fk_user_roles_user" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users" ("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "fk_user_roles_role" FOREIGN KEY ("role_id") REFERENCES "roles" ("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "uq_users_email" ON "users" ("email");
CREATE INDEX "idx_users_tenant" ON "users" ("tenant_id");

ALTER TABLE "users" ADD COLUMN "phone" VARCHAR(30);
ALTER TABLE "roles" RENAME TO "app_roles";
ALTER TABLE "app_roles" RENAME TO "roles";
DROP TABLE IF EXISTS "legacy_import";
