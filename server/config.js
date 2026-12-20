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
    scopes: "openid email profile",
    pkce: true
  },
  facebook: {
    label: "Facebook",
    authorizeUrl: "https://www.facebook.com/GRAPH_VERSION/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/GRAPH_VERSION/oauth/access_token",
    userInfoUrl: "https://graph.facebook.com/GRAPH_VERSION/me",
    scopes: "email,public_profile",
    pkce: false
  },
  x: {
    label: "X",
    authorizeUrl: "https://x.com/i/oauth2/authorize",
    tokenUrl: "https://api.x.com/2/oauth2/token",
    userInfoUrl: "https://api.x.com/2/users/me",
    scopes: "users.read",
    pkce: true
  }
});

function buildOAuthProviders(publicBaseUrl) {
  const providers = {};
  const graphVersion = String(process.env.USAD_OAUTH_FACEBOOK_GRAPH_VERSION || "v23.0").trim() || "v23.0";
  for (const [id, defaults] of Object.entries(OAUTH_PROVIDER_DEFAULTS)) {
    const prefix = `USAD_OAUTH_${id.toUpperCase()}`;
    const clientId = String(process.env[`${prefix}_CLIENT_ID`] || "").trim();
    const clientSecret = String(process.env[`${prefix}_CLIENT_SECRET`] || "").trim();
    const redirectUri = String(
      process.env[`${prefix}_REDIRECT_URI`] || `${publicBaseUrl}/api/auth/oauth/${id}/callback`
    ).trim();
    const withVersion = (url) => url.replace(/GRAPH_VERSION/g, graphVersion);
    providers[id] = {
      id,
      label: defaults.label,
      enabled: Boolean(clientId && clientSecret && redirectUri),
      clientId,
      clientSecret,
      redirectUri,
      scopes: String(process.env[`${prefix}_SCOPES`] || defaults.scopes).trim(),
      authorizeUrl: String(
        process.env[`${prefix}_AUTHORIZE_URL`] || withVersion(defaults.authorizeUrl)
      ).trim(),
      tokenUrl: String(process.env[`${prefix}_TOKEN_URL`] || withVersion(defaults.tokenUrl)).trim(),
      userInfoUrl: String(
        process.env[`${prefix}_USERINFO_URL`] || withVersion(defaults.userInfoUrl)
      ).trim(),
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
    deviceCookieName: "usad_device"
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
