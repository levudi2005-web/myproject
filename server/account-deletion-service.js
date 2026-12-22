"use strict";

// Personal-data deletion workflow for USaD.
// Every request is stored in `data_deletion_requests` and reviewed by an
// administrator in the admin portal. Approval performs a real erasure:
// credentials, OAuth identities, profile, sessions, workspace files and
// personal fields are removed/anonymised; the user row becomes a pseudonymous
// tombstone so append-only audit/consent evidence keeps its integrity.
// `oauth_data` requests are executed immediately (self-service) because they
// only unlink providers and scrub stored provider profile metadata.

const db = require("./db");
const { ServiceError } = require("./errors");
const auditService = require("./audit-service");
const workspaceService = require("./workspace-service");

const REQUEST_SCOPES = Object.freeze(["account", "personal_data", "oauth_data"]);
const REVIEW_ACTIONS = Object.freeze(["approve", "reject"]);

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

function maskEmail(email) {
  const value = String(email || "");
  const at = value.indexOf("@");
  if (at <= 0) return value ? "***" : "";
  return `${value.slice(0, 1)}***${value.slice(at)}`;
}

function mapRequest(row, { includeUser = false } = {}) {
  const mapped = {
    requestId: Number(row.request_id),
    scope: row.request_scope,
    status: row.status_code,
    note: row.request_note || null,
    resolutionNote: row.resolution_note || null,
    requestedAt: toIsoDate(row.requested_at),
    processedAt: toIsoDate(row.processed_at)
  };
  if (includeUser) {
    mapped.userId = Number(row.user_id);
    mapped.username = row.username || null;
    mapped.emailMasked = maskEmail(row.email);
  }
  return mapped;
}

async function getRoles(connection, userId) {
  const rows = await connection.query(
    "SELECT role_code FROM user_roles WHERE user_id = ? AND revoked_at IS NULL",
    [userId]
  );
  return rows.map((row) => String(row.role_code));
}

function hasAdminRole(roles) {
  return roles.some((role) => role === "admin" || role === "super_admin");
}

async function requestDeletion({
  userId,
  scope,
  confirmUsername,
  note,
  ip,
  userAgent,
  requestId
}) {
  const cleanScope = String(scope || "").trim();
  if (!REQUEST_SCOPES.includes(cleanScope)) {
    throw new ServiceError(
      400,
      "invalid_deletion_scope",
      "Phạm vi yêu cầu xóa dữ liệu không hợp lệ."
    );
  }
  const cleanConfirm = String(confirmUsername || "").trim();
  const cleanNote = truncate(note, 500);
  const userAgentValue = truncate(userAgent, 512);

  const outcome = await db.withTransaction(async (connection) => {
    const users = await connection.query(
      `SELECT user_id, username, email, status_code, deleted_at
         FROM users WHERE user_id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
      [userId]
    );
    if (!users.length) {
      throw new ServiceError(404, "user_not_found", "Không tìm thấy tài khoản.");
    }
    const user = users[0];
    const roles = await getRoles(connection, userId);
    if (hasAdminRole(roles)) {
      throw new ServiceError(
        400,
        "admin_target_forbidden",
        "Tài khoản quản trị không thể xóa dữ liệu từ trang người dùng."
      );
    }
    if (!cleanConfirm || cleanConfirm.toLowerCase() !== String(user.username).toLowerCase()) {
      throw new ServiceError(
        400,
        "confirmation_mismatch",
        "Vui lòng nhập đúng tên đăng nhập để xác nhận yêu cầu."
      );
    }

    if (cleanScope === "oauth_data") {
      const credentials = await connection.query(
        "SELECT 1 AS found FROM user_credentials WHERE user_id = ? LIMIT 1",
        [userId]
      );
      const identities = await connection.query(
        `SELECT external_identity_id
           FROM user_external_identities
          WHERE user_id = ? AND unlinked_at IS NULL
          FOR UPDATE`,
        [userId]
      );
      if (!credentials.length && identities.length) {
        throw new ServiceError(
          409,
          "password_required_before_oauth_erasure",
          "Tài khoản chưa có mật khẩu riêng. Hãy đặt mật khẩu trước khi xóa toàn bộ dữ liệu OAuth để tránh mất quyền truy cập."
        );
      }
      await connection.query(
        "DELETE FROM user_external_identities WHERE user_id = ? AND unlinked_at IS NOT NULL",
        [userId]
      );
      await connection.query(
        `UPDATE user_external_identities
            SET unlinked_at = NOW(6), provider_email = NULL,
                provider_username = NULL, avatar_url = NULL
          WHERE user_id = ? AND unlinked_at IS NULL`,
        [userId]
      );
      const inserted = await connection.query(
        `INSERT INTO data_deletion_requests
           (user_id, request_scope, status_code, request_note, resolution_note,
            requested_at, processed_at, source_ip, user_agent)
         VALUES (?, 'oauth_data', 'completed', ?, 'self-service: OAuth links and provider profile metadata erased',
                 NOW(6), NOW(6), INET6_ATON(?), ?)`,
        [userId, cleanNote, ip || null, userAgentValue]
      );
      const newRequestId = Number(inserted.insertId);
      await auditService.append(
        {
          actorUserId: userId,
          actionCode: "privacy.oauth_data_erased",
          subjectType: "user",
          subjectId: userId,
          metadata: {
            requestId: newRequestId,
            scope: "oauth_data",
            activeIdentitiesRemoved: identities.length
          },
          ip,
          requestId
        },
        connection
      );
      return { requestId: newRequestId, scope: "oauth_data", status: "completed" };
    }

    const pending = await connection.query(
      "SELECT request_id FROM data_deletion_requests WHERE user_id = ? AND status_code = 'pending' LIMIT 1",
      [userId]
    );
    if (pending.length) {
      throw new ServiceError(
        409,
        "deletion_request_pending",
        "Bạn đã có một yêu cầu xóa dữ liệu đang chờ xử lý.",
        { requestId: Number(pending[0].request_id) }
      );
    }
    const inserted = await connection.query(
      `INSERT INTO data_deletion_requests
         (user_id, request_scope, status_code, request_note, source_ip, user_agent)
       VALUES (?, ?, 'pending', ?, INET6_ATON(?), ?)`,
      [userId, cleanScope, cleanNote, ip || null, userAgentValue]
    );
    const newRequestId = Number(inserted.insertId);
    await auditService.append(
      {
        actorUserId: userId,
        actionCode: "privacy.deletion_requested",
        subjectType: "user",
        subjectId: userId,
        metadata: { requestId: newRequestId, scope: cleanScope },
        ip,
        requestId
      },
      connection
    );
    return { requestId: newRequestId, scope: cleanScope, status: "pending" };
  });

  const rows = await db.query(
    "SELECT * FROM data_deletion_requests WHERE request_id = ? LIMIT 1",
    [outcome.requestId]
  );
  return mapRequest(rows[0]);
}

async function listUserRequests(userId) {
  const rows = await db.query(
    `SELECT request_id, request_scope, status_code, request_note, resolution_note,
            requested_at, processed_at
       FROM data_deletion_requests
      WHERE user_id = ?
      ORDER BY requested_at DESC, request_id DESC
      LIMIT 20`,
    [userId]
  );
  return rows.map((row) => mapRequest(row));
}

async function listAdminRequests({ status = "pending", limit = 60 } = {}) {
  const parsedLimit = Math.min(Math.max(Number.parseInt(String(limit ?? ""), 10) || 60, 1), 200);
  const allowedStatus = ["pending", "processing", "completed", "rejected", "all"];
  const cleanStatus = allowedStatus.includes(String(status)) ? String(status) : "pending";
  const where = cleanStatus === "all" ? "" : "WHERE r.status_code = ?";
  const params = cleanStatus === "all" ? [parsedLimit] : [cleanStatus, parsedLimit];
  const rows = await db.query(
    `SELECT r.request_id, r.user_id, r.request_scope, r.status_code, r.request_note,
            r.resolution_note, r.requested_at, r.processed_at,
            u.username, u.email
       FROM data_deletion_requests r
       JOIN users u ON u.user_id = r.user_id
       ${where}
      ORDER BY r.requested_at DESC, r.request_id DESC
      LIMIT ?`,
    params
  );
  return rows.map((row) => mapRequest(row, { includeUser: true }));
}

async function reviewRequest({ requestId, action, note, actorUserId, auditRequestId, ip }) {
  const cleanAction = String(action || "").trim().toLowerCase();
  if (!REVIEW_ACTIONS.includes(cleanAction)) {
    throw new ServiceError(400, "invalid_review_action", "Thao tác xử lý không hợp lệ.");
  }
  const cleanNote = truncate(note, 500);
  const outcome = await db.withTransaction(async (connection) => {
    const requests = await connection.query(
      "SELECT * FROM data_deletion_requests WHERE request_id = ? LIMIT 1 FOR UPDATE",
      [requestId]
    );
    if (!requests.length) {
      throw new ServiceError(404, "deletion_request_not_found", "Không tìm thấy yêu cầu xóa dữ liệu.");
    }
    const request = requests[0];
    if (request.status_code !== "pending") {
      throw new ServiceError(
        409,
        "deletion_request_already_processed",
        "Yêu cầu này đã được xử lý trước đó."
      );
    }
    const userId = Number(request.user_id);

    if (cleanAction === "reject") {
      await connection.query(
        `UPDATE data_deletion_requests
            SET status_code = 'rejected', processed_at = NOW(6),
                processed_by_user_id = ?, resolution_note = ?
          WHERE request_id = ?`,
        [actorUserId || null, cleanNote, requestId]
      );
      await auditService.append(
        {
          actorUserId: actorUserId || null,
          actionCode: "admin.deletion_request_rejected",
          subjectType: "user",
          subjectId: userId,
          metadata: { requestId: Number(requestId), scope: request.request_scope },
          ip,
          requestId: auditRequestId
        },
        connection
      );
      return { requestId: Number(requestId), status: "rejected", workspaceRow: null };
    }

    const users = await connection.query(
      `SELECT user_id, username, email, status_code, deleted_at
         FROM users WHERE user_id = ? LIMIT 1 FOR UPDATE`,
      [userId]
    );
    if (!users.length) {
      await connection.query(
        `UPDATE data_deletion_requests
            SET status_code = 'completed', processed_at = NOW(6),
                processed_by_user_id = ?, resolution_note = ?
          WHERE request_id = ?`,
        [actorUserId || null, cleanNote || "user row already absent", requestId]
      );
      return { requestId: Number(requestId), status: "completed", workspaceRow: null };
    }
    const user = users[0];
    const roles = await getRoles(connection, userId);
    if (hasAdminRole(roles)) {
      throw new ServiceError(
        400,
        "admin_target_forbidden",
        "Không thể xóa dữ liệu tài khoản quản trị từ quy trình này."
      );
    }
    const workspaceRows = await connection.query(
      "SELECT * FROM user_workspaces WHERE user_id = ? LIMIT 1",
      [userId]
    );
    const workspaceRow = workspaceRows[0] || null;

    await connection.query(
      "DELETE rt FROM refresh_tokens rt JOIN auth_sessions s ON s.session_id = rt.session_id WHERE s.user_id = ?",
      [userId]
    );
    await connection.query("DELETE FROM auth_sessions WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM remembered_devices WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM auth_challenges WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM user_external_identities WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM user_credentials WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM user_profiles WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM notifications WHERE recipient_user_id = ?", [userId]);
    await connection.query("DELETE FROM notification_preferences WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM user_feature_usage WHERE user_id = ?", [userId]);
    await connection.query(
      `UPDATE login_events
          SET user_id = NULL, identifier_attempted = NULL,
              ip_address = NULL, user_agent = NULL
        WHERE user_id = ?`,
      [userId]
    );
    await connection.query(
      "DELETE FROM security_events WHERE user_id = ? OR actor_user_id = ?",
      [userId, userId]
    );
    await connection.query("UPDATE consent_records SET user_id = NULL WHERE user_id = ?", [userId]);
    await connection.query("UPDATE consent_history SET user_id = NULL WHERE user_id = ?", [userId]);
    await connection.query(
      "UPDATE user_policy_acceptances SET source_ip = NULL, user_agent = NULL WHERE user_id = ?",
      [userId]
    );
    await connection.query("DELETE FROM user_workspaces WHERE user_id = ?", [userId]);
    await connection.query("DELETE FROM user_roles WHERE user_id = ?", [userId]);
    await connection.query(
      `UPDATE users
          SET username = ?, email = ?, status_code = 'disabled',
              email_verified_at = NULL, deleted_at = COALESCE(deleted_at, NOW(6))
        WHERE user_id = ?`,
      [`deleted_user_${userId}`, `deleted+${userId}@deleted.invalid`, userId]
    );
    await connection.query(
      `UPDATE data_deletion_requests
          SET status_code = 'completed', processed_at = NOW(6),
              processed_by_user_id = ?, resolution_note = ?
        WHERE request_id = ?`,
      [actorUserId || null, cleanNote || "personal data erased and account disabled", requestId]
    );
    await auditService.append(
      {
        actorUserId: actorUserId || null,
        actionCode: "admin.deletion_request_approved",
        subjectType: "user",
        subjectId: userId,
        metadata: {
          requestId: Number(requestId),
          scope: request.request_scope,
          mode: "erasure_anonymization",
          workspacePurged: Boolean(workspaceRow),
          previousStatus: user.status_code
        },
        ip,
        requestId: auditRequestId
      },
      connection
    );
    return { requestId: Number(requestId), status: "completed", userId, workspaceRow };
  });

  if (outcome.workspaceRow) {
    try {
      await workspaceService.purgeWorkspaceResources(outcome.workspaceRow);
    } catch (error) {
      console.error("[usad-backend] Deletion request workspace purge failed:", error.message);
    }
  }
  return {
    requestId: outcome.requestId,
    status: outcome.status,
    userId: outcome.userId || null,
    workspacePurged: Boolean(outcome.workspaceRow)
  };
}

module.exports = {
  REQUEST_SCOPES,
  REVIEW_ACTIONS,
  requestDeletion,
  listUserRequests,
  listAdminRequests,
  reviewRequest
};
