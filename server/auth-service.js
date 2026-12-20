"use strict";

const { config } = require("./config");
const db = require("./db");
const { ServiceError } = require("./errors");
const {
  randomOtp,
  randomToken,
  sha256Hex,
  challengeDigest,
  safeEqualHex,
  hashPassword,
  verifyPassword
} = require("./security");
const validation = require("./validation");
const auditService = require("./audit-service");
const mfaService = require("./mfa-service");
const adminCardService = require("./admin-card-service");
const securityEventService = require("./security-event-service");

const SIGNUP_PURPOSE = "email_otp";
const RESET_PURPOSE = "password_reset";
const RESET_TOKEN_CONTEXT = "password_reset_token";
const ADMIN_ROLES = new Set(["admin", "super_admin"]);

function parseRoleCodes(value) {
  if (!value) return [];
  return String(value)
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
}

function isAdminRole(role) {
  return ADMIN_ROLES.has(role);
}

function hasAdminRole(roles) {
  return Array.isArray(roles) && roles.some((role) => ADMIN_ROLES.has(role));
}

function truncate(value, length) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, length) : null;
}

function isDuplicateKeyError(error) {
  return Boolean(error) && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

function buildIdentifierFilter(username, email) {
  const clauses = [];
  const params = [];
  if (username) {
    clauses.push("username = ?");
    params.push(username);
  }
  if (email) {
    clauses.push("email = ?");
    params.push(email);
  }
  return { clauses, params };
}

async function recordLoginEvent(connection, { userId, identifier, outcome, ip, userAgent }) {
  await connection.query(
    "INSERT INTO login_events (user_id, identifier_attempted, outcome_code, ip_address, user_agent) VALUES (?, ?, ?, INET6_ATON(?), ?)",
    [
      userId ?? null,
      truncate(identifier, 254),
      outcome,
      ip || null,
      truncate(userAgent, 512)
    ]
  );
}

async function insertOtpChallenge(connection, { userId, purposeCode, destination }) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const otp = randomOtp();
    const digest = challengeDigest(purposeCode, userId, otp);
    try {
      await connection.query(
        `INSERT INTO auth_challenges (user_id, purpose_code, destination, challenge_hash, expires_at)
         VALUES (?, ?, ?, ?, NOW(6) + INTERVAL ${config.otp.ttlSeconds} SECOND)`,
        [userId, purposeCode, destination, digest]
      );
      return otp;
    } catch (error) {
      // challenge_hash is globally unique; retry with another random OTP.
      if (isDuplicateKeyError(error)) continue;
      throw error;
    }
  }
  throw new ServiceError(503, "otp_unavailable", "Không thể tạo mã OTP lúc này, vui lòng thử lại.");
}

// Verifies an OTP challenge for the given purpose and returns a plain outcome
// object so the caller can commit attempt counters before raising an error.
async function verifyOtpChallenge(connection, { userId, purposeCode, otp }) {
  const challenges = await connection.query(
    `SELECT challenge_id, challenge_hash, attempt_count
       FROM auth_challenges
      WHERE user_id = ? AND purpose_code = ? AND consumed_at IS NULL AND expires_at > NOW(6)
      ORDER BY challenge_id DESC
      LIMIT ${config.otp.maxAttempts}
      FOR UPDATE`,
    [userId, purposeCode]
  );
  if (!challenges.length) return { outcome: "expired" };

  const digest = challengeDigest(purposeCode, userId, otp);
  const matched = challenges.find((challenge) =>
    safeEqualHex(String(challenge.challenge_hash), digest)
  );
  if (!matched) {
    const latest = challenges[0];
    if (Number(latest.attempt_count) < config.otp.maxAttempts) {
      await connection.query(
        `UPDATE auth_challenges
            SET attempt_count = attempt_count + 1,
                consumed_at = CASE WHEN attempt_count + 1 >= ${config.otp.maxAttempts} THEN NOW(6) ELSE consumed_at END
          WHERE challenge_id = ?`,
        [Number(latest.challenge_id)]
      );
    }
    return { outcome: "mismatch" };
  }

  await connection.query(
    "UPDATE auth_challenges SET consumed_at = NOW(6) WHERE user_id = ? AND purpose_code = ? AND consumed_at IS NULL",
    [userId, purposeCode]
  );
  return { outcome: "verified" };
}

async function register({ username, email, password, consent, ip, userAgent, requestId }) {
  const cleanUsername = validation.normalizeUsername(username);
  const cleanEmail = validation.normalizeEmail(email);

  const usernameError = validation.validateUsername(cleanUsername);
  if (usernameError) throw new ServiceError(400, "invalid_username", usernameError);
  const emailError = validation.validateEmail(cleanEmail);
  if (emailError) throw new ServiceError(400, "invalid_email", emailError);
  const passwordError = validation.validatePassword(password);
  if (passwordError) throw new ServiceError(400, "weak_password", passwordError);
  if (consent !== true) {
    throw new ServiceError(400, "consent_required", "Cần đồng ý với chính sách dữ liệu và điều khoản sử dụng.");
  }

  const passwordHash = await hashPassword(password);

  try {
    return await db.withTransaction(async (connection) => {
      const existing = await connection.query(
        "SELECT user_id FROM users WHERE username = ? OR email = ? LIMIT 1",
        [cleanUsername, cleanEmail]
      );
      if (existing.length) {
        throw new ServiceError(409, "account_conflict", "Tên đăng nhập hoặc email đã được sử dụng.");
      }

      const userResult = await connection.query(
        "INSERT INTO users (username, email, status_code) VALUES (?, ?, 'pending_verification')",
        [cleanUsername, cleanEmail]
      );
      const userId = Number(userResult.insertId);

      await connection.query(
        "INSERT INTO user_profiles (user_id, display_name) VALUES (?, ?)",
        [userId, cleanUsername.slice(0, 120)]
      );
      await connection.query(
        "INSERT INTO user_credentials (user_id, password_hash, password_changed_at) VALUES (?, ?, NOW(6))",
        [userId, passwordHash]
      );
      await connection.query(
        "INSERT INTO user_roles (user_id, role_code) VALUES (?, 'user')",
        [userId]
      );

      const otp = await insertOtpChallenge(connection, {
        userId,
        purposeCode: SIGNUP_PURPOSE,
        destination: cleanEmail
      });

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
          "INSERT INTO user_policy_acceptances (user_id, policy_version_id, source_ip, user_agent) VALUES (?, ?, INET6_ATON(?), ?)",
          [userId, Number(policy.policy_version_id), ip || null, truncate(userAgent, 512)]
        );
      }

      await auditService.append(
        {
          actorUserId: userId,
          actionCode: "account.register",
          subjectType: "user",
          subjectId: userId,
          metadata: {
            status: "pending_verification",
            role: "user",
            policies: policies.map((policy) => ({
              type: policy.policy_type,
              label: policy.version_label
            }))
          },
          ip,
          requestId
        },
        connection
      );

      return { userId, username: cleanUsername, email: cleanEmail, otp };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ServiceError(409, "account_conflict", "Tên đăng nhập hoặc email đã được sử dụng.");
    }
    throw error;
  }
}

async function verifySignupOtp({ username, email, otp, ip, requestId }) {
  const cleanOtp = validation.normalizeOtp(otp);
  if (!validation.isValidOtp(cleanOtp)) {
    throw new ServiceError(400, "invalid_otp", "Mã OTP phải gồm 6 chữ số.");
  }
  const cleanUsername = validation.normalizeUsername(username);
  const cleanEmail = validation.normalizeEmail(email);
  const identifierFilter = buildIdentifierFilter(cleanUsername, cleanEmail);
  if (!identifierFilter.clauses.length) {
    throw new ServiceError(400, "invalid_request", "Cần cung cấp tên đăng nhập hoặc email.");
  }

  const result = await db.withTransaction(async (connection) => {
    const users = await connection.query(
      `SELECT user_id, status_code, email_verified_at
         FROM users
        WHERE (${identifierFilter.clauses.join(" OR ")}) AND deleted_at IS NULL
        LIMIT 1
        FOR UPDATE`,
      identifierFilter.params
    );
    if (!users.length) return { outcome: "unknown" };
    const user = users[0];
    const userId = Number(user.user_id);
    if (user.status_code !== "pending_verification" && user.email_verified_at) {
      return { outcome: "already_verified" };
    }

    const verification = await verifyOtpChallenge(connection, {
      userId,
      purposeCode: SIGNUP_PURPOSE,
      otp: cleanOtp
    });
    if (verification.outcome !== "verified") return verification;

    await connection.query(
      "UPDATE users SET email_verified_at = NOW(6), status_code = 'active' WHERE user_id = ?",
      [userId]
    );
    await auditService.append(
      {
        actorUserId: userId,
        actionCode: "account.email_verified",
        subjectType: "user",
        subjectId: userId,
        metadata: {},
        ip,
        requestId
      },
      connection
    );
    return { outcome: "verified", userId };
  });

  if (result.outcome === "verified") return { status: "active" };
  if (result.outcome === "already_verified") {
    throw new ServiceError(409, "already_verified", "Email này đã được xác thực trước đó.");
  }
  if (result.outcome === "expired") {
    throw new ServiceError(400, "otp_expired", "Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.");
  }
  throw new ServiceError(400, "invalid_otp", "Mã OTP không đúng.");
}

async function resendSignupOtp({ username, email }) {
  const cleanUsername = validation.normalizeUsername(username);
  const cleanEmail = validation.normalizeEmail(email);
  const identifierFilter = buildIdentifierFilter(cleanUsername, cleanEmail);
  if (!identifierFilter.clauses.length) {
    throw new ServiceError(400, "invalid_request", "Cần cung cấp tên đăng nhập hoặc email.");
  }

  const users = await db.query(
    `SELECT user_id, username, email, status_code, email_verified_at
       FROM users
      WHERE (${identifierFilter.clauses.join(" OR ")}) AND deleted_at IS NULL
      LIMIT 1`,
    identifierFilter.params
  );
  if (!users.length) {
    throw new ServiceError(404, "account_not_found", "Không tìm thấy tài khoản chờ xác thực.");
  }
  const user = users[0];
  const userId = Number(user.user_id);
  if (user.status_code !== "pending_verification" || user.email_verified_at) {
    throw new ServiceError(409, "already_verified", "Email này đã được xác thực trước đó.");
  }

  const latest = await db.query(
    `SELECT created_at > NOW(6) - INTERVAL ${config.otp.resendCooldownSeconds} SECOND AS in_cooldown,
            TIMESTAMPDIFF(SECOND, NOW(6), created_at + INTERVAL ${config.otp.resendCooldownSeconds} SECOND) AS retry_after
       FROM auth_challenges
      WHERE user_id = ? AND purpose_code = ?
      ORDER BY challenge_id DESC
      LIMIT 1`,
    [userId, SIGNUP_PURPOSE]
  );
  if (latest.length && Number(latest[0].in_cooldown) === 1) {
    throw new ServiceError(429, "resend_cooldown", "Vui lòng chờ trước khi gửi lại mã OTP.", {
      retryAfterSeconds: Math.max(1, Number(latest[0].retry_after) || config.otp.resendCooldownSeconds)
    });
  }

  const otp = await db.withTransaction(async (connection) => {
    await connection.query(
      "UPDATE auth_challenges SET consumed_at = NOW(6) WHERE user_id = ? AND purpose_code = ? AND consumed_at IS NULL",
      [userId, SIGNUP_PURPOSE]
    );
    return insertOtpChallenge(connection, {
      userId,
      purposeCode: SIGNUP_PURPOSE,
      destination: user.email
    });
  });

  return { otp };
}

async function login({
  identifier,
  password,
  remember,
  ip,
  userAgent,
  portal = "user",
  mfaCode = null,
  cscCode = null,
  mmdCode = null,
  requestId = null
}) {
  const cleanIdentifier = validation.normalizeIdentifier(identifier);
  if (!validation.isValidIdentifier(cleanIdentifier)) {
    throw new ServiceError(400, "invalid_request", "Vui lòng nhập tên đăng nhập hoặc email.");
  }
  if (typeof password !== "string" || password.length === 0) {
    throw new ServiceError(400, "invalid_request", "Vui lòng nhập mật khẩu.");
  }
  const isAdminPortal = portal === "admin";

  const rows = await db.query(
    `SELECT u.user_id, u.username, u.email, u.status_code, u.email_verified_at, u.deleted_at,
            status.can_authenticate, credentials.password_hash, profile.display_name,
            (SELECT GROUP_CONCAT(ur.role_code ORDER BY ur.role_code)
               FROM user_roles ur
              WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL) AS role_codes
       FROM users u
       JOIN account_statuses status ON status.status_code = u.status_code
       LEFT JOIN user_credentials credentials ON credentials.user_id = u.user_id
       LEFT JOIN user_profiles profile ON profile.user_id = u.user_id
      WHERE u.username = ? OR u.email = ?
      LIMIT 1`,
    [cleanIdentifier, cleanIdentifier]
  );
  const record = rows[0];
  const passwordOk = await verifyPassword(password, record ? record.password_hash : null);

  if (!record || !passwordOk || record.deleted_at) {
    await recordLoginEvent(db, {
      userId: record ? Number(record.user_id) : null,
      identifier: cleanIdentifier,
      outcome: "invalid_credentials",
      ip,
      userAgent
    });
    throw new ServiceError(401, "invalid_credentials", "Tên đăng nhập hoặc mật khẩu không đúng.");
  }

  const userId = Number(record.user_id);
  if (Number(record.can_authenticate) !== 1) {
    await recordLoginEvent(db, {
      userId,
      identifier: cleanIdentifier,
      outcome: "rejected",
      ip,
      userAgent
    });
    throw new ServiceError(
      403,
      "account_not_active",
      record.status_code === "pending_verification"
        ? "Tài khoản chưa được xác thực email."
        : "Tài khoản hiện không thể đăng nhập."
    );
  }

  const roles = parseRoleCodes(record.role_codes);
  const adminAccount = hasAdminRole(roles);

  // Admin accounts are deliberately not accepted by the user portal. Admins
  // must authenticate at the separate /admin/ portal with its own session scope.
  if (!isAdminPortal && adminAccount) {
    await recordLoginEvent(db, {
      userId,
      identifier: cleanIdentifier,
      outcome: "rejected",
      ip,
      userAgent
    });
    throw new ServiceError(
      403,
      "admin_portal_required",
      "Tài khoản quản trị không thể đăng nhập tại trang người dùng. Vui lòng dùng cổng quản trị riêng."
    );
  }
  if (isAdminPortal && !adminAccount) {
    await recordLoginEvent(db, {
      userId,
      identifier: cleanIdentifier,
      outcome: "rejected",
      ip,
      userAgent
    });
    throw new ServiceError(401, "invalid_credentials", "Tên đăng nhập hoặc mật khẩu không đúng.");
  }

  let mfaVerified = false;
  let cardVerified = false;
  if (isAdminPortal) {
    const card = await adminCardService.verifyLogin(userId, { cscCode, mmdCode });
    if (card.required && !card.ok) {
      await recordLoginEvent(db, {
        userId,
        identifier: cleanIdentifier,
        outcome: "mfa_failed",
        ip,
        userAgent
      });
      securityEventService.recordDetached({
        userId,
        eventCode: card.reason === "missing" ? "admin_card_missing" : "admin_card_failed",
        details: { ip: ip || null, portal: "admin" }
      });
      const missing = card.reason === "missing";
      throw new ServiceError(
        401,
        missing ? "card_required" : "invalid_card_code",
        missing
          ? "Tài khoản quản trị yêu cầu thẻ bảo mật: nhập mã CSC (4 số) và MMD (6 số)."
          : "Mã CSC hoặc MMD trên thẻ bảo mật không đúng.",
        { cardRequired: true }
      );
    }
    cardVerified = Boolean(card.required);

    const mfa = await mfaService.verifyLogin(userId, mfaCode);
    if (mfa.required && !mfa.ok) {
      await recordLoginEvent(db, {
        userId,
        identifier: cleanIdentifier,
        outcome: "mfa_failed",
        ip,
        userAgent
      });
      const missing = mfa.reason === "missing";
      throw new ServiceError(
        401,
        missing ? "mfa_required" : "invalid_mfa_code",
        missing
          ? "Tài khoản quản trị đã bật MFA. Vui lòng nhập mã xác thực 6 chữ số."
          : "Mã xác thực MFA không đúng hoặc đã được sử dụng.",
        { mfaRequired: true }
      );
    }
    mfaVerified = Boolean(mfa.required) || cardVerified;
  }

  const sessionScope = isAdminPortal ? "admin" : "user";
  const sessionToken = randomToken(32);
  const rememberDevice = !isAdminPortal && remember === true;
  const deviceToken = rememberDevice ? randomToken(32) : null;
  const ttlSeconds = isAdminPortal
    ? config.admin.ttlSeconds
    : rememberDevice
      ? config.session.rememberTtlSeconds
      : config.session.ttlSeconds;

  await db.withTransaction(async (connection) => {
    let rememberedDeviceId = null;
    if (deviceToken) {
      const device = await connection.query(
        `INSERT INTO remembered_devices (user_id, device_token_hash, device_label, expires_at)
         VALUES (?, ?, ?, NOW(6) + INTERVAL ${ttlSeconds} SECOND)`,
        [userId, sha256Hex(deviceToken), truncate(userAgent, 160)]
      );
      rememberedDeviceId = Number(device.insertId);
    }
    await connection.query(
      `INSERT INTO auth_sessions
         (user_id, remembered_device_id, session_scope, session_token_hash, user_agent, ip_address, last_seen_at, expires_at)
       VALUES (?, ?, ?, ?, ?, INET6_ATON(?), NOW(6), NOW(6) + INTERVAL ${ttlSeconds} SECOND)`,
      [
        userId,
        rememberedDeviceId,
        sessionScope,
        sha256Hex(sessionToken),
        truncate(userAgent, 512),
        ip || null
      ]
    );
    await recordLoginEvent(connection, {
      userId,
      identifier: cleanIdentifier,
      outcome: "success",
      ip,
      userAgent
    });
    await auditService.append(
      {
        actorUserId: userId,
        actionCode: isAdminPortal ? "admin.login" : "auth.login",
        subjectType: "user",
        subjectId: userId,
        metadata: { remember: rememberDevice, portal: sessionScope, mfa: mfaVerified, securityCard: cardVerified },
        ip,
        requestId
      },
      connection
    );
  });

  // Detect simultaneous sessions from different IPs and surface a yellow
  // warning in the admin portal without blocking the legitimate login.
  try {
    const active = await db.query(
      `SELECT COUNT(DISTINCT INET6_NTOA(ip_address)) AS ip_count,
              COUNT(*) AS session_count
         FROM auth_sessions
        WHERE user_id = ? AND revoked_at IS NULL AND expires_at > NOW(6)
          AND last_seen_at > NOW(6) - INTERVAL 15 MINUTE`,
      [userId]
    );
    const row = active[0] || {};
    if (Number(row.ip_count) > 1) {
      securityEventService.recordDetached({
        userId,
        eventCode: "concurrent_sessions",
        details: {
          ipCount: Number(row.ip_count),
          sessionCount: Number(row.session_count),
          latestIp: ip || null,
          portal: sessionScope
        }
      });
    }
  } catch {
    /* anomaly detection must never block login */
  }

  return {
    sessionToken,
    deviceToken,
    expiresInSeconds: ttlSeconds,
    user: {
      userId,
      username: record.username,
      email: record.email,
      displayName: record.display_name || record.username,
      roles,
      portal: sessionScope
    }
  };
}

async function getSession(sessionToken, scope = "user") {
  if (typeof sessionToken !== "string" || sessionToken.length < 20) return null;
  const sessionScope = scope === "admin" ? "admin" : "user";
  const rows = await db.query(
    `SELECT s.session_id, s.user_id, s.session_scope, u.username, u.email, profile.display_name,
            (SELECT GROUP_CONCAT(ur.role_code ORDER BY ur.role_code)
               FROM user_roles ur
              WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL) AS role_codes
       FROM auth_sessions s
       JOIN users u ON u.user_id = s.user_id
       JOIN account_statuses status ON status.status_code = u.status_code
       LEFT JOIN user_profiles profile ON profile.user_id = u.user_id
      WHERE s.session_token_hash = ?
        AND s.session_scope = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW(6)
        AND u.deleted_at IS NULL
        AND status.can_authenticate = 1
      LIMIT 1`,
    [sha256Hex(sessionToken), sessionScope]
  );
  if (!rows.length) return null;
  const session = rows[0];
  const roles = parseRoleCodes(session.role_codes);
  const adminAccount = hasAdminRole(roles);
  // A session created for one portal never authorises the other portal.
  if (sessionScope === "admin" && !adminAccount) return null;
  if (sessionScope === "user" && adminAccount) return null;
  // Throttle presence writes: static assets under /tools/ trigger auth_request
  // for every file, so only refresh last_seen_at at most once per 20 seconds.
  await db.query(
    `UPDATE auth_sessions SET last_seen_at = NOW(6)
      WHERE session_id = ?
        AND (last_seen_at IS NULL OR last_seen_at < NOW(6) - INTERVAL 20 SECOND)`,
    [Number(session.session_id)]
  );
  return {
    userId: Number(session.user_id),
    username: session.username,
    email: session.email,
    displayName: session.display_name || session.username,
    roles,
    portal: sessionScope,
    isAdmin: adminAccount
  };
}

async function logout(sessionToken, scope = "user", ip = null, requestId = null) {
  if (typeof sessionToken !== "string" || sessionToken.length < 20) return;
  const sessionScope = scope === "admin" ? "admin" : "user";
  await db.withTransaction(async (connection) => {
    const rows = await connection.query(
      "SELECT session_id, user_id, remembered_device_id FROM auth_sessions WHERE session_token_hash = ? AND session_scope = ? AND revoked_at IS NULL FOR UPDATE",
      [sha256Hex(sessionToken), sessionScope]
    );
    if (!rows.length) return;
    const session = rows[0];
    await connection.query("UPDATE auth_sessions SET revoked_at = NOW(6) WHERE session_id = ?", [
      Number(session.session_id)
    ]);
    if (session.remembered_device_id !== null && session.remembered_device_id !== undefined) {
      await connection.query(
        "UPDATE remembered_devices SET revoked_at = NOW(6) WHERE remembered_device_id = ?",
        [Number(session.remembered_device_id)]
      );
    }
    await auditService.append(
      {
        actorUserId: Number(session.user_id),
        actionCode: sessionScope === "admin" ? "admin.logout" : "auth.logout",
        subjectType: "user",
        subjectId: Number(session.user_id),
        metadata: {},
        ip: ip || null,
        requestId: requestId || null
      },
      connection
    );
  });
}

async function getUserRoles(userId) {
  const rows = await db.query(
    "SELECT role_code FROM user_roles WHERE user_id = ? AND revoked_at IS NULL",
    [userId]
  );
  return rows.map((row) => row.role_code);
}

async function findActiveUserByEmail(connection, email) {
  const users = await connection.query(
    `SELECT u.user_id, u.email, u.deleted_at, status.can_authenticate
       FROM users u
       JOIN account_statuses status ON status.status_code = u.status_code
      WHERE u.email = ?
      LIMIT 1`,
    [email]
  );
  const user = users[0];
  if (!user || user.deleted_at || Number(user.can_authenticate) !== 1) return null;
  return user;
}

async function requestPasswordReset({ email, ip = null, requestId = null }) {
  const cleanEmail = validation.normalizeEmail(email);
  const emailError = validation.validateEmail(cleanEmail);
  if (emailError) throw new ServiceError(400, "invalid_email", emailError);

  const user = await findActiveUserByEmail(db, cleanEmail);
  if (!user) return { issued: false };
  const userId = Number(user.user_id);

  const latest = await db.query(
    `SELECT created_at > NOW(6) - INTERVAL ${config.otp.resendCooldownSeconds} SECOND AS in_cooldown
       FROM auth_challenges
      WHERE user_id = ? AND purpose_code = ?
      ORDER BY challenge_id DESC
      LIMIT 1`,
    [userId, RESET_PURPOSE]
  );
  if (latest.length && Number(latest[0].in_cooldown) === 1) {
    return { issued: false, cooldown: true };
  }

  const otp = await db.withTransaction(async (connection) => {
    await connection.query(
      "UPDATE auth_challenges SET consumed_at = NOW(6) WHERE user_id = ? AND purpose_code = ? AND consumed_at IS NULL",
      [userId, RESET_PURPOSE]
    );
    await auditService.append(
      {
        actorUserId: userId,
        actionCode: "auth.password_reset_requested",
        subjectType: "user",
        subjectId: userId,
        metadata: {},
        ip,
        requestId
      },
      connection
    );
    return insertOtpChallenge(connection, {
      userId,
      purposeCode: RESET_PURPOSE,
      destination: user.email
    });
  });

  return { issued: true, otp };
}

async function verifyPasswordResetOtp({ email, otp }) {
  const cleanEmail = validation.normalizeEmail(email);
  const emailError = validation.validateEmail(cleanEmail);
  if (emailError) throw new ServiceError(400, "invalid_email", emailError);
  const cleanOtp = validation.normalizeOtp(otp);
  if (!validation.isValidOtp(cleanOtp)) {
    throw new ServiceError(400, "invalid_otp", "Mã OTP phải gồm 6 chữ số.");
  }

  const user = await findActiveUserByEmail(db, cleanEmail);
  if (!user) throw new ServiceError(400, "invalid_otp", "Mã OTP không đúng hoặc đã hết hạn.");
  const userId = Number(user.user_id);

  const result = await db.withTransaction(async (connection) => {
    const verification = await verifyOtpChallenge(connection, {
      userId,
      purposeCode: RESET_PURPOSE,
      otp: cleanOtp
    });
    if (verification.outcome !== "verified") return verification;

    const resetToken = randomToken(32);
    await connection.query(
      `INSERT INTO auth_challenges (user_id, purpose_code, destination, challenge_hash, expires_at)
       VALUES (?, ?, ?, ?, NOW(6) + INTERVAL ${config.passwordReset.tokenTtlSeconds} SECOND)`,
      [
        userId,
        RESET_PURPOSE,
        user.email,
        challengeDigest(RESET_TOKEN_CONTEXT, userId, resetToken)
      ]
    );
    return { outcome: "verified", resetToken };
  });

  if (result.outcome === "verified") {
    return {
      resetToken: result.resetToken,
      expiresInSeconds: config.passwordReset.tokenTtlSeconds
    };
  }
  if (result.outcome === "expired") {
    throw new ServiceError(400, "otp_expired", "Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.");
  }
  throw new ServiceError(400, "invalid_otp", "Mã OTP không đúng.");
}

async function resetPassword({ email, resetToken, password, ip = null, requestId = null }) {
  const cleanEmail = validation.normalizeEmail(email);
  const emailError = validation.validateEmail(cleanEmail);
  if (emailError) throw new ServiceError(400, "invalid_email", emailError);
  const token = typeof resetToken === "string" ? resetToken.trim() : "";
  if (!token) {
    throw new ServiceError(400, "invalid_reset_token", "Mã đặt lại mật khẩu không hợp lệ.");
  }
  const passwordError = validation.validatePassword(password);
  if (passwordError) throw new ServiceError(400, "weak_password", passwordError);

  const user = await findActiveUserByEmail(db, cleanEmail);
  if (!user) {
    throw new ServiceError(400, "invalid_reset_token", "Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.");
  }
  const userId = Number(user.user_id);
  const digest = challengeDigest(RESET_TOKEN_CONTEXT, userId, token);
  const passwordHash = await hashPassword(password);

  const updated = await db.withTransaction(async (connection) => {
    const challenges = await connection.query(
      "SELECT challenge_id, challenge_hash FROM auth_challenges WHERE user_id = ? AND purpose_code = ? AND consumed_at IS NULL AND expires_at > NOW(6) FOR UPDATE",
      [userId, RESET_PURPOSE]
    );
    const matched = challenges.find((challenge) =>
      safeEqualHex(String(challenge.challenge_hash), digest)
    );
    if (!matched) return false;
    await connection.query(
      "UPDATE auth_challenges SET consumed_at = NOW(6) WHERE user_id = ? AND purpose_code = ? AND consumed_at IS NULL",
      [userId, RESET_PURPOSE]
    );
    await connection.query(
      "UPDATE user_credentials SET password_hash = ?, password_changed_at = NOW(6), must_reset_password = 0 WHERE user_id = ?",
      [passwordHash, userId]
    );
    await connection.query(
      "UPDATE auth_sessions SET revoked_at = NOW(6) WHERE user_id = ? AND revoked_at IS NULL",
      [userId]
    );
    await connection.query(
      "UPDATE remembered_devices SET revoked_at = NOW(6) WHERE user_id = ? AND revoked_at IS NULL",
      [userId]
    );
    await auditService.append(
      {
        actorUserId: userId,
        actionCode: "auth.password_reset",
        subjectType: "user",
        subjectId: userId,
        metadata: {},
        ip,
        requestId
      },
      connection
    );
    return true;
  });

  if (!updated) {
    throw new ServiceError(400, "invalid_reset_token", "Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.");
  }
  return { status: "password_reset" };
}

async function health() {
  const rows = await db.query(
    "SELECT VERSION() AS version, DATABASE() AS database_name, NOW(6) AS server_time"
  );
  const row = rows[0] || {};
  return {
    database: row.database_name,
    version: row.version,
    serverTime: row.server_time instanceof Date ? row.server_time.toISOString() : String(row.server_time)
  };
}

module.exports = {
  ADMIN_ROLES,
  isAdminRole,
  hasAdminRole,
  register,
  verifySignupOtp,
  resendSignupOtp,
  login,
  getSession,
  logout,
  getUserRoles,
  requestPasswordReset,
  verifyPasswordResetOtp,
  resetPassword,
  health
};

