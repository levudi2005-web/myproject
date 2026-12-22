"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const projectRoot = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(projectRoot, file), "utf8");
const legalPages = ["terms.html", "privacy.html", "cookies.html", "security-policy.html", "data-deletion.html"];

test("Legal Center pages are public, bilingual and linked from the footer", () => {
  for (const page of legalPages) {
    const html = read(page);
    assert.match(html, /<html lang="vi"/, `${page} should default to Vietnamese`);
    assert.match(html, /data-language="vi"/);
    assert.match(html, /data-language="en"/);
    assert.match(html, /class="lang-vi"/);
    assert.match(html, /class="lang-en"/);
    assert.match(html, /<title data-vi="[^"]+" data-en="[^"]+"/);
    assert.match(html, /css\/footer\.css/, `${page} should load footer.css`);
    assert.match(html, /css\/consent\.css/, `${page} should load consent.css`);
    assert.match(html, /js\/consent\.js/, `${page} should load consent.js`);
    assert.match(html, /js\/footer\.js/, `${page} should load footer.js`);
    assert.match(html, /js\/info\.js/, `${page} should load info.js`);
    assert.match(html, /2026-12-21/);
    assert.doesNotMatch(html, /support@usad\.io\.vn/);
    assert.doesNotMatch(html, /<footer\b[^>]*>\s*<\/footer>/);
  }
});

test("Terms of Service covers the required legal sections", () => {
  const terms = read("terms.html");
  for (const keyword of [
    "Giới thiệu về USaD",
    "Điều kiện sử dụng",
    "Đăng ký tài khoản",
    "Trách nhiệm của người dùng",
    "Quyền và nghĩa vụ của USaD",
    "Quy định sử dụng Workspace",
    "Quyền sở hữu dữ liệu",
    "Các hành vi bị nghiêm cấm",
    "Chính sách kiểm duyệt",
    "Tạm khóa và đóng tài khoản",
    "Dịch vụ tích hợp bên thứ ba",
    "Giới hạn trách nhiệm",
    "Cơ chế khiếu nại",
    "Cập nhật điều khoản"
  ]) {
    assert.ok(terms.includes(keyword), `Terms should include: ${keyword}`);
  }
  assert.match(terms, /Google, Facebook, GitHub hoặc Discord/);
  assert.doesNotMatch(terms, /Facebook và X|Google \/ Facebook \/ X/);
});

test("Privacy Policy lists actual stored data, retention, sharing and rights", () => {
  const privacy = read("privacy.html");
  for (const keyword of [
    "username",
    "email",
    "bcrypt",
    "OAuth",
    "Phiên và thiết bị",
    "IP",
    "login_events",
    "security_events",
    "Audit Logs",
    "Workspace",
    "Dự án, sơ đồ, SQL",
    "Thời gian lưu trữ",
    "Chia sẻ dữ liệu",
    "Quyền của bạn",
    "data-deletion.html",
    "91/2025/QH15",
    "356/2025/NĐ-CP",
    "Google Fonts"
  ]) {
    assert.ok(privacy.includes(keyword), `Privacy policy should include: ${keyword}`);
  }
  assert.doesNotMatch(privacy, /không thu thập dữ liệu/i);
});

test("Cookie Policy distinguishes Cookie vs Session and documents the Consent Center", () => {
  const cookies = read("cookies.html");
  for (const keyword of [
    "Cookie và Session khác nhau",
    "usad_session",
    "usad_device",
    "usad_oauth_state",
    "usad_admin_session",
    "usad_cookie_consent",
    "usad_language",
    "usad_theme",
    "Consent Center",
    "consent_records",
    "consent_history",
    "Analytics",
    "Marketing",
    "data-consent-open",
    "Google Fonts"
  ]) {
    assert.ok(cookies.includes(keyword), `Cookie policy should include: ${keyword}`);
  }
});

test("Security policy and data deletion page describe the real implemented controls", () => {
  const security = read("security-policy.html");
  for (const keyword of [
    "PKCE S256",
    "JWKS",
    "debug_token",
    "phương thức đăng nhập cuối cùng",
    "X-USaD-Admin",
    "SameSite=Strict",
    "AES-256-GCM",
    "audit_logs",
    "100 MB",
    "Docker"
  ]) {
    assert.ok(security.includes(keyword), `Security policy should include: ${keyword}`);
  }
  const deletion = read("data-deletion.html");
  for (const keyword of [
    "Google",
    "Facebook",
    "GitHub",
    "Discord",
    "deletion-request-form",
    "deletion-linked-list",
    "js/data-deletion.js",
    "User Data Deletion URL",
    "oauth_data"
  ]) {
    assert.ok(deletion.includes(keyword), `Data deletion page should include: ${keyword}`);
  }
});

test("policy version is aligned across frontend, backend, env example and migration", () => {
  const version = "2026-12-21";
  assert.match(read("js/consent.js"), new RegExp(`var POLICY_VERSION = "${version}"`));
  assert.match(read("js/theme-sync.js"), new RegExp(`var POLICY_VERSION = "${version}"`));
  assert.match(read("server/config.js"), new RegExp(`policyVersion: process\\.env\\.USAD_POLICY_VERSION \\|\\| "${version}"`));
  assert.match(read("server/.env.example"), new RegExp(`USAD_POLICY_VERSION=${version}`));
  assert.match(read("database/migrations/V006__legal_center_consent_and_deletion.sql"), new RegExp(`'${version}'`));
  for (const file of ["terms.html", "privacy.html", "cookies.html", "security-policy.html", "data-deletion.html"]) {
    assert.ok(read(file).includes(version), `${file} should mention ${version}`);
  }
});

test("legal policy migration hashes match the published HTML files", () => {
  const migration = read("database/migrations/V006__legal_center_consent_and_deletion.sql");
  const migrationsDir = path.join(projectRoot, "database/migrations");
  const allMigrations = fs
    .readdirSync(migrationsDir)
    .filter((name) => /^V\d+__.*\.sql$/.test(name))
    .sort()
    .map((name) => fs.readFileSync(path.join(migrationsDir, name), "utf8"));
  const trackedPolicies = {
    "terms.html": "terms",
    "privacy.html": "privacy",
    "cookies.html": "cookies"
  };
  for (const file of ["terms.html", "privacy.html", "cookies.html", "security-policy.html", "data-deletion.html"]) {
    const hash = crypto.createHash("sha256").update(read(file), "utf8").digest("hex");
    assert.ok(
      allMigrations.some((sql) => sql.includes(hash)),
      `some migration (V006 or later) should record the current SHA-256 of ${file} (${hash})`
    );
  }
  for (const [file, policyType] of Object.entries(trackedPolicies)) {
    assert.ok(migration.includes(`'${policyType}', '2026-12-21'`), `V006 should publish policy type ${policyType} for ${file}`);
  }
});

test("consent and deletion backend routes, services and admin review are wired", () => {
  const server = read("server/index.js");
  const consentService = read("server/consent-service.js");
  const deletionService = read("server/account-deletion-service.js");
  const adminJs = read("admin/admin.js");
  const deletionJs = read("js/data-deletion.js");
  const migration = read("database/migrations/V006__legal_center_consent_and_deletion.sql");

  for (const route of [
    'path: "/api/consent"',
    'path: "/api/account/deletion-requests"',
    'path: "/api/admin/deletion-requests"',
    'path: "/api/admin/deletion-requests/review"'
  ]) {
    assert.ok(server.includes(route), `server/index.js should register ${route}`);
  }
  assert.match(consentService, /policy_version_mismatch/);
  assert.match(consentService, /consent_category_unavailable/);
  assert.match(consentService, /INSERT INTO consent_history/);
  assert.match(consentService, /"withdrawn"/);
  assert.match(consentService, /consent_owner_mismatch/);

  for (const table of ["consent_records", "consent_history", "data_deletion_requests"]) {
    assert.ok(migration.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `V006 should create ${table}`);
  }
  assert.match(migration, /ON DELETE SET NULL/);

  for (const statement of [
    "DELETE FROM user_external_identities",
    "DELETE FROM user_credentials",
    "DELETE FROM user_profiles",
    "DELETE FROM auth_sessions",
    "DELETE FROM user_workspaces",
    "UPDATE consent_records SET user_id = NULL",
    "purgeWorkspaceResources",
    "confirmation_mismatch",
    "oauth_data"
  ]) {
    assert.ok(deletionService.includes(statement), `account-deletion-service should contain: ${statement}`);
  }
  assert.match(adminJs, /\/admin\/deletion-requests\/review/);
  assert.match(adminJs, /reviewDeletionRequest/);
  assert.match(deletionJs, /\/account\/deletion-requests/);
  assert.match(deletionJs, /data-unlink-provider/);
});

test("theme-sync denies optional preference storage until preferences are granted", () => {
  function runThemeSync(initialStorage) {
    const store = new Map(Object.entries(initialStorage));
    const localStorage = {
      getItem(key) {
        return store.has(key) ? store.get(key) : null;
      },
      setItem(key, value) {
        store.set(key, String(value));
      },
      removeItem(key) {
        store.delete(key);
      }
    };
    const listeners = {};
    const document = {
      documentElement: { dataset: {} },
      readyState: "loading",
      addEventListener(type, handler) {
        listeners[type] = handler;
      },
      dispatchEvent() {},
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      }
    };
    const window = {
      addEventListener() {},
      USADTheme: null
    };
    vm.runInNewContext(read("js/theme-sync.js"), {
      window,
      document,
      localStorage,
      CustomEvent: class CustomEvent { constructor(type, options) { this.type = type; this.detail = options && options.detail; } }
    });
    return { window, document, store };
  }

  const denied = runThemeSync({ usad_theme: "dark" });
  assert.equal(denied.document.documentElement.dataset.theme, "light");
  denied.window.USADTheme.apply("dark", { persist: true });
  assert.equal(denied.document.documentElement.dataset.theme, "dark");
  assert.equal(denied.store.get("usad_theme"), "dark"); // pre-existing legacy value untouched, not rewritten

  const noConsentStore = runThemeSync({});
  noConsentStore.window.USADTheme.apply("dark", { persist: true });
  assert.equal(noConsentStore.store.has("usad_theme"), false);

  const consent = JSON.stringify({
    consentId: "11111111-1111-4111-8111-111111111111",
    policyVersion: "2026-12-21",
    choices: { essential: true, preferences: true, analytics: false, marketing: false }
  });
  const allowed = runThemeSync({ usad_theme: "dark", usad_cookie_consent: consent });
  assert.equal(allowed.document.documentElement.dataset.theme, "dark");
  allowed.window.USADTheme.apply("light", { persist: true });
  assert.equal(allowed.store.get("usad_theme"), "light");

  const stale = runThemeSync({
    usad_theme: "dark",
    usad_cookie_consent: consent.replace("2026-12-21", "2025-01-01")
  });
  assert.equal(stale.document.documentElement.dataset.theme, "light");
});
