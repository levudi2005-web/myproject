// Higher-level export helpers: SVG -> PNG/PDF with raster fallback, gzip project
// files, and re-exports of the low-level io helpers.

import {
  downloadBlob,
  downloadText,
  readFileBytes,
  readFileText,
  readFileDataUrl,
  copyText,
  loadImage,
  blobToDataUrl,
  svgToDataUrl,
  ensureSvgDimensions,
  canvasToPngBlob,
  buildSvgDocument
} from "./io.js";

export {
  downloadBlob,
  downloadText,
  readFileBytes,
  readFileText,
  readFileDataUrl,
  copyText,
  loadImage,
  blobToDataUrl,
  svgToDataUrl,
  ensureSvgDimensions,
  canvasToPngBlob,
  buildSvgDocument
};

export async function gzipText(text) {
  const fflate = await import("../vendor/fflate/browser.js");
  const mod = fflate.default || fflate;
  return mod.gzipSync(mod.strToU8(text));
}

export async function textFromMaybeGzip(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const isGzip = view.length >= 2 && view[0] === 0x1f && view[1] === 0x8b;
  if (isGzip) {
    const fflate = await import("../vendor/fflate/browser.js");
    const mod = fflate.default || fflate;
    return mod.strFromU8(mod.gunzipSync(view));
  }
  return new TextDecoder("utf-8").decode(view);
}

export function sanitizeFilename(name, fallback = "usad-studio") {
  const text = String(name || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return text || fallback;
}

export async function svgStringToPngBlob(svgText, { width, height, scale = 1, background = null } = {}) {
  const w = Math.max(1, Math.round(width || 800));
  const h = Math.max(1, Math.round(height || 600));
  const prepared = ensureSvgDimensions(svgText, w, h);
  const image = await loadImage(svgToDataUrl(prepared));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  if (!blob) throw new Error("png_encode_failed");
  return blob;
}

export async function svgStringToPdfBlob(svgText, { width, height, margin = 24, background = "#ffffff", rasterOnly = false } = {}) {
  const w = Math.max(1, Math.round(width || 800));
  const h = Math.max(1, Math.round(height || 600));
  const ns = window.jspdf;
  if (!ns || !ns.jsPDF) throw new Error("jspdf_unavailable");
  const JsPDF = ns.jsPDF;
  const orientation = w >= h ? "landscape" : "portrait";
  const pdf = new JsPDF({ orientation, unit: "pt", format: [w + margin, h + margin], compress: true });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  try {
    if (rasterOnly) throw new Error("raster_requested");
    const svg2pdfFn =
      typeof window.svg2pdf === "function"
        ? window.svg2pdf
        : window.svg2pdf && typeof window.svg2pdf.svg2pdf === "function"
          ? window.svg2pdf.svg2pdf
          : null;
    if (!svg2pdfFn) throw new Error("svg2pdf_unavailable");
    const doc = new DOMParser().parseFromString(ensureSvgDimensions(svgText, w, h), "image/svg+xml");
    if (doc.querySelector("parsererror")) throw new Error("svg_parse_failed");
    const svgElement = document.importNode(doc.documentElement, true);
    await svg2pdfFn(svgElement, pdf, {
      x: margin / 2,
      y: margin / 2,
      width: pageW - margin,
      height: pageH - margin
    });
  } catch {
    // Deterministic raster fallback keeps PDF export working for complex SVGs.
    const pngBlob = await svgStringToPngBlob(svgText, { width: w, height: h, scale: 2, background });
    const dataUrl = await blobToDataUrl(pngBlob);
    pdf.addImage(dataUrl, "PNG", margin / 2, margin / 2, pageW - margin, pageH - margin);
  }
  return pdf.output("blob");
}
