"use strict";

// In-app notification center backed by the existing `notifications` table.
// Currently used for storage-quota alerts at 70/80/90/100 percent.
const db = require("./db");

const QUOTA_THRESHOLDS = [70, 80, 90, 100];
const QUOTA_NOTIFICATION_TYPE = "storage_quota_alert";

function alertLevelForPercent(percent) {
  if (percent >= 100) return "critical";
  if (percent >= 90) return "danger";
  if (percent >= 80) return "warning";
  if (percent >= 70) return "notice";
  return "none";
}

function crossedThreshold(previousPercent, nextPercent) {
  if (!Number.isFinite(previousPercent) || !Number.isFinite(nextPercent)) return null;
  let crossed = null;
  for (const threshold of QUOTA_THRESHOLDS) {
    if (previousPercent < threshold && nextPercent >= threshold) crossed = threshold;
  }
  return crossed;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

async function createQuotaAlert({ userId, previousPercent, usedPercent, usedBytes, quotaBytes }) {
  const threshold = crossedThreshold(previousPercent, usedPercent);
  if (threshold === null) return null;
  const level = threshold >= 100 ? "critical" : threshold >= 90 ? "danger" : threshold >= 80 ? "warning" : "notice";
  const title =
    threshold >= 100 ? "Dung lượng lưu trữ đã đầy" : `Dung lượng lưu trữ đạt ${threshold}%`;
  const body = `Tài khoản đã dùng ${formatBytes(usedBytes)} / ${formatBytes(quotaBytes)} (${Math.round(usedPercent)}%).`;
  await db.query(
    `INSERT IGNORE INTO notification_types (notification_type_code, display_name, is_active)
     VALUES (?, ?, 1)`,
    [QUOTA_NOTIFICATION_TYPE, "Cảnh báo ngưỡng dung lượng lưu trữ"]
  );
  const result = await db.query(
    `INSERT INTO notifications
       (recipient_user_id, notification_type_code, title, body_text, payload_json)
     VALUES (?, ?, ?, ?, ?)`,
    [
      Number(userId),
      QUOTA_NOTIFICATION_TYPE,
      title,
      body,
      JSON.stringify({ threshold, level, usedPercent: Math.round(usedPercent), usedBytes, quotaBytes })
    ]
  );
  return { notificationId: Number(result.insertId), threshold, level, title, body };
}

async function listForUser(userId, limit = 20) {
  const safeLimit = Math.max(1, Math.min(100, Number.parseInt(limit, 10) || 20));
  const rows = await db.query(
    `SELECT notification_id, notification_type_code, title, body_text, payload_json, created_at, read_at
       FROM notifications
      WHERE recipient_user_id = ?
      ORDER BY created_at DESC, notification_id DESC
      LIMIT ${safeLimit}`,
    [Number(userId)]
  );
  return rows.map((row) => ({
    notificationId: Number(row.notification_id),
    typeCode: row.notification_type_code,
    title: row.title,
    body: row.body_text,
    payload: (() => {
      try {
        return row.payload_json ? JSON.parse(row.payload_json) : {};
      } catch {
        return {};
      }
    })(),
    createdAt: row.created_at,
    readAt: row.read_at
  }));
}

async function unreadCount(userId) {
  const rows = await db.query(
    "SELECT COUNT(*) AS unread FROM notifications WHERE recipient_user_id = ? AND read_at IS NULL",
    [Number(userId)]
  );
  return Number(rows[0].unread) || 0;
}

async function markRead(userId, notificationId) {
  const result = await db.query(
    `UPDATE notifications SET read_at = NOW(6)
      WHERE notification_id = ? AND recipient_user_id = ? AND read_at IS NULL`,
    [Number(notificationId), Number(userId)]
  );
  return { updated: Number(result.affectedRows) > 0 };
}

async function markAllRead(userId) {
  const result = await db.query(
    "UPDATE notifications SET read_at = NOW(6) WHERE recipient_user_id = ? AND read_at IS NULL",
    [Number(userId)]
  );
  return { updated: Number(result.affectedRows) || 0 };
}

module.exports = {
  QUOTA_THRESHOLDS,
  QUOTA_NOTIFICATION_TYPE,
  alertLevelForPercent,
  crossedThreshold,
  createQuotaAlert,
  listForUser,
  unreadCount,
  markRead,
  markAllRead
};
