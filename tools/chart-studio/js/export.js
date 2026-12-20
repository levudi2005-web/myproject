// Chart Studio export/import: project JSON (optionally gzipped), data
// CSV/XLSX/JSON, chart PNG/SVG/PDF and dashboard PNG/PDF. Client-side only.

import {
  downloadBlob,
  downloadText,
  gzipText,
  textFromMaybeGzip,
  sanitizeFilename,
  svgStringToPdfBlob,
  svgToDataUrl,
  loadImage,
  canvasToPngBlob
} from "../../_shared/js/export-utils.js";
import { loadPapa, loadXlsx, loadJsPdf, loadSvg2Pdf } from "./loader.js";
import { chartPngDataUrl, renderOptionSvg } from "./chart/adapter.js";
import { buildChartOption, themeColors } from "./chart/options.js";
import { computeKpi } from "./dashboard-data.js";
import { sanitizeProject, chartById, tableById, CHART_FORMAT } from "./model.js";

export { sanitizeFilename };

export function buildProjectEnvelope(model) {
  return {
    format: CHART_FORMAT,
    exportedAt: new Date().toISOString(),
    app: "USaD Chart Studio",
    project: {
      format: CHART_FORMAT,
      meta: { ...model.meta },
      tables: model.tables,
      activeTableId: model.activeTableId,
      charts: model.charts,
      activeChartId: model.activeChartId,
      dashboards: model.dashboards,
      activeDashboardId: model.activeDashboardId
    }
  };
}

export function projectJsonText(model) {
  return JSON.stringify(buildProjectEnvelope(model), null, 2);
}

export async function projectGzipBytes(model) {
  return gzipText(projectJsonText(model));
}

export function parseProjectText(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || ""));
  } catch {
    throw Object.assign(new Error("invalid_file"), { code: "invalid_file" });
  }
  if (!parsed || typeof parsed !== "object") throw Object.assign(new Error("invalid_file"), { code: "invalid_file" });
  return sanitizeProject(parsed);
}

export async function parseProjectBytes(bytes) {
  return parseProjectText(await textFromMaybeGzip(bytes));
}

function dataUrlToBlob(dataUrl) {
  const match = String(dataUrl).match(/^data:([^;]+);base64,(.*)$/);
  if (!match) throw new Error("png_encode_failed");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

// ---- data exports ---------------------------------------------------------

export async function exportTableData(table, format, { name = "" } = {}) {
  const base = sanitizeFilename(name || table.name || "usad-data", "usad-data");
  if (!table) throw new Error("nothing_to_export");
  if (format === "csv") {
    const Papa = await loadPapa();
    const csv = Papa.unparse({
      fields: table.columns.map((column) => column.name),
      data: table.rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))))
    });
    downloadText(`${base}.csv`, csv, "text/csv;charset=utf-8");
    return `${base}.csv`;
  }
  if (format === "xlsx") {
    const XLSX = await loadXlsx();
    const sheet = XLSX.utils.aoa_to_sheet([table.columns.map((column) => column.name), ...table.rows]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Data");
    const bytes = XLSX.write(book, { bookType: "xlsx", type: "array" });
    downloadBlob(`${base}.xlsx`, new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    return `${base}.xlsx`;
  }
  if (format === "json") {
    const payload = {
      format: "usad.table/v1",
      name: table.name,
      columns: table.columns,
      rows: table.rows
    };
    downloadText(`${base}.json`, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    return `${base}.json`;
  }
  throw Object.assign(new Error("unsupported_file"), { code: "unsupported_file" });
}

// ---- chart exports --------------------------------------------------------

export async function exportChartPng(chart, { name = "", pixelRatio = 2, backgroundColor = null } = {}) {
  const base = sanitizeFilename(name || "usad-chart", "usad-chart");
  const dataUrl = chartPngDataUrl(chart, { pixelRatio, backgroundColor });
  downloadBlob(`${base}.png`, dataUrlToBlob(dataUrl));
  return `${base}.png`;
}

export async function exportChartSvg(option, { name = "", width = 900, height = 560 } = {}) {
  const base = sanitizeFilename(name || "usad-chart", "usad-chart");
  const svg = renderOptionSvg(option, { width, height });
  downloadText(`${base}.svg`, svg, "image/svg+xml;charset=utf-8");
  return `${base}.svg`;
}

export async function exportChartPdf(option, { name = "", width = 900, height = 560 } = {}) {
  const base = sanitizeFilename(name || "usad-chart", "usad-chart");
  await loadJsPdf();
  await loadSvg2Pdf();
  const svg = renderOptionSvg(option, { width, height });
  // ECharts SVG relies on CSS classes in a <style> block; rasterizing the
  // finished SVG guarantees the PDF matches the chart on screen.
  const blob = await svgStringToPdfBlob(svg, { width, height, margin: 18, background: "#ffffff", rasterOnly: true });
  downloadBlob(`${base}.pdf`, blob);
  return `${base}.pdf`;
}

export async function exportProject(model, format = "json", { name = "" } = {}) {
  const base = sanitizeFilename(name || model.meta?.name || "usad-chart-project", "usad-chart-project");
  if (format === "json") {
    downloadText(`${base}.json`, projectJsonText(model), "application/json;charset=utf-8");
    return `${base}.json`;
  }
  if (format === "jsonGz") {
    const bytes = await projectGzipBytes(model);
    downloadBlob(`${base}.json.gz`, new Blob([bytes], { type: "application/gzip" }));
    return `${base}.json.gz`;
  }
  throw Object.assign(new Error("unsupported_file"), { code: "unsupported_file" });
}

// ---- dashboard raster composition ------------------------------------------

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  for (const paragraph of String(text ?? "").split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth || !line) line = test;
      else {
        lines.push(line);
        line = word;
      }
      if (lines.length > 40) break;
    }
    lines.push(line);
  }
  return lines;
}

function fitText(ctx, text, maxWidth) {
  let value = String(text ?? "");
  if (ctx.measureText(value).width <= maxWidth) return value;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) value = value.slice(0, -1);
  return `${value}…`;
}

function drawKpi(ctx, config, model, dashboard, rect, colors) {
  const data = computeKpi(config, model, dashboard.filters || []);
  const left = rect.x + 16;
  const maxW = rect.w - 32;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = colors.muted;
  ctx.font = '600 12px "Barlow Semi Condensed", sans-serif';
  ctx.fillText(fitText(ctx, data.title, maxW), left, rect.y + 24);
  ctx.fillStyle = colors.text;
  ctx.font = '700 28px "Barlow Semi Condensed", sans-serif';
  ctx.fillText(fitText(ctx, data.display, maxW), left, rect.y + 58);
  if (data.delta !== null) {
    ctx.font = '700 12px "Barlow Semi Condensed", sans-serif';
    ctx.fillStyle = data.delta >= 0 ? "#16a34a" : "#e11d48";
    ctx.fillText(`${data.delta >= 0 ? "▲" : "▼"} ${Math.abs(data.delta).toFixed(1)}%`, left, rect.y + 78);
  }
  if (data.description) {
    ctx.fillStyle = colors.muted;
    ctx.font = '500 11px "Barlow Semi Condensed", sans-serif';
    ctx.fillText(fitText(ctx, data.description, maxW), left, rect.y + 96);
  }
  if (data.spark.length > 1) {
    const sx = left;
    const sy = rect.y + rect.h - 18;
    const sw = maxW;
    const sh = Math.min(30, Math.max(16, rect.h - 116));
    const min = Math.min(...data.spark);
    const max = Math.max(...data.spark);
    ctx.strokeStyle = "#2877f5";
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.spark.forEach((value, index) => {
      const px = sx + (index / (data.spark.length - 1)) * sw;
      const py = sy - (max === min ? 0.5 : (value - min) / (max - min)) * sh;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
}

function drawTextWidget(ctx, config, rect, colors) {
  const size = Math.max(10, Math.min(72, Number(config.size) || 16));
  const align = config.align || "left";
  ctx.fillStyle = colors.text;
  ctx.font = `600 ${size}px "Barlow Semi Condensed", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  const anchorX = align === "center" ? rect.x + rect.w / 2 : align === "right" ? rect.x + rect.w - 14 : rect.x + 14;
  const lines = wrapLines(ctx, config.text || "", rect.w - 28);
  const lineH = size * 1.3;
  let y = rect.y + Math.max(10, (rect.h - Math.min(lines.length, Math.floor((rect.h - 12) / lineH)) * lineH) / 2);
  for (const line of lines) {
    if (y + lineH > rect.y + rect.h) break;
    ctx.fillText(line, anchorX, y);
    y += lineH;
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

function drawTableWidget(ctx, config, model, dashboard, rect, colors) {
  const table = tableById(model, config.tableId);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  if (!table) {
    ctx.fillStyle = colors.muted;
    ctx.font = '600 12px "Barlow Semi Condensed", sans-serif';
    ctx.fillText("—", rect.x + 14, rect.y + rect.h / 2);
    return;
  }
  const columns = table.columns.slice(0, 8);
  const colW = (rect.w - 24) / columns.length;
  const rows = (dashboard.filters || []).length
    ? table.rows.filter((row) =>
        dashboard.filters.every((filter) => {
          const index = table.columns.findIndex((column) => column.id === filter.colId);
          return index < 0 || String(row[index] ?? "").toLowerCase() === String(filter.value ?? "").toLowerCase();
        })
      )
    : table.rows;
  const maxRows = Math.max(1, Math.floor((rect.h - 40) / 20));
  ctx.fillStyle = colors.muted;
  ctx.font = '700 11px "Barlow Semi Condensed", sans-serif';
  columns.forEach((column, index) => ctx.fillText(fitText(ctx, column.name, colW - 8), rect.x + 12 + index * colW, rect.y + 18));
  ctx.strokeStyle = colors.split;
  ctx.beginPath();
  ctx.moveTo(rect.x + 12, rect.y + 28);
  ctx.lineTo(rect.x + rect.w - 12, rect.y + 28);
  ctx.stroke();
  ctx.font = '500 11px "Barlow Semi Condensed", sans-serif';
  rows.slice(0, maxRows).forEach((row, r) => {
    const y = rect.y + 42 + r * 20;
    ctx.fillStyle = colors.text;
    columns.forEach((column, index) => {
      const colIdx = table.columns.findIndex((item) => item.id === column.id);
      const value = row[colIdx];
      ctx.fillText(fitText(ctx, value === null || value === undefined ? "" : String(value), colW - 8), rect.x + 12 + index * colW, y);
    });
  });
  ctx.textBaseline = "alphabetic";
}

function drawFilterWidget(ctx, config, dashboard, rect, colors) {
  const filter = (dashboard.filters || []).find((item) => item.colId === config.colId);
  ctx.textAlign = "left";
  ctx.fillStyle = colors.muted;
  ctx.font = '600 11px "Barlow Semi Condensed", sans-serif';
  ctx.fillText(fitText(ctx, config.label || "Filter", rect.w - 24), rect.x + 12, rect.y + 18);
  ctx.fillStyle = colors.text;
  ctx.font = '700 14px "Barlow Semi Condensed", sans-serif';
  ctx.fillText(fitText(ctx, filter ? String(filter.value) : "—", rect.w - 24), rect.x + 12, rect.y + Math.min(rect.h - 10, 42));
}

export async function composeDashboardCanvas(model, dashboard, { theme = "light", text = {} } = {}) {
  const colors = themeColors(theme);
  const width = 1200;
  const pad = 24;
  const gap = 10;
  const rowH = Math.max(32, Number(dashboard?.settings?.rowHeight) || 46);
  const visible = (dashboard?.widgets || []).filter((widget) => !widget.hidden);
  const maxY = visible.reduce((max, widget) => Math.max(max, widget.y + widget.h), 6);
  const height = Math.max(360, pad * 2 + maxY * rowH);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.scale(scale, scale);
  ctx.fillStyle = theme === "dark" ? "#0f1420" : "#f7f9fe";
  ctx.fillRect(0, 0, width, height);
  const unit = (width - pad * 2) / 12;
  const widgets = [...visible].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const widget of widgets) {
    const x = pad + widget.x * unit + gap / 2;
    const y = pad + widget.y * rowH + gap / 2;
    const w = Math.max(40, widget.w * unit - gap);
    const h = Math.max(20, widget.h * rowH - gap);
    if (widget.type === "divider") {
      ctx.strokeStyle = colors.split;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y + h / 2);
      ctx.lineTo(x + w, y + h / 2);
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = theme === "dark" ? "#161d2c" : "#ffffff";
    ctx.strokeStyle = theme === "dark" ? "#26314a" : "#e4ebff";
    ctx.lineWidth = 1;
    roundRectPath(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
    if (widget.type === "chart") {
      const spec = chartById(model, widget.config.chartId);
      if (spec) {
        const table = tableById(model, spec.tableId);
        const option = buildChartOption(table, spec, { theme, extraFilters: dashboard.filters || [], text });
        const svg = renderOptionSvg(option, { width: Math.max(80, Math.round(w - 4)), height: Math.max(60, Math.round(h - 4)) });
        const image = await loadImage(svgToDataUrl(svg));
        ctx.drawImage(image, x + 2, y + 2, w - 4, h - 4);
      } else {
        ctx.fillStyle = colors.muted;
        ctx.font = '600 12px "Barlow Semi Condensed", sans-serif';
        ctx.fillText(text.noChart || "No chart", x + 14, y + h / 2);
      }
    } else if (widget.type === "kpi") {
      drawKpi(ctx, widget.config, model, dashboard, { x, y, w, h }, colors);
    } else if (widget.type === "text") {
      drawTextWidget(ctx, widget.config, { x, y, w, h }, colors);
    } else if (widget.type === "table") {
      drawTableWidget(ctx, widget.config, model, dashboard, { x, y, w, h }, colors);
    } else if (widget.type === "filter") {
      drawFilterWidget(ctx, widget.config, dashboard, { x, y, w, h }, colors);
    }
  }
  return { canvas, width, height };
}

export async function exportDashboardPng(model, dashboard, { name = "", theme = "light", text = {} } = {}) {
  const { canvas } = await composeDashboardCanvas(model, dashboard, { theme, text });
  const blob = await canvasToPngBlob(canvas, { scale: 1 });
  const base = sanitizeFilename(name || dashboard?.name || "usad-dashboard", "usad-dashboard");
  downloadBlob(`${base}.png`, blob);
  return `${base}.png`;
}

export async function exportDashboardPdf(model, dashboard, { name = "", theme = "light", text = {} } = {}) {
  const { canvas, width, height } = await composeDashboardCanvas(model, dashboard, { theme, text });
  const { jsPDF } = await loadJsPdf();
  const orientation = width >= height ? "landscape" : "portrait";
  const pdf = new jsPDF({ orientation, unit: "pt", format: [width, height], compress: true });
  pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, width, height);
  const blob = pdf.output("blob");
  const base = sanitizeFilename(name || dashboard?.name || "usad-dashboard", "usad-dashboard");
  downloadBlob(`${base}.pdf`, blob);
  return `${base}.pdf`;
}



