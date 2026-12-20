"use strict";

// Append-only, hash-chained audit log service.
//
// Every entry stores `prev_hash` (the previous entry's hash) and
// `entry_hash = SHA-256(canonical preimage)`. The chain head is kept in the
// single-row `audit_chain` table and locked with SELECT ... FOR UPDATE inside
// the same transaction so concurrent writers cannot fork the chain.
// Database triggers additionally reject UPDATE/DELETE and any INSERT that does
// not carry a chain hash (see database/migrations/V003__hardening_audit_mfa_storage.sql).
const crypto = require("node:crypto");
const net = require("node:net");
const db = require("./db");

const GENESIS_HASH = crypto.createHash("sha256").update("USAD_AUDIT_GENESIS", "utf8").digest("hex");
const SENSITIVE_KEY_PATTERN = /(email|password|passwd|secret|token|otp|credential|authorization|cookie)/i;
const MAX_METADATA_BYTES = 8000;

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

function sanitizeValue(value, depth = 0) {
  if (value === null || value === undefined) return null;
  if (depth > 4) return "[truncated]";
  if (typeof value === "string") return value.slice(0, 500);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  if (typeof value === "object") {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) continue;
      result[key] = sanitizeValue(item, depth + 1);
    }
    return result;
  }
  return String(value).slice(0, 200);
}

function sanitizeMetadata(metadata) {
  if (metadata === null || metadata === undefined) return "{}";
  let cleaned;
  if (typeof metadata === "string") {
    try {
      cleaned = sanitizeValue(JSON.parse(metadata));
    } catch {
      cleaned = { note: metadata.slice(0, 500) };
    }
  } else {
    cleaned = sanitizeValue(metadata);
  }
  let json = JSON.stringify(cleaned === undefined ? {} : cleaned);
  if (Buffer.byteLength(json, "utf8") > MAX_METADATA_BYTES) {
    json = JSON.stringify({ truncated: true, note: "metadata_too_large" });
  }
  return json;
}

function canonicalPreimage(parts) {
  const { prevHash, actorUserId, actionCode, subjectType, subjectId, metadataJson, ipHex, occurredAtText } = parts;
  return JSON.stringify([
    prevHash,
    actorUserId === null || actorUserId === undefined ? null : String(actorUserId),
    actionCode,
    subjectType,
    subjectId === null || subjectId === undefined ? null : String(subjectId),
    metadataJson,
    ipHex === null || ipHex === undefined ? null : String(ipHex).toUpperCase(),
    occurredAtText
  ]);
}

function computeEntryHash(parts) {
  return sha256Hex(canonicalPreimage(parts));
}

function normalizeIp(ip) {
  if (typeof ip !== "string") return null;
  const trimmed = ip.trim().replace(/^::ffff:/, "");
  return net.isIP(trimmed) ? trimmed : null;
}


async function appendWithConnection(connection, event) {
  const actorUserId = event.actorUserId ? Number(event.actorUserId) : null;
  const subjectId = event.subjectId ? Number(event.subjectId) : null;
  const actionCode = String(event.actionCode || "unknown").slice(0, 80);
  const subjectType = String(event.subjectType || "system").slice(0, 64);
  const metadataJson = sanitizeMetadata(event.metadata);
  const ip = normalizeIp(event.ip);
  const requestId = event.requestId ? String(event.requestId).slice(0, 36) : null;

  let chain = await connection.query(
    "SELECT last_entry_hash FROM audit_chain WHERE chain_id = 1 FOR UPDATE"
  );
  if (!chain.length) {
    await connection.query(
      "INSERT INTO audit_chain (chain_id, last_audit_id, last_entry_hash) VALUES (1, NULL, ?) ON DUPLICATE KEY UPDATE chain_id = chain_id",
      [GENESIS_HASH]
    );
    chain = [{ last_entry_hash: GENESIS_HASH }];
  }
  const prevHash = chain[0].last_entry_hash || GENESIS_HASH;

  const stamp = await connection.query(
    "SELECT DATE_FORMAT(NOW(6), '%Y-%m-%d %H:%i:%s.%f') AS occurred_at, HEX(INET6_ATON(?)) AS ip_hex",
    [ip]
  );
  const occurredAtText = stamp[0].occurred_at;
  const ipHex = stamp[0].ip_hex || null;
  const entryHash = computeEntryHash({
    prevHash,
    actorUserId,
    actionCode,
    subjectType,
    subjectId,
    metadataJson,
    ipHex,
    occurredAtText
  });

  const result = await connection.query(
    `INSERT INTO audit_logs
       (actor_user_id, action_code, subject_type, subject_id, request_id, metadata_json,
        ip_address, occurred_at, prev_hash, entry_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      actorUserId,
      actionCode,
      subjectType,
      subjectId,
      requestId,
      metadataJson,
      ipHex ? Buffer.from(ipHex, "hex") : null,
      occurredAtText,
      prevHash,
      entryHash
    ]
  );
  const auditId = Number(result.insertId);
  await connection.query(
    "UPDATE audit_chain SET last_audit_id = ?, last_entry_hash = ? WHERE chain_id = 1",
    [auditId, entryHash]
  );
  return { auditId, entryHash };
}

async function append(event, connection = null) {
  if (connection) return appendWithConnection(connection, event);
  return db.withTransaction((conn) => appendWithConnection(conn, event));
}


async function verifyChain() {
  const rows = await db.query(
    `SELECT audit_id, actor_user_id, action_code, subject_type, subject_id, metadata_json,
            HEX(ip_address) AS ip_hex,
            DATE_FORMAT(occurred_at, '%Y-%m-%d %H:%i:%s.%f') AS occurred_at_text,
            prev_hash, entry_hash
       FROM audit_logs
      WHERE entry_hash IS NOT NULL
      ORDER BY audit_id ASC`
  );
  const legacy = await db.query(
    "SELECT COUNT(*) AS legacy_entries FROM audit_logs WHERE entry_hash IS NULL"
  );
  let expectedPrev = GENESIS_HASH;
  let valid = true;
  let brokenAt = null;
  for (const row of rows) {
    const recomputed = computeEntryHash({
      prevHash: expectedPrev,
      actorUserId: row.actor_user_id,
      actionCode: row.action_code,
      subjectType: row.subject_type,
      subjectId: row.subject_id,
      metadataJson: row.metadata_json,
      ipHex: row.ip_hex,
      occurredAtText: row.occurred_at_text
    });
    if (row.prev_hash !== expectedPrev || row.entry_hash !== recomputed) {
      valid = false;
      brokenAt = Number(row.audit_id);
      break;
    }
    expectedPrev = row.entry_hash;
  }
  const head = await db.query(
    "SELECT last_audit_id, last_entry_hash FROM audit_chain WHERE chain_id = 1"
  );
  const lastRow = rows.length ? rows[rows.length - 1] : null;
  const chainHeadMatches = Boolean(
    head.length &&
      ((!lastRow && head[0].last_audit_id === null) ||
        (lastRow &&
          Number(head[0].last_audit_id) === Number(lastRow.audit_id) &&
          head[0].last_entry_hash === lastRow.entry_hash))
  );
  return {
    valid: valid && chainHeadMatches,
    checkedEntries: rows.length,
    legacyEntries: Number(legacy[0].legacy_entries) || 0,
    brokenAt,
    chainHeadMatches,
    lastAuditId: lastRow ? Number(lastRow.audit_id) : null,
    lastHash: lastRow ? lastRow.entry_hash : GENESIS_HASH
  };
}

async function listRecent(limit = 100) {
  const safeLimit = Math.max(1, Math.min(500, Number.parseInt(limit, 10) || 100));
  const rows = await db.query(
    `SELECT a.audit_id, a.actor_user_id, u.username AS actor_username, a.action_code,
            a.subject_type, a.subject_id, a.metadata_json,
            INET6_NTOA(a.ip_address) AS ip_address, a.occurred_at, a.entry_hash
       FROM audit_logs a
       LEFT JOIN users u ON u.user_id = a.actor_user_id
      ORDER BY a.audit_id DESC
      LIMIT ${safeLimit}`
  );
  return rows.map((row) => ({
    auditId: Number(row.audit_id),
    actorUserId: row.actor_user_id ? Number(row.actor_user_id) : null,
    actorUsername: row.actor_username || null,
    actionCode: row.action_code,
    subjectType: row.subject_type,
    subjectId: row.subject_id ? Number(row.subject_id) : null,
    metadata: (() => {
      try {
        return row.metadata_json ? JSON.parse(row.metadata_json) : {};
      } catch {
        return {};
      }
    })(),
    ipAddress: row.ip_address,
    occurredAt: row.occurred_at,
    entryHash: row.entry_hash
  }));
}

module.exports = {
  GENESIS_HASH,
  sanitizeMetadata,
  canonicalPreimage,
  computeEntryHash,
  append,
  verifyChain,
  listRecent
};
