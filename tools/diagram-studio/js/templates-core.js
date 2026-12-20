// Shared helpers for diagram templates (bilingual labels, compact builders).

import { createModel, addNode, addEdge } from "./model.js";

export function L(vi, en) {
  return { vi, en };
}

export function pick(value, lang) {
  if (value && typeof value === "object") return lang === "en" ? value.en ?? value.vi : value.vi ?? value.en;
  return value;
}

export function createBuilder(lang, settings = {}) {
  const model = createModel({ meta: { name: "", category: "general" }, settings });
  return {
    model,
    add(id, type, x, y, label, extra = {}) {
      addNode(model, {
        id,
        type,
        x,
        y,
        label: pick(label, lang),
        w: extra.w,
        h: extra.h,
        fill: extra.fill,
        stroke: extra.stroke,
        textColor: extra.textColor,
        fontSize: extra.fontSize
      });
      return id;
    },
    link(from, to, extra = {}) {
      addEdge(model, from, to, {
        label: pick(extra.label, lang),
        routing: extra.routing || "orthogonal",
        style: extra.style || "solid",
        arrowStart: Boolean(extra.arrowStart),
        arrowEnd: extra.arrowEnd === undefined ? true : Boolean(extra.arrowEnd),
        color: extra.color,
        allowParallel: Boolean(extra.allowParallel)
      });
      return model.edges[model.edges.length - 1];
    }
  };
}

export function blankTemplate() {
  return {
    id: "blank",
    category: "general",
    name: L("Trang trống", "Blank canvas"),
    desc: L("Bắt đầu từ một sơ đồ trống.", "Start from an empty diagram."),
    build: () => createModel({ settings: { layoutDirection: "TB" } })
  };
}
