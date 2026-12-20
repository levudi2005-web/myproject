"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(projectRoot, "auth.html"), "utf8");
const script = fs.readFileSync(path.join(projectRoot, "js/github-auth.js"), "utf8");

test("signup form exposes username, email, password, confirmation and consent", () => {
  assert.match(html, /id="signup-username"[^>]*name="username"/);
  assert.match(html, /id="signup-email"[^>]*name="email"[^>]*type="email"/);
  assert.match(html, /id="signup-password"[^>]*name="password"[^>]*type="password"/);
  assert.match(html, /id="signup-confirm"[^>]*type="password"/);
  assert.match(html, /id="signup-consent"[^>]*type="checkbox"/);
});

test("signup demo includes OTP step and resend", () => {
  assert.match(html, /id="signup-otp-form"/);
  assert.equal((html.match(/class="signup-otp-digit"/g) || []).length, 6);
  assert.match(html, /id="signup-resend-otp"/);
  assert.match(script, /setSignupStep\("otp"\)/);
  assert.match(script, /60000/);
});

test("signup validates strength and uses the real API without storing passwords", () => {
  assert.match(script, /password\.value\.length < 12/);
  assert.match(script, /tryApi\("\/auth\/register"/);
  assert.doesNotMatch(script, /usad_demo_accounts|usad_signup_consent/);
  assert.doesNotMatch(script, /passwordHash|password_hash|password\.value\).*localStorage|localStorage\.setItem\([^,]+,\s*password/);
});

test("successful login sends the user straight to the workspace", () => {
  assert.match(script, /window\.location\.assign\(nextTarget\(\)\)/);
  assert.match(script, /"\/workspace\.html"/);
  assert.doesNotMatch(script, /Hoàn tất mô phỏng/);
  assert.doesNotMatch(script, /feedback\.dataset\.message = "demo"/);
});

test("database registration specification documents account invariants", () => {
  const spec = fs.readFileSync(
    path.join(projectRoot, "database/ACCOUNT_REGISTRATION_SPEC.md"),
    "utf8"
  );
  assert.match(spec, /pending_verification/);
  assert.match(spec, /email_otp/);
  assert.match(spec, /HMAC-SHA-256/);
  assert.match(spec, /Maximum attempts is 5/);
  assert.match(spec, /Resend cooldown is 60 seconds/);
});
