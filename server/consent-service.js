"use strict";

// Cookie/consent ledger for the USaD Consent Center.
// - `consent_records` keeps the current state per consent id.
// - `consent_history` is append-only: every change keeps its own row so the
//   operator can prove what the user accepted, when and under which policy
//   version (Luật BDTTPCN 91/2025/QH15 consent evidence requirement).
// Optional categories that USaD does not deploy (analytics, marketing) are
// stored as 0 and rejected if a client tries to enable them.

const crypto = require("node:crypto");
const db = require("./db");
const { config } = require("./config");
const { ServiceError } = require("./errors");
const auditService = require("./audit-service");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SOURCE_PATTERN = /^[a-z0-9_-]{1,24}$/i;

function truncate(value, maxLength) {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  return clean ? clean.slice(0, maxLength) : null;
}

function toIsoDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeConsentId(value) {
  return typeof value === "string" && UUID_PATTERN.test(value)
    ? value.toLowerCase()
    : crypto.randomUUID();
}

function normalizeSource(value) {
  const clean = String(value || "").trim();
  return SOURCE_PATTERN.test(clean) ? clean.toLowerCase() : "api";
}

function mapRecord(row) {
  if (!row) return null;
  return {
    consentId: String(row.consent_id),
    userId: row.user_id ? Number(row.user_id) : null,
    policyVersion: row.policy_version,
    choices: {
      essential: true,
      preferences: Number(row.preferences_allowed) === 1,
      analytics: Number(row.analytics_allowed) === 1,
      marketing: Number(row.marketing_allowed) === 1
    },
    firstConsentedAt: toIsoDate(row.first_consented_at),
    lastChangedAt: toIsoDate(row.last_changed_at)
  };
}

function mapHistory(row) {
  return {
    eventId: Number(row.event_id),
    consentId: String(row.consent_id),
    policyVersion: row.policy_version,
    actionCode: row.action_code,
    sourceCode: row.source_code,
    choices: {
      essential: true,
      preferences: Number(row.preferences_allowed) === 1,
      analytics: Number(row.analytics_allowed) === 1,
      marketing: Number(row.marketing_allowed) === 1
    },
    createdAt: toIsoDate(row.created_at)
  };
}

async function saveConsent({
  consentId,
  policyVersion,
  choices,
  source,
  userId,
  ip,
  userAgent,
  requestId
}) {
  const version = typeof policyVersion === "string" ? policyVersion.trim() : "";
  if (version !== config.consent.policyVersion) {
    throw new ServiceError(
      400,
      "policy_version_mismatch",
      "Phiên bản chính sách không khớp với phiên bản hiện hành. Vui lòng tải lại trang."
    );
  }
  const rawChoices = choices && typeof choices === "object" ? choices : {};
  if (rawChoices.analytics === true || rawChoices.marketing === true) {
    throw new ServiceError(
      400,
      "consent_category_unavailable",
      "USaD hiện không triển khai cookie phân tích hoặc tiếp thị nên không thể bật các mục đích này."
    );
  }
  const normalized = {
    preferences: rawChoices.preferences === true,
    analytics: false,
    marketing: false
  };
  const normalizedId = normalizeConsentId(consentId);
  const cleanSource = normalizeSource(source);
  const parsedUserId = Number.parseInt(String(userId ?? ""), 10);
  const sessionUserId = Number.isFinite(parsedUserId) && parsedUserId > 0 ? parsedUserId : null;
  const userAgentValue = truncate(userAgent, 512);

  const result = await db.withTransaction(async (connection) => {
    const existingRows = await connection.query(
      "SELECT * FROM consent_records WHERE consent_id = ? LIMIT 1 FOR UPDATE",
      [normalizedId]
    );
    const current = existingRows[0] || null;
    const existingUserId = current && current.user_id ? Number(current.user_id) : null;
    if (existingUserId && sessionUserId && existingUserId !== sessionUserId) {
      throw new ServiceError(
        409,
        "consent_owner_mismatch",
        "Mã đồng ý này đã gắn với tài khoản khác. Vui lòng xóa dữ liệu website trong trình duyệt và thử lại."
      );
    }
    const recordUserId = existingUserId || sessionUserId;
    const previousPreferences = current ? Number(current.preferences_allowed) === 1 : false;

    if (!current) {
      await connection.query(
        `INSERT INTO consent_records
           (consent_id, user_id, policy_version, essential_allowed, preferences_allowed,
            analytics_allowed, marketing_allowed, first_consented_at, last_changed_at)
         VALUES (?, ?, ?, 1, ?, 0, 0, NOW(6), NOW(6))`,
        [normalizedId, recordUserId, version, normalized.preferences ? 1 : 0]
      );
      await connection.query(
        `INSERT INTO consent_history
           (consent_id, user_id, policy_version, essential_allowed, preferences_allowed,
            analytics_allowed, marketing_allowed, action_code, source_code, ip_address, user_agent)
         VALUES (?, ?, ?, 1, ?, 0, 0, 'granted', ?, INET6_ATON(?), ?)`,
        [
          normalizedId,
          recordUserId,
          version,
          normalized.preferences ? 1 : 0,
          cleanSource,
          ip || null,
          userAgentValue
        ]
      );
      if (recordUserId) {
        await auditService.append(
          {
            actorUserId: recordUserId,
            actionCode: "privacy.consent_recorded",
            subjectType: "user",
            subjectId: recordUserId,
            metadata: {
              consentId: normalizedId,
              policyVersion: version,
              preferences: normalized.preferences,
              source: cleanSource
            },
            ip,
            requestId
          },
          connection
        );
      }
      return { changed: true, actionCode: "granted" };
    }

    const changed =
      current.policy_version !== version ||
      Number(current.essential_allowed) !== 1 ||
      previousPreferences !== normalized.preferences ||
      Number(current.analytics_allowed) !== 0 ||
      Number(current.marketing_allowed) !== 0 ||
      (recordUserId || null) !== existingUserId;

    if (!changed) return { changed: false, actionCode: null };

    const actionCode =
      previousPreferences && !normalized.preferences ? "withdrawn" : "updated";

    await connection.query(
      `UPDATE consent_records
          SET user_id = ?, policy_version = ?, essential_allowed = 1,
              preferences_allowed = ?, analytics_allowed = 0, marketing_allowed = 0,
              last_changed_at = NOW(6)
        WHERE consent_id = ?`,
      [recordUserId, version, normalized.preferences ? 1 : 0, normalizedId]
    );
    await connection.query(
      `INSERT INTO consent_history
         (consent_id, user_id, policy_version, essential_allowed, preferences_allowed,
          analytics_allowed, marketing_allowed, action_code, source_code, ip_address, user_agent)
       VALUES (?, ?, ?, 1, ?, 0, 0, ?, ?, INET6_ATON(?), ?)`,
      [
        normalizedId,
        recordUserId,
        version,
        normalized.preferences ? 1 : 0,
        actionCode,
        cleanSource,
        ip || null,
        userAgentValue
      ]
    );
    if (recordUserId) {
      await auditService.append(
        {
          actorUserId: recordUserId,
          actionCode: "privacy.consent_recorded",
          subjectType: "user",
          subjectId: recordUserId,
          metadata: {
            consentId: normalizedId,
            policyVersion: version,
            preferences: normalized.preferences,
            action: actionCode,
            source: cleanSource
          },
          ip,
          requestId
        },
        connection
      );
    }
    return { changed: true, actionCode };
  });

  const rows = await db.query("SELECT * FROM consent_records WHERE consent_id = ? LIMIT 1", [
    normalizedId
  ]);
  return {
    changed: result.changed,
    actionCode: result.actionCode,
    record: mapRecord(rows[0])
  };
}

async function getConsentForUser(userId) {
  const records = await db.query(
    "SELECT * FROM consent_records WHERE user_id = ? ORDER BY last_changed_at DESC LIMIT 5",
    [userId]
  );
  const history = await db.query(
    `SELECT event_id, consent_id, policy_version, essential_allowed, preferences_allowed,
            analytics_allowed, marketing_allowed, action_code, source_code, created_at
       FROM consent_history
      WHERE user_id = ?
      ORDER BY created_at DESC, event_id DESC
      LIMIT 50`,
    [userId]
  );
  return {
    current: mapRecord(records[0] || null),
    history: history.map(mapHistory),
    policyVersion: config.consent.policyVersion
  };
}

module.exports = {
  saveConsent,
  getConsentForUser,
  normalizeConsentId,
  UUID_PATTERN
};

