"use strict";

const crypto = require("node:crypto");

function toInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function resolveSocketPath() {
  // An explicitly empty USAD_DB_SOCKET switches the pool to TCP (host/port).
  if (process.env.USAD_DB_SOCKET === "") return null;
  return process.env.USAD_DB_SOCKET || "/run/mysqld/mysqld.sock";
}

function normalizePublicUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "https://usad.duckdns.org";
  try {
    const parsed = new URL(raw);
    if (!["http:", "https:"].includes(parsed.protocol)) return "https://usad.duckdns.org";
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "https://usad.duckdns.org";
  }
}

const OAUTH_PROVIDER_DEFAULTS = Object.freeze({
  google: {
    label: "Google",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
    issuer: "https://accounts.google.com",
    scopes: "openid email profile",
    pkce: true,
    oidc: true
  },
  facebook: {
    label: "Facebook",
    authorizeUrl: "https://www.facebook.com/GRAPH_VERSION/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/GRAPH_VERSION/oauth/access_token",
    userInfoUrl: "https://graph.facebook.com/GRAPH_VERSION/me",
    tokenDebugUrl: "https://graph.facebook.com/GRAPH_VERSION/debug_token",
    scopes: "email,public_profile",
    pkce: false,
    oidc: false
  },
  github: {
    label: "GitHub",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    userInfoUrl: "https://api.github.com/user",
    emailUrl: "https://api.github.com/user/emails",
    scopes: "read:user user:email",
    pkce: false,
    oidc: false
  },
  discord: {
    label: "Discord",
    authorizeUrl: "https://discord.com/api/oauth2/authorize",
    tokenUrl: "https://discord.com/api/oauth2/token",
    userInfoUrl: "https://discord.com/api/users/@me",
    scopes: "identify email",
    pkce: true,
    oidc: false
  }
});

// Provider-native credential names (documented in OAUTH_SETUP.md
// and .env.example) take precedence; the older USAD_OAUTH_<PROVIDER>_* names
// stay supported so existing deployments keep working.
const OAUTH_ENV_ALIASES = Object.freeze({
  google: { clientId: "GOOGLE_CLIENT_ID", clientSecret: "GOOGLE_CLIENT_SECRET" },
  facebook: { clientId: "FACEBOOK_APP_ID", clientSecret: "FACEBOOK_APP_SECRET" },
  github: { clientId: "GITHUB_CLIENT_ID", clientSecret: "GITHUB_CLIENT_SECRET" },
  discord: { clientId: "DISCORD_CLIENT_ID", clientSecret: "DISCORD_CLIENT_SECRET" }
});

function readEnvValue(names) {
  for (const name of names) {
    if (!name) continue;
    const value = String(process.env[name] ?? "").trim();
    if (value) return value;
  }
  return "";
}

function buildOAuthProviders(publicBaseUrl) {
  const providers = {};
  const graphVersion =
    readEnvValue(["USAD_OAUTH_FACEBOOK_GRAPH_VERSION", "FACEBOOK_GRAPH_VERSION"]) || "v23.0";
  for (const [id, defaults] of Object.entries(OAUTH_PROVIDER_DEFAULTS)) {
    const prefix = `USAD_OAUTH_${id.toUpperCase()}`;
    const aliases = OAUTH_ENV_ALIASES[id] || {};
    const clientId = readEnvValue([aliases.clientId, `${prefix}_CLIENT_ID`]);
    const clientSecret = readEnvValue([aliases.clientSecret, `${prefix}_CLIENT_SECRET`]);
    const redirectUri =
      readEnvValue([`${prefix}_REDIRECT_URI`]) || `${publicBaseUrl}/api/auth/oauth/${id}/callback`;
    const withVersion = (url) => url.replace(/GRAPH_VERSION/g, graphVersion);
    providers[id] = {
      id,
      label: defaults.label,
      enabled: Boolean(clientId && clientSecret && redirectUri),
      clientId,
      clientSecret,
      redirectUri,
      scopes: readEnvValue([`${prefix}_SCOPES`]) || defaults.scopes,
      authorizeUrl: readEnvValue([`${prefix}_AUTHORIZE_URL`]) || withVersion(defaults.authorizeUrl),
      tokenUrl: readEnvValue([`${prefix}_TOKEN_URL`]) || withVersion(defaults.tokenUrl),
      userInfoUrl: readEnvValue([`${prefix}_USERINFO_URL`]) || withVersion(defaults.userInfoUrl),
      emailUrl: defaults.emailUrl
        ? readEnvValue([`${prefix}_EMAIL_URL`]) || defaults.emailUrl
        : null,
      tokenDebugUrl: defaults.tokenDebugUrl
        ? readEnvValue([`${prefix}_TOKEN_DEBUG_URL`]) || withVersion(defaults.tokenDebugUrl)
        : null,
      jwksUrl: defaults.jwksUrl ? readEnvValue([`${prefix}_JWKS_URL`]) || defaults.jwksUrl : null,
      issuer: defaults.issuer || null,
      oidc: Boolean(defaults.oidc),
      pkce: defaults.pkce
    };
  }
  return providers;
}

const publicBaseUrl = normalizePublicUrl(process.env.USAD_PUBLIC_URL);

function readHmacSecret() {
  const secret = process.env.USAD_HMAC_SECRET;
  if (typeof secret === "string" && secret.length >= 32) return secret;
  console.warn(
    "[usad-backend] USAD_HMAC_SECRET is missing or shorter than 32 characters; using an ephemeral secret. OTP challenges will not survive a restart."
  );
  return crypto.randomBytes(32).toString("hex");
}

const hmacSecret = readHmacSecret();

const config = {
  api: {
    host: process.env.USAD_API_HOST || "127.0.0.1",
    port: toInteger(process.env.USAD_API_PORT, 3000)
  },
  db: {
    // The VPS MariaDB root account authenticates with the unix_socket plugin and
    // no password, so the Unix socket connection is the supported local path.
    socketPath: resolveSocketPath(),
    host: process.env.USAD_DB_HOST || "127.0.0.1",
    port: toInteger(process.env.USAD_DB_PORT, 3306),
    user: process.env.USAD_DB_USER || "root",
    password: process.env.USAD_DB_PASSWORD || "",
    database: process.env.USAD_DB_NAME || "usad",
    connectionLimit: toInteger(process.env.USAD_DB_POOL_SIZE, 5)
  },
  hmacSecret,
  security: {
    hmacSecret,
    bcryptCost: toInteger(process.env.USAD_BCRYPT_COST, 12),
    cookieSecure: process.env.USAD_COOKIE_SECURE !== "0",
    sessionCookieName: "usad_session",
    deviceCookieName: "usad_device",
    // Rotating refresh token cookie; only sent to /api/auth/* endpoints.
    refreshCookieName: "usad_refresh"
  },
  otp: {
    ttlSeconds: 300,
    maxAttempts: 5,
    resendCooldownSeconds: 60,
    // Development only: returns the generated OTP in the API response because no
    // email delivery service is connected yet. Must be "0" once mail exists.
    devMode: process.env.USAD_OTP_DEV_MODE === "1"
  },
  session: {
    ttlSeconds: 12 * 60 * 60,
    rememberTtlSeconds: 30 * 24 * 60 * 60
  },
  mail: {
    // Outgoing transactional mail (verification OTP, password reset OTP).
    // There is no bundled mail server: delivery only works once an operator
    // provides SMTP settings. When unset, the API answers 503
    // `email_delivery_unavailable` instead of pretending a mail was sent.
    host: (process.env.USAD_SMTP_HOST || "").trim(),
    port: toInteger(process.env.USAD_SMTP_PORT, 587),
    secure: process.env.USAD_SMTP_SECURE === "1" || (process.env.USAD_SMTP_SECURE !== "0" && toInteger(process.env.USAD_SMTP_PORT, 587) === 465),
    starttls: process.env.USAD_SMTP_STARTTLS !== "0",
    user: (process.env.USAD_SMTP_USER || "").trim(),
    password: process.env.USAD_SMTP_PASSWORD || "",
    from: (process.env.USAD_MAIL_FROM || "").trim(),
    fromName: (process.env.USAD_MAIL_FROM_NAME || "USaD").trim(),
    timeoutMs: toInteger(process.env.USAD_SMTP_TIMEOUT_MS, 10000),
    // Never send SMTP credentials or message bodies over a plaintext socket
    // unless this is explicitly enabled for a local test relay.
    allowInsecure: process.env.USAD_SMTP_ALLOW_INSECURE === "1",
    rejectUnauthorized: process.env.USAD_SMTP_REJECT_UNAUTHORIZED !== "0"
  },
  admin: {
    sessionCookieName: "usad_admin_session",
    // Admin sessions are shorter-lived and only sent to /api/admin/*.
    ttlSeconds: toInteger(process.env.USAD_ADMIN_SESSION_TTL_SECONDS, 4 * 60 * 60)
  },
  mfa: {
    issuer: process.env.USAD_ADMIN_MFA_ISSUER || "USaD Admin",
    window: 1
  },
  oauth: {
    publicBaseUrl,
    stateCookieName: "usad_oauth_state",
    stateTtlSeconds: toInteger(process.env.USAD_OAUTH_STATE_TTL_SECONDS, 600),
    providers: buildOAuthProviders(publicBaseUrl)
  },
  consent: {
    // Must match POLICY_VERSION in js/consent.js and the legal pages version.
    policyVersion: process.env.USAD_POLICY_VERSION || "2026-12-21"
  },
  workspace: {
    // Every non-admin account receives an isolated Docker workspace with an
    // ext4 volume image sized to its per-account quota. Admins never receive a
    // workspace container. All per-account quotas share one 20 GB pool.
    enabled: process.env.USAD_DOCKER_ENABLED !== "0",
    dockerBin: process.env.USAD_DOCKER_BIN || "/usr/bin/docker",
    image: process.env.USAD_WORKSPACE_IMAGE || "usad-workspace:1.0",
    quotaBytes: toInteger(process.env.USAD_WORKSPACE_QUOTA_MB, 100) * 1024 * 1024,
    totalQuotaBytes:
      toInteger(process.env.USAD_WORKSPACE_TOTAL_GB, 20) * 1024 * 1024 * 1024,
    quotaAlertThresholds: [70, 80, 90, 100],
    rootDir: process.env.USAD_WORKSPACE_ROOT || "/var/lib/usad/workspaces",
    containerPrefix: "usad-ws-",
    volumePrefix: "usad-ws-vol-",
    maxUploadBytes: toInteger(process.env.USAD_WORKSPACE_MAX_UPLOAD_MB, 16) * 1024 * 1024,
    memoryLimit: process.env.USAD_WORKSPACE_MEMORY || "100m",
    cpus: process.env.USAD_WORKSPACE_CPUS || "0.50",
    startupTimeoutMs: toInteger(process.env.USAD_WORKSPACE_START_TIMEOUT_MS, 15000)
  },
  passwordReset: {
    tokenTtlSeconds: 600
  }
};

module.exports = { config, toInteger };
