"use strict";

// OAuth 2.0 / OpenID Connect sign-in and account linking for the user portal.
//
// Supported providers:
//   - Google   (OpenID Connect authorization code + PKCE S256; ID token verified
//               against Google JWKS: signature, iss, aud, exp, nonce, email_verified)
//   - Facebook (OAuth 2.0 + Graph API; access token verified with debug_token app binding)
//   - GitHub   (OAuth 2.0 App; scopes read:user user:email; verified primary email only)
//   - Discord  (OAuth 2.0 with PKCE S256; scopes identify email; verified email only)
//
// Only the provider access token is kept in memory for the duration of the
// callback. No provider tokens are written to the database. External identities
// are stored in `user_external_identities` keyed by (provider_code, subject)
// where subject is the immutable provider user id, never the email address.
// No placeholder or fabricated email address is ever generated for a user: when
// a provider does not return a verified email the request fails with
// `oauth_email_missing` unless the identity is already linked.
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
const LOGIN_PURPOSE = "login";
const LINK_PURPOSE = "link";
const ALLOWED_PROVIDERS = Object.freeze(["google", "facebook", "github", "discord"]);
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;
const jwksCache = new Map();
let jwksFetcherOverride = null;

function truncate(value, length) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, length) : null;
}

function truncateUrl(value, length = 512) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed.toString().slice(0, length);
  } catch {
    return null;
  }
}

function toIsoDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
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

function providerLabel(providerId) {
  const provider = config.oauth.providers[providerId];
  return provider && provider.label ? provider.label : String(providerId);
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

// Test hook: lets unit tests supply Google JWKS without network access.
function setJwksFetcher(fetcher) {
  jwksFetcherOverride = typeof fetcher === "function" ? fetcher : null;
  jwksCache.clear();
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
  if (payload.v !== null && payload.v !== undefined && typeof payload.v !== "string") return null;
  if (payload.o !== undefined && payload.o !== null && typeof payload.o !== "string") return null;
  const purpose = payload.c === undefined ? LOGIN_PURPOSE : payload.c;
  if (![LOGIN_PURPOSE, LINK_PURPOSE].includes(purpose)) return null;
  if (purpose === LINK_PURPOSE) {
    if (!Number.isInteger(payload.u) || payload.u <= 0) return null;
    if (typeof payload.sh !== "string" || !/^[a-f0-9]{64}$/.test(payload.sh)) return null;
  }
  return payload;
}

function buildAuthorizeUrl(provider, { state, codeChallenge = null, nonce = null } = {}) {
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
  if (provider.oidc && nonce) {
    url.searchParams.set("nonce", nonce);
  }
  if (provider.id === "google") {
    url.searchParams.set("access_type", "online");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("prompt", "select_account");
  }
  return url.toString();
}

function start(providerId, { next, link } = {}) {
  const provider = requireEnabledProvider(providerId);
  const state = randomToken(24);
  const pkce = provider.pkce ? createPkcePair() : null;
  const nonce = provider.oidc ? randomToken(24) : null;
  const payload = {
    p: provider.id,
    s: state,
    v: pkce ? pkce.verifier : null,
    n: sanitizeNextPath(next),
    o: nonce,
    c: LOGIN_PURPOSE,
    exp: Math.floor(Date.now() / 1000) + config.oauth.stateTtlSeconds
  };
  if (link && Number.isInteger(link.userId) && link.userId > 0 && typeof link.sessionTokenHash === "string") {
    payload.c = LINK_PURPOSE;
    payload.u = link.userId;
    payload.sh = link.sessionTokenHash;
  }
  const cookieValue = signStateToken(payload);
  const url = buildAuthorizeUrl(provider, {
    state,
    codeChallenge: pkce ? pkce.challenge : null,
    nonce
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
  form.set("client_id", provider.clientId);
  form.set("client_secret", provider.clientSecret);
  if (codeVerifier) form.set("code_verifier", codeVerifier);

  const payload = await fetchJson(provider.tokenUrl, {
    method: "POST",
    headers: {
      // GitHub returns form-encoded bodies unless JSON is explicitly requested.
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: form.toString()
  });
  if (payload.error) {
    const detail = String(payload.error_description || payload.error).slice(0, 180);
    throw new ServiceError(502, "oauth_provider_error", `Nhà cung cấp đăng nhập trả về lỗi: ${detail}`);
  }
  if (!payload.access_token || typeof payload.access_token !== "string") {
    throw new ServiceError(502, "oauth_token_missing", "Không nhận được token truy cập từ nhà cung cấp.");
  }
  return {
    accessToken: payload.access_token,
    idToken: typeof payload.id_token === "string" && payload.id_token ? payload.id_token : null
  };
}

function normalizeEmailOrNull(value) {
  const email = validation.normalizeEmail(value);
  if (!email) return null;
  return validation.validateEmail(email) ? null : email;
}

function decodeJwtPart(part) {
  try {
    const parsed = JSON.parse(Buffer.from(String(part), "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

async function loadJwks(url) {
  const cached = jwksCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.keys;
  const payload = jwksFetcherOverride
    ? await jwksFetcherOverride(url)
    : await fetchJson(url, { headers: { Accept: "application/json" } });
  const keys = payload && Array.isArray(payload.keys) ? payload.keys : [];
  jwksCache.set(url, { keys, expiresAt: Date.now() + JWKS_CACHE_TTL_MS });
  return keys;
}

// Verifies a Google ID token locally against Google's published JWKS:
// RS256 signature, issuer, audience, expiry and the OAuth state nonce.
async function verifyGoogleIdToken(provider, idToken, { nonce } = {}) {
  if (typeof idToken !== "string" || idToken.length < 20) {
    throw new ServiceError(502, "oauth_id_token_missing", "Google không trả về ID token để xác minh.");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new ServiceError(502, "oauth_id_token_invalid", "ID token của Google không hợp lệ.");
  }
  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (!header || !claims || header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new ServiceError(502, "oauth_id_token_invalid", "ID token của Google không hợp lệ.");
  }
  if (!provider.jwksUrl) {
    throw new ServiceError(503, "oauth_not_configured", "Thiếu cấu hình JWKS cho Google.");
  }
  const keys = await loadJwks(provider.jwksUrl);
  const jwk = keys.find(
    (key) => key && key.kid === header.kid && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig")
  );
  if (!jwk) {
    throw new ServiceError(502, "oauth_id_token_invalid", "Không tìm thấy khóa ký phù hợp cho ID token Google.");
  }
  let publicKey;
  try {
    publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  } catch {
    throw new ServiceError(502, "oauth_id_token_invalid", "ID token của Google không hợp lệ.");
  }
  const signatureOk = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
    publicKey,
    Buffer.from(parts[2], "base64url")
  );
  if (!signatureOk) {
    throw new ServiceError(502, "oauth_id_token_invalid", "Chữ ký ID token của Google không hợp lệ.");
  }
  const now = Math.floor(Date.now() / 1000);
  if (!GOOGLE_ISSUERS.has(String(claims.iss || ""))) {
    throw new ServiceError(502, "oauth_id_token_invalid", "ID token của Google không đúng nhà phát hành.");
  }
  const audiences = Array.isArray(claims.aud) ? claims.aud.map(String) : [String(claims.aud || "")];
  if (!audiences.includes(String(provider.clientId))) {
    throw new ServiceError(502, "oauth_id_token_invalid", "ID token của Google không đúng ứng dụng.");
  }
  if (!Number.isFinite(claims.exp) || claims.exp <= now) {
    throw new ServiceError(502, "oauth_id_token_expired", "ID token của Google đã hết hạn.");
  }
  if (Number.isFinite(claims.iat) && claims.iat > now + 300) {
    throw new ServiceError(502, "oauth_id_token_invalid", "ID token của Google không hợp lệ.");
  }
  if (nonce && !safeEqualText(claims.nonce, nonce)) {
    throw new ServiceError(400, "oauth_nonce_mismatch", "Nonce của Google không khớp với phiên đăng nhập.");
  }
  if (!claims.sub) {
    throw new ServiceError(502, "oauth_profile_missing", "Không lấy được định danh Google.");
  }
  return claims;
}

// Confirms a Facebook access token belongs to this app and matches the subject.
async function verifyFacebookToken(provider, accessToken, { subject } = {}) {
  if (!provider.tokenDebugUrl) {
    throw new ServiceError(503, "oauth_not_configured", "Thiếu cấu hình xác minh token Facebook.");
  }
  const url = new URL(provider.tokenDebugUrl);
  url.searchParams.set("input_token", accessToken);
  url.searchParams.set("access_token", `${provider.clientId}|${provider.clientSecret}`);
  const payload = await fetchJson(url.toString(), { headers: { Accept: "application/json" } });
  const data = payload && payload.data;
  if (!data || data.is_valid !== true) {
    throw new ServiceError(401, "oauth_token_invalid", "Token truy cập Facebook không hợp lệ.");
  }
  if (String(data.app_id || "") !== String(provider.clientId)) {
    throw new ServiceError(401, "oauth_token_invalid", "Token Facebook không thuộc ứng dụng USaD.");
  }
  if (data.expires_at && Number(data.expires_at) * 1000 < Date.now()) {
    throw new ServiceError(401, "oauth_token_expired", "Token truy cập Facebook đã hết hạn.");
  }
  if (subject && data.user_id && String(data.user_id) !== String(subject)) {
    throw new ServiceError(401, "oauth_token_invalid", "Token Facebook không khớp với hồ sơ người dùng.");
  }
  return data;
}

async function fetchProfile(provider, accessToken, { idToken = null, nonce = null } = {}) {
  const authHeaders = { Authorization: `Bearer ${accessToken}`, Accept: "application/json" };
  let profile;

  if (provider.id === "google") {
    const claims = await verifyGoogleIdToken(provider, idToken, { nonce });
    const rawEmail = normalizeEmailOrNull(claims.email);
    const email = claims.email_verified === true ? rawEmail : null;
    profile = {
      provider: "google",
      subject: String(claims.sub),
      email,
      emailVerified: Boolean(email),
      providerEmail: rawEmail,
      providerUsername: rawEmail ? rawEmail.split("@")[0] : null,
      displayName: truncate(String(claims.name || claims.given_name || ""), 120),
      usernameHint: rawEmail ? rawEmail.split("@")[0] : null,
      avatarUrl: truncateUrl(claims.picture)
    };
  } else if (provider.id === "facebook") {
    const url = new URL(provider.userInfoUrl);
    url.searchParams.set("fields", "id,name,email,picture.type(large)");
    const data = await fetchJson(url.toString(), { headers: authHeaders });
    if (!data.id) throw new ServiceError(502, "oauth_profile_missing", "Không lấy được định danh Facebook.");
    await verifyFacebookToken(provider, accessToken, { subject: String(data.id) });
    const email = normalizeEmailOrNull(data.email);
    profile = {
      provider: "facebook",
      subject: String(data.id),
      email,
      // Facebook only exposes the primary, confirmed email when the user grants the email permission.
      emailVerified: Boolean(email),
      providerEmail: email,
      providerUsername: null,
      displayName: truncate(String(data.name || ""), 120),
      usernameHint: email ? email.split("@")[0] : null,
      avatarUrl: truncateUrl(data.picture && data.picture.data && data.picture.data.url)
    };
  } else if (provider.id === "github") {
    const headers = {
      ...authHeaders,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "USaD-OAuth"
    };
    const data = await fetchJson(provider.userInfoUrl, { headers });
    if (!data.id) throw new ServiceError(502, "oauth_profile_missing", "Không lấy được định danh GitHub.");
    let verifiedEmail = null;
    if (provider.emailUrl) {
      try {
        const emails = await fetchJson(provider.emailUrl, { headers });
        if (Array.isArray(emails)) {
          const primary = emails.find((item) => item && item.verified === true && item.primary === true);
          const chosen = primary || emails.find((item) => item && item.verified === true);
          verifiedEmail = normalizeEmailOrNull(chosen && chosen.email);
        }
      } catch (error) {
        // Missing user:email consent: continue without an email; a new account
        // cannot be created without a verified address, but already-linked
        // identities can still sign in.
        if (!(error instanceof ServiceError)) throw error;
      }
    }
    const username = truncate(String(data.login || ""), 120);
    profile = {
      provider: "github",
      subject: String(data.id),
      email: verifiedEmail,
      emailVerified: Boolean(verifiedEmail),
      providerEmail: verifiedEmail,
      providerUsername: username,
      displayName: truncate(String(data.name || data.login || ""), 120),
      usernameHint: username || (verifiedEmail ? verifiedEmail.split("@")[0] : null),
      avatarUrl: truncateUrl(data.avatar_url)
    };
  } else {
    // Discord
    const data = await fetchJson(provider.userInfoUrl, { headers: authHeaders });
    if (!data.id) throw new ServiceError(502, "oauth_profile_missing", "Không lấy được định danh Discord.");
    const email = data.verified === true ? normalizeEmailOrNull(data.email) : null;
    let avatarUrl = null;
    if (typeof data.avatar === "string" && data.avatar) {
      const extension = data.avatar.startsWith("a_") ? "gif" : "png";
      avatarUrl = truncateUrl(
        `https://cdn.discordapp.com/avatars/${data.id}/${data.avatar}.${extension}?size=128`
      );
    }
    const username = truncate(String(data.username || ""), 120);
    profile = {
      provider: "discord",
      subject: String(data.id),
      email,
      emailVerified: Boolean(email),
      providerEmail: email,
      providerUsername: username,
      displayName: truncate(String(data.global_name || data.username || ""), 120),
      usernameHint: username || (email ? email.split("@")[0] : null),
      avatarUrl
    };
  }

  if (!profile.subject || profile.subject.length > 255) {
    throw new ServiceError(502, "oauth_profile_invalid", "Định danh từ nhà cung cấp không hợp lệ.");
  }
  return profile;
}

function emailMissingError(providerId) {
  const label = providerLabel(providerId);
  return new ServiceError(
    400,
    "oauth_email_missing",
    `Tài khoản ${label} không cung cấp email đã xác minh nên chưa thể tạo hồ sơ USaD. Hãy cấp quyền email khi đăng nhập hoặc dùng phương thức khác.`
  );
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

// Creates or revives the (provider_code, provider_subject) identity row for a
// user. The provider subject is immutable; email/username/avatar are refreshed
// on every successful authorization so the linked-account UI stays current.
async function upsertIdentity(connection, userId, profile) {
  const rows = await connection.query(
    `SELECT external_identity_id, user_id, unlinked_at
       FROM user_external_identities
      WHERE provider_code = ? AND provider_subject = ?
      LIMIT 1 FOR UPDATE`,
    [profile.provider, profile.subject]
  );
  if (rows.length) {
    const row = rows[0];
    if (row.unlinked_at === null && Number(row.user_id) !== Number(userId)) {
      throw new ServiceError(
        409,
        "oauth_identity_in_use",
        `Tài khoản ${providerLabel(profile.provider)} này đã được liên kết với một tài khoản USaD khác.`
      );
    }
    await connection.query(
      `UPDATE user_external_identities
          SET user_id = ?, linked_at = NOW(6), unlinked_at = NULL, last_used_at = NOW(6),
              provider_email = ?, provider_username = ?, avatar_url = ?
        WHERE external_identity_id = ?`,
      [
        userId,
        profile.providerEmail || null,
        profile.providerUsername || null,
        profile.avatarUrl || null,
        Number(row.external_identity_id)
      ]
    );
    return;
  }
  await connection.query(
    `INSERT INTO user_external_identities
       (user_id, provider_code, provider_subject, provider_email, provider_username, avatar_url, last_used_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW(6))`,
    [
      userId,
      profile.provider,
      profile.subject,
      profile.providerEmail || null,
      profile.providerUsername || null,
      profile.avatarUrl || null
    ]
  );
}

async function refreshIdentity(connection, userId, profile) {
  await connection.query(
    `UPDATE user_external_identities
        SET last_used_at = NOW(6), provider_email = ?, provider_username = ?, avatar_url = ?
      WHERE provider_code = ? AND provider_subject = ? AND user_id = ? AND unlinked_at IS NULL`,
    [
      profile.providerEmail || null,
      profile.providerUsername || null,
      profile.avatarUrl || null,
      profile.provider,
      profile.subject,
      userId
    ]
  );
}

function canUnlinkProvider({ hasLocalPassword, activeIdentityCount }) {
  return Boolean(hasLocalPassword) || Number(activeIdentityCount) > 1;
}

async function createOAuthAccount(connection, profile, { ip, requestId }) {
  if (!profile.email || !profile.emailVerified) {
    throw emailMissingError(profile.provider);
  }
  const username = await generateUniqueUsername(connection, profile);
  const email = profile.email;
  const existingEmail = await connection.query("SELECT user_id FROM users WHERE email = ? LIMIT 1", [email]);
  if (existingEmail.length) {
    throw new ServiceError(
      409,
      "oauth_account_exists",
      `Email này đã có tài khoản USaD. Hãy đăng nhập bằng phương thức hiện có trước khi liên kết ${providerLabel(profile.provider)}.`
    );
  }

  const displayName = truncate(profile.displayName || username, 120) || username;
  const userResult = await connection.query(
    "INSERT INTO users (username, email, status_code, email_verified_at) VALUES (?, ?, 'active', NOW(6))",
    [username, email]
  );
  const userId = Number(userResult.insertId);
  await connection.query(
    "INSERT INTO user_profiles (user_id, display_name, locale, time_zone) VALUES (?, ?, 'vi', 'Asia/Ho_Chi_Minh')",
    [userId, displayName]
  );
  await connection.query("INSERT INTO user_roles (user_id, role_code) VALUES (?, 'user')", [userId]);
  await upsertIdentity(connection, userId, profile);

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
      metadata: { provider: profile.provider, role: "user", hasEmail: true },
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
    await refreshIdentity(connection, user.userId, profile);
    return { ...user, isNew: false, linked: false };
  }

  // Without a provider-verified email there is no safe way to identify an
  // existing account or to create a new one (never fabricate an address).
  if (!profile.email || !profile.emailVerified) {
    throw emailMissingError(profile.provider);
  }

  // An existing USaD account is never merged or auto-linked just because the
  // provider returned the same email address: linking requires proving
  // ownership of the existing account through an authenticated session
  // (POST /api/auth/oauth/{provider}/link from the workspace). Only the
  // immutable (provider_code, provider_subject) identity is matched above.
  const existingUsers = await connection.query(`${ACCOUNT_SELECT} WHERE u.email = ? LIMIT 1 FOR UPDATE`, [
    profile.email
  ]);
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
    throw new ServiceError(
      409,
      "oauth_account_exists",
      `Email này đã có tài khoản USaD. Hãy đăng nhập bằng phương thức hiện có rồi liên kết ${providerLabel(profile.provider)} trong Không gian làm việc để xác minh quyền sở hữu tài khoản.`
    );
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
  if (provider.oidc && (typeof payload.o !== "string" || payload.o.length < 16)) {
    throw new ServiceError(
      400,
      "oauth_state_invalid",
      "Phiên đăng nhập xã hội đã hết hạn hoặc không hợp lệ. Vui lòng thử lại."
    );
  }
  return payload;
}

async function handleLinkCallback(provider, profile, payload, context) {
  const { ip, requestId } = context;
  const sessionUserId = Number(context.sessionUserId || 0);
  const sessionToken = typeof context.sessionToken === "string" ? context.sessionToken : "";
  if (
    !sessionUserId ||
    sessionToken.length < 20 ||
    Number(payload.u) !== sessionUserId ||
    !safeEqualHex(payload.sh, sha256Hex(sessionToken))
  ) {
    throw new ServiceError(
      403,
      "oauth_link_session_mismatch",
      "Phiên liên kết không khớp với tài khoản đang đăng nhập. Vui lòng thử lại."
    );
  }

  const outcome = await db
    .withTransaction(async (connection) => {
      const users = await connection.query(`${ACCOUNT_SELECT} WHERE u.user_id = ? LIMIT 1 FOR UPDATE`, [
        sessionUserId
      ]);
      if (!users.length) {
        throw new ServiceError(401, "unauthenticated", "Bạn chưa đăng nhập.");
      }
      const user = accessCheck(users[0]);
      const existing = await connection.query(
        `SELECT external_identity_id, user_id
           FROM user_external_identities
          WHERE provider_code = ? AND provider_subject = ? AND unlinked_at IS NULL
          LIMIT 1 FOR UPDATE`,
        [profile.provider, profile.subject]
      );
      if (existing.length && Number(existing[0].user_id) !== user.userId) {
        throw new ServiceError(
          409,
          "oauth_identity_in_use",
          `Tài khoản ${provider.label} này đã được liên kết với một tài khoản USaD khác.`
        );
      }
      const alreadyLinked = existing.length > 0;
      await upsertIdentity(connection, user.userId, profile);
      await auditService.append(
        {
          actorUserId: user.userId,
          actionCode: alreadyLinked ? "account.oauth_link_refreshed" : "account.oauth_linked",
          subjectType: "user",
          subjectId: user.userId,
          metadata: { provider: profile.provider, alreadyLinked },
          ip,
          requestId
        },
        connection
      );
      return { user, alreadyLinked };
    })
    .catch((error) => {
      if (isDuplicateKeyError(error)) {
        throw new ServiceError(409, "oauth_identity_in_use", "Không thể liên kết tài khoản này. Vui lòng thử lại.");
      }
      throw error;
    });

  return {
    mode: LINK_PURPOSE,
    next: sanitizeNextPath(payload.n),
    provider: provider.id,
    alreadyLinked: outcome.alreadyLinked,
    linked: !outcome.alreadyLinked,
    user: {
      userId: outcome.user.userId,
      username: outcome.user.username,
      email: outcome.user.email,
      displayName: outcome.user.displayName,
      roles: outcome.user.roles,
      portal: "user"
    }
  };
}

async function listLinkedAccounts(userId) {
  const identities = await db.query(
    `SELECT provider_code, provider_email, provider_username, avatar_url, linked_at, last_used_at
       FROM user_external_identities
      WHERE user_id = ? AND unlinked_at IS NULL
      ORDER BY linked_at ASC`,
    [userId]
  );
  const credentials = await db.query("SELECT 1 AS found FROM user_credentials WHERE user_id = ? LIMIT 1", [
    userId
  ]);
  const hasLocalPassword = credentials.length > 0;
  const activeIdentityCount = identities.length;
  const byProvider = new Map(identities.map((row) => [String(row.provider_code), row]));
  const providers = ALLOWED_PROVIDERS.map((id) => {
    const provider = config.oauth.providers[id] || {};
    const row = byProvider.get(id);
    return {
      id,
      label: provider.label || id,
      enabled: Boolean(provider.enabled),
      linked: Boolean(row),
      providerEmail: row ? row.provider_email || null : null,
      providerUsername: row ? row.provider_username || null : null,
      avatarUrl: row ? row.avatar_url || null : null,
      linkedAt: row ? toIsoDate(row.linked_at) : null,
      lastUsedAt: row ? toIsoDate(row.last_used_at) : null,
      canUnlink:
        Boolean(row) && canUnlinkProvider({ hasLocalPassword, activeIdentityCount })
    };
  });
  return {
    providers,
    hasLocalPassword,
    linkedCount: activeIdentityCount
  };
}

async function unlinkAccount(userId, providerId, context = {}) {
  const provider = getProvider(providerId);
  const { ip, requestId } = context;
  await db
    .withTransaction(async (connection) => {
      const identities = await connection.query(
        `SELECT external_identity_id, provider_code
           FROM user_external_identities
          WHERE user_id = ? AND unlinked_at IS NULL
          FOR UPDATE`,
        [userId]
      );
      const target = identities.find((row) => String(row.provider_code) === provider.id);
      if (!target) {
        throw new ServiceError(404, "oauth_identity_not_linked", `Tài khoản ${provider.label} chưa được liên kết.`);
      }
      const credentials = await connection.query("SELECT 1 AS found FROM user_credentials WHERE user_id = ? LIMIT 1", [
        userId
      ]);
      if (
        !canUnlinkProvider({
          hasLocalPassword: credentials.length > 0,
          activeIdentityCount: identities.length
        })
      ) {
        throw new ServiceError(
          409,
          "oauth_last_method",
          "Không thể hủy liên kết phương thức đăng nhập cuối cùng. Hãy đặt mật khẩu hoặc liên kết thêm nhà cung cấp khác trước."
        );
      }
      await connection.query(
        "UPDATE user_external_identities SET unlinked_at = NOW(6) WHERE external_identity_id = ?",
        [Number(target.external_identity_id)]
      );
      await auditService.append(
        {
          actorUserId: userId,
          actionCode: "account.oauth_unlinked",
          subjectType: "user",
          subjectId: userId,
          metadata: { provider: provider.id },
          ip,
          requestId
        },
        connection
      );
    });
  return listLinkedAccounts(userId);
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

  const token = await exchangeCode(provider, {
    code,
    codeVerifier: provider.pkce ? payload.v : null
  });
  const profile = await fetchProfile(provider, token.accessToken, {
    idToken: token.idToken,
    nonce: payload.o || null
  });

  if (payload.c === LINK_PURPOSE) {
    return handleLinkCallback(provider, profile, payload, context);
  }

  const { ip, userAgent, requestId } = context;
  const previousSessionToken = typeof context.sessionToken === "string" ? context.sessionToken : "";

  const outcome = await db
    .withTransaction(async (connection) => {
      // Rotate away any existing user-portal session for this browser.
      if (previousSessionToken.length >= 20) {
        await connection.query(
          "UPDATE auth_sessions SET revoked_at = NOW(6) WHERE session_token_hash = ? AND session_scope = 'user' AND revoked_at IS NULL",
          [sha256Hex(previousSessionToken)]
        );
      }
      const user = await resolveOrCreateUser(connection, profile, { ip, userAgent, requestId });
      const sessionToken = randomToken(32);
      const ttlSeconds = config.session.ttlSeconds;
      const sessionResult = await connection.query(
        `INSERT INTO auth_sessions
           (user_id, session_scope, session_token_hash, user_agent, ip_address, last_seen_at, expires_at)
         VALUES (?, 'user', ?, ?, INET6_ATON(?), NOW(6), NOW(6) + INTERVAL ${ttlSeconds} SECOND)`,
        [user.userId, sha256Hex(sessionToken), truncate(userAgent, 512), ip || null]
      );
      // OAuth sign-in produces a normal user session, so it also receives a
      // rotating refresh token (same chain rules as password login).
      const refreshToken = randomToken(32);
      await connection.query(
        `INSERT INTO refresh_tokens (session_id, token_hash, expires_at)
         VALUES (?, ?, NOW(6) + INTERVAL ${ttlSeconds} SECOND)`,
        [Number(sessionResult.insertId), sha256Hex(refreshToken)]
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
      return { user, sessionToken, refreshToken, ttlSeconds };
    })
    .catch((error) => {
      if (isDuplicateKeyError(error)) {
        throw new ServiceError(
          409,
          "oauth_account_exists",
          "Tài khoản với email hoặc tên đăng nhập này đã tồn tại. Vui lòng đăng nhập bằng phương thức hiện có hoặc thử nhà cung cấp khác."
        );
      }
      throw error;
    });

  return {
    mode: LOGIN_PURPOSE,
    sessionToken: outcome.sessionToken,
    refreshToken: outcome.refreshToken,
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
  verifyGoogleIdToken,
  verifyFacebookToken,
  setJwksFetcher,
  upsertIdentity,
  canUnlinkProvider,
  handleCallback,
  listLinkedAccounts,
  unlinkAccount,
  isDuplicateKeyError
};
