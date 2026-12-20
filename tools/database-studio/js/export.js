// Export/import helpers: project JSON (+gzip via fflate), SVG, PNG, PDF,
// MLD text, Markdown and SQL. Everything runs in the browser.

import { PROJECT_FORMAT, DIALECTS, normalizeImportedModel, isValidModelShape, tableDisplayName } from "./model.js";
import { generateSql } from "./generator/index.js";
import { computeBounds } from "./canvas/render.js";

export function sanitizeFilename(name, fallback = "usad-studio") {
  const text = String(name || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return text || fallback;
}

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

export async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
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

export function buildProjectExport(store) {
  const snapshot = store.snapshotProject();
  return {
    format: PROJECT_FORMAT,
    exportedAt: new Date().toISOString(),
    app: "USaD Database Studio",
    project: snapshot
  };
}

export function projectJsonText(store) {
  return JSON.stringify(buildProjectExport(store), null, 2);
}

export async function projectGzipBytes(store) {
  const fflate = await import("../vendor/fflate/browser.js");
  return fflate.gzipSync(fflate.strToU8(projectJsonText(store)));
}

export async function parseProjectBlob(bytes) {
  let text = "";
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const isGzip = view.length >= 2 && view[0] === 0x1f && view[1] === 0x8b;
  if (isGzip) {
    const fflate = await import("../vendor/fflate/browser.js");
    text = fflate.strFromU8(fflate.gunzipSync(view));
  } else {
    text = new TextDecoder("utf-8").decode(view);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("invalid_project");
  }
  const payload = parsed && parsed.project ? parsed.project : parsed;
  if (!payload || typeof payload !== "object") throw new Error("invalid_project");
  const modelShape = payload.model;
  if (!isValidModelShape(modelShape) || modelShape.format !== "usad.database.model/1") {
    throw new Error("invalid_project");
  }
  return {
    name: String(payload.name || ""),
    dialect: DIALECTS.includes(payload.dialect) ? payload.dialect : modelShape.dialect || "postgres",
    model: normalizeImportedModel({ ...modelShape, dialect: payload.dialect || modelShape.dialect }),
    sql: typeof payload.sql === "string" ? payload.sql : "",
    sqlDirty: Boolean(payload.sqlDirty),
    createdAt: payload.createdAt || Date.now(),
    updatedAt: payload.updatedAt || Date.now()
  };
}

export function buildMldText(model) {
  const lines = [];
  lines.push(`MLD — ${model.meta?.name || "USaD Database Studio"}`);
  lines.push("");
  for (const table of model.tables) {
    const columns = table.columns.map((column) => `${column.name}${column.primaryKey ? " [PK]" : ""}`).join(", ");
    lines.push(`${tableDisplayName(table).toUpperCase()} (${columns})`);
    const pk = table.columns.filter((column) => column.primaryKey).map((column) => column.name);
    if (pk.length) lines.push(`  Clé primaire: (${pk.join(", ")})`);
    for (const relation of model.relations) {
      if (relation.fromTable !== table.id) continue;
      const target = model.tables.find((item) => item.id === relation.toTable);
      if (!target) continue;
      const fromNames = relation.fromColumns
        .map((id) => table.columns.find((column) => column.id === id)?.name || "?")
        .join(", ");
      const toNames = relation.toColumns
        .map((id) => target.columns.find((column) => column.id === id)?.name || "?")
        .join(", ");
      lines.push(
        `  Clé étrangère: (${fromNames}) → ${tableDisplayName(target).toUpperCase()} (${toNames})${relation.onDelete ? ` ON DELETE ${relation.onDelete}` : ""}${relation.onUpdate ? ` ON UPDATE ${relation.onUpdate}` : ""}`
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function exportSqlFor(model, dialect) {
  return generateSql(model, dialect || model.dialect);
}

export function buildMarkdown(model) {
  const lines = [];
  lines.push(`# ${model.meta?.name || "USaD Database Studio"} — ${model.dialect}`);
  lines.push("");
  lines.push(`Generated by USaD Database Studio. Tables: ${model.tables.length}, relations: ${model.relations.length}.`);
  for (const table of model.tables) {
    lines.push("");
    lines.push(`## ${tableDisplayName(table)}`);
    if (table.note) {
      lines.push("");
      lines.push(`> ${table.note}`);
    }
    lines.push("");
    lines.push("| Column | Type | Null | Key | Default | Note |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    const fkCols = new Set();
    for (const relation of model.relations) {
      if (relation.fromTable === table.id) relation.fromColumns.forEach((id) => fkCols.add(id));
    }
    for (const column of table.columns) {
      const keys = [];
      if (column.primaryKey) keys.push("PK");
      if (fkCols.has(column.id)) keys.push("FK");
      if (column.unique) keys.push("UQ");
      if (column.autoIncrement) keys.push("AI");
      const type =
        column.length !== null && column.length !== undefined
          ? `${column.type}(${column.length})`
          : column.precision !== null && column.precision !== undefined
            ? `${column.type}(${column.precision}${column.scale !== null && column.scale !== undefined ? `,${column.scale}` : ""})`
            : column.type;
      const escape = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
      lines.push(
        `| ${escape(column.name)} | ${escape(type)} | ${column.nullable ? "YES" : "NO"} | ${keys.join(", ")} | ${escape(column.defaultValue || "")} | ${escape(column.note)} |`
      );
    }
  }
  if (model.relations.length) {
    lines.push("");
    lines.push("## Relations");
    lines.push("");
    for (const relation of model.relations) {
      const from = model.tables.find((table) => table.id === relation.fromTable);
      const to = model.tables.find((table) => table.id === relation.toTable);
      if (!from || !to) continue;
      const fromNames = relation.fromColumns
        .map((id) => from.columns.find((column) => column.id === id)?.name || "?")
        .join(", ");
      const toNames = relation.toColumns
        .map((id) => to.columns.find((column) => column.id === id)?.name || "?")
        .join(", ");
      lines.push(
        `- **${tableDisplayName(from)}** (${fromNames}) → **${tableDisplayName(to)}** (${toNames})${relation.constraintName ? ` — \`${relation.constraintName}\`` : ""}`
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

const CANVAS_CSS_VARS = [
  "page-bg", "text", "muted", "brand", "line", "canvas-bg", "canvas-dot", "surface", "surface-2", "surface-3",
  "node-bg", "node-header", "node-header-text", "node-border", "node-border-selected", "node-text", "node-muted",
  "row-hover", "row-selected", "edge-stroke", "edge-stroke-selected", "edge-stroke-highlight", "edge-marker",
  "edge-label", "badge-pk", "badge-fk", "badge-uq", "badge-ai", "badge-nn", "assoc-bg", "assoc-stroke",
  "marquee-stroke", "marquee-fill", "selection-ring"
];

function collectCanvasCss() {
  const computed = getComputedStyle(document.documentElement);
  const rootVars = CANVAS_CSS_VARS.map(
    (name) => `--${name}: ${computed.getPropertyValue(`--${name}`).trim() || "inherit"};`
  ).join(" ");
  let css = `:root{${rootVars}}\n`;
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      let rules = null;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        if (!rule || !rule.selectorText) continue;
        if (/\.(diagram-svg|node|edge|col-|badge|assoc-|marquee|connect-|collapse|layer-)/.test(rule.selectorText)) {
          css += `${rule.cssText}\n`;
        }
      }
    }
  } catch {
    /* stylesheet access can fail in hardened environments */
  }
  return css;
}

function resolveCssVariables(svgText) {
  let computed = null;
  try {
    computed = getComputedStyle(document.documentElement);
  } catch {
    computed = null;
  }
  const fallbackValue = (name) => {
    const defaults = {
      "--canvas-bg": "#f7f9fe",
      "--node-bg": "#ffffff",
      "--node-header": "#e8f1ff",
      "--node-header-text": "#101f68",
      "--node-text": "#101f68",
      "--node-muted": "#596b9e",
      "--edge-stroke": "#8ea2c8",
      "--edge-marker": "#5f76a4",
      "--edge-label": "#3e528d",
      "--line": "#e4ebff",
      "--brand": "#2877f5"
    };
    return defaults[name] || "#0c1b45";
  };
  return String(svgText).replace(/var\(\s*(--[A-Za-z0-9-]+)\s*(?:,\s*([^)]+))?\)/g, (_match, name, fallback) => {
    let value = "";
    try {
      value = computed ? computed.getPropertyValue(name).trim() : "";
    } catch {
      value = "";
    }
    if (value) return value;
    if (fallback && fallback.trim()) return fallback.trim();
    return fallbackValue(name);
  });
}

export function buildExportSvg(canvasResult) {
  if (!canvasResult || !canvasResult.svg) throw new Error("no_canvas");
  const bounds = computeBounds(canvasResult.nodeRects, 60);
  const clone = canvasResult.svg.cloneNode(true);
  for (const overlay of Array.from(clone.querySelectorAll('[data-layer="overlay"]'))) overlay.remove();
  for (const control of Array.from(clone.querySelectorAll(".connect-handle, .node-collapse"))) control.remove();
  clone.classList.remove("is-connecting", "is-panning", "is-drop-target", "is-empty");
  for (const element of Array.from(clone.querySelectorAll(".is-selected, .is-highlighted, .is-dimmed, .is-drop-target"))) {
    element.classList.remove("is-selected", "is-highlighted", "is-dimmed", "is-drop-target");
  }
  const viewport = clone.querySelector("[data-viewport]");
  if (viewport) viewport.removeAttribute("transform");
  const width = Math.max(200, Math.round(bounds.width));
  const height = Math.max(160, Math.round(bounds.height));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("viewBox", `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
  const styleElement = document.createElementNS("http://www.w3.org/2000/svg", "style");
  styleElement.textContent = collectCanvasCss();
  clone.insertBefore(styleElement, clone.firstChild);
  const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  background.setAttribute("x", String(bounds.x));
  background.setAttribute("y", String(bounds.y));
  background.setAttribute("width", String(bounds.width));
  background.setAttribute("height", String(bounds.height));
  let canvasBg = "#f7f9fe";
  try {
    canvasBg = getComputedStyle(document.documentElement).getPropertyValue("--canvas-bg").trim() || canvasBg;
  } catch {
    /* keep light default */
  }
  background.setAttribute("fill", canvasBg);
  clone.insertBefore(background, styleElement.nextSibling);
  return {
    svgText: resolveCssVariables(new XMLSerializer().serializeToString(clone)),
    width,
    height
  };
}

export async function rasterizeSvg(svgText, width, height, scale = 2) {
  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* ignore */
    }
  }
  const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("svg_render_failed"));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    const background = getComputedStyle(document.documentElement).getPropertyValue("--canvas-bg").trim() || "#ffffff";
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!pngBlob) throw new Error("png_failed");
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function layoutPdfPage(width, height) {
  // PDF export deliberately rasterizes the finished SVG at 2x. The on-screen
  // diagram uses CSS custom properties, local fonts and Vietnamese labels that
  // svg2pdf cannot faithfully embed; raster output stays pixel-identical.
  return layoutPdfPageVector(width, height);
}

function layoutPdfPageVector(width, height) {
  if (width <= 1400 && height <= 1400) {
    return {
      pageWidth: Math.max(200, width),
      pageHeight: Math.max(160, height),
      x: 0,
      y: 0,
      drawWidth: width,
      drawHeight: height
    };
  }
  const landscape = width >= height;
  const pageWidth = landscape ? 842 : 595;
  const pageHeight = landscape ? 595 : 842;
  const maxWidth = pageWidth - 48;
  const maxHeight = pageHeight - 48;
  const scale = Math.min(maxWidth / width, maxHeight / height);
  const drawWidth = width * scale;
  const drawHeight = height * scale;
  return {
    pageWidth,
    pageHeight,
    x: (pageWidth - drawWidth) / 2,
    y: (pageHeight - drawHeight) / 2,
    drawWidth,
    drawHeight
  };
}

export async function buildPdfBlob(svgText, width, height) {
  if (!globalThis.jspdf || !globalThis.jspdf.jsPDF) {
    throw new Error("pdf_library_unavailable");
  }
  const { jsPDF } = globalThis.jspdf;
  const layout = layoutPdfPage(width, height);
  const orientation = layout.pageWidth >= layout.pageHeight ? "landscape" : "portrait";
  const pageFormat = [layout.pageWidth, layout.pageHeight];
  // Deterministic raster PDF: preserves Vietnamese text, current theme colors
  // and all connector/font rendering exactly as seen on the canvas.
  const pngBlob = await rasterizeSvg(svgText, width, height, 2);
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(pngBlob);
  });
  const pdf = new jsPDF({ orientation, unit: "pt", format: pageFormat, compress: true });
  pdf.addImage(dataUrl, "PNG", layout.x, layout.y, layout.drawWidth, layout.drawHeight);
  const blob = pdf.output("blob");
  if (!blob || blob.size < 500) throw new Error("pdf_empty");
  return blob;
}
