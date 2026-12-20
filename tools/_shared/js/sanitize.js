// Conservative SVG sanitizer. Untrusted SVG is parsed as text, never executed:
// only allow-listed elements/attributes survive, dangerous subtrees are removed,
// external URLs and script/data URLs are refused. Pure JS (no DOMParser), so the
// same code runs in browsers and Node tests.

import { ALLOWED_TAGS, ALLOWED_ATTRS, ALLOWED_ATTRS_LOWER, DROP_SUBTREE_TAGS, TAG_BY_LOWER } from "./svg-allowlist.js";
import { decodeEntities, escapeXmlAttr, escapeXmlText } from "./svg-util.js";

export class SvgSanitizeError extends Error {
  constructor(code) {
    super(code);
    this.name = "SvgSanitizeError";
    this.code = code;
  }
}

const TAG_PATTERN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ATTR_PATTERN = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function isSafeUrl(value, allowHashOnly) {
  const text = decodeEntities(value).trim();
  const lower = text.toLowerCase();
  if (!text) return true;
  if (allowHashOnly) return text.startsWith("#");
  if (text.startsWith("#")) return true;
  return /^data:image\/(png|jpe?g|webp|gif|bmp);base64,[a-z0-9+/=\s]+$/i.test(lower);
}

function isDangerousValue(value) {
  const text = decodeEntities(value).toLowerCase();
  return (
    text.includes("javascript:") ||
    text.includes("vbscript:") ||
    text.includes("data:text/html") ||
    text.includes("expression(") ||
    /\burl\s*\(\s*["']?(?:https?:|\/\/|data:text)/i.test(text) ||
    text.includes("<?xml") ||
    text.includes("<!entity")
  );
}

function filterAttributes(rawAttrs, tagName) {
  let attrs = "";
  let count = 0;
  ATTR_PATTERN.lastIndex = 0;
  let match;
  while ((match = ATTR_PATTERN.exec(rawAttrs))) {
    const rawName = match[1];
    const lower = rawName.toLowerCase();
    const value = match[2] !== undefined ? match[2] : match[3] || "";
    if (lower.startsWith("on")) continue;
    if (!ALLOWED_ATTRS.has(rawName) && !ALLOWED_ATTRS_LOWER.has(lower)) continue;
    if (isDangerousValue(value)) continue;
    if (lower === "href" || lower === "xlink:href") {
      if (!isSafeUrl(value, tagName !== "image")) continue;
    }
    const cleaned = decodeEntities(value).replace(/[\u0000-\u0008\u000b-\u001f]/g, "");
    attrs += ` ${rawName}="${escapeXmlAttr(cleaned)}"`;
    count += 1;
    if (count > 200) break;
  }
  return attrs;
}

export function sanitizeSvg(input, { maxBytes = 5 * 1024 * 1024, maxElements = 40000 } = {}) {
  if (typeof input !== "string" || !input.trim()) throw new SvgSanitizeError("empty_svg");
  if (input.length > maxBytes) throw new SvgSanitizeError("svg_too_large");
  const lower = input.toLowerCase();
  if (lower.includes("<!entity") || lower.includes("<!doctype")) throw new SvgSanitizeError("svg_doctype_not_allowed");
  if (!/<svg[\s>]/i.test(input)) throw new SvgSanitizeError("not_svg");

  let output = "";
  let cursor = 0;
  let elementCount = 0;
  let dropDepth = 0;
  let dropTag = "";
  const stack = [];
  let match;
  TAG_PATTERN.lastIndex = 0;
  while ((match = TAG_PATTERN.exec(input))) {
    const chunk = input.slice(cursor, match.index);
    if (!dropDepth && chunk) output += escapeXmlText(decodeEntities(chunk));
    cursor = match.index + match[0].length;
    const full = match[0];
    if (full.startsWith("<!--") || full.startsWith("<?")) continue;
    if (full.startsWith("<![CDATA[")) {
      if (!dropDepth) output += escapeXmlText(full.slice(9, -3));
      continue;
    }
    const isClose = full.startsWith("</");
    const lowerTag = (match[1] || "").toLowerCase();
    const selfClosing = /\/\s*>$/.test(full);
    const rawAttrs = match[2] || "";

    if (dropDepth) {
      if (lowerTag === dropTag) {
        if (isClose) {
          dropDepth -= 1;
          if (dropDepth === 0) dropTag = "";
        } else if (!selfClosing) {
          dropDepth += 1;
        }
      }
      continue;
    }

    if (DROP_SUBTREE_TAGS.has(lowerTag)) {
      if (!isClose && !selfClosing) {
        dropDepth = 1;
        dropTag = lowerTag;
      }
      continue;
    }

    const canonical = TAG_BY_LOWER.get(lowerTag);
    if (!canonical || !ALLOWED_TAGS.has(canonical)) continue;
    elementCount += 1;
    if (elementCount > maxElements) throw new SvgSanitizeError("svg_too_complex");

    if (isClose) {
      const idx = stack.lastIndexOf(lowerTag);
      if (idx === -1) continue;
      while (stack.length > idx) output += `</${stack.pop()}>`;
      continue;
    }

    output += `<${canonical}${filterAttributes(rawAttrs, canonical)}${selfClosing ? "/>" : ">"}`;
    if (!selfClosing) stack.push(canonical);
  }
  const tail = input.slice(cursor);
  if (!dropDepth && tail) output += escapeXmlText(decodeEntities(tail));
  while (stack.length) output += `</${stack.pop()}>`;

  if (!/<svg[\s>]/i.test(output)) throw new SvgSanitizeError("not_svg");
  const openTag = output.slice(0, output.indexOf(">") + 1);
  if (!/\bxmlns=/.test(openTag)) output = output.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return output;
}

export function sanitizeSvgOrNull(input, options) {
  try {
    return sanitizeSvg(input, options);
  } catch {
    return null;
  }
}
