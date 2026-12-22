-- Precheck for migration V007 (align published Cookie Policy hash).
-- Read-only; alters nothing. Run before applying V007.

USE `usad`;

SELECT 'schema_migrations_has_v007' AS check_name, COUNT(*) AS found
  FROM schema_migrations
 WHERE version = 'V007';

SELECT 'published_cookie_policy' AS check_name, policy_type, version_label,
       status_code, content_sha256
  FROM policy_versions
 WHERE policy_type = 'cookies'
   AND version_label = '2026-12-21';

-- Expected before first apply: schema_migrations_has_v007 = 0 and the
-- published cookies row still carries the V006 hash
-- ec30d92b4d089911ed7a433990562480eaee30b7824cc0a4a94cf961f893a1e4.
-- After applying V007 it must equal the SHA-256 of the served cookies.html
-- (908e2e306cfd7b08fc24fae71df4bf14cbf753c51f13feadfadfd075b9a9fdd4 at the
-- time of writing).
