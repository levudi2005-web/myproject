-- Seed the two real bootstrap accounts used on the USaD installation.
-- This file contains bcrypt hashes only, never plaintext passwords.
-- Passwords are stored outside the repository in:
--   /etc/usad/admin-credentials.txt  (admin portal: /admin/)
--   /etc/usad/demo-credentials.txt   (user portal:  /auth.html -> /workspace.html)
--
-- The script is idempotent and resets the two known accounts to the seeded
-- credentials, active status and latest policy acceptances.
USE `usad`;
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- admin (role admin) ---------------------------------------------------------
INSERT INTO users (username, email, status_code, email_verified_at)
VALUES ('admin', 'admin@usad.local', 'active', NOW(6))
ON DUPLICATE KEY UPDATE
  email = VALUES(email),
  status_code = 'active',
  email_verified_at = COALESCE(email_verified_at, NOW(6)),
  deleted_at = NULL,
  user_id = LAST_INSERT_ID(user_id);

SET @admin_id = LAST_INSERT_ID();

INSERT INTO user_profiles (user_id, display_name, locale, time_zone)
VALUES (@admin_id, 'Quản trị USaD', 'vi', 'Asia/Ho_Chi_Minh')
ON DUPLICATE KEY UPDATE display_name = VALUES(display_name);

INSERT INTO user_credentials (user_id, password_hash, password_changed_at, must_reset_password)
VALUES (@admin_id, '$2b$12$y.mP6TXcIWvP/C6uf3iEseFwpoRY0VomoBvIp.jXLYJALCUAVaWOC', NOW(6), 0)
ON DUPLICATE KEY UPDATE
  password_hash = VALUES(password_hash),
  password_changed_at = NOW(6),
  must_reset_password = 0;

INSERT INTO user_roles (user_id, role_code, granted_by_user_id)
VALUES (@admin_id, 'admin', NULL)
ON DUPLICATE KEY UPDATE revoked_at = NULL;

-- demo_user (role user) ------------------------------------------------------
INSERT INTO users (username, email, status_code, email_verified_at)
VALUES ('demo_user', 'demo.user@usad.local', 'active', NOW(6))
ON DUPLICATE KEY UPDATE
  email = VALUES(email),
  status_code = 'active',
  email_verified_at = COALESCE(email_verified_at, NOW(6)),
  deleted_at = NULL,
  user_id = LAST_INSERT_ID(user_id);

SET @demo_id = LAST_INSERT_ID();

INSERT INTO user_profiles (user_id, display_name, locale, time_zone)
VALUES (@demo_id, 'Demo User', 'vi', 'Asia/Ho_Chi_Minh')
ON DUPLICATE KEY UPDATE display_name = VALUES(display_name);

INSERT INTO user_credentials (user_id, password_hash, password_changed_at, must_reset_password)
VALUES (@demo_id, '$2b$12$4E4BvnyPhgPNKBZ4U6Pff.O2PrYo55zH2dQ.1kwx/MwW0ZBB/IfDS', NOW(6), 0)
ON DUPLICATE KEY UPDATE
  password_hash = VALUES(password_hash),
  password_changed_at = NOW(6),
  must_reset_password = 0;

INSERT INTO user_roles (user_id, role_code, granted_by_user_id)
VALUES (@demo_id, 'user', @admin_id)
ON DUPLICATE KEY UPDATE revoked_at = NULL;

-- Latest policy acceptances for both accounts.
INSERT IGNORE INTO user_policy_acceptances (user_id, policy_version_id, source_ip, user_agent)
SELECT @admin_id, p.policy_version_id, NULL, 'database/10_seed_accounts.sql'
  FROM policy_versions p
 WHERE p.policy_type IN ('terms', 'privacy', 'cookies')
   AND p.policy_version_id = (
     SELECT MAX(p2.policy_version_id) FROM policy_versions p2 WHERE p2.policy_type = p.policy_type
   );

INSERT IGNORE INTO user_policy_acceptances (user_id, policy_version_id, source_ip, user_agent)
SELECT @demo_id, p.policy_version_id, NULL, 'database/10_seed_accounts.sql'
  FROM policy_versions p
 WHERE p.policy_type IN ('terms', 'privacy', 'cookies')
   AND p.policy_version_id = (
     SELECT MAX(p2.policy_version_id) FROM policy_versions p2 WHERE p2.policy_type = p.policy_type
   );
