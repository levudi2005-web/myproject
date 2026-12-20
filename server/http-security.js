"use strict";

const { ServiceError } = require("./errors");

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const BASE_SECURITY_HEADERS = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin"
});

function securityHeaders(extra = {}) {
  return { ...BASE_SECURITY_HEADERS, ...extra };
}

function originHost(value) {
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

// CSRF defence-in-depth: SameSite cookies are the primary control, and for
// state-changing requests we additionally require a same-host Origin/Referer
// when the browser supplies one. Non-browser API clients without those headers
// are still governed by the session cookie and admin custom header.
function assertSameOrigin(request) {
  if (!request || !STATE_CHANGING_METHODS.has(String(request.method || "").toUpperCase())) {
    return;
  }
  const host = request.headers && request.headers.host ? String(request.headers.host) : "";
  const origin = request.headers && request.headers.origin ? String(request.headers.origin) : "";
  const referer = request.headers && request.headers.referer ? String(request.headers.referer) : "";
  if (origin) {
    const parsed = originHost(origin);
    if (!parsed || !host || parsed !== host) {
      throw new ServiceError(403, "cross_origin_request", "Yêu cầu khác nguồn đã bị từ chối.");
    }
    return;
  }
  if (referer) {
    const parsed = originHost(referer);
    if (!parsed || !host || parsed !== host) {
      throw new ServiceError(403, "cross_origin_request", "Yêu cầu khác nguồn đã bị từ chối.");
    }
  }
}

module.exports = {
  BASE_SECURITY_HEADERS,
  securityHeaders,
  assertSameOrigin
};
