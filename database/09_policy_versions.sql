-- Policy version reference data used by user_policy_acceptances.
-- Safe to re-run: uq_policy_versions_type_label deduplicates rows.
-- content_sha256 must match the deployed policy pages. When a policy page
-- changes, recompute with `sha256sum <file>` and insert a new version_label
-- (do not silently rewrite an already-accepted version in production).
-- status_code stays 'draft' until an operator/legal review publishes it.
USE `usad`;

INSERT INTO policy_versions
  (policy_type, version_label, title, content_path, content_sha256, status_code)
VALUES
  ('terms', '2026-01', 'Điều khoản sử dụng', 'terms.html',
   '962af770c4f2d9469325207913dc5b025d24f4dd92834ccece2c0f570ee9c7c0', 'draft'),
  ('privacy', '2026-01', 'Chính sách bảo mật', 'privacy.html',
   '1c9e2f9c000b592e3550bbec33c56c78f2d6d95a4b3b47a16a612fc453e3f08f', 'draft'),
  ('cookies', '2026-01', 'Chính sách Cookie', 'cookies.html',
   '89c79bd2805e6ac49b228db038122cc8b094edf60468d6ea0356042c51158642', 'draft')
ON DUPLICATE KEY UPDATE
  title = VALUES(title),
  content_path = VALUES(content_path),
  content_sha256 = VALUES(content_sha256);
