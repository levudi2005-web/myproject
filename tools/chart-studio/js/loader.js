// Lazily loads vendored libraries for Chart Studio (no CDN, no build step).

const scripts = new Map();

export function loadScriptOnce(url) {
  if (scripts.has(url)) return scripts.get(url);
  const promise = new Promise((resolve, reject) => {
    const existing = [...document.scripts].find((script) => script.src === url);
    if (existing && existing.dataset.loaded === "1") {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.dataset.usadLib = "1";
    script.addEventListener("load", () => {
      script.dataset.loaded = "1";
      resolve();
    });
    script.addEventListener("error", () => reject(new Error(`script_load_failed:${url}`)));
    document.head.appendChild(script);
  });
  scripts.set(url, promise);
  return promise;
}

const vendorUrl = (relative) => new URL(`../../_shared/vendor/${relative}`, import.meta.url).href;

export async function loadECharts() {
  if (window.echarts) return window.echarts;
  await loadScriptOnce(vendorUrl("echarts/echarts.min.js"));
  if (!window.echarts) throw new Error("echarts_unavailable");
  return window.echarts;
}

export async function loadPapa() {
  if (window.Papa) return window.Papa;
  await loadScriptOnce(vendorUrl("papaparse/papaparse.min.js"));
  if (!window.Papa) throw new Error("papaparse_unavailable");
  return window.Papa;
}

export async function loadXlsx() {
  if (window.XLSX) return window.XLSX;
  await loadScriptOnce(vendorUrl("xlsx/xlsx.full.min.js"));
  if (!window.XLSX) throw new Error("xlsx_unavailable");
  return window.XLSX;
}

export async function loadJsPdf() {
  if (window.jspdf && window.jspdf.jsPDF) return window.jspdf;
  await loadScriptOnce(vendorUrl("jspdf/jspdf.umd.min.js"));
  if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("jspdf_unavailable");
  return window.jspdf;
}

export function resolveSvg2Pdf() {
  if (typeof window.svg2pdf === "function") return window.svg2pdf;
  if (window.svg2pdf && typeof window.svg2pdf.svg2pdf === "function") return window.svg2pdf.svg2pdf;
  return null;
}

export async function loadSvg2Pdf() {
  const existing = resolveSvg2Pdf();
  if (existing) return existing;
  await loadScriptOnce(vendorUrl("svg2pdf/svg2pdf.umd.min.js"));
  const loaded = resolveSvg2Pdf();
  if (!loaded) throw new Error("svg2pdf_unavailable");
  return loaded;
}
