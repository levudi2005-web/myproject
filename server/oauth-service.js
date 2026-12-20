"use strict";

// OAuth 2.0 / OpenID Connect sign-in for the user portal.
//
// Supported providers:
//   - Google   (OpenID Connect, PKCE S256)
//   - Facebook (OAuth 2.0 + Graph API, confidential client)
//   - X        (OAuth 2.0 with PKCE S256, confidential client)
//
// Only the provider access token is kept in memory for the duration of the
// callback. No provider tokens are written to the database. External identities
// are stored in `user_external_identities` keyed by (provider_code, subject)
// where subject is the immutable provider user id, never the email address.
const crypto = require("node:crypto");
const { config } = require("./config");
const db = require("./db");
const { ServiceError } = require("./errors");
const validation = require("./validation");
const auditService = require("./audit-service");
const { randomToken, sha256Hex, hmacHex, safeEqualHex } = require("./security");

const ADMIN_ROLES = new Set(["admin", "super_admin"]);
const OAUTH_STATE_CONTEXT = "usad_oauth_state_v1";
const FETCH_TIMEOUT_MS = 10000;
const DEFAULT_NEXT = "/workspace.html";
const ALLOWED_PROVIDERS = Object.freeze(["google", "facebook", "x"]);

function truncate(value, length) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, length) : null;
}

function isDuplicateKeyError(error) {
  return Boolean(error) && (error.code === "ER_DUP_ENTRY" || error.errno === 1062);
}

function parseRoleCodes(value) {
  if (!value) return [];
  return String(value)
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
}

function hasAdminRole(roles) {
  return Array.isArray(roles) && roles.some((role) => ADMIN_ROLES.has(role));
}

function safeEqualText(left, right) {
  const a = Buffer.from(String(left ?? ""), "utf8");
  const b = Buffer.from(String(right ?? ""), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function base64Url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function getProvider(providerId) {
  const id = String(providerId || "").trim().toLowerCase();
  if (!ALLOWED_PROVIDERS.includes(id)) {
    throw new ServiceError(404, "oauth_provider_unknown", "Nhà cung cấp đăng nhập không được hỗ trợ.");
  }
  const provider = config.oauth.providers[id];
  if (!provider) {
    throw new ServiceError(404, "oauth_provider_unknown", "Nhà cung cấp đăng nhập không được hỗ trợ.");
  }
  return provider;
}

function requireEnabledProvider(providerId) {
  const provider = getProvider(providerId);
  if (!provider.enabled) {
    throw new ServiceError(
      503,
      "oauth_not_configured",
      `Đăng nhập bằng ${provider.label} chưa được cấu hình trên máy chủ.`
    );
  }
  return provider;
}

function getPublicProviders() {
  const providers = {};
  for (const id of ALLOWED_PROVIDERS) {
    const provider = config.oauth.providers[id];
    providers[id] = {
      id,
      label: provider ? provider.label : id,
      enabled: Boolean(provider && provider.enabled)
    };
  }
  return providers;
}

function sanitizeNextPath(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return DEFAULT_NEXT;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return DEFAULT_NEXT;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return DEFAULT_NEXT;
  try {
    const parsed = new URL(raw, "https://usad.local");
    if (parsed.origin !== "https://usad.local") return DEFAULT_NEXT;
    if (parsed.pathname.startsWith("/api/") || parsed.pathname.startsWith("/admin")) return DEFAULT_NEXT;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return DEFAULT_NEXT;
  }
}

function createPkcePair() {
  const verifier = randomToken(48);
  const challenge = base64Url(crypto.createHash("sha256").update(verifier, "utf8").digest());
  return { verifier, challenge };
}

function signStateToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = hmacHex(`${OAUTH_STATE_CONTEXT}|${encoded}`);
  return `${encoded}.${signature}`;
}

function verifyStateToken(token) {
  if (typeof token !== "string" || token.length < 10) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = hmacHex(`${OAUTH_STATE_CONTEXT}|${encoded}`);
  if (!safeEqualHex(signature, expected)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object") return null;
  if (!Number.isFinite(payload.exp) || payload.exp < Math.floor(Date.now() / 1000)) return null;
  if (!ALLOWED_PROVIDERS.includes(payload.p)) return null;
  if (typeof payload.s !== "string" || payload.s.length < 16) return null;
  return payload;
}

function buildAuthorizeUrl(provider, { state, codeChallenge = null } = {}) {
  const url = new URL(provider.authorizeUrl);
  url.searchParams.set("client_id", provider.clientId);
  url.searchParams.set("redirect_uri", provider.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", provider.scopes);
  url.searchParams.set("state", state);
  if (provider.pkce && codeChallenge) {
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  if (provider.id === "google") {
    url.searchParams.set("access_type", "online");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("prompt", "select_account");
  }
  return url.toString();
}

function start(providerId, { next } = {}) {
  const provider = requireEnabledProvider(providerId);
  const state = randomToken(24);
  const pkce = provider.pkce ? createPkcePair() : null;
  const payload = {
    p: provider.id,
    s: state,
    v: pkce ? pkce.verifier : null,
    n: sanitizeNextPath(next),
    exp: Math.floor(Date.now() / 1000) + config.oauth.stateTtlSeconds
  };
  const cookieValue = signStateToken(payload);
  const url = buildAuthorizeUrl(provider, {
    state,
    codeChallenge: pkce ? pkce.challenge : null
  });
  return {
    url,
    cookieValue,
    maxAgeSeconds: config.oauth.stateTtlSeconds
  };
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const text = await response.text();
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const providerMessage =
        payload && (payload.error_description || (payload.error && payload.error.message) || payload.error);
      const detail =
        typeof providerMessage === "string" ? providerMessage.slice(0, 180) : `HTTP ${response.status}`;
      throw new ServiceError(
        502,
        "oauth_provider_error",
        `Nhà cung cấp đăng nhập trả về lỗi: ${detail}`
      );
    }
    return payload || {};
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(
      502,
      "oauth_provider_unreachable",
      "Không thể kết nối tới nhà cung cấp đăng nhập. Vui lòng thử lại."
    );
  } finally {
    clearTimeout(timer);
  }
}

async function exchangeCode(provider, { code, codeVerifier }) {
  const form = new URLSearchParams();
  form.set("grant_type", "authorization_code");
  form.set("code", code);
  form.set("redirect_uri", provider.redirectUri);
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/x-www-form-urlencoded"
  };

  if (provider.id === "x") {
    const basic = Buffer.from(`${provider.clientId}:${provider.clientSecret}`, "utf8").toString("base64");
    headers.Authorization = `Basic ${basic}`;
    if (codeVerifier) form.set("code_verifier", codeVerifier);
  } else {
    form.set("client_id", provider.clientId);
    form.set("client_secret", provider.clientSecret);
    if (codeVerifier) form.set("code_verifier", codeVerifier);
  }

  const payload = await fetchJson(provider.tokenUrl, {
    method: "POST",
    headers,
    body: form.toString()
  });
  if (!payload.access_token || typeof payload.access_token !== "string") {
    throw new ServiceError(502, "oauth_token_missing", "Không nhận được token truy cập từ nhà cung cấp.");
  }
  return payload.access_token;
}

function normalizeEmailOrNull(value) {
  const email = validation.normalizeEmail(value);
  if (!email) return null;
  return validation.validateEmail(email) ? null : email;
}

async function fetchProfile(provider, accessToken) {
  const authHeaders = { Authorization: `Bearer ${accessToken}`, Accept: "application/json" };
  let profile;

  if (provider.id === "google") {
    const data = await fetchJson(provider.userInfoUrl, { headers: authHeaders });
    if (!data.sub) throw new ServiceError(502, "oauth_profile_missing", "Không lấy được định danh Google.");
    profile = {
      provider: "google",
      subject: String(data.sub),
      email: normalizeEmailOrNull(data.email),
      emailVerified: data.email_verified === true,
      displayName: truncate(String(data.name || data.given_name || ""), 120),
      usernameHint: data.email ? String(data.email).split("@")[0] : null
    };
  } else if (provider.id === "facebook") {
    const url = new URL(provider.userInfoUrl);
    url.searchParams.set("fields", "id,name,email,picture.type(large)");
    const data = await fetchJson(url.toString(), { headers: authHeaders });
    if (!data.id) throw new ServiceError(502, "oauth_profile_missing", "Không lấy được định danh Facebook.");
    profile = {
      provider: "facebook",
      subject: String(data.id),
      email: normalizeEmailOrNull(data.email),
      // Facebook only exposes the primary, confirmed email on the profile.
      emailVerified: Boolean(normalizeEmailOrNull(data.email)),
      displayName: truncate(String(data.name || ""), 120),
      usernameHint: data.email ? String(data.email).split("@")[0] : `fb_${data.id}`
    };
  } else {
    const url = new URL(provider.userInfoUrl);
    url.searchParams.set("user.fields", "profile_image_url,username,name");
    const payload = await fetchJson(url.toString(), { headers: authHeaders });
    const data = payload.data;
    if (!data || !data.id) throw new ServiceError(502, "oauth_profile_missing", "Không lấy được định danh X.");
    profile = {
      provider: "x",
      subject: String(data.id),
      email: null,
      emailVerified: false,
      displayName: truncate(String(data.name || data.username || ""), 120),
      usernameHint: data.username ? String(data.username) : `x_${data.id}`
    };
  }

  if (!profile.subject || profile.subject.length > 255) {
    throw new ServiceError(502, "oauth_profile_invalid", "Định danh từ nhà cung cấp không hợp lệ.");
  }
  return profile;
}

function sanitizeUsernameBase(value, provider) {
  const folded = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_.-]+/g, "")
    .replace(/^[._-]+|[._-]+$/g, "");
  let base = folded || `${provider}_user`;
  if (base.length < 3) base = `${provider}_${base}`.replace(/[^A-Za-z0-9_.-]/g, "");
  if (base.length < 3) base = `${provider}_user`;
  return base.slice(0, 24);
}

async function generateUniqueUsername(connection, profile) {
  const base = sanitizeUsernameBase(
    profile.usernameHint || (profile.email ? profile.email.split("@")[0] : "") || profile.displayName,
    profile.provider
  );
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate =
      attempt === 0
        ? base
        : `${base.slice(0, 27)}_${crypto.randomInt(1000, 99999)}`.slice(0, 32);
    const rows = await connection.query("SELECT user_id FROM users WHERE username = ? LIMIT 1", [candidate]);
    if (!rows.length) return candidate;
  }
  throw new ServiceError(503, "oauth_username_unavailable", "Không thể tạo tên đăng nhập cho tài khoản mới.");
}

async function generateUniquePlaceholderEmail(connection, provider, subject) {
  const local = `${provider}_${String(subject).replace(/[^A-Za-z0-9_]/g, "")}`.slice(0, 56) || `${provider}_user`;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const suffix = attempt === 0 ? "" : `_${crypto.randomInt(1000, 99999)}`;
    const email = `${local}${suffix}@oauth.usad.local`;
    const rows = await connection.query("SELECT user_id FROM users WHERE email = ? LIMIT 1", [email]);
    if (!rows.length) return email;
  }
  throw new ServiceError(503, "oauth_email_unavailable", "Không thể tạo định danh email cho tài khoản mới.");
}

function accessCheck(row) {
  const roles = parseRoleCodes(row.role_codes);
  if (hasAdminRole(roles)) {
    throw new ServiceError(
      403,
      "admin_portal_required",
      "Tài khoản quản trị không thể đăng nhập tại trang người dùng. Vui lòng dùng cổng quản trị riêng."
    );
  }
  if (row.deleted_at) {
    throw new ServiceError(403, "account_not_active", "Tài khoản hiện không thể đăng nhập.");
  }
  if (Number(row.can_authenticate) !== 1) {
    throw new ServiceError(
      403,
      "account_not_active",
      row.status_code === "pending_verification"
        ? "Tài khoản chưa được xác thực email."
        : "Tài khoản hiện không thể đăng nhập."
    );
  }
  if (!roles.length) roles.push("user");
  return {
    userId: Number(row.user_id),
    username: row.username,
    email: row.email,
    displayName: row.display_name || row.username,
    roles
  };
}

async function createOAuthAccount(connection, profile, { ip, requestId }) {
  const username = await generateUniqueUsername(connection, profile);
  let email = profile.email;
  let emailVerifiedAt = null;
  if (email) {
    const existingEmail = await connection.query("SELECT user_id FROM users WHERE email = ? LIMIT 1", [email]);
    if (existingEmail.length) {
      throw new ServiceError(
        409,
        "oauth_account_exists",
        `Email này đã có tài khoản USaD. Hãy đăng nhập bằng mật khẩu trước khi liên kết ${profile.provider}.`
      );
    }
    if (profile.emailVerified) emailVerifiedAt = new Date();
  } else {
    email = await generateUniquePlaceholderEmail(connection, profile.provider, profile.subject);
  }

  const displayName = truncate(profile.displayName || username, 120) || username;
  const userResult = await connection.query(
    "INSERT INTO users (username, email, status_code, email_verified_at) VALUES (?, ?, 'active', ?)",
    [username, email, emailVerifiedAt]
  );
  const userId = Number(userResult.insertId);
  await connection.query(
    "INSERT INTO user_profiles (user_id, display_name, locale, time_zone) VALUES (?, ?, 'vi', 'Asia/Ho_Chi_Minh')",
    [userId, displayName]
  );
  await connection.query("INSERT INTO user_roles (user_id, role_code) VALUES (?, 'user')", [userId]);
  await connection.query(
    `INSERT INTO user_external_identities (user_id, provider_code, provider_subject, last_used_at)
     VALUES (?, ?, ?, NOW(6))`,
    [userId, profile.provider, profile.subject]
  );

  const policies = await connection.query(
    `SELECT policy_version_id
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
      [userId, Number(policy.policy_version_id), ip || null, truncate(`oauth:${profile.provider}`, 512)]
    );
  }

  await auditService.append(
    {
      actorUserId: userId,
      actionCode: "account.oauth_created",
      subjectType: "user",
      subjectId: userId,
      metadata: { provider: profile.provider, role: "user", hasEmail: Boolean(profile.email) },
      ip,
      requestId
    },
    connection
  );

  return {
    userId,
    username,
    email,
    displayName,
    roles: ["user"],
    isNew: true,
    linked: false
  };
}

const ACCOUNT_SELECT = `SELECT u.user_id, u.username, u.email, u.status_code, u.email_verified_at, u.deleted_at,
       status.can_authenticate, profile.display_name,
       (SELECT GROUP_CONCAT(ur.role_code ORDER BY ur.role_code)
          FROM user_roles ur
         WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL) AS role_codes
  FROM users u
  JOIN account_statuses status ON status.status_code = u.status_code
  LEFT JOIN user_profiles profile ON profile.user_id = u.user_id`;

async function resolveOrCreateUser(connection, profile, context) {
  const identityRows = await connection.query(
    `SELECT ei.external_identity_id, u.user_id, u.username, u.email, u.status_code,
            u.email_verified_at, u.deleted_at, status.can_authenticate, profile.display_name,
            (SELECT GROUP_CONCAT(ur.role_code ORDER BY ur.role_code)
               FROM user_roles ur
              WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL) AS role_codes
       FROM user_external_identities ei
       JOIN users u ON u.user_id = ei.user_id
       JOIN account_statuses status ON status.status_code = u.status_code
       LEFT JOIN user_profiles profile ON profile.user_id = u.user_id
      WHERE ei.provider_code = ? AND ei.provider_subject = ? AND ei.unlinked_at IS NULL
      LIMIT 1
      FOR UPDATE`,
    [profile.provider, profile.subject]
  );

  if (identityRows.length) {
    const user = accessCheck(identityRows[0]);
    await connection.query(
      "UPDATE user_external_identities SET last_used_at = NOW(6) WHERE provider_code = ? AND provider_subject = ?",
      [profile.provider, profile.subject]
    );
    return { ...user, isNew: false, linked: false };
  }

  if (profile.email) {
    const existingUsers = await connection.query(
      `${ACCOUNT_SELECT} WHERE u.email = ? LIMIT 1 FOR UPDATE`,
      [profile.email]
    );
    if (existingUsers.length) {
      const row = existingUsers[0];
      const roles = parseRoleCodes(row.role_codes);
      if (hasAdminRole(roles)) {
        throw new ServiceError(
          403,
          "admin_portal_required",
          "Tài khoản quản trị không thể đăng nhập tại trang người dùng. Vui lòng dùng cổng quản trị riêng."
        );
      }
      if (row.deleted_at) {
        throw new ServiceError(403, "account_not_active", "Tài khoản hiện không thể đăng nhập.");
      }
      const pendingActivation = row.status_code === "pending_verification";
      if (profile.emailVerified && (Number(row.can_authenticate) === 1 || pendingActivation)) {
        if (pendingActivation) {
          await connection.query(
            "UPDATE users SET status_code = 'active', email_verified_at = COALESCE(email_verified_at, NOW(6)) WHERE user_id = ?",
            [Number(row.user_id)]
          );
        } else if (!row.email_verified_at) {
          await connection.query("UPDATE users SET email_verified_at = NOW(6) WHERE user_id = ?", [
            Number(row.user_id)
          ]);
        }
        await connection.query(
          `INSERT INTO user_external_identities (user_id, provider_code, provider_subject, last_used_at)
           VALUES (?, ?, ?, NOW(6))`,
          [Number(row.user_id), profile.provider, profile.subject]
        );
        if (!roles.length) roles.push("user");
        await auditService.append(
          {
            actorUserId: Number(row.user_id),
            actionCode: "auth.oauth_linked",
            subjectType: "user",
            subjectId: Number(row.user_id),
            metadata: { provider: profile.provider },
            ip: context.ip,
            requestId: context.requestId
          },
          connection
        );
        return {
          userId: Number(row.user_id),
          username: row.username,
          email: row.email,
          displayName: row.display_name || row.username,
          roles,
          isNew: false,
          linked: true
        };
      }
      throw new ServiceError(
        409,
        "oauth_account_exists",
        `Email này đã có tài khoản USaD. Hãy đăng nhập bằng mật khẩu hoặc dùng email khác cho ${profile.provider}.`
      );
    }
  }

  return createOAuthAccount(connection, profile, context);
}

async function recordLoginEvent(connection, { userId, identifier, ip, userAgent }) {
  await connection.query(
    "INSERT INTO login_events (user_id, identifier_attempted, outcome_code, ip_address, user_agent) VALUES (?, ?, 'success', INET6_ATON(?), ?)",
    [userId, truncate(identifier, 254), ip || null, truncate(userAgent, 512)]
  );
}

function validateCallbackState(provider, { state, stateCookie }) {
  const payload = verifyStateToken(stateCookie);
  if (!payload) {
    throw new ServiceError(
      400,
      "oauth_state_invalid",
      "Phiên đăng nhập xã hội đã hết hạn hoặc không hợp lệ. Vui lòng thử lại."
    );
  }
  if (payload.p !== provider.id) {
    throw new ServiceError(400, "oauth_state_mismatch", "Nhà cung cấp đăng nhập không khớp với phiên hiện tại.");
  }
  if (!state || !safeEqualText(payload.s, state)) {
    throw new ServiceError(400, "oauth_state_mismatch", "Mã xác thực phiên đăng nhập không hợp lệ.");
  }
  return payload;
}

async function handleCallback(providerId, params, context = {}) {
  const provider = requireEnabledProvider(providerId);

  if (params.error) {
    const reason = String(params.error_description || params.error || "access_denied").slice(0, 200);
    throw new ServiceError(400, "oauth_denied", `Đăng nhập bằng ${provider.label} đã bị hủy hoặc bị từ chối (${reason}).`);
  }

  const code = typeof params.code === "string" ? params.code.trim() : "";
  if (!code) {
    throw new ServiceError(400, "oauth_code_missing", "Thiếu mã xác thực từ nhà cung cấp đăng nhập.");
  }
  const payload = validateCallbackState(provider, {
    state: params.state,
    stateCookie: context.stateCookie
  });

  const accessToken = await exchangeCode(provider, {
    code,
    codeVerifier: provider.pkce ? payload.v : null
  });
  const profile = await fetchProfile(provider, accessToken);
  const { ip, userAgent, requestId } = context;

  const outcome = await db.withTransaction(async (connection) => {
    const user = await resolveOrCreateUser(connection, profile, { ip, userAgent, requestId });
    const sessionToken = randomToken(32);
    const ttlSeconds = config.session.ttlSeconds;
    await connection.query(
      `INSERT INTO auth_sessions
         (user_id, session_scope, session_token_hash, user_agent, ip_address, last_seen_at, expires_at)
       VALUES (?, 'user', ?, ?, INET6_ATON(?), NOW(6), NOW(6) + INTERVAL ${ttlSeconds} SECOND)`,
      [user.userId, sha256Hex(sessionToken), truncate(userAgent, 512), ip || null]
    );
    await recordLoginEvent(connection, {
      userId: user.userId,
      identifier: `oauth:${profile.provider}`,
      ip,
      userAgent
    });
    await auditService.append(
      {
        actorUserId: user.userId,
        actionCode: "auth.oauth_login",
        subjectType: "user",
        subjectId: user.userId,
        metadata: {
          provider: profile.provider,
          linked: Boolean(user.linked),
          newAccount: Boolean(user.isNew)
        },
        ip,
        requestId
      },
      connection
    );
    return { user, sessionToken, ttlSeconds };
  }).catch((error) => {
    if (isDuplicateKeyError(error)) {
      throw new ServiceError(
        409,
        "oauth_account_exists",
        "Tài khoản với email hoặc tên đăng nhập này đã tồn tại. Vui lòng đăng nhập bằng mật khẩu hoặc thử nhà cung cấp khác."
      );
    }
    throw error;
  });

  return {
    sessionToken: outcome.sessionToken,
    expiresInSeconds: outcome.ttlSeconds,
    next: sanitizeNextPath(payload.n),
    user: {
      userId: outcome.user.userId,
      username: outcome.user.username,
      email: outcome.user.email,
      displayName: outcome.user.displayName,
      roles: outcome.user.roles,
      portal: "user"
    },
    isNewAccount: Boolean(outcome.user.isNew),
    linked: Boolean(outcome.user.linked)
  };
}

module.exports = {
  ALLOWED_PROVIDERS,
  getPublicProviders,
  getProvider,
  requireEnabledProvider,
  sanitizeNextPath,
  createPkcePair,
  signStateToken,
  verifyStateToken,
  buildAuthorizeUrl,
  start,
  exchangeCode,
  fetchProfile,
  handleCallback,
  isDuplicateKeyError
};
