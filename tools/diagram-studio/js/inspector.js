// Right-hand properties inspector for Diagram Studio.

import { el, clear, iconSvg } from "../../_shared/js/ui.js";
import { nodesBounds } from "./geometry.js";
import { SHAPES } from "./shapes.js";

const LAYOUT_DIRECTIONS = ["TB", "LR", "BT", "RL"];

const toHex6 = (value, fallback = "#ffffff") => {
  const text = String(value || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`.toLowerCase();
  }
  return fallback;
};

export function createInspector({ root, store, t }) {
  const body = root.querySelector(".panel-body") || root;
  let raf = 0;
  let lastSnap = 8;

  const requestRender = () => {
    if (raf) return;
    raf = window.requestAnimationFrame(() => {
      raf = 0;
      render();
    });
  };

  const section = (title, children) =>
    el("section", { class: "inspector-section" }, [el("h3", { text: title }), ...children]);

  const fieldRow = (label, control) =>
    el("label", { class: "field" }, [el("span", { class: "field-label", text: label }), control]);

  const textInput = (field, value, onInput, options = {}) =>
    el("input", {
      type: "text",
      class: "text-input",
      value: value === undefined || value === null ? "" : String(value),
      maxLength: options.maxLength || 300,
      placeholder: options.placeholder || "",
      dataset: { field },
      on: { input: (event) => onInput(event.target.value) }
    });

  const numberInput = (field, value, onChange, options = {}) =>
    el("input", {
      type: "number",
      class: "text-input",
      value: String(Math.round(Number(value) * 100) / 100),
      min: options.min,
      max: options.max,
      step: options.step === undefined ? 1 : options.step,
      dataset: { field },
      on: {
        change: (event) => {
          const num = Number(event.target.value);
          if (Number.isFinite(num)) onChange(num);
        }
      }
    });

  const colorInput = (field, value, onChange, fallback = "#ffffff") =>
    el("input", {
      type: "color",
      class: "color-input",
      value: toHex6(value, fallback),
      dataset: { field },
      on: { change: (event) => onChange(event.target.value) }
    });

  const selectInput = (field, options, value, onChange) =>
    el(
      "select",
      {
        class: "select-input",
        dataset: { field },
        on: { change: (event) => onChange(event.target.value) }
      },
      options.map((option) =>
        el("option", {
          value: option.value,
          text: option.label,
          selected: String(option.value) === String(value)
        })
      )
    );

  const checkbox = (field, label, checked, onChange) =>
    el("label", { class: "checkbox-field" }, [
      el("input", {
        type: "checkbox",
        checked: Boolean(checked),
        dataset: { field },
        on: { change: (event) => onChange(event.target.checked) }
      }),
      el("span", { text: label })
    ]);

  const iconButton = (icon, label, onClick, options = {}) =>
    el(
      "button",
      {
        type: "button",
        class: `icon-button ${options.className || ""}`.trim(),
        title: label,
        "aria-label": label,
        disabled: Boolean(options.disabled),
        dataset: options.testId ? { testid: options.testId } : {},
        on: { click: onClick }
      },
      iconSvg(icon, 15)
    );

  const textButton = (icon, label, onClick, options = {}) =>
    el(
      "button",
      {
        type: "button",
        class: `button button-small ${options.variant || "button-ghost"}`,
        disabled: Boolean(options.disabled),
        dataset: options.testId ? { testid: options.testId } : {},
        on: { click: onClick }
      },
      [icon ? iconSvg(icon, 15) : null, el("span", { text: label })]
    );
  function render() {
    if (!body) return;
    const active = document.activeElement;
    let focusInfo = null;
    if (active && body.contains(active) && active.dataset && active.dataset.field) {
      focusInfo = { field: active.dataset.field, start: null, end: null };
      try {
        focusInfo.start = active.selectionStart;
        focusInfo.end = active.selectionEnd;
      } catch {
        /* not a text control */
      }
    }
    clear(body);
    const { nodes, edges } = store.selectedElements();
    if (nodes.length === 1 && edges.length === 0) renderNode(nodes[0]);
    else if (edges.length === 1 && nodes.length === 0) renderEdge(edges[0]);
    else if (nodes.length || edges.length) renderMulti(nodes, edges);
    else renderDiagram();
    if (focusInfo) {
      const target = body.querySelector(`[data-field="${focusInfo.field}"]`);
      if (target) {
        target.focus();
        if (focusInfo.start !== null && focusInfo.end !== null && typeof target.setSelectionRange === "function") {
          try {
            target.setSelectionRange(focusInfo.start, focusInfo.end);
          } catch {
            /* ignore */
          }
        }
      }
    }
  }

  function renderDiagram() {
    const model = store.model;
    const settings = model.settings || {};
    const snapOn = Number(settings.snap) > 0;
    body.appendChild(
      section(t("inspector.diagram"), [
        el("p", { class: "field-help", text: t("inspector.empty") }),
        fieldRow(
          t("inspector.name"),
          textInput("diagram-name", model.meta?.name || "", (value) => store.updateMeta({ name: value.slice(0, 120) }), {
            maxLength: 120
          })
        )
      ])
    );
    body.appendChild(
      section(t("inspector.grid"), [
        checkbox("grid-visible", t("inspector.showGrid"), settings.grid !== false, (value) => store.updateSettings({ grid: value })),
        checkbox("snap-on", t("inspector.snap"), snapOn, (value) => {
          if (value) {
            store.updateSettings({ snap: lastSnap || 8 });
          } else {
            lastSnap = Number(settings.snap) || 8;
            store.updateSettings({ snap: 0 });
          }
        }),
        fieldRow(
          t("inspector.gridSize"),
          numberInput("grid-size", settings.gridSize ?? 22, (value) => store.updateSettings({ gridSize: Math.max(8, Math.min(80, Math.round(value))) }), {
            min: 8,
            max: 80,
            step: 2
          })
        )
      ])
    );
    const direction = LAYOUT_DIRECTIONS.includes(settings.layoutDirection) ? settings.layoutDirection : "TB";
    body.appendChild(
      section(t("inspector.layoutDirection"), [
        el("div", { class: "field-row" }, [
          selectInput(
            "layout-direction",
            LAYOUT_DIRECTIONS.map((d) => ({ value: d, label: t(`direction.${d}`) })),
            direction,
            (value) => store.updateSettings({ layoutDirection: value })
          ),
          textButton(
            "layout",
            t("toolbar.autoLayout"),
            () => {
              store.runAutoLayout(store.model.settings?.layoutDirection || "TB");
            },
            { variant: "button-primary", testId: "inspector-auto-layout" }
          )
        ])
      ])
    );
  }
  function alignSelected(mode) {
    store.commit(
      "history.property",
      (model) => {
        const ids = new Set(store.selection);
        const selected = model.nodes.filter((node) => ids.has(`node:${node.id}`));
        if (selected.length < 2) return;
        const box = nodesBounds(selected);
        if (!box) return;
        for (const node of selected) {
          if (mode === "left") node.x = box.x;
          else if (mode === "centerH") node.x = box.x + (box.w - node.w) / 2;
          else if (mode === "right") node.x = box.x + box.w - node.w;
          else if (mode === "top") node.y = box.y;
          else if (mode === "middleV") node.y = box.y + (box.h - node.h) / 2;
          else if (mode === "bottom") node.y = box.y + box.h - node.h;
          node.x = Math.round(node.x);
          node.y = Math.round(node.y);
        }
      },
      { mergeKey: `align:${mode}` }
    );
  }

  function distributeSelected(axis) {
    store.commit(
      "history.property",
      (model) => {
        const ids = new Set(store.selection);
        const selected = model.nodes.filter((node) => ids.has(`node:${node.id}`));
        if (selected.length < 3) return;
        if (axis === "h") {
          selected.sort((a, b) => a.x - b.x);
          const first = selected[0];
          const last = selected[selected.length - 1];
          const span = last.x + last.w - first.x;
          const total = selected.reduce((sum, node) => sum + node.w, 0);
          const gap = (span - total) / (selected.length - 1);
          let cursor = first.x;
          for (const node of selected) {
            node.x = Math.round(cursor);
            cursor += node.w + gap;
          }
        } else {
          selected.sort((a, b) => a.y - b.y);
          const first = selected[0];
          const last = selected[selected.length - 1];
          const span = last.y + last.h - first.y;
          const total = selected.reduce((sum, node) => sum + node.h, 0);
          const gap = (span - total) / (selected.length - 1);
          let cursor = first.y;
          for (const node of selected) {
            node.y = Math.round(cursor);
            cursor += node.h + gap;
          }
        }
      },
      { mergeKey: `distribute:${axis}` }
    );
  }

  function reorderSelected(direction) {
    store.commit("history.order", (model) => {
      const ids = new Set(store.selection);
      const picked = model.nodes.filter((node) => ids.has(`node:${node.id}`));
      if (!picked.length) return;
      const rest = model.nodes.filter((node) => !ids.has(`node:${node.id}`));
      model.nodes = direction === "front" ? [...rest, ...picked] : [...picked, ...rest];
    });
  }
  function renderNode(node) {
    const id = node.id;
    const update = (patch, mergeKey) => store.updateNode(id, patch, { mergeKey: `node:${id}:${mergeKey}` });
    const shapeOptions = Object.keys(SHAPES).map((type) => ({ value: type, label: t(`shape.${type}`) }));
    body.appendChild(
      section(t("inspector.node"), [
        fieldRow(
          t("inspector.label"),
          textInput("label", node.label || "", (value) => store.updateNode(id, { label: value }, { mergeKey: `label:${id}` }), {
            maxLength: 300
          })
        ),
        fieldRow(t("inspector.type"), selectInput("type", shapeOptions, node.type, (value) => update({ type: value }, "shape"))),
        checkbox("locked", t("inspector.locked"), node.locked, (value) => update({ locked: value }, "lock"))
      ])
    );
    body.appendChild(
      section(t("inspector.geometry"), [
        el("div", { class: "field-grid" }, [
          fieldRow(t("inspector.x"), numberInput("x", node.x, (value) => update({ x: Math.round(value) }, "geom"), { step: 1 })),
          fieldRow(t("inspector.y"), numberInput("y", node.y, (value) => update({ y: Math.round(value) }, "geom"), { step: 1 })),
          fieldRow(t("inspector.width"), numberInput("w", node.w, (value) => update({ w: value }, "geom"), { min: 24, step: 1 })),
          fieldRow(t("inspector.height"), numberInput("h", node.h, (value) => update({ h: value }, "geom"), { min: 24, step: 1 }))
        ])
      ])
    );
    body.appendChild(
      section(t("inspector.appearance"), [
        el("div", { class: "field-grid" }, [
          fieldRow(t("inspector.fill"), colorInput("fill", node.fill, (value) => update({ fill: value }, "fill"), "#ffffff")),
          fieldRow(t("inspector.stroke"), colorInput("stroke", node.stroke, (value) => update({ stroke: value }, "stroke"), "#5f76a4")),
          fieldRow(t("inspector.textColor"), colorInput("textColor", node.textColor, (value) => update({ textColor: value }, "text"), "#101f68")),
          fieldRow(
            t("inspector.fontSize"),
            numberInput("fontSize", node.fontSize ?? 13, (value) => update({ fontSize: Math.round(value) }, "font"), { min: 8, max: 48, step: 1 })
          )
        ])
      ])
    );
    body.appendChild(
      section(t("inspector.order"), [
        el("div", { class: "inline-row" }, [
          textButton("bringFront", t("inspector.bringFront"), () => reorderSelected("front")),
          textButton("sendBack", t("inspector.sendBack"), () => reorderSelected("back"))
        ])
      ])
    );
  }
  function renderEdge(edge) {
    const id = edge.id;
    const update = (patch, mergeKey) => store.updateEdge(id, patch, { mergeKey: `edge:${id}:${mergeKey}` });
    const from = store.model.nodes.find((node) => node.id === edge.from);
    const to = store.model.nodes.find((node) => node.id === edge.to);
    const name = (node) => (node ? (node.label && node.label.trim() ? node.label.trim() : t(`shape.${node.type}`)) : "?");
    body.appendChild(
      section(t("inspector.edge"), [
        el("p", { class: "field-help", text: t("inspector.ends", { from: name(from), to: name(to) }) }),
        fieldRow(
          t("inspector.label"),
          textInput("label", edge.label || "", (value) => store.updateEdge(id, { label: value }, { mergeKey: `label:${id}` }), {
            maxLength: 160
          })
        )
      ])
    );
    body.appendChild(
      section(t("inspector.appearance"), [
        el("div", { class: "field-grid" }, [
          fieldRow(t("inspector.color"), colorInput("color", edge.color, (value) => update({ color: value }, "color"), "#5f76a4")),
          fieldRow(
            t("inspector.lineWidth"),
            numberInput("width", edge.width ?? 2, (value) => update({ width: value }, "width"), { min: 0.5, max: 12, step: 0.5 })
          ),
          fieldRow(
            t("inspector.lineStyle"),
            selectInput(
              "style",
              [
                { value: "solid", label: t("inspector.styleSolid") },
                { value: "dashed", label: t("inspector.styleDashed") },
                { value: "dotted", label: t("inspector.styleDotted") }
              ],
              edge.style || "solid",
              (value) => update({ style: value }, "style")
            )
          ),
          fieldRow(
            t("inspector.routing"),
            selectInput(
              "routing",
              [
                { value: "straight", label: t("inspector.routingStraight") },
                { value: "orthogonal", label: t("inspector.routingOrthogonal") },
                { value: "curved", label: t("inspector.routingCurved") }
              ],
              edge.routing || "straight",
              (value) => update({ routing: value }, "routing")
            )
          )
        ]),
        checkbox("arrowStart", t("inspector.arrowStart"), edge.arrowStart, (value) => update({ arrowStart: value }, "arrows")),
        checkbox("arrowEnd", t("inspector.arrowEnd"), edge.arrowEnd, (value) => update({ arrowEnd: value }, "arrows")),
        Array.isArray(edge.waypoints) && edge.waypoints.length
          ? el("div", { class: "inline-row" }, [
              el("button", {
                class: "tool-button",
                type: "button",
                text: `${t("inspector.clearWaypoints")} (${edge.waypoints.length})`,
                on: { click: () => store.updateEdge(id, { waypoints: [] }, { mergeKey: `edge:${id}:waypoints` }) }
              })
            ])
          : null
      ])
    );
  }
  function renderMulti(nodes, edges) {
    const count = nodes.length + edges.length;
    const first = nodes[0] || null;
    body.appendChild(
      section(t("inspector.multiple"), [
        el("p", { class: "field-help", text: t("inspector.selectedCount", { count }) }),
        el("div", { class: "inline-row" }, [
          textButton("duplicate", t("toolbar.duplicate"), () => store.duplicateSelection()),
          textButton("trash", t("toolbar.delete"), () => store.deleteSelection(), { variant: "button-danger" })
        ])
      ])
    );
    if (first) {
      const batch = (patch, mergeKey) => store.updateSelection(patch, { target: "node", mergeKey: `multi:${mergeKey}` });
      body.appendChild(
        section(t("inspector.appearance"), [
          el("div", { class: "field-grid" }, [
            fieldRow(t("inspector.fill"), colorInput("fill", first.fill, (value) => batch({ fill: value }, "fill"), "#ffffff")),
            fieldRow(t("inspector.stroke"), colorInput("stroke", first.stroke, (value) => batch({ stroke: value }, "stroke"), "#5f76a4")),
            fieldRow(
              t("inspector.textColor"),
              colorInput("textColor", first.textColor, (value) => batch({ textColor: value }, "text"), "#101f68")
            )
          ])
        ])
      );
    }
    if (nodes.length >= 2) {
      body.appendChild(
        section(t("inspector.align"), [
          el("div", { class: "inline-row" }, [
            iconButton("alignLeft", t("inspector.alignLeft"), () => alignSelected("left"), { testId: "align-left" }),
            iconButton("alignCenterH", t("inspector.alignCenterH"), () => alignSelected("centerH"), { testId: "align-center-h" }),
            iconButton("alignRight", t("inspector.alignRight"), () => alignSelected("right"), { testId: "align-right" }),
            iconButton("alignTop", t("inspector.alignTop"), () => alignSelected("top"), { testId: "align-top" }),
            iconButton("alignMiddleV", t("inspector.alignMiddleV"), () => alignSelected("middleV"), { testId: "align-middle-v" }),
            iconButton("alignBottom", t("inspector.alignBottom"), () => alignSelected("bottom"), { testId: "align-bottom" })
          ]),
          el("div", { class: "inline-row" }, [
            textButton(null, t("inspector.distributeH"), () => distributeSelected("h"), { disabled: nodes.length < 3 }),
            textButton(null, t("inspector.distributeV"), () => distributeSelected("v"), { disabled: nodes.length < 3 })
          ])
        ])
      );
      body.appendChild(
        section(t("inspector.order"), [
          el("div", { class: "inline-row" }, [
            textButton("bringFront", t("inspector.bringFront"), () => reorderSelected("front")),
            textButton("sendBack", t("inspector.sendBack"), () => reorderSelected("back"))
          ])
        ])
      );
    }
    if (edges.length) {
      const firstEdge = edges[0];
      const batchEdge = (patch, mergeKey) => store.updateSelection(patch, { target: "edge", mergeKey: `multi:${mergeKey}` });
      body.appendChild(
        section(t("inspector.edge"), [
          el("div", { class: "field-grid" }, [
            fieldRow(
              t("inspector.color"),
              colorInput("color", firstEdge.color, (value) => batchEdge({ color: value }, "color"), "#5f76a4")
            ),
            fieldRow(
              t("inspector.lineWidth"),
              numberInput("width", firstEdge.width ?? 2, (value) => batchEdge({ width: value }, "width"), { min: 0.5, max: 12, step: 0.5 })
            )
          ])
        ])
      );
    }
  }

  const offModel = store.on("model", requestRender);
  const offSelection = store.on("selection", requestRender);
  render();

  return {
    render,
    destroy() {
      if (raf) window.cancelAnimationFrame(raf);
      offModel();
      offSelection();
    }
  };
}
