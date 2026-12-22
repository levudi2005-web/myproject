"use strict";

// Integration tests for the refresh-token / session lifecycle. They create a
// throwaway account, exercise auth-service against MariaDB and delete the
// account again. Because they write to the database (including the append-only
// audit log) they only run when USAD_TEST_DB_WRITE=1 is set explicitly.

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.resolve(__dirname, "..");
process.env.USAD_HMAC_SECRET =
  process.env.USAD_HMAC_SECRET || "test-hmac-secret-0123456789abcdef0123456789";
process.env.USAD_BCRYPT_COST = "4";

const WRITE_ENABLED = process.env.USAD_TEST_DB_WRITE === "1";
const SKIP_REASON =
  "Set USAD_TEST_DB_WRITE=1 to run token lifecycle tests that create and remove a throwaway account";

const authService = require(path.join(projectRoot, "server/auth-service.js"));
const db = require(path.join(projectRoot, "server/db.js"));
const security = require(path.join(projectRoot, "server/security.js"));

const TEST_PASSWORD = "Tlc#Password-12345";
const TEST_PASSWORD_2 = "Tlc#Password-67890";
const TEST_IP = "203.0.113.7";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0 Safari/537.36";
const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";

async function createFixture(t, { roles = [] } = {}) {
  const suffix = crypto.randomBytes(5).toString("hex");
  const username = `tlt_${suffix}`;
  const email = `${username}@example.test`;
  const result = await db.query(
    "INSERT INTO users (username, email, status_code, email_verified_at) VALUES (?, ?, 'active', NOW(6))",
    [username, email]
  );
  const userId = Number(result.insertId);
  await db.query("INSERT INTO user_credentials (user_id, password_hash) VALUES (?, ?)", [
    userId,
    await security.hashPassword(TEST_PASSWORD)
  ]);
  for (const role of roles) {
    await db.query("INSERT INTO user_roles (user_id, role_code) VALUES (?, ?)", [userId, role]);
  }
  t.after(async () => {
    await db.query("DELETE FROM users WHERE user_id = ?", [userId]);
  });
  return { userId, username, email, password: TEST_PASSWORD };
}

async function loginFixture(fixture, { userAgent = BROWSER_UA, password = fixture.password } = {}) {
  return authService.login({
    identifier: fixture.username,
    password,
    remember: false,
    ip: TEST_IP,
    userAgent,
    portal: "user"
  });
}

async function refreshTokenRow(token) {
  const rows = await db.query(
    `SELECT refresh_token_id, session_id, consumed_at, revoked_at, replaced_by_token_id
       FROM refresh_tokens WHERE token_hash = ? LIMIT 1`,
    [security.sha256Hex(token)]
  );
  return rows[0] || null;
}

async function sessionRow(sessionId) {
  const rows = await db.query(
    "SELECT session_id, revoked_at, expires_at FROM auth_sessions WHERE session_id = ? LIMIT 1",
    [Number(sessionId)]
  );
  return rows[0] || null;
}

function assertServiceError(error, status, code) {
  assert.ok(error instanceof Error, "expected a thrown error");
  assert.equal(error.status, status);
  assert.equal(error.code, code);
  return true;
}

function dbTest(name, fn) {
  return test(name, { skip: WRITE_ENABLED ? false : SKIP_REASON }, fn);
}

// The mariadb pool keeps sockets open, so the test process must close it.
test.after(async () => {
  await db.closePool();
});


async function requireDatabase(t) {
  try {
    await db.query("SELECT 1 AS ok");
    return true;
  } catch (error) {
    t.skip(`MariaDB unavailable: ${error.code || error.message}`);
    return false;
  }
}

dbTest("login issues a refresh token whose stored hash matches the returned value", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const session = await loginFixture(fixture);

  assert.ok(session.sessionToken.length >= 32);
  assert.ok(session.refreshToken.length >= 32);
  assert.equal(session.user.portal, "user");

  const current = await authService.getSession(session.sessionToken, "user");
  assert.equal(current.userId, fixture.userId);
  assert.ok(Number.isInteger(current.sessionId));

  const stored = await refreshTokenRow(session.refreshToken);
  assert.ok(stored, "refresh token row must exist");
  assert.equal(Number(stored.session_id), current.sessionId);
  assert.equal(stored.consumed_at, null);
  assert.equal(stored.revoked_at, null);
});

dbTest("rotating a refresh token creates a new session and kills the previous one", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const first = await loginFixture(fixture);
  const firstSession = await authService.getSession(first.sessionToken, "user");
  const firstRow = await refreshTokenRow(first.refreshToken);

  const rotated = await authService.rotateRefreshToken({
    refreshToken: first.refreshToken,
    ip: TEST_IP,
    userAgent: BROWSER_UA,
    requestId: null
  });

  assert.notEqual(rotated.sessionToken, first.sessionToken);
  assert.notEqual(rotated.refreshToken, first.refreshToken);
  assert.equal(rotated.user.userId, fixture.userId);
  assert.ok(rotated.expiresInSeconds >= 60);

  const newSession = await authService.getSession(rotated.sessionToken, "user");
  assert.ok(newSession, "new session must be usable");
  assert.notEqual(newSession.sessionId, firstSession.sessionId);
  assert.equal(await authService.getSession(first.sessionToken, "user"), null);

  const oldSessionRow = await sessionRow(firstSession.sessionId);
  assert.ok(oldSessionRow.revoked_at, "old session must be revoked");

  const oldTokenRow = await refreshTokenRow(first.refreshToken);
  assert.ok(oldTokenRow.consumed_at, "consumed refresh token must be timestamped");
  assert.equal(oldTokenRow.revoked_at, null, "consumed token stays unrevoked for reuse detection");
  const newTokenRow = await refreshTokenRow(rotated.refreshToken);
  assert.equal(Number(oldTokenRow.replaced_by_token_id), Number(newTokenRow.refresh_token_id));
  assert.equal(Number(newTokenRow.session_id), newSession.sessionId);
  assert.equal(newTokenRow.revoked_at, null);
  assert.equal(firstRow.replaced_by_token_id, null);
});

dbTest("reusing a consumed refresh token revokes the entire chain", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const first = await loginFixture(fixture);
  const rotated = await authService.rotateRefreshToken({
    refreshToken: first.refreshToken,
    ip: TEST_IP,
    userAgent: BROWSER_UA
  });

  await assert.rejects(
    authService.rotateRefreshToken({
      refreshToken: first.refreshToken,
      ip: TEST_IP,
      userAgent: BROWSER_UA
    }),
    (error) => assertServiceError(error, 401, "refresh_token_reused")
  );

  assert.equal(await authService.getSession(rotated.sessionToken, "user"), null);
  const successor = await refreshTokenRow(rotated.refreshToken);
  assert.ok(successor.revoked_at, "successor refresh token must be revoked");
  const original = await refreshTokenRow(first.refreshToken);
  assert.ok(original.revoked_at, "replayed refresh token must be revoked");
  const { sessions } = await authService.listSessions({ userId: fixture.userId });
  assert.equal(sessions.length, 0, "no active session may survive a reuse detection");

  const audit = await db.query(
    "SELECT COUNT(*) AS total FROM audit_logs WHERE action_code = 'auth.refresh_token_reuse' AND actor_user_id = ?",
    [fixture.userId]
  );
  assert.equal(Number(audit[0].total), 1);
});

dbTest("refresh refuses unknown, malformed and admin-portal tokens", async (t) => {
  if (!(await requireDatabase(t))) return;
  await assert.rejects(
    authService.rotateRefreshToken({ refreshToken: "short" }),
    (error) => assertServiceError(error, 401, "refresh_token_invalid")
  );
  await assert.rejects(
    authService.rotateRefreshToken({ refreshToken: security.randomToken(32) }),
    (error) => assertServiceError(error, 401, "refresh_token_invalid")
  );

  const admin = await createFixture(t, { roles: ["admin"] });
  const refreshToken = security.randomToken(32);
  const sessionResult = await db.query(
    `INSERT INTO auth_sessions (user_id, session_scope, session_token_hash, user_agent, expires_at)
     VALUES (?, 'admin', ?, 'admin-test', NOW(6) + INTERVAL 1 HOUR)`,
    [admin.userId, security.sha256Hex(security.randomToken(32))]
  );
  const sessionId = Number(sessionResult.insertId);
  await db.query(
    `INSERT INTO refresh_tokens (session_id, token_hash, expires_at)
     VALUES (?, ?, NOW(6) + INTERVAL 1 HOUR)`,
    [sessionId, security.sha256Hex(refreshToken)]
  );
  await assert.rejects(
    authService.rotateRefreshToken({ refreshToken, ip: TEST_IP, userAgent: BROWSER_UA }),
    (error) => assertServiceError(error, 401, "refresh_token_invalid")
  );
  const adminSession = await sessionRow(sessionId);
  assert.equal(adminSession.revoked_at, null, "admin session must stay untouched");
});

dbTest("refresh is rejected for accounts that can no longer authenticate", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const session = await loginFixture(fixture);
  await db.query("UPDATE users SET status_code = 'suspended' WHERE user_id = ?", [fixture.userId]);
  await assert.rejects(
    authService.rotateRefreshToken({ refreshToken: session.refreshToken, ip: TEST_IP }),
    (error) => assertServiceError(error, 403, "account_not_active")
  );
  await db.query("UPDATE users SET status_code = 'active' WHERE user_id = ?", [fixture.userId]);
});



dbTest("listSessions labels the current session and device descriptions", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const desktop = await loginFixture(fixture, { userAgent: BROWSER_UA });
  const phone = await loginFixture(fixture, { userAgent: PHONE_UA });
  const desktopSession = await authService.getSession(desktop.sessionToken, "user");

  const listed = await authService.listSessions({
    userId: fixture.userId,
    currentSessionId: desktopSession.sessionId
  });
  assert.equal(listed.currentSessionId, desktopSession.sessionId);
  assert.equal(listed.sessions.length, 2);
  const current = listed.sessions.find((entry) => entry.current === true);
  const other = listed.sessions.find((entry) => entry.current === false);
  assert.ok(current && other, "exactly one session must be flagged as current");
  assert.equal(current.id, desktopSession.sessionId);
  assert.equal(typeof current.browser, "string");
  assert.ok(current.browser.length > 0);
  assert.ok(current.os.length > 0);
  assert.ok(current.device.length > 0);
  assert.ok(current.createdAt && current.lastSeenAt && current.expiresAt);
  assert.equal(other.remembered, false);
  assert.ok(!JSON.stringify(listed).includes(phone.sessionToken), "raw tokens must never leak");
});

dbTest("revokeSession ends one session and its refresh token but keeps the others", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const keep = await loginFixture(fixture, { userAgent: BROWSER_UA });
  const kill = await loginFixture(fixture, { userAgent: PHONE_UA });
  const keepSession = await authService.getSession(keep.sessionToken, "user");
  const killSession = await authService.getSession(kill.sessionToken, "user");

  const result = await authService.revokeSession({
    userId: fixture.userId,
    sessionId: killSession.sessionId,
    ip: TEST_IP
  });
  assert.equal(result.status, "session_revoked");
  assert.equal(result.sessionId, killSession.sessionId);
  assert.equal(result.alreadyRevoked, false);

  assert.equal(await authService.getSession(kill.sessionToken, "user"), null);
  const killToken = await refreshTokenRow(kill.refreshToken);
  assert.ok(killToken.revoked_at, "refresh token of the revoked session must be revoked");
  await assert.rejects(
    authService.rotateRefreshToken({ refreshToken: kill.refreshToken, ip: TEST_IP }),
    (error) => assertServiceError(error, 401, "refresh_token_invalid")
  );
  assert.ok(await authService.getSession(keep.sessionToken, "user"), "other session survives");

  const again = await authService.revokeSession({
    userId: fixture.userId,
    sessionId: killSession.sessionId,
    ip: TEST_IP
  });
  assert.equal(again.alreadyRevoked, true);

  await assert.rejects(
    authService.revokeSession({ userId: fixture.userId, sessionId: 999999999, ip: TEST_IP }),
    (error) => assertServiceError(error, 404, "session_not_found")
  );
  await assert.rejects(
    authService.revokeSession({ userId: fixture.userId, sessionId: "abc", ip: TEST_IP }),
    (error) => assertServiceError(error, 400, "invalid_session")
  );

  const intruder = await createFixture(t);
  await assert.rejects(
    authService.revokeSession({
      userId: intruder.userId,
      sessionId: keepSession.sessionId,
      ip: TEST_IP
    }),
    (error) => assertServiceError(error, 404, "session_not_found")
  );
  assert.ok(
    await authService.getSession(keep.sessionToken, "user"),
    "foreign users must not revoke somebody else's session"
  );
});

dbTest("logoutAll revokes every session and refresh token of the account", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const one = await loginFixture(fixture, { userAgent: BROWSER_UA });
  const two = await loginFixture(fixture, { userAgent: PHONE_UA });
  const current = await authService.getSession(one.sessionToken, "user");

  const keep = await authService.logoutAll({
    userId: fixture.userId,
    keepSessionId: current.sessionId,
    ip: TEST_IP
  });
  assert.equal(keep.status, "signed_out_all");
  assert.equal(keep.revokedSessions, 1);
  assert.ok(await authService.getSession(one.sessionToken, "user"));
  assert.equal(await authService.getSession(two.sessionToken, "user"), null);

  const everything = await authService.logoutAll({
    userId: fixture.userId,
    keepSessionId: null,
    ip: TEST_IP
  });
  assert.equal(everything.revokedSessions, 1);
  assert.equal(await authService.getSession(one.sessionToken, "user"), null);
  const remaining = await authService.listSessions({ userId: fixture.userId });
  assert.equal(remaining.sessions.length, 0);
});

dbTest("changePassword rejects wrong or weak input and never touches the hash", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const session = await loginFixture(fixture);
  const current = await authService.getSession(session.sessionToken, "user");

  await assert.rejects(
    authService.changePassword({
      userId: fixture.userId,
      currentSessionId: current.sessionId,
      currentPassword: "Not#MyPassword-1",
      newPassword: TEST_PASSWORD_2,
      ip: TEST_IP
    }),
    (error) => assertServiceError(error, 400, "invalid_current_password")
  );
  await assert.rejects(
    authService.changePassword({
      userId: fixture.userId,
      currentSessionId: current.sessionId,
      currentPassword: fixture.password,
      newPassword: "short",
      ip: TEST_IP
    }),
    (error) => assertServiceError(error, 400, "weak_password")
  );
  await assert.rejects(
    authService.changePassword({
      userId: fixture.userId,
      currentSessionId: current.sessionId,
      currentPassword: fixture.password,
      newPassword: fixture.password,
      ip: TEST_IP
    }),
    (error) => assertServiceError(error, 400, "password_unchanged")
  );

  const stillWorks = await loginFixture(fixture);
  assert.ok(stillWorks.sessionToken, "the original password must remain valid");
});

dbTest("changePassword rotates the hash, keeps the current session and drops others", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const current = await loginFixture(fixture, { userAgent: BROWSER_UA });
  const other = await loginFixture(fixture, { userAgent: PHONE_UA });
  const currentSession = await authService.getSession(current.sessionToken, "user");

  const result = await authService.changePassword({
    userId: fixture.userId,
    currentSessionId: currentSession.sessionId,
    currentPassword: fixture.password,
    newPassword: TEST_PASSWORD_2,
    ip: TEST_IP,
    userAgent: BROWSER_UA
  });
  assert.equal(result.status, "password_changed");
  assert.equal(result.revokedSessions, 1);

  assert.ok(
    await authService.getSession(current.sessionToken, "user"),
    "the session that changed the password stays signed in"
  );
  assert.equal(await authService.getSession(other.sessionToken, "user"), null);
  const otherToken = await refreshTokenRow(other.refreshToken);
  assert.ok(otherToken.revoked_at, "other sessions lose their refresh tokens too");

  await assert.rejects(
    loginFixture(fixture, { password: fixture.password }),
    (error) => assertServiceError(error, 401, "invalid_credentials")
  );
  const relogin = await loginFixture(fixture, { password: TEST_PASSWORD_2 });
  assert.ok(relogin.sessionToken, "the new password must work");

  const audit = await db.query(
    "SELECT COUNT(*) AS total FROM audit_logs WHERE action_code = 'auth.password_changed' AND actor_user_id = ?",
    [fixture.userId]
  );
  assert.equal(Number(audit[0].total), 1);
});

dbTest("logout revokes the session and its refresh token", async (t) => {
  if (!(await requireDatabase(t))) return;
  const fixture = await createFixture(t);
  const session = await loginFixture(fixture);
  await authService.logout(session.sessionToken, "user", TEST_IP, null);

  assert.equal(await authService.getSession(session.sessionToken, "user"), null);
  const token = await refreshTokenRow(session.refreshToken);
  assert.ok(token.revoked_at);
  await assert.rejects(
    authService.rotateRefreshToken({ refreshToken: session.refreshToken, ip: TEST_IP }),
    (error) => assertServiceError(error, 401, "refresh_token_invalid")
  );
});

