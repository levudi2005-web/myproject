// Shape library: defaults (size, palette) and categories for the Diagram Studio.

export const SHAPE_CATEGORIES = ["general", "flowchart", "uml", "network", "bpmn"];

export const SHAPES = {
  rect: { category: "general", w: 140, h: 70, fill: "#e8f1ff", stroke: "#2877f5" },
  roundRect: { category: "general", w: 140, h: 64, fill: "#e8f1ff", stroke: "#2877f5" },
  circle: { category: "general", w: 84, h: 84, fill: "#e0f2fe", stroke: "#0369a1" },
  diamond: { category: "general", w: 130, h: 90, fill: "#fff7e6", stroke: "#b45309" },
  hexagon: { category: "general", w: 150, h: 70, fill: "#f3efff", stroke: "#7c3aed" },
  text: { category: "general", w: 130, h: 36, fill: "transparent", stroke: "transparent" },
  group: { category: "general", w: 300, h: 200, fill: "rgba(40, 119, 245, 0.06)", stroke: "#8ea2c8" },

  terminator: { category: "flowchart", w: 130, h: 46, fill: "#dcfce7", stroke: "#15803d" },
  process: { category: "flowchart", w: 150, h: 58, fill: "#e8f1ff", stroke: "#2877f5" },
  decision: { category: "flowchart", w: 150, h: 88, fill: "#fff7e6", stroke: "#b45309" },
  data: { category: "flowchart", w: 150, h: 56, fill: "#f3efff", stroke: "#7c3aed" },
  document: { category: "flowchart", w: 150, h: 64, fill: "#fef9c3", stroke: "#b45309" },
  database: { category: "flowchart", w: 130, h: 76, fill: "#e0f2fe", stroke: "#0369a1" },
  manualInput: { category: "flowchart", w: 150, h: 62, fill: "#eef2ff", stroke: "#4f46e5" },
  preparation: { category: "flowchart", w: 150, h: 62, fill: "#f0fdf4", stroke: "#15803d" },
  display: { category: "flowchart", w: 150, h: 62, fill: "#e0f2fe", stroke: "#0369a1" },
  delay: { category: "flowchart", w: 150, h: 62, fill: "#fff7e6", stroke: "#b45309" },
  offPage: { category: "flowchart", w: 130, h: 82, fill: "#f5f3ff", stroke: "#7c3aed" },
  merge: { category: "flowchart", w: 100, h: 74, fill: "#fef2f2", stroke: "#b91c1c" },

  actor: { category: "uml", w: 90, h: 100, fill: "transparent", stroke: "#2877f5" },
  usecase: { category: "uml", w: 160, h: 60, fill: "#e0f2fe", stroke: "#0369a1" },
  classBox: { category: "uml", w: 184, h: 96, fill: "#ffffff", stroke: "#2877f5" },
  component: { category: "uml", w: 164, h: 64, fill: "#eef2ff", stroke: "#4f46e5" },
  interface: { category: "uml", w: 104, h: 104, fill: "#f5f3ff", stroke: "#7c3aed" },
  note: { category: "uml", w: 150, h: 64, fill: "#fef9c3", stroke: "#b45309" },
  package: { category: "uml", w: 170, h: 92, fill: "#eef2ff", stroke: "#4f46e5" },
  boundary: { category: "uml", w: 170, h: 96, fill: "#f8fafc", stroke: "#475569" },
  control: { category: "uml", w: 86, h: 86, fill: "#e0f2fe", stroke: "#0369a1" },
  entity: { category: "uml", w: 86, h: 96, fill: "#ecfdf5", stroke: "#047857" },

  server: { category: "network", w: 120, h: 82, fill: "#ecfdf5", stroke: "#047857" },
  router: { category: "network", w: 124, h: 58, fill: "#e0f2fe", stroke: "#0369a1" },
  switchBox: { category: "network", w: 134, h: 52, fill: "#e0f2fe", stroke: "#0369a1" },
  firewall: { category: "network", w: 134, h: 58, fill: "#fee2e2", stroke: "#b91c1c" },
  cloud: { category: "network", w: 160, h: 92, fill: "#f0f9ff", stroke: "#0369a1" },
  loadBalancer: { category: "network", w: 150, h: 66, fill: "#e0f2fe", stroke: "#0369a1" },
  queue: { category: "network", w: 150, h: 56, fill: "#f3efff", stroke: "#7c3aed" },

  bpmnStart: { category: "bpmn", w: 110, h: 46, fill: "#dcfce7", stroke: "#15803d" },
  bpmnEnd: { category: "bpmn", w: 110, h: 46, fill: "#fee2e2", stroke: "#b91c1c" },
  bpmnTask: { category: "bpmn", w: 150, h: 60, fill: "#e8f1ff", stroke: "#2877f5" },
  bpmnGateway: { category: "bpmn", w: 84, h: 84, fill: "#fff7e6", stroke: "#b45309" },
  bpmnEvent: { category: "bpmn", w: 112, h: 52, fill: "#f5f3ff", stroke: "#7c3aed" },
  bpmnSubprocess: { category: "bpmn", w: 160, h: 64, fill: "#eef2ff", stroke: "#4f46e5" },
  bpmnMessage: { category: "bpmn", w: 140, h: 54, fill: "#f0f9ff", stroke: "#0369a1" },
  bpmnTimer: { category: "bpmn", w: 84, h: 84, fill: "#fff7e6", stroke: "#b45309" }
};

export const SHAPE_IDS = Object.keys(SHAPES);

export const DEFAULT_TEXT_COLOR = "#101f68";
export const DEFAULT_EDGE_COLOR = "#5f76a4";
export const EDGE_STYLES = ["solid", "dashed", "dotted"];
export const EDGE_ROUTINGS = ["straight", "orthogonal", "curved"];
export const EDGE_DASH = { solid: "", dashed: "7 5", dotted: "2 5" };

export function shapeDef(type) {
  return SHAPES[type] || SHAPES.rect;
}

export function shapesByCategory(category) {
  return SHAPE_IDS.filter((id) => SHAPES[id].category === category);
}

export function createNodeDefaults(type, overrides = {}) {
  const def = shapeDef(type);
  const safeType = SHAPES[type] ? type : "rect";
  return {
    id: overrides.id || "",
    type: safeType,
    label: overrides.label || "",
    x: Number.isFinite(overrides.x) ? overrides.x : 0,
    y: Number.isFinite(overrides.y) ? overrides.y : 0,
    w: Number.isFinite(overrides.w) && overrides.w > 0 ? overrides.w : def.w,
    h: Number.isFinite(overrides.h) && overrides.h > 0 ? overrides.h : def.h,
    fill: overrides.fill || def.fill,
    stroke: overrides.stroke || def.stroke,
    textColor: overrides.textColor || DEFAULT_TEXT_COLOR,
    fontSize: Number.isFinite(overrides.fontSize) ? overrides.fontSize : 13,
    locked: Boolean(overrides.locked)
  };
}

const COLOR_PATTERN = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+\s*)?\)|transparent|none)$/;

export function safeColor(value, fallback) {
  const text = String(value || "").trim();
  return COLOR_PATTERN.test(text) ? text : fallback;
}
