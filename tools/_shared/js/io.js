// Browser file input/output helpers (downloads, file reading, canvas helpers).

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export function downloadText(filename, text, mime = "text/plain;charset=utf-8") {
  downloadBlob(filename, new Blob([text], { type: mime }));
}

export function readFileBytes(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error || new Error("read_failed"));
    reader.readAsArrayBuffer(file);
  });
}

export function readFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("read_failed"));
    reader.readAsText(file);
  });
}

export function readFileDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy approach */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image_load_failed"));
    image.src = src;
  });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("read_failed"));
    reader.readAsDataURL(blob);
  });
}

export function svgToDataUrl(svgText) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
}

export function ensureSvgDimensions(svgText, width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const text = String(svgText || "");
  const match = text.match(/<svg\b[^>]*>/i);
  if (!match) return text;
  let open = match[0]
    .replace(/\swidth\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/\sheight\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/\sviewBox\s*=\s*("[^"]*"|'[^']*')/gi, "");
  const hasXmlns = /\bxmlns\s*=/.test(open);
  open = open.replace(
    /^<svg\b/i,
    `<svg${hasXmlns ? "" : ' xmlns="http://www.w3.org/2000/svg"'} width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`
  );
  return text.slice(0, match.index) + open + text.slice(match.index + match[0].length);
}

export async function canvasToPngBlob(canvas, { scale = 1, background = null } = {}) {
  const render = async (targetCanvas) => {
    const blob = await new Promise((resolve) => targetCanvas.toBlob((b) => resolve(b), "image/png"));
    if (!blob) throw new Error("png_encode_failed");
    return blob;
  };
  if (scale === 1 && !background) return render(canvas);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(canvas.width * scale));
  out.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return render(out);
}

export function buildSvgDocument({ width, height, content, background = null, title = "" }) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const bg = background ? `<rect x="0" y="0" width="${w}" height="${h}" fill="${escapeAttr(background)}"/>` : "";
  const titleTag = title ? `<title>${escapeText(title)}</title>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Inter, Segoe UI, system-ui, sans-serif">${titleTag}${bg}${content}</svg>`;
}

function escapeAttr(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function escapeText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
