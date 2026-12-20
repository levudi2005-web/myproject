// Smoke test for the USaD user workspace, separate admin portal and login flow.
// Run from tools/database-studio: node tests/e2e/e2e-platform.mjs
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const BASE = "https://usad.duckdns.org";

function readCredentials(file) {
  const text = readFileSync(file, "utf8");
  const username = (text.match(/^username:\s*(.+)$/m) || [])[1];
  const password = (text.match(/^password:\s*(.+)$/m) || [])[1];
  const cscCode = (text.match(/^CSC \(4 digits\):\s*(\d+)\s*$/m) || [])[1] || "";
  const mmdCode = (text.match(/^MMD \(6 digits\):\s*(\d+)\s*$/m) || [])[1] || "";
  if (!username || !password) throw new Error(`Missing username/password in ${file}`);
  return {
    username: username.trim(),
    password: password.trim(),
    cscCode: cscCode.trim(),
    mmdCode: mmdCode.trim()
  };
}

const USER = readCredentials("/etc/usad/demo-credentials.txt");
const ADMIN = readCredentials("/etc/usad/admin-credentials.txt");

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT: ${message}`);
  console.log(`PASS: ${message}`);
}

const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !/status of 401/.test(message.text())) {
      errors.push(`console: ${message.text()}`);
    }
  });
  page.on("dialog", (dialog) => dialog.accept());

  // Home page routes to the workspace and the real Database Studio.
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  assert((await page.locator("#start-link").getAttribute("href")) === "workspace.html", "home start link targets workspace");
  assert(
    (await page.locator(".database-card").getAttribute("href")) === "tools/database-studio/",
    "home Database Studio card opens the real studio"
  );

  // User login page has no admin portal form or link.
  await page.goto(`${BASE}/auth.html`, { waitUntil: "domcontentloaded" });
  const authText = await page.locator("body").innerText();
  assert(!/admin/i.test(authText), "user login page contains no admin login UI");
  await page.fill("#username", USER.username);
  await page.fill("#password", USER.password);
  await Promise.all([
    page.waitForURL("**/workspace.html", { timeout: 20000 }),
    page.click("#login-button")
  ]);
  await page.waitForSelector("#workspace-content:not([hidden])", { timeout: 20000 });
  assert((await page.locator("#user-display").innerText()).includes("Demo User"), "workspace shows signed-in user");
  assert((await page.locator("#workspace-container").innerText()) === "usad-ws-4", "workspace shows Docker container");
  const quota = await page.locator("#workspace-used-label").innerText();
  assert(quota.includes("/ 100.0 MB"), `workspace shows 100 MB quota (${quota})`);
  assert((await page.locator("#workspace-status").innerText()).length > 0, "workspace status is rendered");
  const fileInput = page.locator("#file-input");
  await fileInput.setInputFiles({
    name: "ui-smoke.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("workspace-ui-smoke")
  });
  await page.waitForFunction(
    () => document.querySelector("#file-list")?.innerText.includes("ui-smoke.txt"),
    null,
    { timeout: 20000 }
  );
  assert((await page.locator("#file-list").innerText()).includes("ui-smoke.txt"), "workspace file upload visible in UI");
  await page.locator("#file-list tr", { hasText: "ui-smoke.txt" }).locator("button").click();
  await page.waitForFunction(
    () => !document.querySelector("#file-list")?.innerText.includes("ui-smoke.txt"),
    null,
    { timeout: 20000 }
  );
  assert(true, "workspace file delete works in UI");
  await page.screenshot({ path: "/tmp/usad-workspace.png", fullPage: true });

  // Admin login is rejected on the user login page.
  const attemptContext = await browser.newContext();
  const adminAttempt = await attemptContext.newPage();
  await adminAttempt.goto(`${BASE}/auth.html`, { waitUntil: "domcontentloaded" });
  await adminAttempt.fill("#username", ADMIN.username);
  await adminAttempt.fill("#password", ADMIN.password);
  await adminAttempt.click("#login-button");
  await adminAttempt.waitForFunction(
    () => /cổng quản trị riêng/i.test(document.querySelector("#form-feedback")?.textContent || ""),
    null,
    { timeout: 15000 }
  );
  assert(true, "admin login via user page is rejected with a clear message");
  await attemptContext.close();

  // Separate admin portal.
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  adminPage.on("pageerror", (error) => errors.push(`admin pageerror: ${error.message}`));
  adminPage.on("console", (message) => {
    if (message.type() === "error" && !/status of 401/.test(message.text())) {
      errors.push(`admin console: ${message.text()}`);
    }
  });
  const adminResponse = await adminPage.goto(`${BASE}/admin/`, { waitUntil: "domcontentloaded" });
  assert(adminResponse.status() === 200, "admin portal returns 200");
  assert((await adminPage.locator("#admin-login-view").isVisible()), "admin login view is visible");
  await adminPage.fill("#admin-identifier", ADMIN.username);
  await adminPage.fill("#admin-password", ADMIN.password);
  if (ADMIN.cscCode) await adminPage.fill("#admin-csc-code", ADMIN.cscCode);
  if (ADMIN.mmdCode) await adminPage.fill("#admin-mmd-code", ADMIN.mmdCode);
  await Promise.all([
    adminPage.waitForSelector("#admin-dashboard:not([hidden])", { timeout: 20000 }),
    adminPage.click("#admin-login-button")
  ]);
  await adminPage.waitForFunction(
    () => document.querySelectorAll("#admin-users-body tr").length >= 2,
    null,
    { timeout: 20000 }
  );
  const usersText = await adminPage.locator("#admin-users-body").innerText();
  assert(usersText.includes("demo_user") && usersText.includes("/ 100.0 MB"), "admin sees user workspace quota");
  assert(usersText.includes("Không dùng Docker"), "admin row shows no Docker workspace");
  assert((await adminPage.locator("#runtime-available").innerText()) === "Đang hoạt động", "admin sees Docker runtime");
  await adminPage.screenshot({ path: "/tmp/usad-admin.png", fullPage: true });
  await adminContext.close();

  assert(errors.length === 0, `no browser errors (${errors.join("; ")})`);
  console.log("PLATFORM E2E PASS");
} finally {
  await browser.close();
}
