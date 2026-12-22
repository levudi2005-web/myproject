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
const mailService = require("./mail-service");
const { describeUserAgent } = require("./user-agent");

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

function toIso(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

// ---------------------------------------------------------------------------
// OTP mail delivery
// ---------------------------------------------------------------------------
// OTP codes are delivered by SMTP only. With USAD_OTP_DEV_MODE=1 the code is
// returned in the API response instead (development only). If neither a mail
// transport nor dev mode is available, callers fail loudly with
// `email_delivery_unavailable`; USaD never replies "sent" without a real send.

function requireEmailDelivery() {
  if (config.otp.devMode) return;
  if (!mailService.isConfigured()) {
    throw new ServiceError(503, "email_delivery_unavailable", mailService.EMAIL_UNAVAILABLE_MESSAGE);
  }
}

function buildOtpMail({ username, otp, ttlSeconds, kind }) {
  const minutes = Math.max(1, Math.round((Number(ttlSeconds) || config.otp.ttlSeconds) / 60));
  const greeting = `Xin chào ${username || "bạn"},`;
  const intro =
    kind === "reset"
      ? "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản USaD của bạn."
      : "Hãy dùng mã dưới đây để xác thực email và kích hoạt tài khoản USaD của bạn.";
  const subject =
    kind === "reset" ? "USaD — Mã đặt lại mật khẩu" : "USaD — Mã xác thực email";
  const footer =
    kind === "reset"
      ? "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này; mật khẩu hiện tại vẫn giữ nguyên."
      : "Nếu bạn không tạo tài khoản này, hãy bỏ qua email này.";
  return {
    subject,
    text: [
      greeting,
      "",
      intro,
      "",
      `Mã xác thực (OTP): ${otp}`,
      `Mã có hiệu lực trong ${minutes} phút và chỉ dùng được một lần.`,
      "",
      footer,
      "",
      "— USaD"
    ].join("\r\n")
  };
}

async function deliverOtpMail({ userId, email, username, otp, kind, ttlSeconds, purpose }) {
  if (config.otp.devMode) return { emailDelivered: false, devMode: true };
  const mail = buildOtpMail({ username, otp, ttlSeconds, kind });
  try {
    await mailService.sendMail({ to: email, subject: mail.subject, text: mail.text });
    return { emailDelivered: true, devMode: false };
  } catch (error) {
    console.error("[usad-backend] OTP mail delivery failed:", purpose, error.code || error.message);
    securityEventService.recordDetached({
      userId,
      eventCode: "email_delivery_failed",
      details: { purpose, reason: error.code || "email_delivery_failed" }
    });
    return { emailDelivered: false, devMode: false, error };
  }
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
  // Fail before creating an account we could not verify by email.
  requireEmailDelivery();

  const passwordHash = await hashPassword(password);

  let created;
  try {
    created = await db.withTransaction(async (connection) => {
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

  const delivery = await deliverOtpMail({
    userId: created.userId,
    email: created.email,
    username: created.username,
    otp: created.otp,
    kind: "verify",
    ttlSeconds: config.otp.ttlSeconds,
    purpose: "email_verification"
  });
  if (!delivery.devMode && !delivery.emailDelivered) {
    // The account exists but the code never left the server: tell the truth
    // and let the client continue to the OTP step / resend action.
    throw new ServiceError(
      503,
      "email_delivery_failed",
      "Tài khoản đã được tạo nhưng chưa thể gửi mã xác thực tới email của bạn. Vui lòng dùng chức năng gửi lại mã sau ít phút.",
      {
        status: "pending_verification",
        username: created.username,
        email: created.email,
        retryAfterSeconds: config.otp.resendCooldownSeconds
      }
    );
  }

  return {
    userId: created.userId,
    username: created.username,
    email: created.email,
    otp: created.otp,
    emailDelivered: delivery.emailDelivered,
    devMode: delivery.devMode
  };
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
  requireEmailDelivery();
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

  const delivery = await deliverOtpMail({
    userId,
    email: user.email,
    username: user.username,
    otp,
    kind: "verify",
    ttlSeconds: config.otp.ttlSeconds,
    purpose: "email_verification"
  });
  if (!delivery.devMode && !delivery.emailDelivered) {
    throw new ServiceError(
      503,
      "email_delivery_failed",
      "Chưa thể gửi mã xác thực tới email của bạn. Vui lòng thử lại sau ít phút hoặc liên hệ quản trị viên USaD.",
      { retryAfterSeconds: config.otp.resendCooldownSeconds }
    );
  }

  return { otp, emailDelivered: delivery.emailDelivered, devMode: delivery.devMode };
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
  // User-portal sessions get a rotating refresh token bound to the session.
  // Admin sessions rely on their short TTL, MFA and security card instead.
  const refreshToken = isAdminPortal ? null : randomToken(32);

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
    const sessionResult = await connection.query(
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
    if (refreshToken && sessionResult && sessionResult.insertId) {
      await issueRefreshToken(connection, {
        sessionId: Number(sessionResult.insertId),
        ttlSeconds,
        token: refreshToken
      });
    }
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
    refreshToken,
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
    sessionId: Number(session.session_id),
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
    await connection.query(
      "UPDATE refresh_tokens SET revoked_at = NOW(6) WHERE session_id = ? AND revoked_at IS NULL",
      [Number(session.session_id)]
    );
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
  requireEmailDelivery();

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

  // The API answer stays identical for known and unknown addresses so the
  // endpoint cannot be used to enumerate accounts. Delivery failures are
  // recorded as security events for the admin security centre.
  const delivery = await deliverOtpMail({
    userId,
    email: user.email,
    username: user.username,
    otp,
    kind: "reset",
    ttlSeconds: config.otp.ttlSeconds,
    purpose: "password_reset"
  });

  return {
    issued: true,
    otp,
    emailDelivered: delivery.emailDelivered,
    devMode: delivery.devMode
  };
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
      `UPDATE refresh_tokens rt
         JOIN auth_sessions s ON s.session_id = rt.session_id
          SET rt.revoked_at = NOW(6)
        WHERE s.user_id = ? AND rt.revoked_at IS NULL`,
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

// ---------------------------------------------------------------------------
// Password change + active session management (user portal)
// ---------------------------------------------------------------------------

async function revokeOtherUserSessions(connection, { userId, keepSessionId = null }) {
  const rows = await connection.query(
    `SELECT session_id, remembered_device_id
       FROM auth_sessions
      WHERE user_id = ? AND session_scope = 'user' AND revoked_at IS NULL
        ${keepSessionId ? "AND session_id <> ?" : ""}
      FOR UPDATE`,
    keepSessionId ? [userId, Number(keepSessionId)] : [userId]
  );
  if (!rows.length) return 0;
  const sessionIds = rows.map((row) => Number(row.session_id));
  const deviceIds = rows
    .map((row) => (row.remembered_device_id === null ? null : Number(row.remembered_device_id)))
    .filter((id) => id !== null);
  const placeholders = sessionIds.map(() => "?").join(",");
  await connection.query(
    `UPDATE refresh_tokens SET revoked_at = NOW(6)
      WHERE session_id IN (${placeholders}) AND revoked_at IS NULL`,
    sessionIds
  );
  await connection.query(
    `UPDATE auth_sessions SET revoked_at = NOW(6)
      WHERE session_id IN (${placeholders}) AND revoked_at IS NULL`,
    sessionIds
  );
  for (const deviceId of deviceIds) {
    await connection.query(
      "UPDATE remembered_devices SET revoked_at = NOW(6) WHERE remembered_device_id = ? AND revoked_at IS NULL",
      [deviceId]
    );
  }
  return sessionIds.length;
}

async function changePassword({
  userId,
  currentSessionId,
  currentPassword,
  newPassword,
  ip = null,
  userAgent = "",
  requestId = null
}) {
  const actorUserId = Number(userId);
  if (!Number.isFinite(actorUserId) || actorUserId <= 0) {
    throw new ServiceError(401, "unauthenticated", "Bạn chưa đăng nhập.");
  }
  if (typeof currentPassword !== "string" || !currentPassword) {
    throw new ServiceError(400, "invalid_current_password", "Vui lòng nhập mật khẩu hiện tại.");
  }
  const passwordError = validation.validatePassword(newPassword);
  if (passwordError) throw new ServiceError(400, "weak_password", passwordError);
  if (currentPassword === newPassword) {
    throw new ServiceError(400, "password_unchanged", "Mật khẩu mới phải khác mật khẩu hiện tại.");
  }

  const credentials = await db.query(
    "SELECT password_hash FROM user_credentials WHERE user_id = ? LIMIT 1",
    [actorUserId]
  );
  const passwordOk = await verifyPassword(currentPassword, credentials.length ? credentials[0].password_hash : null);
  if (!passwordOk) {
    securityEventService.recordDetached({
      userId: actorUserId,
      eventCode: "password_change_failed",
      details: { ip: ip || null }
    });
    throw new ServiceError(400, "invalid_current_password", "Mật khẩu hiện tại không đúng.");
  }

  const passwordHash = await hashPassword(newPassword);
  const revokedSessions = await db.withTransaction(async (connection) => {
    await connection.query(
      "UPDATE user_credentials SET password_hash = ?, password_changed_at = NOW(6), must_reset_password = 0 WHERE user_id = ?",
      [passwordHash, actorUserId]
    );
    // Outstanding reset codes become useless once the password is changed.
    await connection.query(
      "UPDATE auth_challenges SET consumed_at = NOW(6) WHERE user_id = ? AND purpose_code = ? AND consumed_at IS NULL",
      [actorUserId, RESET_PURPOSE]
    );
    const revoked = await revokeOtherUserSessions(connection, {
      userId: actorUserId,
      keepSessionId: currentSessionId
    });
    await auditService.append(
      {
        actorUserId,
        actionCode: "auth.password_changed",
        subjectType: "user",
        subjectId: actorUserId,
        metadata: { sessionsRevoked: revoked, userAgent: truncate(userAgent, 160) },
        ip,
        requestId
      },
      connection
    );
    return revoked;
  });

  return { status: "password_changed", revokedSessions };
}

async function listSessions({ userId, currentSessionId = null }) {
  const actorUserId = Number(userId);
  if (!Number.isFinite(actorUserId) || actorUserId <= 0) {
    throw new ServiceError(401, "unauthenticated", "Bạn chưa đăng nhập.");
  }
  const rows = await db.query(
    `SELECT session_id, user_agent, INET6_NTOA(ip_address) AS ip_address,
            created_at, last_seen_at, expires_at, remembered_device_id
       FROM auth_sessions
      WHERE user_id = ? AND session_scope = 'user'
        AND revoked_at IS NULL AND expires_at > NOW(6)
      ORDER BY last_seen_at DESC, session_id DESC
      LIMIT 50`,
    [actorUserId]
  );
  const current = Number(currentSessionId) || null;
  return {
    currentSessionId: current,
    sessions: rows.map((row) => ({
      id: Number(row.session_id),
      ...describeUserAgent(row.user_agent),
      ipAddress: row.ip_address || null,
      createdAt: toIso(row.created_at),
      lastSeenAt: toIso(row.last_seen_at),
      expiresAt: toIso(row.expires_at),
      remembered: row.remembered_device_id !== null && row.remembered_device_id !== undefined,
      current: current !== null && Number(row.session_id) === current
    }))
  };
}

async function revokeSession({ userId, sessionId, ip = null, requestId = null }) {
  const actorUserId = Number(userId);
  const targetId = Number.parseInt(sessionId, 10);
  if (!Number.isFinite(actorUserId) || actorUserId <= 0) {
    throw new ServiceError(401, "unauthenticated", "Bạn chưa đăng nhập.");
  }
  if (!Number.isInteger(targetId) || targetId <= 0) {
    throw new ServiceError(400, "invalid_session", "Phiên làm việc không hợp lệ.");
  }

  return db.withTransaction(async (connection) => {
    const rows = await connection.query(
      `SELECT session_id, remembered_device_id, revoked_at
         FROM auth_sessions
        WHERE session_id = ? AND user_id = ? AND session_scope = 'user'
        LIMIT 1
        FOR UPDATE`,
      [targetId, actorUserId]
    );
    if (!rows.length) {
      throw new ServiceError(404, "session_not_found", "Không tìm thấy phiên làm việc.");
    }
    const session = rows[0];
    if (session.revoked_at) return { status: "session_revoked", sessionId: targetId, alreadyRevoked: true };

    await connection.query(
      "UPDATE refresh_tokens SET revoked_at = NOW(6) WHERE session_id = ? AND revoked_at IS NULL",
      [targetId]
    );
    await connection.query("UPDATE auth_sessions SET revoked_at = NOW(6) WHERE session_id = ?", [
      targetId
    ]);
    if (session.remembered_device_id !== null && session.remembered_device_id !== undefined) {
      await connection.query(
        "UPDATE remembered_devices SET revoked_at = NOW(6) WHERE remembered_device_id = ? AND revoked_at IS NULL",
        [Number(session.remembered_device_id)]
      );
    }
    await auditService.append(
      {
        actorUserId,
        actionCode: "auth.session_revoked",
        subjectType: "user",
        subjectId: actorUserId,
        metadata: { sessionId: targetId },
        ip,
        requestId
      },
      connection
    );
    return { status: "session_revoked", sessionId: targetId, alreadyRevoked: false };
  });
}

async function logoutAll({ userId, keepSessionId = null, ip = null, requestId = null }) {
  const actorUserId = Number(userId);
  if (!Number.isFinite(actorUserId) || actorUserId <= 0) {
    throw new ServiceError(401, "unauthenticated", "Bạn chưa đăng nhập.");
  }
  const revokedSessions = await db.withTransaction(async (connection) => {
    const revoked = await revokeOtherUserSessions(connection, {
      userId: actorUserId,
      keepSessionId
    });
    await auditService.append(
      {
        actorUserId,
        actionCode: "auth.logout_all",
        subjectType: "user",
        subjectId: actorUserId,
        metadata: { sessionsRevoked: revoked, keepCurrent: Boolean(keepSessionId) },
        ip,
        requestId
      },
      connection
    );
    return revoked;
  });
  return { status: "signed_out_all", revokedSessions };
}

// ---------------------------------------------------------------------------
// Refresh tokens (rotation chain with reuse detection)
// ---------------------------------------------------------------------------
// Each user-portal session owns a refresh token row. Refreshing consumes the
// current token, links it to its successor (`replaced_by_token_id`) and issues
// a fresh session + refresh token pair. Presenting an already-consumed token is
// treated as theft: the whole chain and every session attached to it is
// revoked. Refresh tokens never outlive the session they belong to.

async function issueRefreshToken(
  connection,
  { sessionId, ttlSeconds = null, expiresAt = null, token = null }
) {
  // Callers that already handed a token to the client (login) must pass it in
  // so the stored hash matches the value the browser holds.
  const plainToken = typeof token === "string" && token.length >= 20 ? token : randomToken(32);
  if (expiresAt) {
    const result = await connection.query(
      "INSERT INTO refresh_tokens (session_id, token_hash, expires_at) VALUES (?, ?, ?)",
      [Number(sessionId), sha256Hex(plainToken), expiresAt]
    );
    return { token: plainToken, refreshTokenId: Number(result.insertId) };
  }
  const seconds = Math.max(60, Number.parseInt(ttlSeconds, 10) || config.session.ttlSeconds);
  const result = await connection.query(
    `INSERT INTO refresh_tokens (session_id, token_hash, expires_at)
     VALUES (?, ?, NOW(6) + INTERVAL ${seconds} SECOND)`,
    [Number(sessionId), sha256Hex(plainToken)]
  );
  return { token: plainToken, refreshTokenId: Number(result.insertId) };
}

async function revokeRefreshChain(connection, { tokenId, sessionId }) {
  const tokenIds = [Number(tokenId)];
  const sessionIds = new Set([Number(sessionId)]);
  let cursor = Number(tokenId);
  // Walk forward through the rotation chain: each consumed token points at the
  // token that replaced it via replaced_by_token_id.
  for (let depth = 0; depth < 50; depth += 1) {
    const next = await connection.query(
      `SELECT child.refresh_token_id, child.session_id
         FROM refresh_tokens AS parent
         JOIN refresh_tokens AS child ON child.refresh_token_id = parent.replaced_by_token_id
        WHERE parent.refresh_token_id = ?
        LIMIT 1`,
      [cursor]
    );
    if (!next.length) break;
    const nextId = Number(next[0].refresh_token_id);
    if (!Number.isFinite(nextId) || tokenIds.includes(nextId)) break;
    tokenIds.push(nextId);
    sessionIds.add(Number(next[0].session_id));
    cursor = nextId;
  }

  const deviceIds = new Set();
  for (const id of sessionIds) {
    const sessions = await connection.query(
      "SELECT remembered_device_id FROM auth_sessions WHERE session_id = ? AND remembered_device_id IS NOT NULL LIMIT 1",
      [id]
    );
    if (sessions.length) deviceIds.add(Number(sessions[0].remembered_device_id));
  }

  await connection.query(
    `UPDATE refresh_tokens SET revoked_at = NOW(6)
      WHERE refresh_token_id IN (${tokenIds.map(() => "?").join(",")}) AND revoked_at IS NULL`,
    tokenIds
  );
  await connection.query(
    `UPDATE auth_sessions SET revoked_at = NOW(6)
      WHERE session_id IN (${[...sessionIds].map(() => "?").join(",")}) AND revoked_at IS NULL`,
    [...sessionIds]
  );
  for (const deviceId of deviceIds) {
    await connection.query(
      "UPDATE remembered_devices SET revoked_at = NOW(6) WHERE remembered_device_id = ? AND revoked_at IS NULL",
      [deviceId]
    );
  }
  return { tokenCount: tokenIds.length, sessionIds: [...sessionIds] };
}


async function rotateRefreshToken({ refreshToken, ip = null, userAgent = "", requestId = null }) {
  const token = typeof refreshToken === "string" ? refreshToken.trim() : "";
  if (token.length < 20) {
    throw new ServiceError(401, "refresh_token_invalid", "Phiên làm việc không hợp lệ. Vui lòng đăng nhập lại.");
  }

  const outcome = await db.withTransaction(async (connection) => {
    const rows = await connection.query(
      `SELECT rt.refresh_token_id, rt.session_id, rt.revoked_at, rt.consumed_at,
              rt.expires_at <= NOW(6) AS token_expired,
              s.user_id, s.session_scope, s.remembered_device_id, s.user_agent, s.expires_at,
              s.revoked_at AS session_revoked_at, s.expires_at <= NOW(6) AS session_expired,
              TIMESTAMPDIFF(SECOND, NOW(6), s.expires_at) AS remaining_seconds,
              u.username, u.email, u.deleted_at, status.can_authenticate,
              (SELECT GROUP_CONCAT(ur.role_code ORDER BY ur.role_code)
                 FROM user_roles ur
                WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL) AS role_codes
         FROM refresh_tokens rt
         JOIN auth_sessions s ON s.session_id = rt.session_id
         JOIN users u ON u.user_id = s.user_id
         JOIN account_statuses status ON status.status_code = u.status_code
        WHERE rt.token_hash = ?
        LIMIT 1
        FOR UPDATE`,
      [sha256Hex(token)]
    );
    if (!rows.length) return { outcome: "invalid" };
    const record = rows[0];
    const userId = Number(record.user_id);

    if (record.consumed_at) {
      // Reuse of an already-rotated token: assume theft and kill the family.
      const revoked = await revokeRefreshChain(connection, {
        tokenId: Number(record.refresh_token_id),
        sessionId: Number(record.session_id)
      });
      await auditService.append(
        {
          actorUserId: userId,
          actionCode: "auth.refresh_token_reuse",
          subjectType: "user",
          subjectId: userId,
          metadata: { sessionsRevoked: revoked.sessionIds.length },
          ip,
          requestId
        },
        connection
      );
      return { outcome: "reuse", userId, sessionsRevoked: revoked.sessionIds.length };
    }
    if (Number(record.token_expired) === 1 || record.revoked_at) return { outcome: "expired" };
    if (Number(record.session_expired) === 1 || record.session_revoked_at) return { outcome: "expired" };
    if (record.deleted_at || Number(record.can_authenticate) !== 1) return { outcome: "blocked" };
    // Admin sessions are never refreshed here.
    if (record.session_scope !== "user" || hasAdminRole(parseRoleCodes(record.role_codes))) {
      return { outcome: "invalid" };
    }

    const newSessionToken = randomToken(32);
    const newSession = await connection.query(
      `INSERT INTO auth_sessions
         (user_id, remembered_device_id, session_scope, session_token_hash, user_agent, ip_address, last_seen_at, expires_at)
       VALUES (?, ?, 'user', ?, ?, INET6_ATON(?), NOW(6), ?)`,
      [
        userId,
        record.remembered_device_id === undefined ? null : record.remembered_device_id,
        sha256Hex(newSessionToken),
        truncate(userAgent || record.user_agent, 512),
        ip || null,
        record.expires_at
      ]
    );
    const newSessionId = Number(newSession.insertId);
    const issued = await issueRefreshToken(connection, {
      sessionId: newSessionId,
      expiresAt: record.expires_at
    });
    await connection.query(
      "UPDATE refresh_tokens SET consumed_at = NOW(6), replaced_by_token_id = ? WHERE refresh_token_id = ?",
      [issued.refreshTokenId, Number(record.refresh_token_id)]
    );
    await connection.query("UPDATE auth_sessions SET revoked_at = NOW(6) WHERE session_id = ?", [
      Number(record.session_id)
    ]);
    await auditService.append(
      {
        actorUserId: userId,
        actionCode: "auth.token_refreshed",
        subjectType: "user",
        subjectId: userId,
        metadata: { sessionId: newSessionId },
        ip,
        requestId
      },
      connection
    );
    return {
      outcome: "refreshed",
      userId,
      sessionToken: newSessionToken,
      refreshToken: issued.token,
      expiresInSeconds: Math.max(60, Number(record.remaining_seconds) || config.session.ttlSeconds),
      user: {
        userId,
        username: record.username,
        email: record.email,
        roles: parseRoleCodes(record.role_codes),
        portal: "user"
      }
    };
  });

  if (outcome.outcome === "refreshed") {
    return {
      sessionToken: outcome.sessionToken,
      refreshToken: outcome.refreshToken,
      expiresInSeconds: outcome.expiresInSeconds,
      user: outcome.user
    };
  }
  if (outcome.outcome === "reuse") {
    securityEventService.recordDetached({
      userId: outcome.userId,
      eventCode: "refresh_token_reuse",
      details: { ip: ip || null, sessionsRevoked: outcome.sessionsRevoked }
    });
    throw new ServiceError(
      401,
      "refresh_token_reused",
      "Phát hiện dấu hiệu sử dụng lại mã làm mới phiên. Toàn bộ phiên liên quan đã bị đăng xuất. Vui lòng đăng nhập lại."
    );
  }
  if (outcome.outcome === "blocked") {
    throw new ServiceError(403, "account_not_active", "Tài khoản hiện không thể đăng nhập.");
  }
  throw new ServiceError(401, "refresh_token_invalid", "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.");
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
  changePassword,
  listSessions,
  revokeSession,
  logoutAll,
  rotateRefreshToken,
  health
};

