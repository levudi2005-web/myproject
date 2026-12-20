"use strict";

// Operator utility: issue/rotate the bank-style admin security card (CSC 4 +
// MMD 6) for an admin account and write the one-time values to the root-only
// credentials file. Run with the same environment as usad-backend, e.g.:
//   set -a; . /etc/usad/backend.env; set +a; node server/scripts/issue-admin-card.js admin
const fs = require("node:fs");
const db = require("../db");
const adminCardService = require("../admin-card-service");
const auditService = require("../audit-service");

const ADMIN_ROLES = new Set(["admin", "super_admin"]);
const CREDENTIALS_FILE = process.env.USAD_ADMIN_CREDENTIALS_FILE || "/etc/usad/admin-credentials.txt";
const MARKER = "--- ADMIN SECURITY CARD (CSC/MMD) ---";

async function main() {
  const username = String(process.argv[2] || "admin").trim();
  if (!username) throw new Error("Missing admin username");
  const rows = await db.query(
    `SELECT u.user_id, u.username,
            (SELECT GROUP_CONCAT(ur.role_code) FROM user_roles ur
              WHERE ur.user_id = u.user_id AND ur.revoked_at IS NULL) AS roles
       FROM users u
      WHERE u.username = ? AND u.deleted_at IS NULL LIMIT 1`,
    [username]
  );
  if (!rows.length) throw new Error(`Admin account not found: ${username}`);
  const user = rows[0];
  const roles = String(user.roles || "").split(",").map((item) => item.trim());
  if (!roles.some((role) => ADMIN_ROLES.has(role))) {
    throw new Error(`${username} does not have an admin role`);
  }
  const card = await adminCardService.issueCard(Number(user.user_id));
  const masked = adminCardService.maskCardUid(card.cardUid);
  await auditService.append({
    actorUserId: Number(user.user_id),
    actionCode: card.rotated ? "admin.security_card_rotated" : "admin.security_card_issued",
    subjectType: "user",
    subjectId: Number(user.user_id),
    metadata: { cardMasked: masked, rotated: card.rotated, source: "cli" },
    ip: null,
    requestId: null
  });

  let existing = "";
  try {
    existing = fs.readFileSync(CREDENTIALS_FILE, "utf8");
  } catch {
    existing = "";
  }
  const markerIndex = existing.indexOf(MARKER);
  if (markerIndex >= 0) existing = existing.slice(0, markerIndex);
  const section = [
    MARKER,
    `username: ${user.username}`,
    `card: ${card.cardUid}`,
    `CSC (4 digits): ${card.csc}`,
    `MMD (6 digits): ${card.mmd}`,
    `issued: ${card.issuedAt}`,
    "note: required together with the password at https://usad.duckdns.org/admin/; keep this file root-only (chmod 600).",
    ""
  ].join("\n");
  const content = `${existing.trimEnd()}\n\n${section}`;
  fs.writeFileSync(CREDENTIALS_FILE, content, { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(CREDENTIALS_FILE, 0o600);
  } catch {
    /* best effort */
  }
  console.log(JSON.stringify({ ok: true, username: user.username, cardMasked: masked, rotated: card.rotated, credentialsFile: CREDENTIALS_FILE }));
  await db.closePool().catch(() => {});
}

main().catch(async (error) => {
  console.error("[issue-admin-card] failed:", error.message);
  await db.closePool().catch(() => {});
  process.exit(1);
});
