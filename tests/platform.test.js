"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { createRequire } = require("node:module");

const projectRoot = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(projectRoot, file), "utf8");
const exists = (file) => fs.existsSync(path.join(projectRoot, file));

process.env.USAD_HMAC_SECRET =
  process.env.USAD_HMAC_SECRET || "test-hmac-secret-0123456789abcdef0123456789";
const serverRequire = createRequire(path.join(projectRoot, "server/package.json"));
const { config } = serverRequire("./config.js");
const workspace = serverRequire("./workspace-service.js");
const authService = serverRequire("./auth-service.js");

test("workspace quota defaults to exactly 100 MiB per normal account", () => {
  assert.equal(config.workspace.quotaBytes, 100 * 1024 * 1024);
  assert.equal(config.workspace.memoryLimit, "100m");
  assert.equal(config.workspace.enabled, true);
});

test("admin accounts are detected as admin roles and never treated as normal users", () => {
  assert.equal(authService.hasAdminRole(["admin"]), true);
  assert.equal(authService.hasAdminRole(["super_admin"]), true);
  assert.equal(authService.hasAdminRole(["user"]), false);
  assert.equal(authService.hasAdminRole([]), false);
});

test("workspace paths reject traversal, absolute paths and control characters", () => {
  assert.equal(workspace.normalizeRelativePath("notes/query.sql"), "notes/query.sql");
  assert.equal(workspace.normalizeRelativePath("tệp mới.txt"), "tệp mới.txt");
  for (const invalid of ["../secret", "a/../../b", "/etc/passwd", "a\\b", "a//b", "./a", "a|b", "a\tb", ""]) {
    assert.throws(() => workspace.normalizeRelativePath(invalid), /invalid_path|Đường dẫn|Thiếu/);
  }
  assert.equal(workspace.normalizeRelativePath("", { allowEmpty: true }), "");
});

test("user login page no longer exposes an admin login form or admin link", () => {
  const auth = read("auth.html");
  assert.doesNotMatch(auth, /\/admin\//i);
  assert.doesNotMatch(auth, /admin-login|Đăng nhập quản trị|Quản trị USaD/i);
  assert.match(auth, /js\/github-auth\.js/);
});

test("admin portal is separate, noindex, has no footer and keeps its own cookie", () => {
  assert.ok(exists("admin/index.html"));
  assert.ok(exists("admin/admin.js"));
  const adminHtml = read("admin/index.html");
  assert.match(adminHtml, /name="robots" content="noindex, nofollow"/);
  assert.match(adminHtml, /id="admin-login-form"/);
  assert.match(adminHtml, /id="admin-dashboard"/);
  assert.match(adminHtml, /data-panel="privacy"/);
  assert.match(adminHtml, /id="admin-deletion-body"/);
  assert.doesNotMatch(adminHtml, /<footer\b[^>]*class="site-footer"/i);
  const indexHtml = read("server/index.js");
  assert.match(indexHtml, /sessionCookieName/);
  assert.match(indexHtml, /path: "\/api\/admin", sameSite: "Strict"/);
  assert.match(indexHtml, /portal: "admin"/);
  assert.match(indexHtml, /portal: "user"/);
});

test("admin portal exposes MFA, security centre, audit log and quota controls", () => {
  const adminHtml = read("admin/index.html");
  const adminJs = read("admin/admin.js");
  for (const id of [
    "mfa-status",
    "mfa-enroll-button",
    "mfa-enroll-panel",
    "mfa-confirm-code",
    "mfa-disable-code",
    "security-chain-status",
    "security-otp-mode",
    "admin-audit-body",
    "runtime-pool-total"
  ]) {
    assert.match(adminHtml, new RegExp(`id="${id}"`), `missing #${id} in admin/index.html`);
  }
  for (const endpoint of [
    "/admin/mfa/status",
    "/admin/mfa/enroll",
    "/admin/mfa/confirm",
    "/admin/mfa/disable",
    "/admin/security-center",
    "/admin/audit-logs",
    "/admin/users/quota"
  ]) {
    assert.ok(adminJs.includes(endpoint), `admin/admin.js must call ${endpoint}`);
  }
});

test("hardening migration keeps login outcome mfa_failed and removes the audit actor FK", () => {
  const constraints = read("database/03_constraints.sql");
  const migration = read("database/migrations/V003__hardening_audit_mfa_storage.sql");
  for (const sql of [constraints, migration]) {
    assert.match(sql, /'mfa_failed'/);
  }
  assert.match(migration, /audit_logs DROP FOREIGN KEY IF EXISTS fk_audit_logs_actor/);
  assert.match(constraints, /`audit_logs\.actor_user_id` is intentionally NOT a foreign key/);
  assert.doesNotMatch(constraints, /CONSTRAINT `fk_audit_logs_actor`/);
});

test("workspace page is available and uses the dedicated dashboard script", () => {
  assert.ok(exists("workspace.html"));
  assert.ok(exists("js/workspace.js"));
  const html = read("workspace.html");
  assert.match(html, /id="workspace-content"/);
  assert.match(html, /js\/workspace\.js/);
  assert.match(html, /tools\/database-studio\//);
  assert.match(html, /tools\/diagram-studio\//);
  assert.match(html, /data-i18n="nav\.studioDiagram"/);
  assert.match(html, /data-i18n="studioDiagram\.open"/);
  assert.doesNotMatch(html, /<footer\b[^>]*class="site-footer"/i);
});

test("homepage sends signed-in users to the workspace and the real Database/Diagram Studio", () => {
  const home = read("index.html");
  assert.match(home, /id="start-link" href="workspace\.html"/);
  assert.match(home, /class="tool-card database-card" href="tools\/database-studio\/"/);
  assert.match(home, /class="tool-card diagram-card" href="tools\/diagram-studio\/"/);
});

test("database seed contains the two accounts as bcrypt hashes and no plaintext passwords", () => {
  const seed = read("database/10_seed_accounts.sql");
  assert.match(seed, /'admin'/);
  assert.match(seed, /'demo_user'/);
  assert.match(seed, /\$2b\$12\$/);
  assert.doesNotMatch(seed, /UsadAdmin@|DemoUser@|StrongPass@/);
  const migration = read("database/11_workspaces_and_admin.sql");
  assert.match(migration, /session_scope/);
  assert.match(migration, /user_workspaces/);
  assert.match(migration, /quota_bytes BIGINT UNSIGNED NOT NULL DEFAULT 104857600/);
});

test("Dockerfile defines a minimal non-root workspace container", () => {
  const dockerfile = read("server/workspace/Dockerfile");
  assert.match(dockerfile, /^FROM alpine:3\.20/m);
  assert.match(dockerfile, /USER 1000:1000/);
  assert.match(dockerfile, /WORKDIR \/workspace/);
});

test("upgraded interface shares design system, 2D effects and overview dashboard", () => {
  for (const file of ["css/usad.css", "js/effects.js"]) {
    assert.ok(exists(file), `${file} should exist`);
  }
  const home = read("index.html");
  assert.match(home, /css\/usad\.css/);
  assert.match(home, /js\/effects\.js/);
  assert.match(home, /data-effects="hero"/);
  assert.match(home, /id="overview"/);
  assert.match(home, /id="security"/);
  assert.match(home, /id="tools-title"/);

  const auth = read("auth.html");
  assert.match(auth, /css\/usad\.css/);
  assert.match(auth, /js\/effects\.js/);
  assert.match(auth, /data-effects="auth"/);
  assert.match(auth, /data-provider="google"/);
  assert.match(auth, /data-provider="facebook"/);
  assert.match(auth, /data-provider="github"/);
  assert.match(auth, /data-provider="discord"/);
  assert.match(auth, /oauth-note/);

  const workspaceHtml = read("workspace.html");
  assert.match(workspaceHtml, /css\/usad\.css/);
  assert.match(workspaceHtml, /data-effects="dashboard"/);
  for (const id of [
    "overview-files-count",
    "overview-storage-used",
    "overview-storage-percent",
    "overview-workspace-status",
    "overview-notifications",
    "user-avatar"
  ]) {
    assert.match(workspaceHtml, new RegExp(`id="${id}"`));
  }
  for (const file of ["css/about.css", "css/style.css", "css/dashboard.css", "css/info.css", "css/footer.css"]) {
    assert.match(read(file), /usad\.css/, `${file} should import the shared design system`);
  }
});

test("information pages are production-facing and OAuth setup documentation exists", () => {
  for (const page of ["terms.html", "privacy.html", "cookies.html", "security-policy.html", "data-deletion.html"]) {
    assert.ok(exists(page), `${page} should exist`);
  }
  const support = read("support.html");
  assert.doesNotMatch(support, /mô phỏng|demo sign-in|CẦN BỔ SUNG/i);
  assert.match(support, /levudi2005@gmail\.com/);
  const about = read("about.html");
  assert.doesNotMatch(about, /CẦN BỔ SUNG|Vector Studio và Chart Studio vẫn đang ở mức giới thiệu/);
  assert.match(about, /OAuth 2\.0/);
  const setup = read("OAUTH_SETUP.md");
  assert.match(setup, /GOOGLE_CLIENT_ID/);
  assert.match(setup, /FACEBOOK_APP_ID/);
  assert.match(setup, /GITHUB_CLIENT_ID/);
  assert.match(setup, /DISCORD_CLIENT_ID/);
  assert.match(setup, /api\/auth\/oauth\/google\/callback/);
  assert.match(setup, /api\/auth\/oauth\/facebook\/callback/);
  assert.match(setup, /api\/auth\/oauth\/github\/callback/);
  assert.match(setup, /api\/auth\/oauth\/discord\/callback/);
  assert.match(read("server/.env.example"), /USAD_PUBLIC_URL=https:\/\/usad\.duckdns\.org/);
});

test("seed permissions stay in parity with admin RBAC permissions", () => {
  const rbac = serverRequire("./rbac.js");
  const seed = read("database/05_seed_data.sql");
  for (const permission of rbac.ADMIN_ROLE_PERMISSIONS.admin) {
    assert.ok(
      seed.includes(`('${permission}',`),
      `database/05_seed_data.sql should define permission ${permission}`
    );
    assert.ok(
      seed.includes(`('admin', '${permission}')`),
      `database/05_seed_data.sql should grant admin ${permission}`
    );
  }
});
