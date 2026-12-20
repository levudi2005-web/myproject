#!/usr/bin/env node
"use strict";

// Provision an already-active account without going through the email OTP flow.
// Intended for bootstrap (first admin) and for operator-created test accounts.
//
// Usage:
//   node scripts/create-account.js \
//     --username admin --email admin@example.com --password '<STRONG_PASSWORD>' \
//     --role admin [--display-name "Quản trị USaD"] [--granted-by <username>]
//
// The script writes the same records as POST /api/auth/register plus the email
// verification step: users (active, email_verified_at), user_profiles,
// user_credentials (bcrypt), user_roles, user_policy_acceptances (latest
// terms/privacy/cookies versions) and audit_logs.

const { config } = require("../config");
const db = require("../db");
const validation = require("../validation");
const { hashPassword } = require("../security");
const auditService = require("../audit-service");

const CLI_USER_AGENT = "server/scripts/create-account.js";

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) {
      options[key] = true;
    } else {
      options[key] = next;
      index += 1;
    }
  }
  return options;
}

function usage() {
  return [
    "Usage: node scripts/create-account.js \\",
    "  --username <username> --email <email> --password <password> \\",
    "  [--role user|admin|super_admin] [--display-name <name>] [--granted-by <username>]"
  ].join("\n");
}

function isDuplicateKeyError(error) {
  return Boolean(error) && (error.errno === 1062 || error.code === "ER_DUP_ENTRY");
}

async function createAccount({ username, email, password, role, displayName, grantedBy }) {
  const cleanUsername = validation.normalizeUsername(username);
  const cleanEmail = validation.normalizeEmail(email);
  const cleanRole = String(role || "user").trim();

  const usernameError = validation.validateUsername(cleanUsername);
  if (usernameError) throw new Error(usernameError);
  const emailError = validation.validateEmail(cleanEmail);
  if (emailError) throw new Error(emailError);
  const passwordError = validation.validatePassword(password);
  if (passwordError) throw new Error(passwordError);

  const passwordHash = await hashPassword(password);

  try {
    return await db.withTransaction(async (connection) => {
      const roleRows = await connection.query(
        "SELECT role_code FROM roles WHERE role_code = ? AND is_active = 1 LIMIT 1",
        [cleanRole]
      );
      if (!roleRows.length) {
        throw new Error(`Vai trò "${cleanRole}" không tồn tại hoặc đã bị tắt trong bảng roles.`);
      }

      let grantedByUserId = null;
      if (grantedBy) {
        const grantorRows = await connection.query(
          "SELECT user_id FROM users WHERE username = ? AND deleted_at IS NULL LIMIT 1",
          [validation.normalizeUsername(grantedBy)]
        );
        if (!grantorRows.length) {
          throw new Error(`Không tìm thấy người cấp quyền "${grantedBy}".`);
        }
        grantedByUserId = Number(grantorRows[0].user_id);
      }

      const existing = await connection.query(
        "SELECT user_id FROM users WHERE username = ? OR email = ? LIMIT 1",
        [cleanUsername, cleanEmail]
      );
      if (existing.length) {
        throw new Error("Tên đăng nhập hoặc email đã được sử dụng.");
      }

      const userResult = await connection.query(
        "INSERT INTO users (username, email, status_code, email_verified_at) VALUES (?, ?, 'active', NOW(6))",
        [cleanUsername, cleanEmail]
      );
      const userId = Number(userResult.insertId);

      const cleanDisplayName = String(displayName || cleanUsername).slice(0, 120);
      await connection.query(
        "INSERT INTO user_profiles (user_id, display_name) VALUES (?, ?)",
        [userId, cleanDisplayName]
      );
      await connection.query(
        "INSERT INTO user_credentials (user_id, password_hash, password_changed_at) VALUES (?, ?, NOW(6))",
        [userId, passwordHash]
      );
      await connection.query(
        "INSERT INTO user_roles (user_id, role_code, granted_by_user_id) VALUES (?, ?, ?)",
        [userId, cleanRole, grantedByUserId]
      );

      const policies = await connection.query(
        `SELECT policy_type, version_label, policy_version_id
           FROM policy_versions current_policy
          WHERE policy_type IN ('terms', 'privacy', 'cookies')
            AND policy_version_id = (
              SELECT MAX(policy_version_id)
                FROM policy_versions
               WHERE policy_type = current_policy.policy_type
            )`
      );
      for (const policy of policies) {
        await connection.query(
          "INSERT INTO user_policy_acceptances (user_id, policy_version_id, source_ip, user_agent) VALUES (?, ?, NULL, ?)",
          [userId, Number(policy.policy_version_id), CLI_USER_AGENT]
        );
      }

      await auditService.append(
        {
          actorUserId: grantedByUserId,
          actionCode: "account.provisioned",
          subjectType: "user",
          subjectId: userId,
          metadata: {
            username: cleanUsername,
            role: cleanRole,
            status: "active",
            source: "cli",
            policies: policies.map((policy) => ({
              type: policy.policy_type,
              label: policy.version_label
            }))
          },
          ip: null,
          requestId: null
        },
        connection
      );

      return {
        userId,
        username: cleanUsername,
        email: cleanEmail,
        role: cleanRole,
        displayName: cleanDisplayName,
        policyCount: policies.length
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new Error("Tên đăng nhập hoặc email đã được sử dụng.");
    }
    throw error;
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.username || !options.email || !options.password) {
    console.error(usage());
    process.exitCode = options.help ? 0 : 1;
    return;
  }

  const account = await createAccount({
    username: String(options.username),
    email: String(options.email),
    password: String(options.password),
    role: options.role ? String(options.role) : "user",
    displayName: options["display-name"] ? String(options["display-name"]) : null,
    grantedBy: options["granted-by"] ? String(options["granted-by"]) : null
  });

  console.log(
    `Đã tạo tài khoản #${account.userId}: ${account.username} <${account.email}> ` +
      `vai trò=${account.role}, trạng thái=active, chấp thuận chính sách=${account.policyCount}, ` +
      `database=${config.db.database}`
  );
}

main()
  .catch((error) => {
    console.error(`Lỗi: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.closePool().catch(() => {});
  });
