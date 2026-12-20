// Vector Studio inspector: context-sensitive property panels for the active
// artboard/document and the current Fabric selection.

import { el, clear, openModal, notify, iconSvg } from "../../_shared/js/ui.js";
import { clamp, round, uid } from "../../_shared/js/util.js";
import { getFabric } from "./engine/fabric-adapter.js";
import { VECTOR_PALETTES, sanitizeColor, isColorString, toHex } from "./color.js";
import { ARTBOARD_PRESETS } from "./model.js";
import {
  readImageFilterState,
  applyImageFilters,
  cropImageObject,
  rotateImageObject,
  traceImageObject
} from "./image-tools.js";
import { t, messageFrom } from "./i18n.js";

const TEXT_TYPES = new Set(["textbox", "i-text", "text"]);
const PATH_TYPES = new Set(["path", "polygon"]);
const SHAPE_TYPES = new Set(["rect", "circle", "ellipse", "triangle", "polygon", "path"]);
const FONT_FAMILIES = [
  "Barlow Semi Condensed", "Segoe UI", "Arial", "Verdana", "Tahoma", "Georgia", "Times New Roman",
  "Courier New", "Trebuchet MS", "Impact"
];
const FONT_WEIGHTS = [400, 500, 600, 700, 800];

function section(titleKey, children) {
  return el("section", { class: "inspector-section" }, [el("h3", { text: t(titleKey) }), ...children]);
}

function field(labelKey, control) {
  return el("label", { class: "field" }, [el("span", { class: "field-label", text: t(labelKey) }), control]);
}

function numberInput(value, options = {}) {
  return el("input", {
    type: "number",
    class: "text-input",
    value: String(round(Number(value) || 0, 2)),
    min: options.min ?? -100000,
    max: options.max ?? 100000,
    step: options.step ?? 1,
    dataset: options.testid ? { testid: options.testid } : {}
  });
}

function bindNumber(input, handler) {
  input.addEventListener("change", () => {
    const value = Number(input.value);
    if (Number.isFinite(value)) handler(value);
  });
}

function rangeField(labelKey, value, { min = 0, max = 1, step = 0.01 } = {}, onInput) {
  const range = el("input", { type: "range", class: "range-input", min, max, step, value: String(value) });
  range.addEventListener("input", () => onInput(Number(range.value)));
  return field(labelKey, range);
}

function selectInput(options, value, onChange, testid = "") {
  const select = el("select", { class: "select-input", dataset: testid ? { testid } : {} });
  for (const option of options) {
    select.appendChild(el("option", { value: String(option.value), text: t(option.labelKey), selected: String(option.value) === String(value) }));
  }
  select.addEventListener("change", () => onChange(select.value));
  return select;
}

function plainSelect(options, value, onChange, testid = "") {
  const select = el("select", { class: "select-input", dataset: testid ? { testid } : {} });
  for (const option of options) {
    select.appendChild(el("option", { value: String(option.value), text: String(option.label), selected: String(option.value) === String(value) }));
  }
  select.addEventListener("change", () => onChange(select.value));
  return select;
}

function colorInput(value, onChange, testid = "") {
  const hex = toHex(typeof value === "string" ? value : "#2877f5", "#2877f5");
  const input = el("input", { type: "color", class: "color-input", value: hex, dataset: testid ? { testid } : {} });
  input.addEventListener("input", () => onChange(input.value));
  return input;
}

function colorField(labelKey, value, onChange, testid = "") {
  return field(labelKey, el("div", { class: "field-row" }, [colorInput(value, onChange, testid)]));
}

function button(labelKey, onClick, { kind = "", testid = "", disabled = false } = {}) {
  return el("button", {
    type: "button",
    class: `button button-small ${kind}`.trim(),
    text: t(labelKey),
    disabled,
    dataset: testid ? { testid } : {},
    on: { click: onClick }
  });
}

function actionsGrid(buttons) {
  return el("div", { class: "insp-actions-grid" }, buttons);
}

function gradientFill(type, angleDeg, stops) {
  const fabric = getFabric();
  const rad = ((Number(angleDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const coords = type === "radial"
    ? { x1: 0.5, y1: 0.5, r1: 0, x2: 0.5, y2: 0.5, r2: 0.5 }
    : {
        x1: 0.5 - cos / 2,
        y1: 0.5 - sin / 2,
        x2: 0.5 + cos / 2,
        y2: 0.5 + sin / 2
      };
  return new fabric.Gradient({
    type,
    gradientUnits: "percentage",
    coords,
    colorStops: stops.map((stop) => ({ offset: clamp(Number(stop.offset) || 0, 0, 1), color: sanitizeColor(stop.color, "#2877f5") }))
  });
}

function fillState(obj) {
  const fill = obj.fill;
  if (fill && typeof fill === "object" && fill.type) {
    return {
      type: fill.type,
      angle: 0,
      stops: (fill.colorStops || []).map((stop) => ({ offset: stop.offset, color: stop.color }))
    };
  }
  if (typeof fill === "string" && fill) return { type: "solid", color: toHex(fill, "#2877f5"), stops: [] };
  return { type: "none", color: "#2877f5", stops: [] };
}

function presetIdForSize(artboard) {
  const match = ARTBOARD_PRESETS.find((preset) => preset.id !== "custom" && preset.w === artboard.w && preset.h === artboard.h);
  return match ? match.id : "custom";
}

export function createInspector({ container, store, controller, commands }) {
  const inspector = { updating: false, refresh: () => {} };
  const state = { lockAspect: false, paletteId: "usad" };
  const commit = (labelKey, options = {}) => controller.commit(labelKey, { source: "inspector", ...options });
  const activeObjects = () => (controller.canvas ? controller.canvas.getActiveObjects().filter(Boolean) : []);
  const repaint = () => {
    const active = controller.canvas?.getActiveObject();
    if (active?.type === "activeSelection") active.setCoords();
    controller.canvas?.requestRenderAll();
  };
  const applyEach = (labelKey, fn, options = {}) => {
    for (const obj of activeObjects()) fn(obj);
    repaint();
    commit(labelKey, options);
  };
  const updateModel = (fn) => {
    inspector.updating = true;
    try {
      fn();
    } finally {
      inspector.updating = false;
    }
  };

  function documentSections() {
    const artboard = store.currentArtboard();
    const settings = store.model.settings || {};
    const nodes = [];
    if (artboard) {
      const nameInput = el("input", { type: "text", class: "text-input", value: artboard.name, maxlength: 80, dataset: { testid: "artboard-name" } });
      nameInput.addEventListener("change", () => updateModel(() => store.updateArtboard(artboard.id, { name: nameInput.value }, { mergeKey: "artboard-name" })));
      const wInput = numberInput(artboard.w, { min: 16, max: 20000, testid: "artboard-width" });
      bindNumber(wInput, (value) => updateModel(() => store.updateArtboard(artboard.id, { w: value }, { mergeKey: "artboard-size" })));
      const hInput = numberInput(artboard.h, { min: 16, max: 20000, testid: "artboard-height" });
      bindNumber(hInput, (value) => updateModel(() => store.updateArtboard(artboard.id, { h: value }, { mergeKey: "artboard-size" })));
      const presetSelect = selectInput(
        ARTBOARD_PRESETS.map((preset) => ({ value: preset.id, labelKey: `preset.${preset.id}` })),
        presetIdForSize(artboard),
        (value) => {
          const preset = ARTBOARD_PRESETS.find((item) => item.id === value);
          if (!preset || value === "custom") return;
          updateModel(() => store.updateArtboard(artboard.id, { w: preset.w, h: preset.h }, { mergeKey: "artboard-size" }));
          inspector.refresh();
        },
        "artboard-preset"
      );
      const transparent = artboard.background === "transparent";
      const bgColor = colorInput(transparent ? "#ffffff" : artboard.background, (value) => {
        updateModel(() => store.updateArtboard(artboard.id, { background: value }, { mergeKey: "artboard-bg" }));
      }, "artboard-bg");
      const transparentBox = el("input", { type: "checkbox" });
      transparentBox.checked = transparent;
      transparentBox.addEventListener("change", () => {
        updateModel(() => store.updateArtboard(artboard.id, { background: transparentBox.checked ? "transparent" : "#ffffff" }, { mergeKey: "artboard-bg" }));
        inspector.refresh();
      });
      nodes.push(
        section("inspector.artboard", [
          field("inspector.artboardPreset", presetSelect),
          field("inspector.artboardName", nameInput),
          el("div", { class: "field-grid" }, [field("inspector.artboardWidth", wInput), field("inspector.artboardHeight", hInput)]),
          field("inspector.artboardBg", el("div", { class: "field-row" }, [bgColor, el("label", { class: "checkbox-field" }, [transparentBox, el("span", { text: t("dialog.export.transparent") })])]))
        ])
      );
    }
    const gridInput = numberInput(settings.gridSize ?? 10, { min: 2, max: 500, step: 1 });
    bindNumber(gridInput, (value) => updateModel(() => store.updateSettings({ gridSize: value })));
    const toggle = (labelKey, key) => {
      const box = el("input", { type: "checkbox" });
      box.checked = settings[key] !== false;
      box.addEventListener("change", () => updateModel(() => store.updateSettings({ [key]: box.checked })));
      return el("label", { class: "checkbox-field" }, [box, el("span", { text: t(labelKey) })]);
    };
    const safeBox = el("input", { type: "checkbox" });
    safeBox.checked = Boolean(settings.safeArea);
    safeBox.addEventListener("change", () => updateModel(() => store.updateSettings({ safeArea: safeBox.checked })));
    const bleedInput = numberInput(settings.bleed ?? 0, { min: 0, max: 500, step: 1 });
    bindNumber(bleedInput, (value) => updateModel(() => store.updateSettings({ bleed: value })));
    nodes.push(
      section("inspector.document", [
        field("inspector.gridSize", gridInput),
        toggle("inspector.snap", "snap"),
        toggle("inspector.showRulers", "showRulers"),
        toggle("inspector.showGuides", "showGuides"),
        el("label", { class: "checkbox-field" }, [safeBox, el("span", { text: t("inspector.safeArea") })]),
        field("inspector.bleed", bleedInput),
        actionsGrid([
          button("dialog.artboards.add", () => {
            updateModel(() => store.addArtboard({ w: 1000, h: 700, background: "#ffffff" }));
            controller.renderOverlay();
            inspector.refresh();
            notify(t("msg.artboardAdded"), { kind: "success", timeout: 2000 });
          }, { testid: "inspector-add-artboard" }),
          button("toolbar.fitArtboard", () => controller.fitToArtboard(), { testid: "inspector-fit-artboard" })
        ])
      ])
    );
    return nodes;
  }

  function transformSection(obj) {
    const xInput = numberInput(obj.left, { testid: "inspector-x" });
    const yInput = numberInput(obj.top, { testid: "inspector-y" });
    const wInput = numberInput((obj.width || 0) * Math.abs(obj.scaleX || 1), { min: 1, testid: "inspector-w" });
    const hInput = numberInput((obj.height || 0) * Math.abs(obj.scaleY || 1), { min: 1, testid: "inspector-h" });
    const angleInput = numberInput(obj.angle || 0, { min: -36000, max: 36000, testid: "inspector-angle" });
    bindNumber(xInput, (value) => applyEach("history.property", (target) => { target.set({ left: value }); target.setCoords(); }, { mergeKey: `x-${obj.id}` }));
    bindNumber(yInput, (value) => applyEach("history.property", (target) => { target.set({ top: value }); target.setCoords(); }, { mergeKey: `y-${obj.id}` }));
    const setSize = (axis, value) => {
      const target = activeObjects()[0];
      if (!target) return;
      const currentW = Math.max(1, (target.width || 1) * Math.abs(target.scaleX || 1));
      const currentH = Math.max(1, (target.height || 1) * Math.abs(target.scaleY || 1));
      const factor = axis === "w" ? value / currentW : value / currentH;
      const next = axis === "w"
        ? { scaleX: Math.sign(target.scaleX || 1) * Math.abs(target.scaleX || 1) * factor }
        : { scaleY: Math.sign(target.scaleY || 1) * Math.abs(target.scaleY || 1) * factor };
      if (state.lockAspect) {
        if (axis === "w") next.scaleY = Math.sign(target.scaleY || 1) * Math.abs(target.scaleY || 1) * factor;
        else next.scaleX = Math.sign(target.scaleX || 1) * Math.abs(target.scaleX || 1) * factor;
      }
      target.set(next);
      target.setCoords();
      controller.canvas.requestRenderAll();
      commit("history.property");
      inspector.refresh();
    };
    bindNumber(wInput, (value) => setSize("w", Math.max(1, value)));
    bindNumber(hInput, (value) => setSize("h", Math.max(1, value)));
    bindNumber(angleInput, (value) => applyEach("history.property", (target) => { target.set({ angle: value }); target.setCoords(); }, { mergeKey: `angle-${obj.id}` }));
    const lockBox = el("input", { type: "checkbox" });
    lockBox.checked = state.lockAspect;
    lockBox.addEventListener("change", () => {
      state.lockAspect = lockBox.checked;
    });
    const opacity = rangeField("inspector.opacity", obj.opacity ?? 1, { min: 0, max: 1, step: 0.01 }, (value) =>
      applyEach("history.property", (target) => target.set({ opacity: value }), { mergeKey: "opacity" })
    );
    opacity.querySelector("input").setAttribute("data-testid", "inspector-opacity");
    return section("inspector.transform", [
      el("div", { class: "field-grid" }, [field("inspector.x", xInput), field("inspector.y", yInput)]),
      el("div", { class: "field-grid" }, [field("inspector.width", wInput), field("inspector.height", hInput)]),
      field("inspector.rotation", angleInput),
      el("label", { class: "checkbox-field" }, [lockBox, el("span", { text: t("inspector.lockAspect") })]),
      opacity
    ]);
  }

  function fillSection(obj) {
    const first = fillState(obj);
    const current = {
      type: first.type,
      color: first.color || "#2877f5",
      angle: 0,
      stops: first.stops.length ? first.stops : [{ offset: 0, color: "#2877f5" }, { offset: 1, color: "#12c99c" }]
    };
    if (first.type === "linear" && obj.fill?.coords) {
      const coords = obj.fill.coords;
      current.angle = Math.round((Math.atan2(coords.y2 - coords.y1, coords.x2 - coords.x1) * 180) / Math.PI);
    }
    const applyFill = (options = {}) => {
      const type = options.type ?? current.type;
      applyEach(
        "history.property",
        (target) => {
          if (type === "none") target.set({ fill: null });
          else if (type === "solid") target.set({ fill: current.color });
          else target.set({ fill: gradientFill(type, current.angle, current.stops) });
        },
        { mergeKey: options.mergeKey || "fill" }
      );
    };
    const children = [
      field(
        "inspector.fillType",
        selectInput(
          [
            { value: "solid", labelKey: "inspector.fillSolid" },
            { value: "linear", labelKey: "inspector.fillLinear" },
            { value: "radial", labelKey: "inspector.fillRadial" },
            { value: "none", labelKey: "inspector.fillNone" }
          ],
          current.type,
          (value) => {
            current.type = value;
            applyFill({ type: value, mergeKey: null });
            inspector.refresh();
          },
          "fill-type"
        )
      )
    ];
    if (current.type === "solid") {
      children.push(colorField("inspector.fillColor", current.color, (value) => { current.color = value; applyFill({ mergeKey: "fill-color" }); }, "fill-color"));
      const palette = VECTOR_PALETTES.find((item) => item.id === state.paletteId) || VECTOR_PALETTES[0];
      const paletteSelect = plainSelect(
        VECTOR_PALETTES.map((item) => ({ value: item.id, label: item.id })),
        palette.id,
        (value) => { state.paletteId = value; inspector.refresh(); },
        "palette-select"
      );
      const chips = el("div", { class: "inline-row" }, palette.colors.map((hex) =>
        el("button", {
          type: "button",
          class: "color-chip",
          title: hex,
          style: { width: "20px", height: "20px", border: "1px solid var(--line)", borderRadius: "6px", background: hex, cursor: "pointer", padding: "0" },
          on: { click: () => { current.color = hex; applyFill({ mergeKey: null }); inspector.refresh(); } }
        })
      ));
      children.push(field("inspector.gradientStops", paletteSelect), chips);
    } else if (current.type === "linear" || current.type === "radial") {
      if (current.type === "linear") {
        const angleInput = numberInput(current.angle, { min: -360, max: 360, testid: "gradient-angle" });
        bindNumber(angleInput, (value) => { current.angle = value; applyFill({ mergeKey: "gradient-angle" }); });
        children.push(field("inspector.gradientAngle", angleInput));
      }
      const stopList = el("div");
      current.stops.forEach((stop, index) => {
        const offset = el("input", { type: "range", class: "range-input", min: 0, max: 1, step: 0.01, value: String(stop.offset) });
        offset.addEventListener("input", () => {
          current.stops[index].offset = Number(offset.value);
          applyFill({ mergeKey: "gradient-stop" });
        });
        const stopColor = colorInput(stop.color, (value) => {
          current.stops[index].color = value;
          applyFill({ mergeKey: "gradient-stop" });
        });
        const remove = el("button", {
          type: "button",
          class: "icon-button small is-danger",
          text: "×",
          title: t("inspector.removeStop"),
          disabled: current.stops.length <= 2,
          on: {
            click: () => {
              if (current.stops.length <= 2) return;
              current.stops.splice(index, 1);
              applyFill({ mergeKey: null });
              inspector.refresh();
            }
          }
        });
        stopList.appendChild(el("div", { class: "gradient-stop-row" }, [offset, stopColor, remove]));
      });
      children.push(field("inspector.gradientStops", stopList));
      children.push(
        actionsGrid([
          button("inspector.addStop", () => {
            const last = current.stops[current.stops.length - 1];
            current.stops.push({ offset: Math.max(0, Math.min(1, (last?.offset || 0.5) - 0.1)), color: "#9cc8ff" });
            applyFill({ mergeKey: null });
            inspector.refresh();
          }),
          button("inspector.reverseGradient", () => {
            current.stops = current.stops.map((stop) => ({ offset: 1 - stop.offset, color: stop.color })).reverse();
            applyFill({ mergeKey: null });
            inspector.refresh();
          })
        ])
      );
    }
    return section("inspector.fill", children);
  }

  function strokeSection(obj) {
    const color = toHex(typeof obj.stroke === "string" ? obj.stroke : "#101f68", "#101f68");
    const widthInput = numberInput(obj.strokeWidth ?? 0, { min: 0, max: 200, step: 0.5, testid: "stroke-width" });
    bindNumber(widthInput, (value) =>
      applyEach(
        "history.property",
        (target) => {
          const nextWidth = Math.max(0, value);
          target.set({
            strokeWidth: nextWidth,
            stroke: nextWidth > 0 ? (typeof target.stroke === "string" ? target.stroke : color) : target.stroke
          });
        },
        { mergeKey: "stroke-width" }
      )
    );
    const dashValue = Array.isArray(obj.strokeDashArray) && obj.strokeDashArray.length >= 2
      ? obj.strokeDashArray[0] <= 3 ? "dotted" : "dashed"
      : "solid";
    const dashSelect = selectInput(
      [
        { value: "solid", labelKey: "inspector.dashSolid" },
        { value: "dashed", labelKey: "inspector.dashDashed" },
        { value: "dotted", labelKey: "inspector.dashDotted" }
      ],
      dashValue,
      (value) =>
        applyEach(
          "history.property",
          (target) => target.set({ strokeDashArray: value === "dashed" ? [12, 8] : value === "dotted" ? [2, 6] : null }),
          { mergeKey: "stroke-dash" }
        ),
      "stroke-dash"
    );
    return section("inspector.stroke", [
      field(
        "inspector.strokeColor",
        colorInput(
          color,
          (value) => applyEach("history.property", (target) => target.set({ stroke: value, strokeWidth: Math.max(1, target.strokeWidth || 1) }), { mergeKey: "stroke-color" }),
          "stroke-color"
        )
      ),
      field("inspector.strokeWidth", widthInput),
      field("inspector.dash", dashSelect),
      el("div", { class: "field-grid" }, [
        field(
          "inspector.cap",
          selectInput(
            [
              { value: "butt", labelKey: "inspector.capButt" },
              { value: "round", labelKey: "inspector.capRound" },
              { value: "square", labelKey: "inspector.capSquare" }
            ],
            obj.strokeLineCap || "butt",
            (value) => applyEach("history.property", (target) => target.set({ strokeLineCap: value })),
            "stroke-cap"
          )
        ),
        field(
          "inspector.join",
          selectInput(
            [
              { value: "miter", labelKey: "inspector.joinMiter" },
              { value: "round", labelKey: "inspector.joinRound" },
              { value: "bevel", labelKey: "inspector.joinBevel" }
            ],
            obj.strokeLineJoin || "miter",
            (value) => applyEach("history.property", (target) => target.set({ strokeLineJoin: value })),
            "stroke-join"
          )
        )
      ])
    ]);
  }

  function effectsSection(obj) {
    const fabric = getFabric();
    const shadow = obj.shadow || null;
    const shadowBox = el("input", { type: "checkbox" });
    shadowBox.checked = Boolean(shadow);
    const shadowState = {
      color: shadow?.color ? toHex(shadow.color, "#101f68") : "#101f68",
      blur: shadow?.blur ?? 12,
      offsetX: shadow?.offsetX ?? 0,
      offsetY: shadow?.offsetY ?? 4
    };
    const applyShadow = (nextShadow, mergeKey = "shadow") =>
      applyEach("history.property", (target) => target.set({ shadow: nextShadow }), { mergeKey });
    const makeShadow = () => new fabric.Shadow({ color: shadowState.color, blur: Number(shadowState.blur) || 0, offsetX: Number(shadowState.offsetX) || 0, offsetY: Number(shadowState.offsetY) || 0 });
    shadowBox.addEventListener("change", () => {
      applyShadow(shadowBox.checked ? makeShadow() : null, null);
      inspector.refresh();
    });
    const presets = [
      { key: "soft", labelKey: "inspector.shadowSoft", color: "#c7d2fe", blur: 18, offsetX: 0, offsetY: 8 },
      { key: "elevated", labelKey: "inspector.shadowElevated", color: "#94a3b8", blur: 28, offsetX: 0, offsetY: 14 },
      { key: "bold", labelKey: "inspector.shadowBold", color: "#101f68", blur: 0, offsetX: 8, offsetY: 8 },
      { key: "neon", labelKey: "inspector.shadowNeon", color: "#2877f5", blur: 30, offsetX: 0, offsetY: 0 }
    ];
    const presetRow = el(
      "div",
      { class: "inline-row", dataset: { testid: "shadow-presets" } },
      presets.map((preset) =>
        el("button", {
          type: "button",
          class: "button button-small button-ghost",
          text: t(preset.labelKey),
          dataset: { testid: `shadow-preset-${preset.key}` },
          on: {
            click: () => {
              shadowState.color = preset.color;
              shadowState.blur = preset.blur;
              shadowState.offsetX = preset.offsetX;
              shadowState.offsetY = preset.offsetY;
              applyShadow(makeShadow(), `shadow-preset-${preset.key}`);
              inspector.refresh();
            }
          }
        })
      )
    );
    const children = [
      el("label", { class: "checkbox-field" }, [shadowBox, el("span", { text: t("inspector.shadow") })]),
      (() => {
        const wrap = el("div", { class: "field" }, [
          el("span", { class: "field-label", text: t("inspector.shadowPresets") }),
          presetRow
        ]);
        return wrap;
      })()
    ];
    if (shadow) {
      children.push(
        colorField("inspector.shadowColor", shadowState.color, (value) => { shadowState.color = value; applyShadow(makeShadow()); }, "shadow-color"),
        el("div", { class: "field-grid" }, [
          field("inspector.shadowBlur", (() => { const input = numberInput(shadowState.blur, { min: 0, max: 200 }); bindNumber(input, (v) => { shadowState.blur = v; applyShadow(makeShadow()); }); return input; })()),
          field("inspector.shadowY", (() => { const input = numberInput(shadowState.offsetY, { min: -500, max: 500 }); bindNumber(input, (v) => { shadowState.offsetY = v; applyShadow(makeShadow()); }); return input; })())
        ]),
        field("inspector.shadowX", (() => { const input = numberInput(shadowState.offsetX, { min: -500, max: 500 }); bindNumber(input, (v) => { shadowState.offsetX = v; applyShadow(makeShadow()); }); return input; })())
      );
    }
    return section("inspector.effects", children);
  }

  function textSection(obj) {
    const family = FONT_FAMILIES.includes(obj.fontFamily) ? obj.fontFamily : "Barlow Semi Condensed";
    const familySelect = plainSelect(FONT_FAMILIES.map((name) => ({ value: name, label: name })), family, (value) =>
      applyEach("history.property", (target) => target.set({ fontFamily: value })), "text-family");
    const sizeInput = numberInput(obj.fontSize || 32, { min: 1, max: 2000, testid: "text-size" });
    bindNumber(sizeInput, (value) => applyEach("history.property", (target) => target.set({ fontSize: Math.max(1, value) }), { mergeKey: "font-size" }));
    const weightSelect = plainSelect([400, 500, 600, 700, 800].map((value) => ({ value, label: String(value) })), obj.fontWeight || 400, (value) =>
      applyEach("history.property", (target) => target.set({ fontWeight: Number(value) })), "text-weight");
    const styleSelect = selectInput([
      { value: "normal", labelKey: "inspector.fontNormal" },
      { value: "italic", labelKey: "inspector.fontItalic" }
    ], obj.fontStyle || "normal", (value) => applyEach("history.property", (target) => target.set({ fontStyle: value })), "text-style");
    const lineInput = numberInput(obj.lineHeight || 1.16, { min: 0.5, max: 5, step: 0.05 });
    bindNumber(lineInput, (value) => applyEach("history.property", (target) => target.set({ lineHeight: clamp(value, 0.5, 5) }), { mergeKey: "line-height" }));
    const spacingInput = numberInput(obj.charSpacing || 0, { min: -1000, max: 5000, step: 10 });
    bindNumber(spacingInput, (value) => applyEach("history.property", (target) => target.set({ charSpacing: value }), { mergeKey: "char-spacing" }));
    const alignSelect = selectInput([
      { value: "left", labelKey: "inspector.alignLeft" },
      { value: "center", labelKey: "inspector.alignCenter" },
      { value: "right", labelKey: "inspector.alignRight" },
      { value: "justify", labelKey: "inspector.alignJustify" }
    ], obj.textAlign || "left", (value) => applyEach("history.property", (target) => target.set({ textAlign: value })), "text-align");
    const color = toHex(typeof obj.fill === "string" ? obj.fill : "#101f68", "#101f68");
    return section("inspector.text", [
      field("inspector.fontFamily", familySelect),
      el("div", { class: "field-grid" }, [field("inspector.fontSize", sizeInput), field("inspector.fontWeight", weightSelect)]),
      el("div", { class: "field-grid" }, [field("inspector.fontStyle", styleSelect), field("inspector.textAlign", alignSelect)]),
      el("div", { class: "field-grid" }, [field("inspector.lineHeight", lineInput), field("inspector.letterSpacing", spacingInput)]),
      field("inspector.textColor", colorInput(color, (value) => applyEach("history.property", (target) => target.set({ fill: value }), { mergeKey: "text-color" }), "text-color")),
      el("p", { class: "insp-note", text: t("inspector.textToPathNote") })
    ]);
  }

  function replaceCanvasObject(oldObj, newObj) {
    if (!oldObj || !newObj) return;
    const canvas = controller.canvas;
    const index = canvas.getObjects().indexOf(oldObj);
    canvas.remove(oldObj);
    canvas.add(newObj);
    if (index >= 0) canvas.moveTo(newObj, Math.min(index, canvas.getObjects().length - 1));
    newObj.setCoords();
    canvas.setActiveObject(newObj);
    canvas.requestRenderAll();
    commit("history.edit");
    inspector.refresh();
  }

  function imageSection(obj) {
    const filterState = readImageFilterState(obj);
    const applyFilters = (mergeKey = "filters") =>
      applyEach(
        "history.property",
        (target) => {
          if (target.type === "image") applyImageFilters(target, filterState);
        },
        { mergeKey: `filter-${mergeKey}` }
      );
    const slider = (labelKey, key, min, max, step) =>
      rangeField(labelKey, filterState[key], { min, max, step }, (value) => {
        filterState[key] = value;
        applyFilters(key);
      });
    const check = (labelKey, key) => {
      const box = el("input", { type: "checkbox" });
      box.checked = Boolean(filterState[key]);
      box.addEventListener("change", () => {
        filterState[key] = box.checked;
        applyFilters(key);
      });
      return el("label", { class: "checkbox-field" }, [box, el("span", { text: t(labelKey) })]);
    };
    const naturalW = Math.max(1, Math.round(obj.width || 1));
    const naturalH = Math.max(1, Math.round(obj.height || 1));
    const crop = { x: 0, y: 0, width: naturalW, height: naturalH };
    const cropField = (labelKey, key, max) => {
      const input = numberInput(crop[key], { min: 0, max });
      input.addEventListener("change", () => {
        crop[key] = clamp(Number(input.value) || 0, 0, max);
      });
      return field(labelKey, input);
    };
    const guard = (fn) => async () => {
      try {
        await fn();
      } catch (error) {
        notify(messageFrom(error), { kind: "error" });
      }
    };
    const applyCrop = guard(async () => {
      const target = activeObjects().find((item) => item.type === "image");
      if (!target) throw Object.assign(new Error("image_required"), { code: "image_required" });
      const region = {
        x: crop.x,
        y: crop.y,
        width: clamp(crop.width, 1, naturalW - crop.x),
        height: clamp(crop.height, 1, naturalH - crop.y)
      };
      const newImage = await cropImageObject(target, region);
      replaceCanvasObject(target, newImage);
    });
    const rotate = (direction) =>
      guard(async () => {
        const target = activeObjects().find((item) => item.type === "image");
        if (!target) throw Object.assign(new Error("image_required"), { code: "image_required" });
        const newImage = await rotateImageObject(target, direction);
        replaceCanvasObject(target, newImage);
      });
    const runCommand = (fn) => () => {
      try {
        fn();
      } catch (error) {
        notify(messageFrom(error), { kind: "error" });
      }
    };
    return section("inspector.image", [
      slider("inspector.brightness", "brightness", -1, 1, 0.02),
      slider("inspector.contrast", "contrast", -1, 1, 0.02),
      slider("inspector.saturation", "saturation", -1, 1, 0.02),
      slider("inspector.hue", "hue", -180, 180, 1),
      slider("inspector.blur", "blur", 0, 1, 0.02),
      check("inspector.grayscale", "grayscale"),
      check("inspector.invert", "invert"),
      check("inspector.sepia", "sepia"),
      el("div", { class: "field-grid" }, [cropField("inspector.cropX", "x", naturalW - 1), cropField("inspector.cropY", "y", naturalH - 1)]),
      el("div", { class: "field-grid" }, [cropField("inspector.cropWidth", "width", naturalW), cropField("inspector.cropHeight", "height", naturalH)]),
      actionsGrid([
        button("inspector.applyCrop", applyCrop, { testid: "apply-crop" }),
        button("inspector.trace", runCommand(() => openTraceDialog(obj)), { testid: "open-trace" }),
        button("inspector.rotateLeft", rotate(-1)),
        button("inspector.rotateRight", rotate(1)),
        button("inspector.flipH", runCommand(() => commands.flip("horizontal"))),
        button("inspector.flipV", runCommand(() => commands.flip("vertical")))
      ])
    ]);
  }

  function runAction(fn) {
    return async () => {
      try {
        await fn();
      } catch (error) {
        notify(messageFrom(error), { kind: "error" });
      }
    };
  }

  function iconActionButton(iconName, titleKey, onClick, testid = "", disabled = false) {
    return el(
      "button",
      {
        type: "button",
        class: "button button-small",
        title: t(titleKey),
        "aria-label": t(titleKey),
        disabled,
        dataset: { testid: testid || "align-action" },
        on: { click: runAction(onClick) }
      },
      iconSvg(iconName, 14)
    );
  }

  function pathSection(obj) {
    const active = activeObjects();
    const nodes = [];
    if (controller.tool === "direct" && obj && PATH_TYPES.has(obj.type)) {
      nodes.push(el("p", { class: "insp-hint", text: t("inspector.pathAnchorHint") }));
      nodes.push(
        actionsGrid([
          button("inspector.pathSmooth", () => controller.smoothSelectedAnchor(), { testid: "anchor-smooth-panel" }),
          button("inspector.pathCorner", () => controller.cornerSelectedAnchor()),
          button("inspector.pathDeleteAnchor", () => controller.deleteSelectedAnchor())
        ])
      );
    }
    if (!obj || SHAPE_TYPES.has(obj.type)) {
      nodes.push(
        actionsGrid([
          button("inspector.pathConvert", runAction(() => commands.convertToPath()), { testid: "convert-to-path" }),
          button("inspector.pathSimplify", runAction(() => commands.simplifyPaths(1.5)), { testid: "simplify-path" }),
          button("inspector.pathReverse", runAction(() => commands.reversePaths())),
          button("inspector.pathClose", runAction(() => commands.closePaths()))
        ])
      );
    }
    if (active.length >= 2) {
      nodes.push(el("p", { class: "insp-hint", text: t("inspector.maskHint") }));
      nodes.push(
        actionsGrid([
          button("toolbar.union", runAction(() => commands.booleanOp("union")), { testid: "panel-union" }),
          button("toolbar.difference", runAction(() => commands.booleanOp("difference")), { testid: "panel-difference" }),
          button("toolbar.intersection", runAction(() => commands.booleanOp("intersection")), { testid: "panel-intersection" }),
          button("toolbar.exclude", runAction(() => commands.booleanOp("exclude")), { testid: "panel-exclude" }),
          button("inspector.mask", runAction(() => commands.applyMask()), { testid: "apply-mask" })
        ])
      );
    }
    return section("inspector.path", nodes);
  }

  function arrangeSection() {
    const active = activeObjects();
    const single = active.length === 1 ? active[0] : null;
    const locked = Boolean(single?.locked);
    return section("inspector.arrange", [
      actionsGrid([
        button("inspector.bringFront", runAction(() => commands.bringToFront())),
        button("inspector.bringForward", runAction(() => commands.bringForward())),
        button("inspector.sendBackward", runAction(() => commands.sendBackward())),
        button("inspector.sendBack", runAction(() => commands.sendToBack()))
      ]),
      el("div", { class: "insp-actions-grid" }, [
        iconActionButton("alignLeft", "inspector.alignHLeft", () => commands.align("left"), "align-left"),
        iconActionButton("alignCenterH", "inspector.alignHCenter", () => commands.align("center"), "align-center"),
        iconActionButton("alignRight", "inspector.alignHRight", () => commands.align("right"), "align-right"),
        iconActionButton("alignTop", "inspector.alignVTop", () => commands.align("top"), "align-top"),
        iconActionButton("alignMiddleV", "inspector.alignVMiddle", () => commands.align("middle"), "align-middle"),
        iconActionButton("alignBottom", "inspector.alignVBottom", () => commands.align("bottom"), "align-bottom")
      ]),
      actionsGrid([
        button("inspector.distributeH", runAction(() => commands.distribute("horizontal")), { disabled: active.length < 3, testid: "distribute-h" }),
        button("inspector.distributeV", runAction(() => commands.distribute("vertical")), { disabled: active.length < 3, testid: "distribute-v" })
      ]),
      actionsGrid([
        button("toolbar.group", runAction(() => commands.groupSelection()), { disabled: active.length < 2, testid: "panel-group" }),
        button("toolbar.ungroup", runAction(() => commands.ungroupSelection()), { disabled: !(single && single.type === "group"), testid: "panel-ungroup" }),
        button(locked ? "inspector.unlockSelection" : "inspector.lockSelection", runAction(() => commands.lockSelection(!locked)), { testid: "lock-selection" }),
        button("toolbar.duplicate", runAction(() => commands.duplicateSelection()), { testid: "panel-duplicate" }),
        button("inspector.flipH", runAction(() => commands.flip("horizontal"))),
        button("inspector.flipV", runAction(() => commands.flip("vertical")))
      ])
    ]);
  }

  async function openTraceDialog(obj) {
    const preview = el("canvas", { width: 320, height: 240 });
    const previewWrap = el("div", { class: "trace-preview" }, [preview]);
    const thresholdInput = el("input", { type: "range", class: "range-input", min: 1, max: 254, step: 1, value: "128" });
    const simplifyInput = el("input", { type: "range", class: "range-input", min: 0.2, max: 6, step: 0.2, value: "1.2" });
    const invertBox = el("input", { type: "checkbox" });
    const replaceBox = el("input", { type: "checkbox" });
    replaceBox.checked = true;
    const info = el("p", { class: "field-help", dataset: { testid: "trace-info" } });
    let traced = null;
    let requestId = 0;
    const aspect = Math.max(1, obj.width || 1) / Math.max(1, obj.height || 1);
    const drawPreview = () => {
      const ctx = preview.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, preview.width, preview.height);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, preview.width, preview.height);
      if (!traced || !traced.rings.length) return;
      const boxW = preview.width - 20;
      const boxH = preview.height - 20;
      let w = boxW;
      let h = boxH;
      if (aspect >= 1) h = boxW / aspect;
      else w = boxH * aspect;
      const offsetX = (preview.width - w) / 2;
      const offsetY = (preview.height - h) / 2;
      const path = new Path2D();
      for (const ring of traced.rings) {
        ring.forEach(([nx, ny], index) => {
          const x = offsetX + nx * w;
          const y = offsetY + ny * h;
          if (index === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        });
        path.closePath();
      }
      ctx.fillStyle = "#2877f5";
      ctx.fill(path, "evenodd");
    };
    const recompute = async () => {
      const id = ++requestId;
      try {
        traced = await traceImageObject(obj, {
          threshold: Number(thresholdInput.value),
          tolerance: Number(simplifyInput.value),
          invert: invertBox.checked
        });
        if (id !== requestId) return;
        drawPreview();
        info.textContent = traced.contours
          ? t("dialog.trace.contours", { count: traced.contours })
          : t("dialog.trace.noContours");
      } catch (error) {
        info.textContent = messageFrom(error);
      }
    };
    thresholdInput.addEventListener("input", recompute);
    simplifyInput.addEventListener("input", recompute);
    invertBox.addEventListener("change", recompute);
    const content = el("div", { class: "trace-dialog" }, [
      el("p", { class: "field-help", text: t("dialog.trace.hint") }),
      previewWrap,
      field("dialog.trace.threshold", thresholdInput),
      field("dialog.trace.simplify", simplifyInput),
      el("label", { class: "checkbox-field" }, [invertBox, el("span", { text: t("dialog.trace.invert") })]),
      el("label", { class: "checkbox-field" }, [replaceBox, el("span", { text: t("dialog.trace.replace") })]),
      info
    ]);
    await recompute();
    const result = await openModal({
      title: t("dialog.trace.title"),
      size: "medium",
      content,
      actions: [
        { label: t("common.cancel"), value: null },
        {
          label: t("dialog.trace.apply"),
          kind: "primary",
          testId: "trace-apply",
          onClick: () => {
            if (!traced || !traced.d || !traced.contours) {
              notify(t("err.trace_empty"), { kind: "warning", timeout: 2400 });
              return false;
            }
            return { apply: true };
          }
        }
      ]
    });
    if (!result || !result.apply || !traced) return;
    const fabric = getFabric();
    const fillColor = typeof obj.fill === "string" ? obj.fill : "#101f68";
    const path = new fabric.Path(traced.d, { fill: fillColor, stroke: null, strokeWidth: 0, fillRule: "evenodd" });
    path.id = uid("obj");
    path.name = "Traced path";
    path.locked = false;
    path.setCoords();
    const canvas = controller.canvas;
    const index = canvas.getObjects().indexOf(obj);
    if (replaceBox.checked) {
      canvas.remove(obj);
      canvas.add(path);
      if (index >= 0) canvas.moveTo(path, Math.min(index, canvas.getObjects().length - 1));
    } else {
      canvas.add(path);
    }
    canvas.setActiveObject(path);
    canvas.requestRenderAll();
    commit("history.add");
    inspector.refresh();
    notify(t("msg.traced"), { kind: "success", timeout: 2400 });
  }

  function refresh() {
    if (!container || !controller.canvas) return;
    clear(container);
    const active = activeObjects();
    if (!active.length) {
      for (const node of documentSections()) container.appendChild(node);
      return;
    }
    const activeObj = controller.canvas.getActiveObject();
    const multi = Boolean(activeObj && activeObj.type === "activeSelection");
    const singleObj = !multi && active.length === 1 ? active[0] : null;
    if (singleObj) container.appendChild(transformSection(singleObj));
    const styleObj = singleObj || active[0];
    container.appendChild(fillSection(styleObj));
    container.appendChild(strokeSection(styleObj));
    container.appendChild(effectsSection(styleObj));
    if (singleObj && TEXT_TYPES.has(singleObj.type)) container.appendChild(textSection(singleObj));
    if (singleObj && singleObj.type === "image") container.appendChild(imageSection(singleObj));
    if (!singleObj || SHAPE_TYPES.has(singleObj.type) || active.length >= 2) {
      container.appendChild(pathSection(singleObj));
    }
    container.appendChild(arrangeSection());
  }

  inspector.refresh = refresh;
  return inspector;
}








