"use strict";

// TOTP (RFC 6238) multi-factor authentication for admin portal accounts.
// Secrets are stored encrypted at rest with AES-256-GCM using a key derived
// from USAD_HMAC_SECRET, and the last accepted time-step is persisted to block
// code replay.
const crypto = require("node:crypto");
const { config } = require("./config");
const db = require("./db");
const { ServiceError } = require("./errors");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DEFAULT_STEP_SECONDS = 30;
const DEFAULT_DIGITS = 6;

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(text) {
  const clean = String(text || "").toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function hotp(secretBytes, counter, digits = DEFAULT_DIGITS) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", secretBytes).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  const code = binary % 10 ** digits;
  return String(code).padStart(digits, "0");
}

function timeStep(nowMs = Date.now(), stepSeconds = DEFAULT_STEP_SECONDS) {
  return Math.floor(nowMs / 1000 / stepSeconds);
}

function generateTotp(secret, options = {}) {
  const secretBytes = base32Decode(secret);
  return hotp(secretBytes, timeStep(options.nowMs, options.stepSeconds), options.digits);
}

function verifyTotp(secret, code, options = {}) {
  const candidate = String(code || "").replace(/\s+/g, "");
  if (!new RegExp(`^\\d{${DEFAULT_DIGITS}}$`).test(candidate)) return null;
  const window = Number.isInteger(options.window) ? options.window : 1;
  const currentStep = timeStep(options.nowMs, options.stepSeconds);
  const secretBytes = base32Decode(secret);
  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset;
    if (step < 0) continue;
    const expected = hotp(secretBytes, step, options.digits);
    const expectedBuffer = Buffer.from(expected, "utf8");
    const candidateBuffer = Buffer.from(candidate, "utf8");
    if (expectedBuffer.length === candidateBuffer.length &&
        crypto.timingSafeEqual(expectedBuffer, candidateBuffer)) {
      return step;
    }
  }
  return null;
}

function encryptionKey() {
  return crypto
    .createHash("sha256")
    .update(`${config.hmacSecret}|usad-admin-mfa-v1`, "utf8")
    .digest();
}

function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

function decryptSecret(row) {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(row.secret_iv)
  );
  decipher.setAuthTag(Buffer.from(row.secret_tag));
  return Buffer.concat([
    decipher.update(Buffer.from(row.secret_cipher)),
    decipher.final()
  ]).toString("utf8");
}


function otpauthUri(accountName, secret) {
  const issuer = config.mfa.issuer;
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DEFAULT_DIGITS}&period=${DEFAULT_STEP_SECONDS}`;
}

async function getStatus(userId) {
  const rows = await db.query(
    `SELECT user_id, pending_at, enabled_at, last_used_step
       FROM admin_mfa_credentials
      WHERE user_id = ?`,
    [Number(userId)]
  );
  if (!rows.length) return { enabled: false, pending: false, enabledAt: null };
  const row = rows[0];
  return {
    enabled: Boolean(row.enabled_at),
    pending: Boolean(row.pending_at) && !row.enabled_at,
    enabledAt: row.enabled_at || null
  };
}

async function beginEnrollment(userId) {
  const userRows = await db.query(
    "SELECT username FROM users WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [Number(userId)]
  );
  if (!userRows.length) throw new ServiceError(404, "not_found", "Không tìm thấy tài khoản.");
  const secret = generateSecret();
  const encrypted = encryptSecret(secret);
  await db.query(
    `INSERT INTO admin_mfa_credentials
       (user_id, secret_cipher, secret_iv, secret_tag, pending_at, enabled_at, last_used_step)
     VALUES (?, ?, ?, ?, NOW(6), NULL, NULL)
     ON DUPLICATE KEY UPDATE
       secret_cipher = VALUES(secret_cipher),
       secret_iv = VALUES(secret_iv),
       secret_tag = VALUES(secret_tag),
       pending_at = NOW(6),
       enabled_at = NULL,
       last_used_step = NULL`,
    [Number(userId), encrypted.ciphertext, encrypted.iv, encrypted.tag]
  );
  return { secret, otpauthUri: otpauthUri(userRows[0].username, secret) };
}

async function confirmEnrollment(userId, code) {
  const rows = await db.query(
    "SELECT * FROM admin_mfa_credentials WHERE user_id = ? AND pending_at IS NOT NULL LIMIT 1",
    [Number(userId)]
  );
  if (!rows.length) {
    throw new ServiceError(400, "mfa_not_pending", "Chưa có yêu cầu thiết lập MFA đang chờ.");
  }
  const step = verifyTotp(decryptSecret(rows[0]), code, { window: config.mfa.window });
  if (step === null) {
    throw new ServiceError(400, "invalid_mfa_code", "Mã xác thực MFA không đúng.");
  }
  await db.query(
    `UPDATE admin_mfa_credentials
        SET enabled_at = NOW(6), pending_at = NULL, last_used_step = ?
      WHERE user_id = ?`,
    [step, Number(userId)]
  );
  return { enabled: true };
}

async function disable(userId, code) {
  const rows = await db.query(
    "SELECT * FROM admin_mfa_credentials WHERE user_id = ? AND enabled_at IS NOT NULL LIMIT 1",
    [Number(userId)]
  );
  if (!rows.length) return { enabled: false };
  const step = verifyTotp(decryptSecret(rows[0]), code, { window: config.mfa.window });
  if (step === null || (rows[0].last_used_step !== null && step <= Number(rows[0].last_used_step))) {
    throw new ServiceError(400, "invalid_mfa_code", "Mã xác thực MFA không đúng.");
  }
  await db.query("DELETE FROM admin_mfa_credentials WHERE user_id = ?", [Number(userId)]);
  return { enabled: false };
}

async function verifyLogin(userId, code) {
  const rows = await db.query(
    "SELECT * FROM admin_mfa_credentials WHERE user_id = ? AND enabled_at IS NOT NULL LIMIT 1",
    [Number(userId)]
  );
  if (!rows.length) return { required: false, ok: true };
  if (!code) return { required: true, ok: false, reason: "missing" };
  const step = verifyTotp(decryptSecret(rows[0]), code, { window: config.mfa.window });
  if (step === null) return { required: true, ok: false, reason: "invalid" };
  const lastStep = rows[0].last_used_step === null ? null : Number(rows[0].last_used_step);
  if (lastStep !== null && step <= lastStep) {
    return { required: true, ok: false, reason: "replayed" };
  }
  await db.query(
    "UPDATE admin_mfa_credentials SET last_used_step = ?, updated_at = NOW(6) WHERE user_id = ?",
    [step, Number(userId)]
  );
  return { required: true, ok: true };
}

module.exports = {
  DEFAULT_STEP_SECONDS,
  DEFAULT_DIGITS,
  base32Encode,
  base32Decode,
  generateSecret,
  hotp,
  timeStep,
  generateTotp,
  verifyTotp,
  encryptSecret,
  decryptSecret,
  otpauthUri,
  getStatus,
  beginEnrollment,
  confirmEnrollment,
  disable,
  verifyLogin
};
