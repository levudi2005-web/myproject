"use strict";

// Security events are operational signals (rate limiting, concurrent logins,
// failed admin card attempts) used by the admin security centre. They are
// separate from the immutable audit chain.
const db = require("./db");

async function record({ userId = null, actorUserId = null, eventCode, details = {} }) {
  try {
    await db.query(
      "INSERT INTO security_events (user_id, actor_user_id, event_code, details_json) VALUES (?, ?, ?, ?)",
      [
        userId ? Number(userId) : null,
        actorUserId ? Number(actorUserId) : null,
        String(eventCode || "unknown").slice(0, 64),
        JSON.stringify(details || {})
      ]
    );
  } catch (error) {
    console.error("[usad-backend] Security event write failed:", error.message);
  }
}

function recordDetached(event) {
  record(event).catch(() => {});
}

async function listRecent(limit = 100) {
  const safeLimit = Math.max(1, Math.min(300, Number.parseInt(limit, 10) || 100));
  const rows = await db.query(
    `SELECT e.security_event_id, e.user_id, e.actor_user_id, e.event_code, e.details_json, e.occurred_at,
            u.username, a.username AS actor_username
       FROM security_events e
       LEFT JOIN users u ON u.user_id = e.user_id
       LEFT JOIN users a ON a.user_id = e.actor_user_id
      ORDER BY e.security_event_id DESC
      LIMIT ${safeLimit}`
  );
  return rows.map((row) => ({
    id: Number(row.security_event_id),
    userId: row.user_id ? Number(row.user_id) : null,
    username: row.username || null,
    actorUserId: row.actor_user_id ? Number(row.actor_user_id) : null,
    actorUsername: row.actor_username || null,
    eventCode: row.event_code,
    details: (() => {
      try {
        return row.details_json ? JSON.parse(row.details_json) : {};
      } catch {
        return {};
      }
    })(),
    occurredAt: row.occurred_at
  }));
}

async function countRecentFailures(minutes = 15) {
  const safeMinutes = Math.max(1, Math.min(1440, Number.parseInt(minutes, 10) || 15));
  const rows = await db.query(
    `SELECT COUNT(*) AS failed,
            COUNT(DISTINCT COALESCE(user_id, identifier_attempted)) AS targets,
            COUNT(DISTINCT INET6_NTOA(ip_address)) AS source_ips
       FROM login_events
      WHERE occurred_at > NOW(6) - INTERVAL ${safeMinutes} MINUTE
        AND outcome_code IN ('invalid_credentials', 'mfa_failed', 'locked', 'throttled', 'rejected')`
  );
  const row = rows[0] || {};
  return {
    windowMinutes: safeMinutes,
    failed: Number(row.failed) || 0,
    targets: Number(row.targets) || 0,
    sourceIps: Number(row.source_ips) || 0
  };
}

module.exports = {
  record,
  recordDetached,
  listRecent,
  countRecentFailures
};
