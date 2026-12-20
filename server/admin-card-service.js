"use strict";

// Bank-card style admin security card. Each admin can hold one active card with
// two personal codes: CSC (4 digits) and MMD (6 digits). Both are verified in
// addition to the password at /admin/ login. Only HMAC-SHA-256 digests are
// persisted; plaintext values are returned exactly once when issued/rotated.
const crypto = require("node:crypto");
const { config } = require("./config");
const db = require("./db");
const { ServiceError } = require("./errors");
const { safeEqualHex } = require("./security");

const CSC_PATTERN = /^\d{4}$/;
const MMD_PATTERN = /^\d{6}$/;

function secretKey() {
  return (
    config.security?.hmacSecret ||
    config.hmacSecret ||
    "usad-admin-card-fallback-secret-change-me"
  );
}

function digest(userId, cardUid, purpose, code) {
  return crypto
    .createHmac("sha256", secretKey())
    .update(`usad-admin-card-v1|${Number(userId)}|${cardUid}|${purpose}|${String(code)}`, "utf8")
    .digest("hex");
}

function randomDigits(length) {
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += String(crypto.randomInt(0, 10));
  }
  return out;
}

function randomCardUid() {
  return `USAD-${randomDigits(4)}-${randomDigits(4)}`;
}

function maskCardUid(value) {
  const text = String(value || "");
  if (!text) return "";
  const tail = text.slice(-4);
  return `USAD-••••-${tail}`;
}

function normalizeCode(value) {
  return String(value ?? "").replace(/\s+/g, "");
}

async function getStatus(userId) {
  const rows = await db.query(
    "SELECT user_id, card_uid, issued_at, last_used_at, rotated_at FROM admin_security_cards WHERE user_id = ? LIMIT 1",
    [Number(userId)]
  );
  if (!rows.length) return { hasCard: false, required: false };
  const row = rows[0];
  return {
    hasCard: true,
    required: true,
    cardMasked: maskCardUid(row.card_uid),
    issuedAt: row.issued_at,
    lastUsedAt: row.last_used_at,
    rotatedAt: row.rotated_at
  };
}

async function issueCard(userId) {
  const userRows = await db.query(
    "SELECT user_id FROM users WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [Number(userId)]
  );
  if (!userRows.length) throw new ServiceError(404, "not_found", "Không tìm thấy tài khoản.");
  let cardUid = randomCardUid();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const clash = await db.query(
      "SELECT user_id FROM admin_security_cards WHERE card_uid = ? AND user_id <> ? LIMIT 1",
      [cardUid, Number(userId)]
    );
    if (!clash.length) break;
    cardUid = randomCardUid();
  }
  const csc = randomDigits(4);
  const mmd = randomDigits(6);
  const cscHash = digest(userId, cardUid, "csc", csc);
  const mmdHash = digest(userId, cardUid, "mmd", mmd);
  const existing = await db.query(
    "SELECT user_id FROM admin_security_cards WHERE user_id = ? LIMIT 1",
    [Number(userId)]
  );
  if (existing.length) {
    await db.query(
      `UPDATE admin_security_cards
          SET card_uid = ?, csc_hash = ?, mmd_hash = ?, issued_at = NOW(6),
              last_used_at = NULL, rotated_at = NOW(6)
        WHERE user_id = ?`,
      [cardUid, cscHash, mmdHash, Number(userId)]
    );
  } else {
    await db.query(
      `INSERT INTO admin_security_cards (user_id, card_uid, csc_hash, mmd_hash, issued_at)
       VALUES (?, ?, ?, ?, NOW(6))`,
      [Number(userId), cardUid, cscHash, mmdHash]
    );
  }
  return {
    cardUid,
    csc,
    mmd,
    rotated: existing.length > 0,
    issuedAt: new Date().toISOString()
  };
}

async function verifyLogin(userId, { cscCode, mmdCode } = {}) {
  const rows = await db.query(
    "SELECT user_id, card_uid, csc_hash, mmd_hash FROM admin_security_cards WHERE user_id = ? LIMIT 1",
    [Number(userId)]
  );
  if (!rows.length) return { required: false, ok: true };
  const row = rows[0];
  const csc = normalizeCode(cscCode);
  const mmd = normalizeCode(mmdCode);
  if (!csc && !mmd) return { required: true, ok: false, reason: "missing" };
  if (!CSC_PATTERN.test(csc)) return { required: true, ok: false, reason: "invalid" };
  if (!MMD_PATTERN.test(mmd)) return { required: true, ok: false, reason: "invalid" };
  const expectedCsc = digest(userId, row.card_uid, "csc", csc);
  const expectedMmd = digest(userId, row.card_uid, "mmd", mmd);
  if (!safeEqualHex(String(row.csc_hash), expectedCsc) || !safeEqualHex(String(row.mmd_hash), expectedMmd)) {
    return { required: true, ok: false, reason: "invalid" };
  }
  await db.query(
    "UPDATE admin_security_cards SET last_used_at = NOW(6) WHERE user_id = ?",
    [Number(userId)]
  );
  return { required: true, ok: true };
}

module.exports = {
  CSC_PATTERN,
  MMD_PATTERN,
  normalizeCode,
  digest,
  maskCardUid,
  getStatus,
  issueCard,
  verifyLogin
};
