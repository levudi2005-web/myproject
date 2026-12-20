// Shared dictionary merge helper for the USaD studios.

import { COMMON_VI } from "./i18n-common-vi.js";
import { COMMON_EN } from "./i18n-common-en.js";

export { COMMON_VI, COMMON_EN };

export function withCommon(vi = {}, en = {}) {
  return {
    vi: { ...COMMON_VI, ...vi },
    en: { ...COMMON_EN, ...en }
  };
}

export function messageFrom(i18n, error) {
  const code = typeof error === "string" ? error : String(error?.code || error?.message || "unknown");
  return i18n.messageFor(code);
}
