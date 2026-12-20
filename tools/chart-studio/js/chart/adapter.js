// ECharts adapter: the only place that touches the ECharts API.

import { loadECharts } from "../loader.js";

let echartsRef = null;

export async function initECharts() {
  echartsRef = await loadECharts();
  return echartsRef;
}

export function echartsLib() {
  if (!echartsRef) echartsRef = window.echarts || null;
  if (!echartsRef) throw new Error("echarts_unavailable");
  return echartsRef;
}

export function createChart(element) {
  return echartsLib().init(element, null, { renderer: "canvas" });
}

export function applyOption(chart, option) {
  if (!chart) return;
  chart.setOption(option, { notMerge: true, lazyUpdate: false });
}

export function resizeChart(chart) {
  try {
    chart?.resize();
  } catch {
    /* chart may be disposed */
  }
}

export function disposeChart(chart) {
  try {
    chart?.dispose();
  } catch {
    /* already disposed */
  }
}

export function chartPngDataUrl(chart, { pixelRatio = 2, backgroundColor = null } = {}) {
  if (!chart) throw new Error("chart_unavailable");
  return chart.getDataURL({ type: "png", pixelRatio, backgroundColor: backgroundColor || undefined });
}

// Renders an option with the SVG renderer (used for SVG/PDF export and
// dashboard export compositing) without disturbing the live canvas chart.
export function renderOptionSvg(option, { width = 800, height = 520 } = {}) {
  const lib = echartsLib();
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;pointer-events:none;`;
  document.body.appendChild(host);
  const chart = lib.init(host, null, { renderer: "svg", width, height });
  try {
    chart.setOption(option, { notMerge: true });
    return chart.renderToSVGString();
  } finally {
    chart.dispose();
    host.remove();
  }
}
