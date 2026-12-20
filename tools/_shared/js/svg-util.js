// Small SVG/XML text helpers shared by the sanitizer and exporters.

export function decodeEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return "";
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(Number(dec));
      } catch {
        return "";
      }
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function escapeXmlText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function parseSvgSize(svgText) {
  const openTag = String(svgText).match(/<svg\b[^>]*>/i)?.[0] || "";
  const read = (name) => {
    const match = openTag.match(new RegExp(`\\b${name}\\s*=\\s*["']\\s*([\\d.]+)(?:px)?\\s*["']`, "i"));
    return match ? Number(match[1]) : 0;
  };
  let width = read("width");
  let height = read("height");
  const viewBox = openTag.match(/\bviewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i);
  if (viewBox) {
    const vbW = Number(viewBox[3]);
    const vbH = Number(viewBox[4]);
    if (!width) width = vbW;
    if (!height) height = vbH;
  }
  if (!width || !Number.isFinite(width)) width = 800;
  if (!height || !Number.isFinite(height)) height = 600;
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

export function parseViewBox(svgText) {
  const openTag = String(svgText).match(/<svg\b[^>]*>/i)?.[0] || "";
  const match = openTag.match(/\bviewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([-\d.]+)\s*["']/i);
  if (!match) return null;
  return { x: Number(match[1]), y: Number(match[2]), width: Number(match[3]), height: Number(match[4]) };
}
