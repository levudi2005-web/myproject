// SVG icon element builder.

import { ICON_PATHS } from "./icons-data.js";

export function iconSvg(name, size = 18) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("ui-icon");
  const def = ICON_PATHS[name] || ICON_PATHS.info;
  for (const d of Array.isArray(def) ? def : [def]) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

export function hasIcon(name) {
  return Boolean(ICON_PATHS[name]);
}

export function injectIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach((element) => {
    if (element.querySelector(".ui-icon")) return;
    const size = Number(element.getAttribute("data-icon-size")) || (element.classList.contains("tool-button") ? 16 : 15);
    element.insertBefore(iconSvg(element.dataset.icon, size), element.firstChild);
  });
}
