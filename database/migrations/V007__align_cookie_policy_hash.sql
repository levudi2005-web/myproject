-- Migration V007: the published Cookie Policy (cookies.html, policy version
-- 2026-12-21) now documents the essential `usad_refresh` cookie set by the
-- unified session lifecycle. This data-only migration refreshes the recorded
-- SHA-256 of that document in policy_versions so the published-policy ledger
-- matches what the server serves. Version label, effective date and
-- publication timestamp are intentionally unchanged. Idempotent: safe to re-run.

USE `usad`;

UPDATE policy_versions
   SET content_sha256 = '908e2e306cfd7b08fc24fae71df4bf14cbf753c51f13feadfadfd075b9a9fdd4'
 WHERE policy_type = 'cookies'
   AND version_label = '2026-12-21';

INSERT IGNORE INTO schema_migrations (version, description)
VALUES ('V007', 'Align published Cookie Policy SHA-256 after documenting usad_refresh');
