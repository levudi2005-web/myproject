"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { createRequire } = require("node:module");

const projectRoot = path.resolve(__dirname, "..");
process.env.USAD_HMAC_SECRET =
  process.env.USAD_HMAC_SECRET || "test-hmac-secret-0123456789abcdef0123456789";
// Always use the lowest bcrypt cost in tests, even if the operator shell exported
// USAD_BCRYPT_COST from /etc/usad/backend.env, so assertions stay deterministic.
process.env.USAD_BCRYPT_COST = "4";

const validation = require(path.join(projectRoot, "server/validation.js"));
const security = require(path.join(projectRoot, "server/security.js"));
const { RateLimiter } = require(path.join(projectRoot, "server/rate-limit.js"));
const serverRequire = createRequire(path.join(projectRoot, "server/package.json"));

test("username validation follows the registration specification", () => {
  assert.equal(validation.validateUsername("usad_user.01-a"), null);
  assert.ok(validation.validateUsername("ab"));
  assert.ok(validation.validateUsername("user name"));
  assert.ok(validation.validateUsername("a".repeat(33)));
});

test("email is normalized before validation", () => {
  assert.equal(validation.normalizeEmail("  User@Example.COM "), "user@example.com");
  assert.equal(validation.validateEmail("user@example.com"), null);
  assert.ok(validation.validateEmail("not-an-email"));
  assert.ok(validation.validateEmail(`${"a".repeat(250)}@example.com`));
});

test("password policy requires length, mixed case, digit and special character", () => {
  assert.equal(validation.validatePassword("Str0ng#Password"), null);
  assert.ok(validation.validatePassword("short1#A"));
  assert.ok(validation.validatePassword("alllowercase1#"));
  assert.ok(validation.validatePassword("NOUPPERCASE1#"));
  assert.ok(validation.validatePassword("NoDigitsHere#"));
  assert.ok(validation.validatePassword("NoSpecial12345"));
});

test("OTP and token helpers use HMAC-SHA-256 digests with constant-time comparison", () => {
  const otp = security.randomOtp();
  assert.match(otp, /^\d{6}$/);
  const digest = security.challengeDigest("email_otp", 7, otp);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(digest, security.challengeDigest("email_otp", 7, otp));
  assert.notEqual(digest, security.challengeDigest("password_reset", 7, otp));
  assert.ok(security.safeEqualHex(digest, digest));
  assert.ok(!security.safeEqualHex(digest, security.challengeDigest("email_otp", 7, "000000")));
  const token = security.randomToken(32);
  assert.ok(token.length >= 43);
  assert.match(security.sha256Hex(token), /^[0-9a-f]{64}$/);
});

test("bcrypt password hashing verifies and rejects", async () => {
  const hash = await security.hashPassword("Str0ng#Password");
  assert.match(hash, /^\$2[aby]\$04\$/);
  assert.equal(await security.verifyPassword("Str0ng#Password", hash), true);
  assert.equal(await security.verifyPassword("Wrong#Password1", hash), false);
  assert.equal(await security.verifyPassword("anything", null), false);
});

test("rate limiter blocks beyond the configured maximum", () => {
  const limiter = new RateLimiter({ windowMs: 60000, max: 2 });
  assert.equal(limiter.consume("key").allowed, true);
  assert.equal(limiter.consume("key").allowed, true);
  const blocked = limiter.consume("key");
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(limiter.consume("other-key").allowed, true);
});

test("backend can query the local MariaDB usad schema as root over the socket", async (t) => {
  const mariadb = serverRequire("mariadb");
  const socketPath = process.env.USAD_DB_SOCKET || "/run/mysqld/mysqld.sock";
  let connection;
  try {
    connection = await mariadb.createConnection({
      socketPath,
      user: "root",
      password: "",
      database: "usad",
      connectTimeout: 3000
    });
  } catch (error) {
    t.skip(`MariaDB socket connection unavailable: ${error.code || error.message}`);
    return;
  }
  try {
    const rows = await connection.query(
      "SELECT COUNT(*) AS table_count FROM information_schema.tables WHERE table_schema = 'usad' AND table_type = 'BASE TABLE'"
    );
    assert.ok(Number(rows[0].table_count) >= 44);
    const policies = await connection.query(
      "SELECT COUNT(*) AS policy_count FROM policy_versions WHERE policy_type IN ('terms', 'privacy', 'cookies')"
    );
    assert.ok(Number(policies[0].policy_count) >= 3);
  } finally {
    await connection.end();
  }
});
