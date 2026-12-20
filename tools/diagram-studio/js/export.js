// Export/import helpers for Diagram Studio: scene -> SVG/PNG/PDF and JSON project files.
// Everything runs in the browser; no data leaves the device.

import {
  downloadBlob,
  downloadText,
  gzipText,
  textFromMaybeGzip,
  sanitizeFilename,
  svgStringToPngBlob,
  svgStringToPdfBlob
} from "../../_shared/js/export-utils.js";
import { DIAGRAM_FORMAT, sanitizeImportedModel } from "./model.js";
import { buildScene } from "./scene.js";
import { sceneToSvgString, sceneHasContent } from "./scene-svg.js";

export { sanitizeFilename };

export const EXPORT_FORMATS = ["svg", "png", "pdf", "json", "jsonGz"];

export function diagramSvgText(model, { background = "#ffffff", padding = 48 } = {}) {
  const bg = background === "transparent" ? "transparent" : background || "#ffffff";
  const scene = buildScene(model, { interactive: false, background: bg, padding });
  if (!sceneHasContent(scene)) {
    throw Object.assign(new Error("empty_svg"), { code: "empty_svg" });
  }
  return { svg: sceneToSvgString(scene), width: scene.width, height: scene.height };
}

export function buildProjectExport(model) {
  return {
    format: DIAGRAM_FORMAT,
    exportedAt: new Date().toISOString(),
    app: "USaD Diagram Studio",
    model: {
      format: DIAGRAM_FORMAT,
      meta: { name: model.meta?.name || "", category: model.meta?.category || "general" },
      settings: { ...(model.settings || {}) },
      nodes: model.nodes,
      edges: model.edges
    }
  };
}

export function projectJsonText(model) {
  return JSON.stringify(buildProjectExport(model), null, 2);
}

export async function projectGzipBytes(model) {
  return gzipText(projectJsonText(model));
}

export function parseDiagramText(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || ""));
  } catch {
    throw Object.assign(new Error("invalid_file"), { code: "invalid_file" });
  }
  if (!parsed || typeof parsed !== "object") {
    throw Object.assign(new Error("invalid_file"), { code: "invalid_file" });
  }
  const payload = parsed.model && typeof parsed.model === "object" ? parsed.model : parsed;
  return sanitizeImportedModel(payload);
}

export async function parseDiagramBytes(bytes) {
  const text = await textFromMaybeGzip(bytes);
  return parseDiagramText(text);
}

export async function exportDiagram(model, format, options = {}) {
  const base = sanitizeFilename(options.name || model.meta?.name || "usad-diagram", "usad-diagram");
  const background = options.transparent ? "transparent" : options.background || "#ffffff";

  if (format === "json") {
    downloadText(`${base}.json`, projectJsonText(model), "application/json;charset=utf-8");
    return `${base}.json`;
  }
  if (format === "jsonGz") {
    const bytes = await projectGzipBytes(model);
    downloadBlob(`${base}.json.gz`, new Blob([bytes], { type: "application/gzip" }));
    return `${base}.json.gz`;
  }

  const { svg, width, height } = diagramSvgText(model, { background });
  if (format === "svg") {
    downloadText(`${base}.svg`, svg, "image/svg+xml;charset=utf-8");
    return `${base}.svg`;
  }
  const scale = Math.min(4, Math.max(0.5, Number(options.scale) || 1));
  if (format === "png") {
    const blob = await svgStringToPngBlob(svg, {
      width,
      height,
      scale,
      background: background === "transparent" ? null : background
    });
    downloadBlob(`${base}.png`, blob);
    return `${base}.png`;
  }
  if (format === "pdf") {
    const blob = await svgStringToPdfBlob(svg, {
      width,
      height,
      background: background === "transparent" ? "#ffffff" : background
    });
    downloadBlob(`${base}.pdf`, blob);
    return `${base}.pdf`;
  }
  throw Object.assign(new Error("unsupported_file"), { code: "unsupported_file" });
}
