"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.resolve(__dirname, "..");
process.env.USAD_HMAC_SECRET =
  process.env.USAD_HMAC_SECRET || "test-hmac-secret-0123456789abcdef0123456789";

const { config } = require(path.join(projectRoot, "server/config.js"));
const oauthService = require(path.join(projectRoot, "server/oauth-service.js"));

function enableProvider(id, overrides = {}) {
  const provider = config.oauth.providers[id];
  const previous = { ...provider };
  Object.assign(provider, {
    enabled: true,
    clientId: `test-${id}-client`,
    clientSecret: `test-${id}-secret`,
    redirectUri: `https://usad.duckdns.org/api/auth/oauth/${id}/callback`,
    ...overrides
  });
  return () => Object.assign(provider, previous);
}

test("public OAuth providers expose only id, label and enabled state", () => {
  const publicProviders = oauthService.getPublicProviders();
  assert.deepEqual(Object.keys(publicProviders).sort(), ["discord", "facebook", "github", "google"]);
  for (const provider of Object.values(publicProviders)) {
    assert.deepEqual(Object.keys(provider).sort(), ["enabled", "id", "label"]);
    assert.equal(JSON.stringify(provider).includes("secret"), false);
  }
});

test("PKCE pairs use S256 and match RFC 7636 derivation", () => {
  const pair = oauthService.createPkcePair();
  assert.ok(pair.verifier.length >= 43);
  const expected = crypto.createHash("sha256").update(pair.verifier, "utf8").digest("base64url");
  assert.equal(pair.challenge, expected);
});

test("state token is HMAC signed, provider scoped and rejects tampering or expiry", () => {
  const payload = {
    p: "google",
    s: "a".repeat(24),
    v: "verifier-value",
    n: "/workspace.html",
    exp: Math.floor(Date.now() / 1000) + 300
  };
  const token = oauthService.signStateToken(payload);
  const verified = oauthService.verifyStateToken(token);
  assert.equal(verified.p, "google");
  assert.equal(verified.n, "/workspace.html");
  assert.equal(oauthService.verifyStateToken(`${token}x`), null);
  assert.equal(oauthService.verifyStateToken("not-a-token"), null);
  const expired = oauthService.signStateToken({ ...payload, exp: Math.floor(Date.now() / 1000) - 5 });
  assert.equal(oauthService.verifyStateToken(expired), null);
});

test("next path is restricted to same-origin application routes", () => {
  assert.equal(oauthService.sanitizeNextPath("/workspace.html"), "/workspace.html");
  assert.equal(oauthService.sanitizeNextPath("/workspace.html?tab=files#top"), "/workspace.html?tab=files#top");
  for (const unsafe of [
    "",
    "//evilsite.example",
    "https://evilsite.example/",
    "/\\evil",
    "/admin/",
    "/api/auth/logout",
    "/workspace\r\nX-Test: 1"
  ]) {
    const result = oauthService.sanitizeNextPath(unsafe);
    assert.ok(result.startsWith("/") && !result.startsWith("//"), `unsafe next kept: ${unsafe}`);
    assert.equal(result.includes("evil"), false);
    assert.equal(result.includes("admin"), false);
    assert.equal(result.includes("api/"), false);
  }
});

test("authorize URLs include provider-specific scopes and PKCE only where supported", () => {
  const restoreGoogle = enableProvider("google");
  const restoreFacebook = enableProvider("facebook");
  const restoreGithub = enableProvider("github");
  const restoreDiscord = enableProvider("discord");
  try {
    const googleStart = oauthService.start("google", { next: "/workspace.html" });
    const googleUrl = new URL(googleStart.url);
    assert.equal(googleUrl.origin, "https://accounts.google.com");
    assert.equal(googleUrl.searchParams.get("response_type"), "code");
    assert.equal(googleUrl.searchParams.get("scope"), "openid email profile");
    assert.equal(googleUrl.searchParams.get("code_challenge_method"), "S256");
    assert.ok(googleUrl.searchParams.get("code_challenge"));
    assert.equal(googleUrl.searchParams.get("state").length >= 20, true);
    assert.ok(googleUrl.searchParams.get("nonce"));
    assert.ok(oauthService.verifyStateToken(googleStart.cookieValue));

    const facebookStart = oauthService.start("facebook", { next: "/workspace.html" });
    const facebookUrl = new URL(facebookStart.url);
    assert.equal(facebookUrl.hostname, "www.facebook.com");
    assert.equal(facebookUrl.searchParams.get("scope"), "email,public_profile");
    assert.equal(facebookUrl.searchParams.has("code_challenge"), false);

    const githubStart = oauthService.start("github", { next: "/workspace.html" });
    const githubUrl = new URL(githubStart.url);
    assert.equal(githubUrl.hostname, "github.com");
    assert.equal(githubUrl.searchParams.get("scope"), "read:user user:email");
    assert.equal(githubUrl.searchParams.has("code_challenge"), false);

    const discordStart = oauthService.start("discord", { next: "/workspace.html" });
    const discordUrl = new URL(discordStart.url);
    assert.equal(discordUrl.hostname, "discord.com");
    assert.equal(discordUrl.searchParams.get("scope"), "identify email");
    assert.equal(discordUrl.searchParams.get("code_challenge_method"), "S256");
    assert.ok(discordUrl.searchParams.get("code_challenge"));
  } finally {
    restoreGoogle();
    restoreFacebook();
    restoreGithub();
    restoreDiscord();
  }
});

test("link state binds the signed-in user and session token hash", () => {
  const restoreGoogle = enableProvider("google");
  try {
    const sessionHash = crypto.createHash("sha256").update("session-token-value-1234567890").digest("hex");
    const linkStart = oauthService.start("google", {
      next: "/workspace.html",
      link: { userId: 42, sessionTokenHash: sessionHash }
    });
    const payload = oauthService.verifyStateToken(linkStart.cookieValue);
    assert.equal(payload.c, "link");
    assert.equal(payload.u, 42);
    assert.equal(payload.sh, sessionHash);
    const loginPayload = oauthService.verifyStateToken(oauthService.start("google", {}).cookieValue);
    assert.equal(loginPayload.c, "login");
    assert.equal(loginPayload.u, undefined);
  } finally {
    restoreGoogle();
  }
});

test("disabled providers cannot start and callback rejects invalid state before network", async () => {
  const provider = config.oauth.providers.facebook;
  const previous = { ...provider };
  provider.enabled = false;
  try {
    assert.throws(
      () => oauthService.start("facebook", {}),
      (error) => error.code === "oauth_not_configured" && error.status === 503
    );
  } finally {
    Object.assign(provider, previous);
  }

  const restore = enableProvider("google");
  try {
    await assert.rejects(
      () =>
        oauthService.handleCallback("google", { code: "abc", state: "wrong-state" }, {
          stateCookie: "tampered.cookie",
          ip: "127.0.0.1",
          userAgent: "oauth-test"
        }),
      (error) => error.code === "oauth_state_invalid" && error.status === 400
    );
    const start = oauthService.start("google", {});
    const state = new URL(start.url).searchParams.get("state");
    await assert.rejects(
      () =>
        oauthService.handleCallback(
          "google",
          { code: "abc", state, error: "access_denied", error_description: "user denied" },
          { stateCookie: start.cookieValue, ip: "127.0.0.1", userAgent: "oauth-test" }
        ),
      (error) => error.code === "oauth_denied" && error.status === 400
    );
  } finally {
    restore();
  }
});

test("auth UI wires provider buttons and OAuth endpoints; docs and env example exist", () => {
  const authHtml = fs.readFileSync(path.join(projectRoot, "auth.html"), "utf8");
  const authJs = fs.readFileSync(path.join(projectRoot, "js/github-auth.js"), "utf8");
  const workspaceJs = fs.readFileSync(path.join(projectRoot, "js/workspace.js"), "utf8");
  const serverIndex = fs.readFileSync(path.join(projectRoot, "server/index.js"), "utf8");
  for (const provider of ["google", "facebook", "github", "discord"]) {
    assert.match(authHtml, new RegExp(`data-provider="${provider}"`));
  }
  assert.equal(authHtml.includes('data-provider="x"'), false);
  assert.match(authJs, /\/auth\/oauth\/providers/);
  assert.match(authJs, /\/api\/auth\/oauth\/\$\{encodeURIComponent\(provider\)\}\/start/);
  assert.match(workspaceJs, /\/auth\/linked-accounts/);
  assert.match(workspaceJs, /\/auth\/oauth\/\$\{encodeURIComponent\(provider\.id\)\}\/link/);
  assert.match(serverIndex, /\/api\/auth\/oauth\/providers/);
  assert.match(serverIndex, /\/api\/auth\/oauth\/\$\{provider\}\/callback/);
  assert.match(serverIndex, /\/api\/auth\/linked-accounts/);
  assert.ok(fs.existsSync(path.join(projectRoot, "OAUTH_SETUP.md")));
  assert.ok(fs.existsSync(path.join(projectRoot, "server/.env.example")));
  const setup = fs.readFileSync(path.join(projectRoot, "OAUTH_SETUP.md"), "utf8");
  assert.doesNotMatch(setup, /auto-link to an existing USaD account/);
  assert.match(setup, /never merged or linked automatically/i);
});
