// Vector Studio export/import: artboard SVG, PNG, JPEG, multi-page PDF and JSON projects.
// Everything runs client-side; no data leaves the browser.

import {
  downloadBlob,
  downloadText,
  readFileBytes,
  gzipText,
  textFromMaybeGzip,
  sanitizeFilename
} from "../../_shared/js/export-utils.js";
import { ensureSvgDimensions } from "../../_shared/js/io.js";
import { sanitizeScene, activeArtboard, VECTOR_FORMAT } from "./model.js";
import { renderArtboardCanvas, disposeStaticCanvas } from "./engine/fabric-adapter.js";
import { loadJsPdf, loadSvg2Pdf } from "./engine/loader.js";

export { sanitizeFilename };

export function buildProjectExport(scene) {
  return {
    format: VECTOR_FORMAT,
    exportedAt: new Date().toISOString(),
    app: "USaD Vector Studio",
    project: {
      format: VECTOR_FORMAT,
      meta: { ...scene.meta },
      settings: { ...scene.settings },
      artboards: scene.artboards,
      activeArtboardId: scene.activeArtboardId,
      objects: scene.objects
    }
  };
}

export function projectJsonText(scene) {
  return JSON.stringify(buildProjectExport(scene), null, 2);
}

export async function projectGzipBytes(scene) {
  return gzipText(projectJsonText(scene));
}

export function parseProjectText(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || ""));
  } catch {
    throw Object.assign(new Error("invalid_file"), { code: "invalid_file" });
  }
  if (!parsed || typeof parsed !== "object") {
    throw Object.assign(new Error("invalid_file"), { code: "invalid_file" });
  }
  return sanitizeScene(parsed);
}

export async function parseProjectBytes(bytes) {
  const text = await textFromMaybeGzip(bytes);
  return parseProjectText(text);
}

export async function artboardSvgText(scene, artboard, { background = null, omitBackground = false } = {}) {
  const bg = omitBackground || artboard.background === "transparent" ? null : background || artboard.background || "#ffffff";
  const canvas = await renderArtboardCanvas(scene, artboard, { background: bg });
  try {
    const width = Math.max(1, Math.round(artboard.w));
    const height = Math.max(1, Math.round(artboard.h));
    const svg = canvas.toSVG({
      width: String(width),
      height: String(height),
      viewBox: { x: 0, y: 0, width, height },
      suppressPreamble: false
    });
    return { svg, width, height };
  } finally {
    disposeStaticCanvas(canvas);
  }
}

function dataUrlToBlob(dataUrl) {
  const match = String(dataUrl).match(/^data:([^;]+);base64,(.*)$/);
  if (!match) throw new Error("png_encode_failed");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

async function artboardRasterDataUrl(scene, artboard, { format = "png", quality = 0.92, multiplier = 1, background = null } = {}) {
  const bg = background || (artboard.background === "transparent" ? null : artboard.background || "#ffffff");
  const canvas = await renderArtboardCanvas(scene, artboard, { background: format === "jpeg" ? bg || "#ffffff" : bg });
  try {
    return canvas.toDataURL({
      format: format === "jpeg" ? "jpeg" : "png",
      quality: Math.max(0.1, Math.min(1, Number(quality) || 0.92)),
      multiplier: Math.max(0.1, Math.min(8, Number(multiplier) || 1))
    });
  } finally {
    disposeStaticCanvas(canvas);
  }
}

function pickArtboards(scene, options) {
  const all = scene.artboards || [];
  if (options.allArtboards) return all;
  const ids = Array.isArray(options.artboardIds) ? options.artboardIds : options.artboardId ? [options.artboardId] : null;
  if (ids && ids.length) {
    const selected = all.filter((artboard) => ids.includes(artboard.id));
    if (selected.length) return selected;
  }
  const active = activeArtboard(scene);
  return active ? [active] : all.slice(0, 1);
}

function uniqueName(base, artboard, multiple) {
  const suffix = multiple ? `-${sanitizeFilename(artboard.name || "artboard", "artboard")}` : "";
  return `${base}${suffix}`;
}

export async function exportVector(scene, format, options = {}) {
  const base = sanitizeFilename(options.name || scene.meta?.name || "usad-vector", "usad-vector");
  const artboards = pickArtboards(scene, options);

  if (format === "json") {
    downloadText(`${base}.json`, projectJsonText(scene), "application/json;charset=utf-8");
    return `${base}.json`;
  }
  if (format === "jsonGz") {
    const bytes = await projectGzipBytes(scene);
    downloadBlob(`${base}.json.gz`, new Blob([bytes], { type: "application/gzip" }));
    return `${base}.json.gz`;
  }

  if (format === "svg") {
    const artboard = artboards[0];
    if (!artboard) throw new Error("nothing_to_export");
    const { svg } = await artboardSvgText(scene, artboard, {
      background: options.background,
      omitBackground: Boolean(options.transparent)
    });
    const filename = `${uniqueName(base, artboard, (scene.artboards || []).length > 1)}.svg`;
    downloadText(filename, svg, "image/svg+xml;charset=utf-8");
    return filename;
  }

  if (format === "png" || format === "jpeg") {
    const artboard = artboards[0];
    if (!artboard) throw new Error("nothing_to_export");
    const dataUrl = await artboardRasterDataUrl(scene, artboard, {
      format,
      quality: options.quality,
      multiplier: options.scale || 1,
      background: options.background
    });
    const blob = dataUrlToBlob(dataUrl);
    const filename = `${uniqueName(base, artboard, (scene.artboards || []).length > 1)}.${format === "jpeg" ? "jpg" : "png"}`;
    downloadBlob(filename, blob);
    return filename;
  }

  if (format === "pdf") {
    if (!artboards.length) throw new Error("nothing_to_export");
    const { jsPDF } = await loadJsPdf();
    try {
      await loadSvg2Pdf();
    } catch {
      /* raster fallback works without svg2pdf */
    }
    let pdf = null;
    for (let i = 0; i < artboards.length; i += 1) {
      const artboard = artboards[i];
      const w = Math.max(1, Math.round(artboard.w));
      const h = Math.max(1, Math.round(artboard.h));
      const orientation = w >= h ? "landscape" : "portrait";
      if (!pdf) pdf = new jsPDF({ orientation, unit: "pt", format: [w, h], compress: true });
      else pdf.addPage([w, h], orientation);
      let rendered = false;
      const svg2pdfFn =
        typeof window.svg2pdf === "function"
          ? window.svg2pdf
          : window.svg2pdf && typeof window.svg2pdf.svg2pdf === "function"
            ? window.svg2pdf.svg2pdf
            : null;
      if (svg2pdfFn) {
        try {
          const { svg } = await artboardSvgText(scene, artboard, {
            background: options.background,
            omitBackground: artboard.background === "transparent"
          });
          const doc = new DOMParser().parseFromString(ensureSvgDimensions(svg, w, h), "image/svg+xml");
          if (!doc.querySelector("parsererror")) {
            const svgEl = document.importNode(doc.documentElement, true);
            await svg2pdfFn(svgEl, pdf, { x: 0, y: 0, width: w, height: h });
            rendered = true;
          }
        } catch {
          rendered = false;
        }
      }
      if (!rendered) {
        const dataUrl = await artboardRasterDataUrl(scene, artboard, {
          format: "jpeg",
          quality: 0.94,
          multiplier: 2,
          background: artboard.background === "transparent" ? "#ffffff" : artboard.background
        });
        pdf.addImage(dataUrl, "JPEG", 0, 0, w, h);
      }
    }
    const blob = pdf.output("blob");
    const filename = `${base}.pdf`;
    downloadBlob(filename, blob);
    return filename;
  }

  throw Object.assign(new Error("unsupported_file"), { code: "unsupported_file" });
}

