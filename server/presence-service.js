"use strict";

// Lightweight feature/presence heartbeat. The workspace and every Studio call
// POST /api/presence/heartbeat periodically; the admin portal uses the result
// to show online/offline, the feature currently in use and total used hours.
const db = require("./db");

const FEATURE_CODES = Object.freeze([
  "workspace",
  "database",
  "diagram",
  "vector",
  "chart",
  "notifications",
  "account"
]);
const ALLOWED_FEATURES = new Set(FEATURE_CODES);
const ONLINE_WINDOW_SECONDS = 180;
const MAX_TICK_SECONDS = 120;

function normalizeFeature(feature) {
  const code = String(feature || "").trim().toLowerCase();
  return ALLOWED_FEATURES.has(code) ? code : "workspace";
}

function normalizePath(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (!trimmed.startsWith("/")) return null;
  return trimmed.split(/[?#]/)[0];
}

async function heartbeat({ userId, feature, path }) {
  const code = normalizeFeature(feature);
  const cleanPath = normalizePath(path);
  await db.query(
    `INSERT INTO user_feature_usage
       (user_id, feature_code, last_path, first_seen_at, last_seen_at, total_seconds)
     VALUES (?, ?, ?, NOW(6), NOW(6), 0)
     ON DUPLICATE KEY UPDATE
       total_seconds = total_seconds + LEAST(${MAX_TICK_SECONDS}, GREATEST(0, TIMESTAMPDIFF(SECOND, last_seen_at, NOW(6)))),
       last_path = COALESCE(VALUES(last_path), last_path),
       last_seen_at = NOW(6)`,
    [Number(userId), code, cleanPath]
  );
  return { feature: code, recordedAt: new Date().toISOString() };
}

async function usageByUser(userIds = null) {
  const params = [];
  let where = "";
  if (Array.isArray(userIds) && userIds.length) {
    where = `WHERE user_id IN (${userIds.map(() => "?").join(",")})`;
    params.push(...userIds.map(Number));
  }
  const rows = await db.query(
    `SELECT user_id, feature_code, last_path, first_seen_at, last_seen_at, total_seconds
       FROM user_feature_usage
       ${where}
      ORDER BY last_seen_at DESC`,
    params
  );
  const map = new Map();
  for (const row of rows) {
    const userId = Number(row.user_id);
    if (!map.has(userId)) map.set(userId, []);
    map.get(userId).push({
      feature: row.feature_code,
      path: row.last_path || null,
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      totalSeconds: Number(row.total_seconds) || 0
    });
  }
  return map;
}

async function featureStats() {
  const rows = await db.query(
    `SELECT feature_code, COUNT(DISTINCT user_id) AS users,
            SUM(total_seconds) AS total_seconds, MAX(last_seen_at) AS last_seen_at
       FROM user_feature_usage
      GROUP BY feature_code
      ORDER BY total_seconds DESC, users DESC`
  );
  return rows.map((row) => ({
    feature: row.feature_code,
    users: Number(row.users) || 0,
    totalSeconds: Number(row.total_seconds) || 0,
    lastSeenAt: row.last_seen_at || null
  }));
}

module.exports = {
  FEATURE_CODES,
  ALLOWED_FEATURES,
  ONLINE_WINDOW_SECONDS,
  MAX_TICK_SECONDS,
  normalizeFeature,
  normalizePath,
  heartbeat,
  usageByUser,
  featureStats
};
