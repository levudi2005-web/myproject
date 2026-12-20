"use strict";

// Administration service used only by the separate /admin/ portal.
// Admins manage normal user accounts and their Docker workspaces; admin
// accounts themselves never receive Docker workspaces.
const net = require("node:net");
const db = require("./db");
const { config } = require("./config");
const { ServiceError } = require("./errors");
const validation = require("./validation");
const { hashPassword } = require("./security");
const workspaceService = require("./workspace-service");
const auditService = require("./audit-service");
const mfaService = require("./mfa-service");
const monitoringService = require("./monitoring-service");
const presenceService = require("./presence-service");
const securityEventService = require("./security-event-service");
const adminCardService = require("./admin-card-service");

let geoip = null;
try {
  geoip = require("geoip-lite");
} catch {
  geoip = null;
}

const ADMIN_ROLES = new Set(["admin", "super_admin"]);
const ALLOWED_STATUS_CHANGES = new Set(["active", "suspended", "disabled"]);
const ONLINE_WINDOW_MS = presenceService.ONLINE_WINDOW_SECONDS * 1000;
const MULTI_SESSION_WINDOW_MS = 15 * 60 * 1000;
const FEATURE_LABELS = Object.freeze({
  workspace: "Không gian làm việc",
  database: "Database Studio",
  diagram: "Diagram Studio",
  vector: "Vector Studio",
  chart: "Chart Studio",
  notifications: "Thông báo",
  account: "Tài khoản"
});

function toMillis(value) {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isFinite(time) ? time : 0;
}

function isPrivateIp(ip) {
  if (!ip) return true;
  const clean = String(ip).replace(/^::ffff:/, "");
  if (clean === "::1" || clean === "127.0.0.1" || clean === "localhost") return true;
  if (net.isIPv4(clean)) {
    return (
      clean.startsWith("10.") ||
      clean.startsWith("192.168.") ||
      clean.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(clean)
    );
  }
  return Boolean(net.isIPv6(clean) && (clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("fe80")));
}

function geoForIp(ip) {
  const clean = String(ip || "").replace(/^::ffff:/, "");
  if (!clean || isPrivateIp(clean)) {
    return { country: null, region: null, city: null, timezone: null, label: "Nội bộ / Không xác định" };
  }
  if (!geoip || typeof geoip.lookup !== "function") {
    return { country: null, region: null, city: null, timezone: null, label: "Không xác định" };
  }
  try {
    const info = geoip.lookup(clean);
    if (!info) return { country: null, region: null, city: null, timezone: null, label: "Không xác định" };
    const parts = [info.city, info.region, info.country].filter(Boolean);
    return {
      country: info.country || null,
      region: info.region || null,
      city: info.city || null,
      timezone: info.timezone || null,
      label: parts.length ? parts.join(", ") : "Không xác định"
    };
  } catch {
    return { country: null, region: null, city: null, timezone: null, label: "Không xác định" };
  }
}

function describeUserAgent(userAgent) {
  const ua = String(userAgent || "");
  if (!ua) return { browser: "Không xác định", os: "Không xác định", device: "Không xác định" };
  let browser = "Trình duyệt khác";
  const edge = ua.match(/Edg(?:e|A|iOS)?\/([\d.]+)/);
  const opera = ua.match(/OPR\/([\d.]+)/);
  const chrome = ua.match(/Chrome\/([\d.]+)/);
  const firefox = ua.match(/Firefox\/([\d.]+)/);
  const safari = ua.match(/Version\/([\d.]+).*Safari/);
  if (edge) browser = `Edge ${edge[1].split(".")[0]}`;
  else if (opera) browser = `Opera ${opera[1].split(".")[0]}`;
  else if (firefox) browser = `Firefox ${firefox[1].split(".")[0]}`;
  else if (chrome) browser = `Chrome ${chrome[1].split(".")[0]}`;
  else if (safari) browser = `Safari ${safari[1].split(".")[0]}`;
  else if (/curl/i.test(ua)) browser = "curl";
  else if (/node/i.test(ua)) browser = "Node.js";
  let osName = "Hệ điều hành khác";
  if (/Windows NT 10/.test(ua)) osName = "Windows";
  else if (/Windows NT/.test(ua)) osName = "Windows";
  else if (/iPhone|iPad|iPod/.test(ua)) osName = "iOS";
  else if (/Android/.test(ua)) osName = "Android";
  else if (/Mac OS X/.test(ua)) osName = "macOS";
  else if (/Linux/.test(ua)) osName = "Linux";
  const device = /iPad|Tablet/i.test(ua)
    ? "Máy tính bảng"
    : /Mobi|iPhone|Android/i.test(ua)
      ? "Điện thoại"
      : /curl|node/i.test(ua)
        ? "API"
        : "Máy tính";
  return { browser, os: osName, device };
}

function labelBrowser(session) {
  const parsed = describeUserAgent(session.user_agent || session.userAgent);
  return `${parsed.browser} · ${parsed.os}`;
}

function maskEmail(email) {
  const value = String(email || "").trim();
  if (!value) return "";
  const at = value.indexOf("@");
  if (at <= 0) return "***";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(1, local.length - visible.length))}@${domain}`;
}

function hasAdminRole(roles) {
  return Array.isArray(roles) && roles.some((role) => ADMIN_ROLES.has(role));
}

function parseRoles(value) {
  if (!value) return [];
  return String(value)
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
}

function isDuplicateKeyError(error) {
  return Boolean(error) && (error.errno === 1062 || error.code === "ER_DUP_ENTRY");
}

async function getRolesForUser(connection, userId) {
  const rows = await connection.query(
    "SELECT role_code FROM user_roles WHERE user_id = ? AND revoked_at IS NULL",
    [userId]
  );
  return rows.map((row) => row.role_code);
}

async function listUsers({ query = "" } = {}) {
  const term = String(query || "").trim();
  const like = `%${term}%`;
  const rows = await db.query(
    `SELECT u.user_id, u.username, u.email, u.status_code, u.email_verified_at, u.created_at,
            p.display_name,
            (SELECT GROUP_CONCAT(ur.role_code ORDER BY ur.role_code)
               FROM user_roles ur
              WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL) AS role_codes,
            (SELECT MAX(le.occurred_at)
               FROM login_events le
              WHERE le.user_id = u.user_id AND le.outcome_code = 'success') AS last_login_at
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.user_id
      WHERE u.deleted_at IS NULL
        AND (? = '' OR u.username LIKE ? OR p.display_name LIKE ?)
      ORDER BY u.user_id ASC`,
    [term, like, like]
  );
  const userIds = rows.map((row) => Number(row.user_id));
  const [sessionRows, featureMap] = await Promise.all([
    db.query(
      `SELECT session_id, user_id, session_scope, INET6_NTOA(ip_address) AS ip_address,
              user_agent, created_at, last_seen_at, expires_at
         FROM auth_sessions
        WHERE revoked_at IS NULL AND expires_at > NOW(6)
        ORDER BY last_seen_at DESC
        LIMIT 1000`
    ),
    presenceService.usageByUser(userIds)
  ]);
  const sessionsByUser = new Map();
  for (const row of sessionRows) {
    const userId = Number(row.user_id);
    if (!sessionsByUser.has(userId)) sessionsByUser.set(userId, []);
    sessionsByUser.get(userId).push(row);
  }

  const now = Date.now();
  const rolesByUser = new Map(rows.map((row) => [Number(row.user_id), parseRoles(row.role_codes)]));
  const workspaceByUser = new Map();
  await Promise.all(
    rows.map(async (row) => {
      const userId = Number(row.user_id);
      const roles = rolesByUser.get(userId) || [];
      workspaceByUser.set(userId, await workspaceService.workspaceSnapshot(userId, roles).catch(() => null));
    })
  );
  const users = [];
  for (const row of rows) {
    const userId = Number(row.user_id);
    const roles = rolesByUser.get(userId) || [];
    const isAdmin = hasAdminRole(roles);
    const workspace = workspaceByUser.get(userId) || { usesDocker: false, status: "not_provisioned" };
    const featureRows = featureMap.get(userId) || [];
    const sessionList = (sessionsByUser.get(userId) || []).map((session) => {
      const parsedUa = describeUserAgent(session.user_agent);
      const ipAddress = session.ip_address || null;
      return {
        sessionId: Number(session.session_id),
        scope: session.session_scope,
        ipAddress,
        location: geoForIp(ipAddress),
        browser: `${parsedUa.browser} · ${parsedUa.os}`,
        device: parsedUa.device,
        createdAt: session.created_at,
        lastSeenAt: session.last_seen_at,
        expiresAt: session.expires_at,
        activeRecently: now - toMillis(session.last_seen_at) <= MULTI_SESSION_WINDOW_MS
      };
    });
    const recentSessions = sessionList.filter((session) => session.activeRecently);
    const distinctIps = new Set(recentSessions.map((session) => session.ipAddress).filter(Boolean));
    const latestFeature = featureRows.find((item) => now - toMillis(item.lastSeenAt) <= ONLINE_WINDOW_MS) || null;
    const lastSeenMillis = Math.max(
      ...sessionList.map((session) => toMillis(session.lastSeenAt)),
      ...featureRows.map((item) => toMillis(item.lastSeenAt)),
      0
    );
    const online = lastSeenMillis > 0 && now - lastSeenMillis <= ONLINE_WINDOW_MS;
    const sessionSeconds = sessionList.reduce(
      (sum, session) => sum + Math.max(0, (toMillis(session.lastSeenAt) - toMillis(session.createdAt)) / 1000),
      0
    );
    const featureSeconds = featureRows.reduce((sum, item) => sum + item.totalSeconds, 0);
    const warnings = [];
    if (distinctIps.size > 1) {
      warnings.push({ code: "multi_location", label: "Đăng nhập từ nhiều IP/vị trí" });
    }
    if (workspace && workspace.usesDocker !== false && (workspace.usedPercent || 0) >= 80) {
      warnings.push({ code: "quota_high", label: `Dung lượng ${workspace.usedPercent}%` });
    }
    const lastSession = sessionList[0] || null;
    users.push({
      userId,
      username: row.username,
      emailMasked: maskEmail(row.email),
      displayName: row.display_name || row.username,
      statusCode: row.status_code,
      emailVerifiedAt: row.email_verified_at,
      createdAt: row.created_at,
      lastLoginAt: row.last_login_at,
      roles,
      isAdmin,
      workspace,
      online,
      lastSeenAt: lastSeenMillis ? new Date(lastSeenMillis).toISOString() : null,
      activeSessions: recentSessions.length,
      totalActiveSessions: sessionList.length,
      currentFeature: latestFeature ? latestFeature.feature : null,
      currentFeatureLabel: latestFeature ? FEATURE_LABELS[latestFeature.feature] || latestFeature.feature : null,
      currentPath: latestFeature ? latestFeature.path : null,
      usageSeconds: Math.round(Math.max(sessionSeconds, featureSeconds)),
      featureUsage: featureRows,
      sessions: sessionList.slice(0, 8),
      lastIp: lastSession ? lastSession.ipAddress : null,
      lastLocation: lastSession ? lastSession.location.label : "—",
      lastBrowser: lastSession ? lastSession.browser : "—",
      warnings,
      warning: warnings.length > 0
    });
  }
  return users;
}

async function getOverview() {
  const [runtime, users, host, auditChain, loginFailures, cardRows, recentLoginRows] = await Promise.all([
    workspaceService.runtimeStatus(),
    listUsers(),
    monitoringService.snapshot(),
    auditService.verifyChain(),
    securityEventService.countRecentFailures(15),
    db.query("SELECT COUNT(*) AS cards FROM admin_security_cards"),
    db.query(
      `SELECT le.login_event_id, le.identifier_attempted, le.outcome_code, le.occurred_at,
              INET6_NTOA(le.ip_address) AS ip_address, le.user_agent, u.username
         FROM login_events le
         LEFT JOIN users u ON u.user_id = le.user_id
        ORDER BY le.login_event_id DESC
        LIMIT 30`
    )
  ]);
  const normalUsers = users.filter((user) => !user.isAdmin);
  const activeUsers = users.filter((user) => user.statusCode === "active");
  const workspaces = normalUsers.map((user) => user.workspace).filter(Boolean);
  const running = workspaces.filter((workspace) => workspace.running).length;
  const provisioned = workspaces.filter((workspace) => workspace.provisioned).length;
  const errorCount = workspaces.filter((workspace) => workspace.status === "error").length;
  const totalUsedBytes = workspaces.reduce((sum, workspace) => sum + (workspace.usedBytes || 0), 0);
  const totalQuotaBytes = workspaces.reduce(
    (sum, workspace) => sum + (workspace.quotaBytes || 0),
    0
  );
  const totalStoragePoolBytes = runtime.totalQuotaBytes;
  const recentLogins = recentLoginRows.map((event) => {
    const ua = describeUserAgent(event.user_agent);
    return {
      id: Number(event.login_event_id),
      identifier: event.identifier_attempted,
      username: event.username,
      outcome: event.outcome_code,
      occurredAt: event.occurred_at,
      ipAddress: event.ip_address,
      browser: `${ua.browser} · ${ua.os}`,
      location: geoForIp(event.ip_address).label
    };
  });

  const alerts = [...(host.alerts || [])].map((alert) => ({ ...alert, source: "host" }));
  for (const user of normalUsers) {
    if (!user.warning) continue;
    for (const warning of user.warnings) {
      alerts.push({
        code: `user_${warning.code}`,
        severity: warning.code === "quota_high" ? "warning" : "warning",
        source: "user",
        title: `${user.displayName || user.username}: ${warning.label}`,
        message:
          warning.code === "multi_location"
            ? `Tài khoản đang có ${user.activeSessions} phiên từ nhiều IP khác nhau.`
            : warning.label,
        userId: user.userId,
        username: user.username
      });
    }
  }
  if (loginFailures.failed >= 10) {
    alerts.push({
      code: "login_failures",
      severity: loginFailures.failed >= 30 ? "critical" : "warning",
      source: "security",
      title: "Dấu hiệu dò mật khẩu",
      message: `${loginFailures.failed} lần đăng nhập thất bại trong ${loginFailures.windowMinutes} phút từ ${loginFailures.sourceIps} IP.`,
      failed: loginFailures.failed
    });
  }
  if (!auditChain.valid) {
    alerts.push({
      code: "audit_chain_invalid",
      severity: "critical",
      source: "security",
      title: "Chuỗi audit bị sai lệch",
      message: auditChain.brokenAt ? `Phát hiện sai lệch tại bản ghi #${auditChain.brokenAt}.` : "Chuỗi hash không khớp head.",
      brokenAt: auditChain.brokenAt
    });
  }
  if (config.otp.devMode) {
    alerts.push({
      code: "otp_dev_mode",
      severity: "warning",
      source: "security",
      title: "OTP đang ở chế độ phát triển",
      message: "Mã OTP có thể bị lộ trong phản hồi API. Hãy tắt USAD_OTP_DEV_MODE khi đưa vào sử dụng thật.",
      percent: 0
    });
  }
  const cardCount = Number(cardRows[0]?.cards) || 0;
  if (cardCount === 0) {
    alerts.push({
      code: "admin_card_missing",
      severity: "warning",
      source: "security",
      title: "Chưa phát hành thẻ bảo mật quản trị",
      message: "Hãy phát hành thẻ CSC/MMD trong mục Bảo mật để bảo vệ cổng /admin/.",
      percent: 0
    });
  }
  const poolUsedPercent =
    totalStoragePoolBytes > 0
      ? Math.round((totalUsedBytes / totalStoragePoolBytes) * 1000) / 10
      : 0;
  if (poolUsedPercent >= 80) {
    alerts.push({
      code: "storage_pool_high",
      severity: poolUsedPercent >= 90 ? "critical" : "warning",
      source: "storage",
      title: "Kho 20 GB sắp đầy",
      message: `Tổng dung lượng người dùng đã dùng ${poolUsedPercent}% kho dùng chung.`,
      percent: poolUsedPercent
    });
  }

  return {
    runtime,
    monitoring: host,
    alerts,
    runtimeMeta: {
      dockerAvailable: runtime.available,
      imagePresent: runtime.imagePresent,
      memoryLimit: runtime.memoryLimit
    },
    storage: {
      totalPoolBytes: totalStoragePoolBytes,
      allocatedBytes: totalQuotaBytes,
      usedBytes: totalUsedBytes,
      allocatedPercent:
        totalStoragePoolBytes > 0
          ? Math.round((totalQuotaBytes / totalStoragePoolBytes) * 1000) / 10
          : 0,
      usedPercent:
        totalQuotaBytes > 0 ? Math.round((totalUsedBytes / totalQuotaBytes) * 1000) / 10 : 0,
      poolUsedPercent,
      alertThresholds: config.workspace.quotaAlertThresholds
    },
    stats: {
      totalUsers: users.length,
      activeUsers: activeUsers.length,
      onlineUsers: users.filter((user) => user.online).length,
      normalUsers: normalUsers.length,
      adminUsers: users.length - normalUsers.length,
      workspacesProvisioned: provisioned,
      workspacesRunning: running,
      workspacesError: errorCount,
      totalUsedBytes,
      totalQuotaBytes,
      quotaBytesPerUser: config.workspace.quotaBytes,
      warningUsers: normalUsers.filter((user) => user.warning).length
    },
    auditChain,
    loginFailures,
    users,
    recentLogins
  };
}

async function createUser({ username, email, password, displayName, actorUserId, requestId, ip }) {
  const cleanUsername = validation.normalizeUsername(username);
  const cleanEmail = validation.normalizeEmail(email);
  const usernameError = validation.validateUsername(cleanUsername);
  if (usernameError) throw new ServiceError(400, "invalid_username", usernameError);
  const emailError = validation.validateEmail(cleanEmail);
  if (emailError) throw new ServiceError(400, "invalid_email", emailError);
  const passwordError = validation.validatePassword(password);
  if (passwordError) throw new ServiceError(400, "weak_password", passwordError);
  const cleanDisplayName = String(displayName || cleanUsername).trim().slice(0, 120) || cleanUsername;
  const passwordHash = await hashPassword(password);

  let userId;
  try {
    userId = await db.withTransaction(async (connection) => {
      const existing = await connection.query(
        "SELECT user_id FROM users WHERE username = ? OR email = ? LIMIT 1",
        [cleanUsername, cleanEmail]
      );
      if (existing.length) {
        throw new ServiceError(409, "account_conflict", "Tên đăng nhập hoặc email đã được sử dụng.");
      }
      const roleRows = await connection.query(
        "SELECT role_code FROM roles WHERE role_code = 'user' AND is_active = 1 LIMIT 1"
      );
      if (!roleRows.length) {
        throw new ServiceError(500, "role_missing", "Vai trò user chưa được cấu hình.");
      }
      const result = await connection.query(
        "INSERT INTO users (username, email, status_code, email_verified_at) VALUES (?, ?, 'active', NOW(6))",
        [cleanUsername, cleanEmail]
      );
      const newUserId = Number(result.insertId);
      await connection.query(
        "INSERT INTO user_profiles (user_id, display_name) VALUES (?, ?)",
        [newUserId, cleanDisplayName]
      );
      await connection.query(
        "INSERT INTO user_credentials (user_id, password_hash, password_changed_at) VALUES (?, ?, NOW(6))",
        [newUserId, passwordHash]
      );
      await connection.query(
        "INSERT INTO user_roles (user_id, role_code, granted_by_user_id) VALUES (?, 'user', ?)",
        [newUserId, actorUserId || null]
      );
      const policies = await connection.query(
        `SELECT policy_type, policy_version_id
           FROM policy_versions current_policy
          WHERE policy_type IN ('terms', 'privacy', 'cookies')
            AND policy_version_id = (
              SELECT MAX(policy_version_id) FROM policy_versions
               WHERE policy_type = current_policy.policy_type
            )`
      );
      for (const policy of policies) {
        await connection.query(
          "INSERT INTO user_policy_acceptances (user_id, policy_version_id, source_ip, user_agent) VALUES (?, ?, NULL, ?)",
          [newUserId, Number(policy.policy_version_id), "server/admin-service"]
        );
      }
      await auditService.append(
        {
          actorUserId: actorUserId || null,
          actionCode: "admin.user_created",
          subjectType: "user",
          subjectId: newUserId,
          metadata: {
            username: cleanUsername,
            role: "user",
            workspace: "docker-ext4",
            quotaBytes: config.workspace.quotaBytes
          },
          ip,
          requestId
        },
        connection
      );
      return newUserId;
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ServiceError(409, "account_conflict", "Tên đăng nhập hoặc email đã được sử dụng.");
    }
    throw error;
  }

  let workspace;
  try {
    await workspaceService.ensureWorkspace(userId, ["user"]);
    workspace = await workspaceService.getWorkspaceInfo(userId, ["user"]);
  } catch (error) {
    workspace = {
      usesDocker: true,
      status: "error",
      lastError: error.message,
      quotaBytes: config.workspace.quotaBytes,
      usedBytes: 0
    };
  }
  return {
    userId,
    username: cleanUsername,
    emailMasked: maskEmail(cleanEmail),
    displayName: cleanDisplayName,
    statusCode: "active",
    roles: ["user"],
    workspace
  };
}

async function loadManagedTarget(connection, userId) {
  const rows = await connection.query(
    "SELECT user_id, username, status_code FROM users WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [userId]
  );
  if (!rows.length) throw new ServiceError(404, "user_not_found", "Không tìm thấy tài khoản.");
  const roles = await getRolesForUser(connection, userId);
  if (hasAdminRole(roles)) {
    throw new ServiceError(
      400,
      "admin_target_forbidden",
      "Không thể thay đổi tài khoản quản trị từ cổng quản trị này."
    );
  }
  return rows[0];
}

async function revokeUserSessions(connection, userId) {
  await connection.query(
    "UPDATE auth_sessions SET revoked_at = NOW(6) WHERE user_id = ? AND revoked_at IS NULL",
    [userId]
  );
  await connection.query(
    "UPDATE remembered_devices SET revoked_at = NOW(6) WHERE user_id = ? AND revoked_at IS NULL",
    [userId]
  );
}

async function setUserStatus({ userId, status, actorUserId, requestId, ip }) {
  const cleanStatus = String(status || "").trim();
  if (!ALLOWED_STATUS_CHANGES.has(cleanStatus)) {
    throw new ServiceError(400, "invalid_status", "Trạng thái tài khoản không hợp lệ.");
  }
  const target = await db.withTransaction(async (connection) => {
    const user = await loadManagedTarget(connection, userId);
    await connection.query("UPDATE users SET status_code = ? WHERE user_id = ?", [
      cleanStatus,
      userId
    ]);
    if (cleanStatus !== "active") await revokeUserSessions(connection, userId);
    await auditService.append(
      {
        actorUserId: actorUserId || null,
        actionCode: "admin.user_status_changed",
        subjectType: "user",
        subjectId: userId,
        metadata: { from: user.status_code, to: cleanStatus },
        ip,
        requestId
      },
      connection
    );
    return user;
  });

  let workspace = null;
  if (cleanStatus === "active") {
    try {
      workspace = await workspaceService.startWorkspaceForUser(userId);
    } catch (error) {
      workspace = { status: "error", lastError: error.message };
    }
  } else {
    try {
      workspace = await workspaceService.stopWorkspaceForUser(userId);
    } catch (error) {
      workspace = { status: "error", lastError: error.message };
    }
  }
  return {
    userId: Number(userId),
    previousStatus: target.status_code,
    statusCode: cleanStatus,
    workspace
  };
}

async function resetUserPassword({ userId, password, actorUserId, requestId, ip }) {
  const passwordError = validation.validatePassword(password);
  if (passwordError) throw new ServiceError(400, "weak_password", passwordError);
  const passwordHash = await hashPassword(password);
  const target = await db.withTransaction(async (connection) => {
    const user = await loadManagedTarget(connection, userId);
    await connection.query(
      "UPDATE user_credentials SET password_hash = ?, password_changed_at = NOW(6), must_reset_password = 0 WHERE user_id = ?",
      [passwordHash, userId]
    );
    await revokeUserSessions(connection, userId);
    await auditService.append(
      {
        actorUserId: actorUserId || null,
        actionCode: "admin.user_password_reset",
        subjectType: "user",
        subjectId: userId,
        metadata: {},
        ip,
        requestId
      },
      connection
    );
    return user;
  });
  return {
    userId: Number(userId),
    username: target.username,
    passwordReset: true,
    sessionsRevoked: true
  };
}

async function setUserQuota({ userId, quotaBytes, actorUserId, requestId, ip }) {
  const target = await db.withTransaction((connection) => loadManagedTarget(connection, userId));
  const before = await workspaceService.workspaceSnapshot(userId);
  const previousQuotaBytes = before ? Number(before.quotaBytes) : config.workspace.quotaBytes;
  const result = await workspaceService.setWorkspaceQuota(userId, quotaBytes, actorUserId);
  await auditService.append({
    actorUserId: actorUserId || null,
    actionCode: "admin.user_quota_changed",
    subjectType: "user",
    subjectId: Number(userId),
    metadata: {
      username: target.username,
      fromBytes: previousQuotaBytes,
      toBytes: Number(quotaBytes),
      imageResized: Boolean(result.resized)
    },
    ip,
    requestId
  });
  return {
    userId: Number(userId),
    quotaBytes: Number(quotaBytes),
    previousQuotaBytes,
    resized: Boolean(result.resized),
    workspace: result.workspace
  };
}

async function deleteUser({ userId, actorUserId, requestId, ip }) {
  const result = await db.withTransaction(async (connection) => {
    const user = await loadManagedTarget(connection, userId);
    const beforeRoles = await getRolesForUser(connection, userId);
    const workspaceRows = await connection.query(
      "SELECT * FROM user_workspaces WHERE user_id = ? LIMIT 1",
      [userId]
    );
    const workspaceRow = workspaceRows[0] || null;
    await connection.query(
      "UPDATE users SET status_code = 'disabled', deleted_at = NOW(6) WHERE user_id = ?",
      [userId]
    );
    await connection.query("DELETE FROM user_workspaces WHERE user_id = ?", [userId]);
    await revokeUserSessions(connection, userId);
    await auditService.append(
      {
        actorUserId: actorUserId || null,
        actionCode: "admin.user_deleted",
        subjectType: "user",
        subjectId: userId,
        metadata: {
          username: user.username,
          previousStatus: user.status_code,
          roles: beforeRoles,
          mode: "soft_delete",
          workspacePurged: Boolean(workspaceRow)
        },
        ip,
        requestId
      },
      connection
    );
    return { user, workspaceRow };
  });
  let workspace = { purged: false };
  if (result.workspaceRow) {
    try {
      workspace = await workspaceService.purgeWorkspaceResources(result.workspaceRow);
    } catch (error) {
      workspace = { purged: false, error: error.message };
    }
  }
  return {
    userId: Number(userId),
    username: result.user.username,
    deleted: true,
    mode: "soft_delete",
    sessionsRevoked: true,
    workspace
  };
}

async function sendNotification({ title, body, audience = "all", userId = null, actorUserId, requestId, ip }) {
  const cleanTitle = String(title || "").trim().slice(0, 200);
  const cleanBody = String(body || "").trim().slice(0, 5000);
  if (cleanTitle.length < 3) {
    throw new ServiceError(400, "invalid_title", "Tiêu đề thông báo cần ít nhất 3 ký tự.");
  }
  if (cleanBody.length < 1) {
    throw new ServiceError(400, "invalid_body", "Nội dung thông báo không được để trống.");
  }
  const targetUserId = audience === "user" ? Number(userId) : null;
  if (audience === "user" && (!Number.isInteger(targetUserId) || targetUserId <= 0)) {
    throw new ServiceError(400, "invalid_user_id", "Mã tài khoản không hợp lệ.");
  }
  return db.withTransaction(async (connection) => {
    await connection.query(
      "INSERT IGNORE INTO notification_types (notification_type_code, display_name, is_active) VALUES ('admin_message', 'Thông báo từ quản trị viên', 1)"
    );
    let recipients = [];
    if (targetUserId) {
      await loadManagedTarget(connection, targetUserId);
      recipients = [targetUserId];
    } else {
      const rows = await connection.query(
        `SELECT u.user_id
           FROM users u
          WHERE u.deleted_at IS NULL
            AND u.status_code = 'active'
            AND NOT EXISTS (
              SELECT 1 FROM user_roles ur
               WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL
                 AND ur.role_code IN ('admin', 'super_admin')
            )
          ORDER BY u.user_id ASC`
      );
      recipients = rows.map((row) => Number(row.user_id));
    }
    const announcement = await connection.query(
      `INSERT INTO announcements (title, body_text, status_code, starts_at, created_by_user_id)
       VALUES (?, ?, 'published', NOW(6), ?)`,
      [cleanTitle, cleanBody, actorUserId || null]
    );
    const announcementId = Number(announcement.insertId);
    const payload = JSON.stringify({ announcementId, sender: "admin" });
    for (const recipientId of recipients) {
      await connection.query(
        `INSERT INTO notifications
           (recipient_user_id, notification_type_code, title, body_text, payload_json)
         VALUES (?, 'admin_message', ?, ?, ?)`,
        [recipientId, cleanTitle, cleanBody, payload]
      );
    }
    await auditService.append(
      {
        actorUserId: actorUserId || null,
        actionCode: "admin.notification_sent",
        subjectType: "announcement",
        subjectId: announcementId,
        metadata: {
          title: cleanTitle,
          audience: targetUserId ? "user" : "all",
          targetUserId,
          recipients: recipients.length
        },
        ip,
        requestId
      },
      connection
    );
    return {
      announcementId,
      audience: targetUserId ? "user" : "all",
      targetUserId,
      recipients: recipients.length
    };
  });
}

async function listAdminNotifications({ limit = 20 } = {}) {
  const safeLimit = Math.max(1, Math.min(100, Number.parseInt(limit, 10) || 20));
  const rows = await db.query(
    `SELECT a.announcement_id, a.title, a.body_text, a.status_code, a.created_at, a.created_by_user_id,
            u.username AS created_by_username
       FROM announcements a
       LEFT JOIN users u ON u.user_id = a.created_by_user_id
      WHERE a.status_code = 'published'
      ORDER BY a.announcement_id DESC
      LIMIT ${safeLimit}`
  );
  return rows.map((row) => ({
    announcementId: Number(row.announcement_id),
    title: row.title,
    body: row.body_text,
    statusCode: row.status_code,
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id ? Number(row.created_by_user_id) : null,
    createdByUsername: row.created_by_username || "admin"
  }));
}

async function getActivitySeries({ hours = 24 } = {}) {
  const count = Math.max(1, Math.min(168, Number.parseInt(hours, 10) || 24));
  const rows = await db.query(
    `SELECT DATE_FORMAT(occurred_at, '%Y-%m-%d %H:00:00') AS bucket,
            COALESCE(SUM(outcome_code = 'success'), 0) AS successes,
            COALESCE(SUM(outcome_code <> 'success'), 0) AS failures
       FROM login_events
      WHERE occurred_at > NOW(6) - INTERVAL ${count} HOUR
      GROUP BY bucket`
  );
  const map = new Map(rows.map((row) => [row.bucket, row]));
  const formatBucket = (date) => {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:00:00`;
  };
  const end = new Date();
  end.setMinutes(0, 0, 0);
  const series = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(end.getTime() - offset * 3600 * 1000);
    const key = formatBucket(date);
    const row = map.get(key);
    series.push({
      bucket: key,
      label: `${String(date.getHours()).padStart(2, "0")}:00`,
      successes: row ? Number(row.successes) || 0 : 0,
      failures: row ? Number(row.failures) || 0 : 0
    });
  }
  return series;
}

async function getInsights() {
  const [activitySeries, featureStats, auditActions, loginOutcomes, securityStats] = await Promise.all([
    getActivitySeries({ hours: 24 }),
    presenceService.featureStats(),
    db.query(
      `SELECT action_code, COUNT(*) AS total
         FROM audit_logs
        WHERE occurred_at > NOW(6) - INTERVAL 30 DAY
        GROUP BY action_code
        ORDER BY total DESC
        LIMIT 20`
    ),
    db.query(
      `SELECT outcome_code, COUNT(*) AS total
         FROM login_events
        WHERE occurred_at > NOW(6) - INTERVAL 7 DAY
        GROUP BY outcome_code
        ORDER BY total DESC`
    ),
    db.query(
      `SELECT event_code, COUNT(*) AS total, MAX(occurred_at) AS last_at
         FROM security_events
        WHERE occurred_at > NOW(6) - INTERVAL 7 DAY
        GROUP BY event_code
        ORDER BY total DESC
        LIMIT 20`
    )
  ]);
  return {
    activitySeries,
    featureStats: featureStats.map((item) => ({
      ...item,
      label: FEATURE_LABELS[item.feature] || item.feature,
      totalMinutes: Math.round(item.totalSeconds / 60)
    })),
    auditActions: auditActions.map((row) => ({ actionCode: row.action_code, total: Number(row.total) || 0 })),
    loginOutcomes: loginOutcomes.map((row) => ({ outcome: row.outcome_code, total: Number(row.total) || 0 })),
    securityStats: securityStats.map((row) => ({
      eventCode: row.event_code,
      total: Number(row.total) || 0,
      lastAt: row.last_at
    })),
    flow: [
      { id: "auth", label: "Xác thực", note: "Đăng nhập / OAuth / thẻ bảo mật", next: ["workspace"] },
      { id: "workspace", label: "Workspace", note: "Tổng quan, tệp, hạn mức 20 GB", next: ["database", "diagram", "vector", "chart"] },
      { id: "database", label: "Database Studio", note: "ERD · SQL · 6 DBMS", next: ["storage"] },
      { id: "diagram", label: "Diagram Studio", note: "Flowchart · UML · connector", next: ["storage"] },
      { id: "vector", label: "Vector Studio", note: "SVG · boolean · layer", next: ["storage"] },
      { id: "chart", label: "Chart Studio", note: "Dữ liệu · biểu đồ · dashboard", next: ["storage"] },
      { id: "storage", label: "Lưu trữ & Audit", note: "Docker ext4 · audit chain bất biến", next: [] }
    ],
    generatedAt: new Date()
  };
}

async function getUserActivity({ userId }) {
  const targetId = Number(userId);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    throw new ServiceError(400, "invalid_user_id", "Mã tài khoản không hợp lệ.");
  }
  const userRows = await db.query(
    `SELECT u.user_id, u.username, u.email, u.status_code, u.created_at, p.display_name
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.user_id
      WHERE u.user_id = ? AND u.deleted_at IS NULL
      LIMIT 1`,
    [targetId]
  );
  if (!userRows.length) throw new ServiceError(404, "user_not_found", "Không tìm thấy tài khoản.");
  const [sessionRows, loginRows, featureMap, securityRows, auditRows] = await Promise.all([
    db.query(
      `SELECT session_id, session_scope, INET6_NTOA(ip_address) AS ip_address, user_agent,
              created_at, last_seen_at, expires_at
         FROM auth_sessions
        WHERE user_id = ? AND revoked_at IS NULL AND expires_at > NOW(6)
        ORDER BY last_seen_at DESC
        LIMIT 30`,
      [targetId]
    ),
    db.query(
      `SELECT login_event_id, identifier_attempted, outcome_code, INET6_NTOA(ip_address) AS ip_address,
              user_agent, occurred_at
         FROM login_events
        WHERE user_id = ?
        ORDER BY login_event_id DESC
        LIMIT 30`,
      [targetId]
    ),
    presenceService.usageByUser([targetId]),
    securityEventService.listRecent(80),
    auditService.listRecent(200)
  ]);
  const now = Date.now();
  const geoCache = new Map();
  const geo = (ip) => {
    if (!geoCache.has(ip)) geoCache.set(ip, geoForIp(ip));
    return geoCache.get(ip);
  };
  const sessions = sessionRows.map((row) => {
    const ua = describeUserAgent(row.user_agent);
    return {
      sessionId: Number(row.session_id),
      scope: row.session_scope,
      ipAddress: row.ip_address || null,
      location: geo(row.ip_address),
      browser: ua.browser,
      os: ua.os,
      device: ua.device,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      expiresAt: row.expires_at,
      activeRecently: now - toMillis(row.last_seen_at) <= MULTI_SESSION_WINDOW_MS
    };
  });
  const recentSessions = sessions.filter((item) => item.activeRecently);
  const distinctIps = new Set(recentSessions.map((item) => item.ipAddress).filter(Boolean));
  const featureUsage = (featureMap.get(targetId) || []).map((item) => ({
    ...item,
    label: FEATURE_LABELS[item.feature] || item.feature,
    totalMinutes: Math.round(item.totalSeconds / 60)
  }));
  const latestFeature = featureUsage.find((item) => now - toMillis(item.lastSeenAt) <= ONLINE_WINDOW_MS) || null;
  const lastSeenMillis = Math.max(
    ...sessions.map((item) => toMillis(item.lastSeenAt)),
    ...featureUsage.map((item) => toMillis(item.lastSeenAt)),
    0
  );
  const sessionSeconds = sessions.reduce(
    (sum, item) => sum + Math.max(0, (toMillis(item.lastSeenAt) - toMillis(item.createdAt)) / 1000),
    0
  );
  const featureSeconds = featureUsage.reduce((sum, item) => sum + item.totalSeconds, 0);
  const warnings = [];
  if (distinctIps.size > 1) warnings.push({ code: "multi_location", label: "Đăng nhập từ nhiều IP/vị trí" });
  const user = userRows[0];
  return {
    user: {
      userId: Number(user.user_id),
      username: user.username,
      displayName: user.display_name || user.username,
      emailMasked: maskEmail(user.email),
      statusCode: user.status_code,
      createdAt: user.created_at
    },
    online: lastSeenMillis > 0 && now - lastSeenMillis <= ONLINE_WINDOW_MS,
    lastSeenAt: lastSeenMillis ? new Date(lastSeenMillis).toISOString() : null,
    currentFeature: latestFeature,
    usageSeconds: Math.round(Math.max(sessionSeconds, featureSeconds)),
    warnings,
    sessions,
    loginHistory: loginRows.map((row) => {
      const ua = describeUserAgent(row.user_agent);
      return {
        id: Number(row.login_event_id),
        identifier: row.identifier_attempted,
        outcome: row.outcome_code,
        occurredAt: row.occurred_at,
        ipAddress: row.ip_address || null,
        location: geo(row.ip_address),
        browser: ua.browser,
        os: ua.os,
        device: ua.device
      };
    }),
    featureUsage,
    securityEvents: securityRows.filter((event) => event.userId === targetId).slice(0, 20),
    auditEvents: auditRows.filter((log) => log.subjectId === targetId || log.actorUserId === targetId).slice(0, 20),
    generatedAt: new Date()
  };
}

async function listAuditLogs({ limit = 100 } = {}) {
  return auditService.listRecent(limit);
}

async function getMonitoring() {
  const [overview, activitySeries, featureStats] = await Promise.all([
    getOverview(),
    getActivitySeries({ hours: 24 }),
    presenceService.featureStats()
  ]);
  const loginStats = await db.query(
    `SELECT COALESCE(SUM(outcome_code = 'success'), 0) AS successes_24h,
            COALESCE(SUM(outcome_code IN ('invalid_credentials', 'mfa_failed', 'locked')), 0) AS failures_24h,
            MAX(occurred_at) AS last_event_at
       FROM login_events
      WHERE occurred_at > NOW(6) - INTERVAL 24 HOUR`
  );
  const loginRow = loginStats[0] || {};
  return {
    runtime: overview.runtime,
    monitoring: overview.monitoring,
    alerts: overview.alerts,
    storage: overview.storage,
    workspaces: {
      provisioned: overview.stats.workspacesProvisioned,
      running: overview.stats.workspacesRunning,
      error: overview.stats.workspacesError,
      totalUsers: overview.stats.totalUsers,
      normalUsers: overview.stats.normalUsers,
      adminUsers: overview.stats.adminUsers,
      onlineUsers: overview.stats.onlineUsers,
      warningUsers: overview.stats.warningUsers
    },
    loginEvents24h: {
      successes: Number(loginRow.successes_24h) || 0,
      failures: Number(loginRow.failures_24h) || 0,
      lastEventAt: loginRow.last_event_at || null
    },
    loginFailures: overview.loginFailures,
    recentLogins: overview.recentLogins.slice(0, 15),
    activitySeries,
    featureStats: featureStats.map((item) => ({
      ...item,
      label: FEATURE_LABELS[item.feature] || item.feature,
      totalMinutes: Math.round(item.totalSeconds / 60)
    })),
    generatedAt: new Date()
  };
}

async function getSecurityCenter(adminUserId) {
  const [overview, mfa, securityCard, securityEvents, latestAudit, loginStats] = await Promise.all([
    getOverview(),
    mfaService.getStatus(adminUserId),
    adminCardService.getStatus(adminUserId),
    securityEventService.listRecent(60),
    auditService.listRecent(15),
    db.query(
      `SELECT COALESCE(SUM(outcome_code = 'success'), 0) AS successes_24h,
              COALESCE(SUM(outcome_code IN ('invalid_credentials', 'mfa_failed', 'locked')), 0) AS failures_24h,
              MAX(occurred_at) AS last_event_at
         FROM login_events
        WHERE occurred_at > NOW(6) - INTERVAL 24 HOUR`
    )
  ]);
  const loginRow = loginStats[0] || {};
  return {
    mfa,
    securityCard,
    auditChain: overview.auditChain,
    latestAudit,
    securityEvents,
    failedLogins15m: overview.loginFailures,
    alerts: overview.alerts,
    loginEvents24h: {
      successes: Number(loginRow.successes_24h) || 0,
      failures: Number(loginRow.failures_24h) || 0,
      lastEventAt: loginRow.last_event_at || null
    },
    runtime: overview.runtime,
    monitoring: overview.monitoring,
    otpDevMode: Boolean(config.otp.devMode),
    generatedAt: new Date()
  };
}

async function listSecurityEvents({ limit = 100 } = {}) {
  return securityEventService.listRecent(limit);
}

module.exports = {
  listUsers,
  getOverview,
  createUser,
  setUserStatus,
  resetUserPassword,
  setUserQuota,
  deleteUser,
  sendNotification,
  listAdminNotifications,
  getActivitySeries,
  getInsights,
  getUserActivity,
  listAuditLogs,
  listSecurityEvents,
  getMonitoring,
  getSecurityCenter,
  maskEmail,
  describeUserAgent,
  geoForIp
};
