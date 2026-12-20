"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createRequire } = require("node:module");

const projectRoot = path.resolve(__dirname, "..");
process.env.USAD_HMAC_SECRET =
  process.env.USAD_HMAC_SECRET || "test-hmac-secret-0123456789abcdef0123456789";
const serverRequire = createRequire(path.join(projectRoot, "server/package.json"));
const monitoring = serverRequire("./monitoring-service.js");
const adminCard = serverRequire("./admin-card-service.js");
const presence = serverRequire("./presence-service.js");

test("monitoring service reports real filesystem usage and 80/90 alert thresholds", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "usad-monitor-"));
  try {
    const disk = monitoring.diskUsage(dir, "Tmp");
    assert.equal(disk.available, true);
    assert.ok(disk.totalBytes > 0);
    assert.ok(disk.usedPercent >= 0 && disk.usedPercent <= 100);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const alerts = monitoring.buildAlerts({
    cpuPercent: 91,
    memory: { usedPercent: 86 },
    disk: { available: true, usedPercent: 81, warning: true, critical: false },
    workspaceDisk: { available: true, usedPercent: 92, warning: true, critical: true },
    dockerDisk: { available: true, usedPercent: 40, warning: false, critical: false }
  });
  const codes = alerts.map((item) => item.code);
  assert.ok(codes.includes("cpu_high"));
  assert.ok(codes.includes("memory_high"));
  assert.ok(codes.includes("disk_warning"));
  assert.ok(codes.includes("workspace_disk_critical"));
});

test("admin security card digests are deterministic, salted and masked", () => {
  const csc = adminCard.digest(3, "USAD-1111-2222", "csc", "1234");
  assert.match(csc, /^[0-9a-f]{64}$/);
  assert.equal(csc, adminCard.digest(3, "USAD-1111-2222", "csc", "1234"));
  assert.notEqual(csc, adminCard.digest(4, "USAD-1111-2222", "csc", "1234"));
  assert.notEqual(csc, adminCard.digest(3, "USAD-1111-2222", "mmd", "123456"));
  assert.equal(adminCard.maskCardUid("USAD-4821-9037"), "USAD-••••-9037");
  assert.equal(adminCard.CSC_PATTERN.test("1234"), true);
  assert.equal(adminCard.CSC_PATTERN.test("123"), false);
  assert.equal(adminCard.MMD_PATTERN.test("123456"), true);
  assert.equal(adminCard.MMD_PATTERN.test("12345"), false);
});

test("presence heartbeat validates feature codes and paths", () => {
  assert.equal(presence.normalizeFeature("diagram"), "diagram");
  assert.equal(presence.normalizeFeature("../etc"), "workspace");
  assert.equal(presence.normalizePath("/tools/diagram-studio/?x=1#hash"), "/tools/diagram-studio/");
  assert.equal(presence.normalizePath("javascript:alert(1)"), null);
  assert.equal(presence.MAX_TICK_SECONDS, 120);
});

test("admin source keeps required security and audit controls wired", () => {
  const html = fs.readFileSync(path.join(projectRoot, "admin/index.html"), "utf8");
  const js = fs.readFileSync(path.join(projectRoot, "admin/admin.js"), "utf8");
  for (const id of ["admin-csc-code", "admin-mmd-code", "admin-password-toggle", "admin-bell", "security-events-body", "workspace-quota-alert"]) {
    if (id === "workspace-quota-alert") continue;
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }
  for (const endpoint of ["/admin/security-card/issue", "/admin/users/delete", "/admin/users/activity", "/admin/notifications", "/admin/insights", "/admin/security-events"]) {
    assert.ok(js.includes(endpoint), `admin.js should call ${endpoint}`);
  }
  const workspace = fs.readFileSync(path.join(projectRoot, "workspace.html"), "utf8");
  assert.match(workspace, /id="workspace-quota-alert"/);
  assert.match(workspace, /id="user-bell"/);
  assert.match(workspace, /js\/presence\.js/);
});
