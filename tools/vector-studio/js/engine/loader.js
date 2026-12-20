// Lazily loads vendored libraries for Vector Studio (no CDN, no build step).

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

const vendorUrl = (relative) => new URL(`../../../_shared/vendor/${relative}`, import.meta.url).href;

export async function loadFabric() {
  if (window.fabric) return window.fabric;
  await loadScriptOnce(vendorUrl("fabric/fabric.min.js"));
  if (!window.fabric) throw new Error("fabric_unavailable");
  return window.fabric;
}

export async function loadPolygonClipping() {
  if (window.polygonClipping) return window.polygonClipping;
  await loadScriptOnce(vendorUrl("polygon-clipping/polygon-clipping.umd.min.js"));
  if (!window.polygonClipping) throw new Error("polygon_clipping_unavailable");
  return window.polygonClipping;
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
