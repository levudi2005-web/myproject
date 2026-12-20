-- Migration V002
-- Add the owner/project-update listing index only if the staged workload justifies it.
-- The fresh-install baseline already contains this index.
-- Review and execute only through the approved Flyway process.

CREATE INDEX ix_projects_owner_updated
  ON projects (owner_user_id, updated_at);
