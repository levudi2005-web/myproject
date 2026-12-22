"use strict";

const http = require("node:http");
const crypto = require("node:crypto");
const { config } = require("./config");
const db = require("./db");
const { ServiceError } = require("./errors");
const { RateLimiter } = require("./rate-limit");
const authService = require("./auth-service");
const adminService = require("./admin-service");
const workspaceService = require("./workspace-service");
const rbac = require("./rbac");
const { securityHeaders, assertSameOrigin } = require("./http-security");
const auditService = require("./audit-service");
const mfaService = require("./mfa-service");
const notificationService = require("./notification-service");
const oauthService = require("./oauth-service");
const { sha256Hex } = require("./security");
const presenceService = require("./presence-service");
const securityEventService = require("./security-event-service");
const adminCardService = require("./admin-card-service");
const consentService = require("./consent-service");
const accountDeletionService = require("./account-deletion-service");

const MAX_BODY_BYTES = 64 * 1024;
const loginLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
const registerLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 30 });
const otpLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 40 });
// Admin portal uses a much stricter limit and a separate cookie/session scope.
const adminLoginLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 8 });
const mfaLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
const oauthLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 60 });
const consentLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 90 });
const deletionLimiter = new RateLimiter({ windowMs: 60 * 60 * 1000, max: 20 });
// Session hygiene: token refresh, password change and session management.
const refreshLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 120 });
const accountSecurityLimiter = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 30 });

function sendJson(response, status, payload, headers = {}) {
  response.writeHead(status, {
    ...securityHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers
  });
  response.end(JSON.stringify(payload));
}

function currentRequestId(request) {
  return request && request.usadRequestId ? request.usadRequestId : null;
}

function parseCookies(header) {
  const cookies = {};
  if (typeof header !== "string" || !header) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const rawValue = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

function readRequestBody(request, maxBytes) {
  return new Promise((resolve, reject) => {
    const declaredLength = Number.parseInt(String(request.headers["content-length"] || ""), 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      // Drain the rejected upload instead of resetting the socket, so the 413
      // JSON response can still be delivered through Nginx.
      request.resume();
      reject(new ServiceError(413, "payload_too_large", "Dữ liệu gửi lên quá lớn."));
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    request.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        reject(new ServiceError(413, "payload_too_large", "Dữ liệu gửi lên quá lớn."));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    request.on("error", () => {
      if (settled) return;
      settled = true;
      reject(new ServiceError(400, "invalid_request", "Không đọc được dữ liệu gửi lên."));
    });
  });
}

async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  const raw = await readRequestBody(request, maxBytes);
  if (!raw.length) return {};
  try {
    const parsed = JSON.parse(raw.toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new ServiceError(400, "invalid_json", "Dữ liệu JSON không hợp lệ.");
  }
}

function readBinaryBody(request, maxBytes) {
  return readRequestBody(request, maxBytes);
}

function clientIp(request) {
  const headerValue = request.headers["x-real-ip"];
  const raw =
    typeof headerValue === "string" && headerValue
      ? headerValue
      : request.socket.remoteAddress || "";
  return raw.replace(/^::ffff:/, "");
}

function requestUserAgent(request) {
  const value = request.headers["user-agent"];
  return typeof value === "string" ? value : null;
}

function buildCookie(name, value, maxAgeSeconds, options = {}) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path || "/"}`,
    "HttpOnly",
    `SameSite=${options.sameSite || "Lax"}`,
    `Max-Age=${maxAgeSeconds}`
  ];
  if (config.security.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

function clearCookie(name, options = {}) {
  const parts = [
    `${name}=`,
    `Path=${options.path || "/"}`,
    "HttpOnly",
    `SameSite=${options.sameSite || "Lax"}`,
    "Max-Age=0"
  ];
  if (config.security.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

async function getSessionUser(request) {
  const cookies = parseCookies(request.headers.cookie);
  return authService.getSession(cookies[config.security.sessionCookieName], "user");
}

async function requireSessionUser(request) {
  const user = await getSessionUser(request);
  if (!user) {
    throw new ServiceError(401, "unauthenticated", "Bạn chưa đăng nhập.");
  }
  if (user.isAdmin) {
    throw new ServiceError(
      403,
      "admin_no_workspace",
      "Tài khoản quản trị không sử dụng khu vực người dùng."
    );
  }
  return user;
}

async function requireAdmin(request) {
  const cookies = parseCookies(request.headers.cookie);
  const user = await authService.getSession(cookies[config.admin.sessionCookieName], "admin");
  if (!user) {
    throw new ServiceError(401, "unauthenticated", "Bạn chưa đăng nhập cổng quản trị.");
  }
  return user;
}

function assertAdminRequestHeader(request) {
  if (request.headers["x-usad-admin"] !== "1") {
    throw new ServiceError(403, "admin_header_required", "Yêu cầu quản trị không hợp lệ.");
  }
}

async function requireAdminPermission(request, permission) {
  const admin = await requireAdmin(request);
  rbac.requirePermission(admin, permission);
  return admin;
}

function queryParam(request, name) {
  const url = new URL(request.url || "/", "http://127.0.0.1");
  return url.searchParams.get(name) || "";
}

function parseUserId(value) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new ServiceError(400, "invalid_user_id", "Mã tài khoản không hợp lệ.");
  }
  return parsed;
}

function enforceLimit(limiter, key, message, context = null) {
  const decision = limiter.consume(key);
  if (!decision.allowed) {
    if (context) {
      securityEventService.recordDetached({
        userId: context.userId || null,
        actorUserId: context.actorUserId || null,
        eventCode: context.eventCode || "rate_limited",
        details: {
          route: context.route || null,
          ip: context.ip || null,
          retryAfterSeconds: decision.retryAfterSeconds,
          ...(context.details || {})
        }
      });
    }
    throw new ServiceError(429, "rate_limited", message, {
      retryAfterSeconds: decision.retryAfterSeconds
    });
  }
}

async function handleHealth(request, response) {
  const status = await authService.health();
  sendJson(response, 200, { status: "ok", service: "usad-backend", ...status });
}

async function handleRegister(request, response) {
  const ip = clientIp(request);
  enforceLimit(registerLimiter, ip, "Quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau.", {
    eventCode: "register_rate_limited",
    route: "/api/auth/register",
    ip
  });
  const body = await readJsonBody(request);
  const result = await authService.register({
    username: body.username,
    email: body.email,
    password: body.password,
    consent: body.consent === true,
    ip,
    userAgent: requestUserAgent(request),
    requestId: currentRequestId(request)
  });
  sendJson(response, 201, {
    status: "pending_verification",
    username: result.username,
    email: result.email,
    otpExpiresInSeconds: config.otp.ttlSeconds,
    resendCooldownSeconds: config.otp.resendCooldownSeconds,
    ...(config.otp.devMode ? { devOtp: result.otp } : {})
  });
}

async function handleVerifySignupOtp(request, response) {
  const ip = clientIp(request);
  enforceLimit(otpLimiter, `verify:${ip}`, "Quá nhiều yêu cầu xác thực OTP. Vui lòng thử lại sau.");
  const body = await readJsonBody(request);
  const result = await authService.verifySignupOtp({
    username: body.username,
    email: body.email,
    otp: body.otp,
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, { status: result.status });
}

async function handleResendSignupOtp(request, response) {
  const ip = clientIp(request);
  enforceLimit(otpLimiter, `resend:${ip}`, "Quá nhiều yêu cầu gửi lại OTP. Vui lòng thử lại sau.");
  const body = await readJsonBody(request);
  const result = await authService.resendSignupOtp({
    username: body.username,
    email: body.email
  });
  sendJson(response, 200, {
    status: "sent",
    resendCooldownSeconds: config.otp.resendCooldownSeconds,
    ...(config.otp.devMode ? { devOtp: result.otp } : {})
  });
}

async function handleLogin(request, response) {
  const ip = clientIp(request);
  const body = await readJsonBody(request);
  const identifier = typeof body.identifier === "string" ? body.identifier.trim().toLowerCase() : "";
  enforceLimit(
    loginLimiter,
    `${ip}|${identifier}`,
    "Quá nhiều lần đăng nhập. Vui lòng thử lại sau.",
    { eventCode: "login_rate_limited", route: "/api/auth/login", ip }
  );
  const result = await authService.login({
    identifier: body.identifier,
    password: body.password,
    remember: body.remember === true,
    ip,
    userAgent: requestUserAgent(request),
    portal: "user",
    requestId: currentRequestId(request)
  });

  // Provision/start the 100 MB Docker workspace immediately so the account can
  // use the workspace right after login. Login still succeeds if Docker has an
  // operational issue; the workspace endpoint reports the error state.
  let workspace;
  try {
    workspace = await workspaceService.getWorkspaceInfo(result.user.userId, result.user.roles);
  } catch (error) {
    workspace = {
      usesDocker: true,
      status: "error",
      lastError: error.message,
      quotaBytes: config.workspace.quotaBytes,
      usedBytes: 0
    };
  }

  const cookies = [
    buildCookie(config.security.sessionCookieName, result.sessionToken, result.expiresInSeconds)
  ];
  if (result.deviceToken) {
    cookies.push(
      buildCookie(config.security.deviceCookieName, result.deviceToken, result.expiresInSeconds)
    );
  }
  if (result.refreshToken) {
    cookies.push(
      buildCookie(config.security.refreshCookieName, result.refreshToken, result.expiresInSeconds, {
        path: "/api/auth"
      })
    );
  }
  sendJson(
    response,
    200,
    { user: result.user, workspace, expiresInSeconds: result.expiresInSeconds },
    { "Set-Cookie": cookies }
  );
}

async function handleSession(request, response) {
  const cookies = parseCookies(request.headers.cookie);
  const user = await authService.getSession(cookies[config.security.sessionCookieName], "user");
  if (!user) {
    sendJson(response, 401, { error: "unauthenticated", message: "Bạn chưa đăng nhập." });
    return;
  }
  sendJson(response, 200, { user });
}

async function handleLogout(request, response) {
  const cookies = parseCookies(request.headers.cookie);
  await authService.logout(
    cookies[config.security.sessionCookieName],
    "user",
    clientIp(request),
    currentRequestId(request)
  );
  sendJson(
    response,
    200,
    { status: "signed_out" },
    {
      "Set-Cookie": [
        clearCookie(config.security.sessionCookieName),
        clearCookie(config.security.deviceCookieName),
        clearCookie(config.security.refreshCookieName, { path: "/api/auth" })
      ]
    }
  );
}

async function handleRefreshToken(request, response) {
  const ip = clientIp(request);
  enforceLimit(
    refreshLimiter,
    `refresh:${ip}`,
    "Quá nhiều yêu cầu gia hạn phiên. Vui lòng thử lại sau.",
    { eventCode: "refresh_rate_limited", route: "/api/auth/token/refresh", ip }
  );
  const cookies = parseCookies(request.headers.cookie);
  const body = await readJsonBody(request);
  const refreshToken =
    cookies[config.security.refreshCookieName] ||
    (typeof body.refreshToken === "string" ? body.refreshToken : "");
  try {
    const result = await authService.rotateRefreshToken({
      refreshToken,
      ip,
      userAgent: requestUserAgent(request) || "",
      requestId: currentRequestId(request)
    });
    sendJson(
      response,
      200,
      {
        status: "refreshed",
        expiresInSeconds: result.expiresInSeconds,
        user: result.user
      },
      {
        "Set-Cookie": [
          buildCookie(
            config.security.sessionCookieName,
            result.sessionToken,
            result.expiresInSeconds
          ),
          buildCookie(
            config.security.refreshCookieName,
            result.refreshToken,
            result.expiresInSeconds,
            { path: "/api/auth" }
          )
        ]
      }
    );
  } catch (error) {
    if (error instanceof ServiceError && error.status === 401) {
      // Dead or stolen token: drop the browser credentials so the client
      // falls back to the login screen.
      sendJson(
        response,
        401,
        { error: error.code, message: error.message },
        {
          "Set-Cookie": [
            clearCookie(config.security.sessionCookieName),
            clearCookie(config.security.refreshCookieName, { path: "/api/auth" })
          ]
        }
      );
      return;
    }
    throw error;
  }
}

async function handleChangePassword(request, response) {
  const ip = clientIp(request);
  const user = await requireSessionUser(request);
  enforceLimit(
    accountSecurityLimiter,
    `change-password:${user.userId}`,
    "Quá nhiều yêu cầu thay đổi mật khẩu. Vui lòng thử lại sau.",
    { eventCode: "change_password_rate_limited", route: "/api/auth/password/change", ip }
  );
  const body = await readJsonBody(request);
  const result = await authService.changePassword({
    userId: user.userId,
    currentSessionId: user.sessionId,
    currentPassword: body.currentPassword,
    newPassword: body.newPassword,
    ip,
    userAgent: requestUserAgent(request) || "",
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, result);
}

async function handleSessionList(request, response) {
  const user = await requireSessionUser(request);
  const result = await authService.listSessions({
    userId: user.userId,
    currentSessionId: user.sessionId
  });
  sendJson(response, 200, result);
}

async function handleSessionRevoke(request, response) {
  const ip = clientIp(request);
  const user = await requireSessionUser(request);
  const body = await readJsonBody(request);
  const result = await authService.revokeSession({
    userId: user.userId,
    sessionId: body.sessionId,
    ip,
    requestId: currentRequestId(request)
  });
  const revokedCurrent = Number(body.sessionId) === Number(user.sessionId);
  sendJson(
    response,
    200,
    result,
    revokedCurrent
      ? {
          "Set-Cookie": [
            clearCookie(config.security.sessionCookieName),
            clearCookie(config.security.refreshCookieName, { path: "/api/auth" })
          ]
        }
      : {}
  );
}

async function handleLogoutAll(request, response) {
  const ip = clientIp(request);
  const user = await requireSessionUser(request);
  const body = await readJsonBody(request);
  const keepCurrent = body.keepCurrent === true;
  const result = await authService.logoutAll({
    userId: user.userId,
    keepSessionId: keepCurrent ? user.sessionId : null,
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(
    response,
    200,
    result,
    keepCurrent
      ? {}
      : {
          "Set-Cookie": [
            clearCookie(config.security.sessionCookieName),
            clearCookie(config.security.refreshCookieName, { path: "/api/auth" })
          ]
        }
  );
}

async function handlePasswordForgot(request, response) {
  const ip = clientIp(request);
  enforceLimit(otpLimiter, `forgot:${ip}`, "Quá nhiều yêu cầu khôi phục mật khẩu. Vui lòng thử lại sau.");
  const body = await readJsonBody(request);
  const result = await authService.requestPasswordReset({
    email: body.email,
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, {
    status: "accepted",
    message: "Nếu email tồn tại trong hệ thống, mã OTP khôi phục đã được tạo.",
    ...(config.otp.devMode && result.issued ? { devOtp: result.otp } : {})
  });
}

async function handlePasswordVerifyOtp(request, response) {
  const ip = clientIp(request);
  enforceLimit(otpLimiter, `reset-verify:${ip}`, "Quá nhiều yêu cầu xác thực OTP. Vui lòng thử lại sau.");
  const body = await readJsonBody(request);
  const result = await authService.verifyPasswordResetOtp({
    email: body.email,
    otp: body.otp
  });
  sendJson(response, 200, {
    status: "verified",
    resetToken: result.resetToken,
    expiresInSeconds: result.expiresInSeconds
  });
}

async function handlePasswordReset(request, response) {
  const ip = clientIp(request);
  enforceLimit(otpLimiter, `reset:${ip}`, "Quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.");
  const body = await readJsonBody(request);
  const result = await authService.resetPassword({
    email: body.email,
    resetToken: body.resetToken,
    password: body.password,
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, result);
}

// ---------------------------------------------------------------------------
// Social sign-in (OAuth 2.0 / OpenID Connect): Google, Facebook, GitHub, Discord
// ---------------------------------------------------------------------------

async function handleOAuthProviders(request, response) {
  sendJson(response, 200, { providers: oauthService.getPublicProviders() });
}

async function resolveOAuthSessionUser(request) {
  const cookies = parseCookies(request.headers.cookie);
  const sessionToken = cookies[config.security.sessionCookieName] || "";
  if (sessionToken.length < 20) return null;
  try {
    return await authService.getSession(sessionToken, "user");
  } catch {
    return null;
  }
}

function buildOAuthRedirect(next, params = {}) {
  const url = new URL(next, "https://usad.local");
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

function buildOAuthStateCookie(value, maxAgeSeconds) {
  return buildCookie(config.oauth.stateCookieName, value, maxAgeSeconds, {
    path: "/api/auth/oauth",
    sameSite: "Lax"
  });
}

function clearOAuthStateCookie() {
  return clearCookie(config.oauth.stateCookieName, {
    path: "/api/auth/oauth",
    sameSite: "Lax"
  });
}

function oauthStartHandler(providerId) {
  return async (request, response) => {
    const ip = clientIp(request);
    enforceLimit(oauthLimiter, `oauth-start:${ip}`, "Quá nhiều yêu cầu đăng nhập xã hội. Vui lòng thử lại sau.");
    const result = oauthService.start(providerId, { next: queryParam(request, "next") });
    response.writeHead(302, {
      ...securityHeaders(),
      Location: result.url,
      "Set-Cookie": buildOAuthStateCookie(result.cookieValue, result.maxAgeSeconds),
      "Cache-Control": "no-store"
    });
    response.end();
  };
}

function oauthCallbackHandler(providerId) {
  return async (request, response) => {
    const ip = clientIp(request);
    enforceLimit(oauthLimiter, `oauth-callback:${ip}`, "Quá nhiều yêu cầu đăng nhập xã hội. Vui lòng thử lại sau.");
    const cookies = parseCookies(request.headers.cookie);
    const stateCookie = cookies[config.oauth.stateCookieName];
    const sessionToken = cookies[config.security.sessionCookieName] || "";
    const sessionUser = await resolveOAuthSessionUser(request);
    const sessionUserId = sessionUser ? Number(sessionUser.userId) : null;
    const callbackContext = {
      stateCookie,
      sessionToken,
      sessionUserId,
      ip,
      userAgent: requestUserAgent(request),
      requestId: currentRequestId(request)
    };
    try {
      const result = await oauthService.handleCallback(
        providerId,
        {
          code: queryParam(request, "code"),
          state: queryParam(request, "state"),
          error: queryParam(request, "error"),
          error_description: queryParam(request, "error_description")
        },
        callbackContext
      );
      if (result.mode === "link") {
        // Linking keeps the current session; only the OAuth state cookie is cleared.
        response.writeHead(302, {
          ...securityHeaders(),
          Location: buildOAuthRedirect(result.next, {
            oauth_linked: result.alreadyLinked ? "refreshed" : result.provider
          }),
          "Set-Cookie": clearOAuthStateCookie(),
          "Cache-Control": "no-store"
        });
        response.end();
        return;
      }
      response.writeHead(302, {
        ...securityHeaders(),
        Location: result.next,
        "Set-Cookie": [
          clearOAuthStateCookie(),
          buildCookie(config.security.sessionCookieName, result.sessionToken, result.expiresInSeconds),
          ...(result.refreshToken
            ? [
                buildCookie(
                  config.security.refreshCookieName,
                  result.refreshToken,
                  result.expiresInSeconds,
                  { path: "/api/auth" }
                )
              ]
            : [])
        ],
        "Cache-Control": "no-store"
      });
      response.end();
    } catch (error) {
      if (!(error instanceof ServiceError)) {
        console.error("[usad-backend] OAuth callback error:", error);
      }
      const code = error instanceof ServiceError ? error.code : "oauth_failed";
      const location = sessionUserId
        ? buildOAuthRedirect("/workspace.html", { oauth_error: code })
        : `/auth.html?oauth_error=${encodeURIComponent(code)}`;
      response.writeHead(302, {
        ...securityHeaders(),
        Location: location,
        "Set-Cookie": clearOAuthStateCookie(),
        "Cache-Control": "no-store"
      });
      response.end();
    }
  };
}

function oauthLinkStartHandler(providerId) {
  return async (request, response) => {
    const ip = clientIp(request);
    enforceLimit(
      oauthLimiter,
      `oauth-link:${ip}`,
      "Quá nhiều yêu cầu liên kết tài khoản. Vui lòng thử lại sau."
    );
    const user = await requireSessionUser(request);
    await readJsonBody(request);
    const cookies = parseCookies(request.headers.cookie);
    const sessionToken = cookies[config.security.sessionCookieName] || "";
    const result = oauthService.start(providerId, {
      next: "/workspace.html",
      link: {
        userId: Number(user.userId),
        sessionTokenHash: sha256Hex(sessionToken)
      }
    });
    await auditService.append({
      actorUserId: Number(user.userId),
      actionCode: "account.oauth_link_started",
      subjectType: "user",
      subjectId: Number(user.userId),
      metadata: { provider: providerId },
      ip,
      requestId: currentRequestId(request)
    });
    sendJson(
      response,
      200,
      { authorizeUrl: result.url, expiresInSeconds: result.maxAgeSeconds },
      { "Set-Cookie": buildOAuthStateCookie(result.cookieValue, result.maxAgeSeconds) }
    );
  };
}

async function handleLinkedAccounts(request, response) {
  const user = await requireSessionUser(request);
  const result = await oauthService.listLinkedAccounts(Number(user.userId));
  sendJson(response, 200, result);
}

function oauthUnlinkHandler(providerId) {
  return async (request, response) => {
    const ip = clientIp(request);
    enforceLimit(
      oauthLimiter,
      `oauth-unlink:${ip}`,
      "Quá nhiều yêu cầu thay đổi liên kết. Vui lòng thử lại sau."
    );
    const user = await requireSessionUser(request);
    await readJsonBody(request);
    const result = await oauthService.unlinkAccount(Number(user.userId), providerId, {
      ip,
      requestId: currentRequestId(request)
    });
    sendJson(response, 200, result);
  };
}

// ---------------------------------------------------------------------------
// User workspace API (normal accounts only; administrators never get Docker)
// ---------------------------------------------------------------------------

async function handleWorkspaceInfo(request, response) {
  const user = await requireSessionUser(request);
  const workspace = await workspaceService.getWorkspaceInfo(user.userId, user.roles);
  sendJson(response, 200, { user, workspace });
}

async function handleWorkspaceFiles(request, response) {
  const user = await requireSessionUser(request);
  const result = await workspaceService.listWorkspaceFiles(user.userId, user.roles);
  sendJson(response, 200, result);
}

async function handleWorkspaceFileDownload(request, response) {
  const user = await requireSessionUser(request);
  const file = await workspaceService.openWorkspaceFile(
    user.userId,
    user.roles,
    queryParam(request, "path")
  );
  response.writeHead(200, {
    ...securityHeaders(),
    "Content-Type": "application/octet-stream",
    "Content-Length": String(file.size),
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    "Cache-Control": "no-store"
  });
  file.stream.pipe(response);
  response.on("close", () => {
    try {
      file.child.kill("SIGTERM");
    } catch {
      // The container process may already have exited.
    }
  });
  file.child.on("close", (code) => {
    if (code && !response.writableEnded) response.destroy();
  });
  file.stream.on("error", () => {
    if (!response.writableEnded) response.destroy();
  });
}

async function handleWorkspaceFileUpload(request, response) {
  const user = await requireSessionUser(request);
  const relPath = queryParam(request, "path");
  const body = await readBinaryBody(request, config.workspace.maxUploadBytes);
  const result = await workspaceService.writeWorkspaceFile(user.userId, user.roles, relPath, body);
  const workspace = await workspaceService.getWorkspaceInfo(user.userId, user.roles);
  sendJson(response, 201, { file: result, workspace });
}

async function handleWorkspaceFileDelete(request, response) {
  const user = await requireSessionUser(request);
  const result = await workspaceService.deleteWorkspacePath(
    user.userId,
    user.roles,
    queryParam(request, "path")
  );
  const workspace = await workspaceService.getWorkspaceInfo(user.userId, user.roles);
  sendJson(response, 200, { ...result, workspace });
}

async function handleWorkspaceMkdir(request, response) {
  const user = await requireSessionUser(request);
  const body = await readJsonBody(request);
  const result = await workspaceService.makeWorkspaceDirectory(user.userId, user.roles, body.path);
  const workspace = await workspaceService.getWorkspaceInfo(user.userId, user.roles);
  sendJson(response, 201, { ...result, workspace });
}

// ---------------------------------------------------------------------------
// Presence / feature usage heartbeat (workspace + all four Studios)
// ---------------------------------------------------------------------------

async function handlePresenceHeartbeat(request, response) {
  const user = await requireSessionUser(request);
  const body = await readJsonBody(request);
  let path = typeof body.path === "string" ? body.path : null;
  if (!path && typeof request.headers.referer === "string") {
    try {
      path = new URL(request.headers.referer).pathname;
    } catch {
      path = null;
    }
  }
  const result = await presenceService.heartbeat({
    userId: user.userId,
    feature: body.feature,
    path
  });
  sendJson(response, 200, { status: "ok", ...result });
}

// ---------------------------------------------------------------------------
// In-app notifications (storage quota alerts)
// ---------------------------------------------------------------------------

async function handleNotificationsList(request, response) {
  const user = await requireSessionUser(request);
  const [notifications, unread] = await Promise.all([
    notificationService.listForUser(user.userId, queryParam(request, "limit") || 20),
    notificationService.unreadCount(user.userId)
  ]);
  sendJson(response, 200, { notifications, unreadCount: unread });
}

async function handleNotificationsUnreadCount(request, response) {
  const user = await requireSessionUser(request);
  const unread = await notificationService.unreadCount(user.userId);
  sendJson(response, 200, { unreadCount: unread });
}

async function handleNotificationMarkRead(request, response) {
  const user = await requireSessionUser(request);
  const body = await readJsonBody(request);
  const notificationId = Number.parseInt(String(body.notificationId ?? ""), 10);
  if (!Number.isFinite(notificationId) || notificationId <= 0) {
    throw new ServiceError(400, "invalid_notification_id", "Mã thông báo không hợp lệ.");
  }
  const result = await notificationService.markRead(user.userId, notificationId);
  const unread = await notificationService.unreadCount(user.userId);
  sendJson(response, 200, { ...result, unreadCount: unread });
}

async function handleNotificationMarkAllRead(request, response) {
  const user = await requireSessionUser(request);
  const result = await notificationService.markAllRead(user.userId);
  sendJson(response, 200, { ...result, unreadCount: 0 });
}

// ---------------------------------------------------------------------------
// Cookie/consent ledger (public save, authenticated history)
// ---------------------------------------------------------------------------

async function handleConsentSave(request, response) {
  const ip = clientIp(request);
  enforceLimit(consentLimiter, `consent:${ip}`, "Quá nhiều yêu cầu cập nhật sự đồng ý. Vui lòng thử lại sau.");
  const body = await readJsonBody(request);
  const sessionUser = await resolveOAuthSessionUser(request);
  const result = await consentService.saveConsent({
    consentId: body.consentId,
    policyVersion: body.policyVersion,
    choices: body.choices,
    source: body.source,
    userId: sessionUser ? Number(sessionUser.userId) : null,
    ip,
    userAgent: requestUserAgent(request),
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, result);
}

async function handleConsentCurrent(request, response) {
  const user = await requireSessionUser(request);
  const result = await consentService.getConsentForUser(Number(user.userId));
  sendJson(response, 200, result);
}

// ---------------------------------------------------------------------------
// Personal data deletion requests (user self-service + admin review)
// ---------------------------------------------------------------------------

async function handleDeletionRequestCreate(request, response) {
  const ip = clientIp(request);
  enforceLimit(deletionLimiter, `deletion:${ip}`, "Quá nhiều yêu cầu xóa dữ liệu. Vui lòng thử lại sau.");
  const user = await requireSessionUser(request);
  const body = await readJsonBody(request);
  const result = await accountDeletionService.requestDeletion({
    userId: Number(user.userId),
    scope: body.scope,
    confirmUsername: body.confirmUsername,
    note: body.note,
    ip,
    userAgent: requestUserAgent(request),
    requestId: currentRequestId(request)
  });
  sendJson(response, result.status === "pending" ? 201 : 200, { request: result });
}

async function handleDeletionRequestsList(request, response) {
  const user = await requireSessionUser(request);
  const requests = await accountDeletionService.listUserRequests(Number(user.userId));
  sendJson(response, 200, { requests });
}

async function handleAdminDeletionRequestsList(request, response) {
  await requireAdminPermission(request, "admin.users.manage");
  const requests = await accountDeletionService.listAdminRequests({
    status: queryParam(request, "status") || "pending",
    limit: queryParam(request, "limit") || 60
  });
  sendJson(response, 200, { requests });
}

async function handleAdminDeletionRequestReview(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.users.manage");
  const ip = clientIp(request);
  const body = await readJsonBody(request);
  const requestId = Number.parseInt(String(body.requestId ?? ""), 10);
  if (!Number.isFinite(requestId) || requestId <= 0) {
    throw new ServiceError(400, "invalid_request_id", "Mã yêu cầu không hợp lệ.");
  }
  const result = await accountDeletionService.reviewRequest({
    requestId,
    action: body.action,
    note: body.note,
    actorUserId: Number(admin.userId),
    auditRequestId: currentRequestId(request),
    ip
  });
  sendJson(response, 200, { request: result });
}

// ---------------------------------------------------------------------------
// Separate admin portal API (/api/admin/*) with an admin-scoped cookie
// ---------------------------------------------------------------------------

async function handleAdminLogin(request, response) {
  assertAdminRequestHeader(request);
  const ip = clientIp(request);
  const body = await readJsonBody(request);
  const identifier = typeof body.identifier === "string" ? body.identifier.trim().toLowerCase() : "";
  enforceLimit(
    adminLoginLimiter,
    `admin|${ip}|${identifier}`,
    "Quá nhiều lần đăng nhập quản trị. Vui lòng thử lại sau.",
    { eventCode: "admin_login_rate_limited", route: "/api/admin/login", ip }
  );
  if (body.mfaCode || body.cscCode || body.mmdCode) {
    enforceLimit(mfaLimiter, `mfa:${ip}`, "Quá nhiều lần xác thực MFA. Vui lòng thử lại sau.", {
      eventCode: "admin_mfa_rate_limited",
      route: "/api/admin/login",
      ip
    });
  }
  const result = await authService.login({
    identifier: body.identifier,
    password: body.password,
    remember: false,
    ip,
    userAgent: requestUserAgent(request),
    portal: "admin",
    mfaCode: body.mfaCode,
    cscCode: body.cscCode,
    mmdCode: body.mmdCode,
    requestId: currentRequestId(request)
  });
  sendJson(
    response,
    200,
    {
      user: result.user,
      expiresInSeconds: result.expiresInSeconds,
      securityCard: await adminCardService.getStatus(result.user.userId)
    },
    {
      "Set-Cookie": [
        buildCookie(
          config.admin.sessionCookieName,
          result.sessionToken,
          result.expiresInSeconds,
          { path: "/api/admin", sameSite: "Strict" }
        )
      ]
    }
  );
}

async function handleAdminLogout(request, response) {
  assertAdminRequestHeader(request);
  const cookies = parseCookies(request.headers.cookie);
  await authService.logout(
    cookies[config.admin.sessionCookieName],
    "admin",
    clientIp(request),
    currentRequestId(request)
  );
  sendJson(
    response,
    200,
    { status: "signed_out" },
    {
      "Set-Cookie": [
        clearCookie(config.admin.sessionCookieName, { path: "/api/admin", sameSite: "Strict" })
      ]
    }
  );
}

async function handleAdminSession(request, response) {
  const admin = await requireAdmin(request);
  sendJson(response, 200, { user: admin });
}

async function handleAdminOverview(request, response) {
  await requireAdminPermission(request, "admin.overview.read");
  const overview = await adminService.getOverview();
  sendJson(response, 200, overview);
}

async function handleAdminUsers(request, response) {
  await requireAdminPermission(request, "admin.users.read");
  const users = await adminService.listUsers({ query: queryParam(request, "query") });
  sendJson(response, 200, { users });
}

async function handleAdminCreateUser(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.users.create");
  const body = await readJsonBody(request);
  const user = await adminService.createUser({
    username: body.username,
    email: body.email,
    password: body.password,
    displayName: body.displayName,
    actorUserId: admin.userId,
    requestId: currentRequestId(request),
    ip: clientIp(request)
  });
  sendJson(response, 201, { user });
}

async function handleAdminUserStatus(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.users.status");
  const body = await readJsonBody(request);
  const result = await adminService.setUserStatus({
    userId: parseUserId(body.userId),
    status: body.status,
    actorUserId: admin.userId,
    requestId: currentRequestId(request),
    ip: clientIp(request)
  });
  sendJson(response, 200, result);
}

async function handleAdminUserPassword(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.users.password");
  const body = await readJsonBody(request);
  const result = await adminService.resetUserPassword({
    userId: parseUserId(body.userId),
    password: body.password,
    actorUserId: admin.userId,
    requestId: currentRequestId(request),
    ip: clientIp(request)
  });
  sendJson(response, 200, result);
}

async function handleAdminUserQuota(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.users.quota");
  const body = await readJsonBody(request);
  const quotaBytes =
    body.quotaBytes !== undefined && body.quotaBytes !== null
      ? Number(body.quotaBytes)
      : Number(body.quotaMB) * 1024 * 1024;
  const result = await adminService.setUserQuota({
    userId: parseUserId(body.userId),
    quotaBytes,
    actorUserId: admin.userId,
    requestId: currentRequestId(request),
    ip: clientIp(request)
  });
  sendJson(response, 200, result);
}

async function handleAdminWorkspaceAction(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.workspaces.manage");
  const body = await readJsonBody(request);
  const userId = parseUserId(body.userId);
  const action = String(body.action || "");
  let workspace;
  if (action === "start") workspace = await workspaceService.startWorkspaceForUser(userId);
  else if (action === "stop") workspace = await workspaceService.stopWorkspaceForUser(userId);
  else if (action === "restart") workspace = await workspaceService.restartWorkspaceForUser(userId);
  else throw new ServiceError(400, "invalid_action", "Hành động workspace không hợp lệ.");
  await auditService.append({
    actorUserId: admin.userId,
    actionCode: `admin.workspace_${action}`,
    subjectType: "workspace",
    subjectId: userId,
    metadata: { userId, action },
    ip: clientIp(request),
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, { userId, action, workspace });
}

async function handleAdminAuditLogs(request, response) {
  await requireAdminPermission(request, "admin.audit.read");
  const logs = await adminService.listAuditLogs({ limit: queryParam(request, "limit") || 100 });
  sendJson(response, 200, { logs });
}

async function handleAdminMonitoring(request, response) {
  await requireAdminPermission(request, "admin.overview.read");
  const monitoring = await adminService.getMonitoring();
  sendJson(response, 200, monitoring);
}

async function handleAdminSecurityCenter(request, response) {
  const admin = await requireAdminPermission(request, "admin.security.read");
  const center = await adminService.getSecurityCenter(admin.userId);
  sendJson(response, 200, center);
}

async function handleAdminMfaStatus(request, response) {
  const admin = await requireAdminPermission(request, "admin.mfa.manage");
  const status = await mfaService.getStatus(admin.userId);
  sendJson(response, 200, status);
}

async function handleAdminUserActivity(request, response) {
  await requireAdminPermission(request, "admin.users.read");
  const activity = await adminService.getUserActivity({ userId: parseUserId(queryParam(request, "userId")) });
  sendJson(response, 200, activity);
}

async function handleAdminUserDelete(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.users.manage");
  const body = await readJsonBody(request);
  const result = await adminService.deleteUser({
    userId: parseUserId(body.userId),
    actorUserId: admin.userId,
    requestId: currentRequestId(request),
    ip: clientIp(request)
  });
  sendJson(response, 200, result);
}

async function handleAdminNotificationsList(request, response) {
  await requireAdminPermission(request, "admin.overview.read");
  const announcements = await adminService.listAdminNotifications({
    limit: queryParam(request, "limit") || 30
  });
  sendJson(response, 200, { announcements });
}

async function handleAdminNotificationSend(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.users.manage");
  const body = await readJsonBody(request);
  const result = await adminService.sendNotification({
    title: body.title,
    body: body.body,
    audience: body.audience === "user" ? "user" : "all",
    userId: body.userId,
    actorUserId: admin.userId,
    requestId: currentRequestId(request),
    ip: clientIp(request)
  });
  sendJson(response, 201, result);
}

async function handleAdminInsights(request, response) {
  await requireAdminPermission(request, "admin.overview.read");
  const insights = await adminService.getInsights();
  sendJson(response, 200, insights);
}

async function handleAdminSecurityEvents(request, response) {
  await requireAdminPermission(request, "admin.security.read");
  const events = await adminService.listSecurityEvents({
    limit: queryParam(request, "limit") || 100
  });
  sendJson(response, 200, { events });
}

async function handleAdminSecurityCardStatus(request, response) {
  const admin = await requireAdminPermission(request, "admin.mfa.manage");
  const status = await adminCardService.getStatus(admin.userId);
  sendJson(response, 200, status);
}

async function handleAdminSecurityCardIssue(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.mfa.manage");
  const ip = clientIp(request);
  enforceLimit(mfaLimiter, `card-issue:${ip}`, "Quá nhiều yêu cầu cấp thẻ bảo mật. Vui lòng thử lại sau.", {
    eventCode: "admin_card_issue_rate_limited",
    actorUserId: admin.userId,
    route: "/api/admin/security-card/issue",
    ip
  });
  const card = await adminCardService.issueCard(admin.userId);
  await auditService.append({
    actorUserId: admin.userId,
    actionCode: card.rotated ? "admin.security_card_rotated" : "admin.security_card_issued",
    subjectType: "user",
    subjectId: admin.userId,
    metadata: { cardMasked: adminCardService.maskCardUid(card.cardUid), rotated: card.rotated },
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, {
    card: { cardUid: card.cardUid, csc: card.csc, mmd: card.mmd, issuedAt: card.issuedAt },
    status: await adminCardService.getStatus(admin.userId),
    notice: "Thông tin thẻ chỉ hiển thị một lần. Hãy lưu lại an toàn."
  });
}

async function handleAdminMfaEnroll(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.mfa.manage");
  const ip = clientIp(request);
  enforceLimit(mfaLimiter, `mfa-enroll:${ip}`, "Quá nhiều yêu cầu thiết lập MFA. Vui lòng thử lại sau.");
  const enrollment = await mfaService.beginEnrollment(admin.userId);
  await auditService.append({
    actorUserId: admin.userId,
    actionCode: "admin.mfa_enrollment_started",
    subjectType: "user",
    subjectId: admin.userId,
    metadata: { issuer: config.mfa.issuer },
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, { secret: enrollment.secret, otpauthUri: enrollment.otpauthUri });
}

async function handleAdminMfaConfirm(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.mfa.manage");
  const body = await readJsonBody(request);
  const ip = clientIp(request);
  enforceLimit(mfaLimiter, `mfa-confirm:${ip}`, "Quá nhiều yêu cầu xác thực MFA. Vui lòng thử lại sau.");
  try {
    await mfaService.confirmEnrollment(admin.userId, body.code);
  } catch (error) {
    await auditService.append({
      actorUserId: admin.userId,
      actionCode: "admin.mfa_enrollment_failed",
      subjectType: "user",
      subjectId: admin.userId,
      metadata: { reason: error.code || "invalid" },
      ip,
      requestId: currentRequestId(request)
    });
    throw error;
  }
  await auditService.append({
    actorUserId: admin.userId,
    actionCode: "admin.mfa_enabled",
    subjectType: "user",
    subjectId: admin.userId,
    metadata: {},
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, { enabled: true });
}

async function handleAdminMfaDisable(request, response) {
  assertAdminRequestHeader(request);
  const admin = await requireAdminPermission(request, "admin.mfa.manage");
  const body = await readJsonBody(request);
  const ip = clientIp(request);
  enforceLimit(mfaLimiter, `mfa-disable:${ip}`, "Quá nhiều yêu cầu xác thực MFA. Vui lòng thử lại sau.");
  await mfaService.disable(admin.userId, body.code);
  await auditService.append({
    actorUserId: admin.userId,
    actionCode: "admin.mfa_disabled",
    subjectType: "user",
    subjectId: admin.userId,
    metadata: {},
    ip,
    requestId: currentRequestId(request)
  });
  sendJson(response, 200, { enabled: false });
}

const routes = [
  { method: "GET", path: "/api/health", handler: handleHealth },
  { method: "POST", path: "/api/auth/register", handler: handleRegister },
  { method: "POST", path: "/api/auth/verify-otp", handler: handleVerifySignupOtp },
  { method: "POST", path: "/api/auth/resend-otp", handler: handleResendSignupOtp },
  { method: "POST", path: "/api/auth/login", handler: handleLogin },
  { method: "POST", path: "/api/auth/logout", handler: handleLogout },
  { method: "GET", path: "/api/auth/session", handler: handleSession },
  { method: "POST", path: "/api/auth/password/forgot", handler: handlePasswordForgot },
  { method: "POST", path: "/api/auth/password/verify-otp", handler: handlePasswordVerifyOtp },
  { method: "POST", path: "/api/auth/password/reset", handler: handlePasswordReset },
  { method: "POST", path: "/api/auth/password/change", handler: handleChangePassword },
  { method: "POST", path: "/api/auth/token/refresh", handler: handleRefreshToken },
  { method: "GET", path: "/api/auth/sessions", handler: handleSessionList },
  { method: "POST", path: "/api/auth/sessions/revoke", handler: handleSessionRevoke },
  { method: "POST", path: "/api/auth/logout-all", handler: handleLogoutAll },
  { method: "GET", path: "/api/auth/oauth/providers", handler: handleOAuthProviders },
  { method: "GET", path: "/api/auth/linked-accounts", handler: handleLinkedAccounts },
  ...oauthService.ALLOWED_PROVIDERS.flatMap((provider) => [
    { method: "GET", path: `/api/auth/oauth/${provider}/start`, handler: oauthStartHandler(provider) },
    { method: "GET", path: `/api/auth/oauth/${provider}/callback`, handler: oauthCallbackHandler(provider) },
    { method: "POST", path: `/api/auth/oauth/${provider}/link`, handler: oauthLinkStartHandler(provider) },
    { method: "DELETE", path: `/api/auth/oauth/${provider}/link`, handler: oauthUnlinkHandler(provider) }
  ]),

  // User workspace (100 MB Docker container per normal account)
  { method: "GET", path: "/api/workspace", handler: handleWorkspaceInfo },
  { method: "GET", path: "/api/workspace/files", handler: handleWorkspaceFiles },
  { method: "GET", path: "/api/workspace/file", handler: handleWorkspaceFileDownload },
  { method: "PUT", path: "/api/workspace/file", handler: handleWorkspaceFileUpload },
  { method: "DELETE", path: "/api/workspace/file", handler: handleWorkspaceFileDelete },
  { method: "POST", path: "/api/workspace/mkdir", handler: handleWorkspaceMkdir },
  { method: "POST", path: "/api/presence/heartbeat", handler: handlePresenceHeartbeat },

  // In-app notifications (storage quota alerts)
  { method: "GET", path: "/api/notifications", handler: handleNotificationsList },
  { method: "GET", path: "/api/notifications/unread-count", handler: handleNotificationsUnreadCount },
  { method: "POST", path: "/api/notifications/read", handler: handleNotificationMarkRead },
  { method: "POST", path: "/api/notifications/read-all", handler: handleNotificationMarkAllRead },

  // Cookie consent ledger + personal data deletion workflow
  { method: "POST", path: "/api/consent", handler: handleConsentSave },
  { method: "GET", path: "/api/consent", handler: handleConsentCurrent },
  { method: "GET", path: "/api/account/deletion-requests", handler: handleDeletionRequestsList },
  { method: "POST", path: "/api/account/deletion-requests", handler: handleDeletionRequestCreate },

  // Separate admin portal
  { method: "POST", path: "/api/admin/login", handler: handleAdminLogin },
  { method: "POST", path: "/api/admin/logout", handler: handleAdminLogout },
  { method: "GET", path: "/api/admin/session", handler: handleAdminSession },
  { method: "GET", path: "/api/admin/overview", handler: handleAdminOverview },
  { method: "GET", path: "/api/admin/monitoring", handler: handleAdminMonitoring },
  { method: "GET", path: "/api/admin/security-center", handler: handleAdminSecurityCenter },
  { method: "GET", path: "/api/admin/audit-logs", handler: handleAdminAuditLogs },
  { method: "GET", path: "/api/admin/users", handler: handleAdminUsers },
  { method: "POST", path: "/api/admin/users", handler: handleAdminCreateUser },
  { method: "POST", path: "/api/admin/users/status", handler: handleAdminUserStatus },
  { method: "POST", path: "/api/admin/users/password", handler: handleAdminUserPassword },
  { method: "POST", path: "/api/admin/users/quota", handler: handleAdminUserQuota },
  { method: "GET", path: "/api/admin/users/activity", handler: handleAdminUserActivity },
  { method: "POST", path: "/api/admin/users/delete", handler: handleAdminUserDelete },
  { method: "GET", path: "/api/admin/deletion-requests", handler: handleAdminDeletionRequestsList },
  { method: "POST", path: "/api/admin/deletion-requests/review", handler: handleAdminDeletionRequestReview },
  { method: "POST", path: "/api/admin/workspaces/action", handler: handleAdminWorkspaceAction },
  { method: "GET", path: "/api/admin/notifications", handler: handleAdminNotificationsList },
  { method: "POST", path: "/api/admin/notifications", handler: handleAdminNotificationSend },
  { method: "GET", path: "/api/admin/insights", handler: handleAdminInsights },
  { method: "GET", path: "/api/admin/security-events", handler: handleAdminSecurityEvents },
  { method: "GET", path: "/api/admin/security-card/status", handler: handleAdminSecurityCardStatus },
  { method: "POST", path: "/api/admin/security-card/issue", handler: handleAdminSecurityCardIssue },
  { method: "GET", path: "/api/admin/mfa/status", handler: handleAdminMfaStatus },
  { method: "POST", path: "/api/admin/mfa/enroll", handler: handleAdminMfaEnroll },
  { method: "POST", path: "/api/admin/mfa/confirm", handler: handleAdminMfaConfirm },
  { method: "POST", path: "/api/admin/mfa/disable", handler: handleAdminMfaDisable }
];

const server = http.createServer((request, response) => {
  request.usadRequestId = crypto.randomUUID();
  response.setHeader("X-Request-Id", request.usadRequestId);

  let pathname = "/";
  try {
    pathname = new URL(request.url || "/", "http://127.0.0.1").pathname;
  } catch {
    sendJson(response, 400, { error: "invalid_request", message: "Đường dẫn không hợp lệ." });
    return;
  }

  try {
    assertSameOrigin(request);
  } catch (error) {
    sendJson(response, error.status || 403, {
      error: error.code || "cross_origin_request",
      message: error.message || "Yêu cầu khác nguồn đã bị từ chối."
    });
    return;
  }

  const route = routes.find(
    (candidate) => candidate.method === request.method && candidate.path === pathname
  );
  if (!route) {
    const methodMismatch = routes.some((candidate) => candidate.path === pathname);
    sendJson(response, methodMismatch ? 405 : 404, {
      error: methodMismatch ? "method_not_allowed" : "not_found",
      message: "Không tìm thấy API được yêu cầu."
    });
    return;
  }

  Promise.resolve(route.handler(request, response)).catch((error) => {
    if (response.headersSent) {
      response.end();
      return;
    }
    if (error instanceof ServiceError) {
      sendJson(response, error.status, {
        error: error.code,
        message: error.message,
        ...(error.details || {})
      });
      return;
    }
    console.error("[usad-backend] Unhandled error:", error);
    sendJson(response, 500, {
      error: "internal_error",
      message: "Máy chủ gặp lỗi. Vui lòng thử lại sau."
    });
  });
});

server.listen(config.api.port, config.api.host, () => {
  const target = config.db.socketPath
    ? `socket ${config.db.socketPath}`
    : `${config.db.host}:${config.db.port}`;
  console.log(
    `[usad-backend] Listening on http://${config.api.host}:${config.api.port} (MariaDB ${config.db.database} via ${target}, user ${config.db.user}, password ${config.db.password ? "set" : "empty"})`
  );
  db.query("SELECT 1 AS connected")
    .then(() => console.log("[usad-backend] Database connection OK"))
    .catch((error) => console.error("[usad-backend] Database connection failed:", error.message));
});

function shutdown(signal) {
  console.log(`[usad-backend] Received ${signal}, shutting down`);
  server.close(() => {
    db.closePool()
      .catch(() => {})
      .finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

module.exports = { server };

