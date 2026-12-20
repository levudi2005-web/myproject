// Vector geometry: world-space polygon extraction from Fabric objects, boolean
// operations via polygon-clipping, and path-level operations (convert, simplify,
// reverse, close). Fabric and polygon-clipping are passed in by the adapter so
// this module stays testable and keeps business logic decoupled from libraries.

import {
  parsePathData,
  segmentsToPathData,
  transformSegments,
  flattenSegments,
  segmentsToAnchors,
  anchorsToSegments,
  reverseSegments,
  closeSegments,
  simplifySegments
} from "./path.js";

export class GeometryError extends Error {
  constructor(code) {
    super(code);
    this.name = "GeometryError";
    this.code = code;
  }
}

export function ringArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

export function pointInRing(point, ring) {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

// Converts raw subpath rings into polygon-clipping polygons (outer ring + holes)
// using containment parity so compound paths with holes behave like even-odd fill.
export function ringsToPolygons(rings) {
  const cleaned = [];
  for (const ring of rings) {
    if (!ring || ring.length < 3) continue;
    const points = ring.map(([x, y]) => [Number(x), Number(y)]);
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9) points.pop();
    if (points.length >= 3) cleaned.push({ ring: points, area: Math.abs(ringArea(points)) });
  }
  cleaned.sort((a, b) => b.area - a.area);
  const entries = cleaned.map((item) => ({ ring: item.ring, area: item.area, parent: -1, depth: 0 }));
  for (let i = 0; i < entries.length; i += 1) {
    let parent = -1;
    for (let j = i - 1; j >= 0; j -= 1) {
      if (entries[j].area <= entries[i].area) continue;
      if (pointInRing(entries[i].ring[0], entries[j].ring)) {
        parent = j;
        break;
      }
    }
    entries[i].parent = parent;
    entries[i].depth = parent === -1 ? 0 : entries[parent].depth + 1;
  }
  const polygons = [];
  const ownerByIndex = new Map();
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.depth % 2 === 0) {
      const polygon = [entry.ring];
      polygons.push(polygon);
      ownerByIndex.set(i, polygon);
    } else if (entry.parent !== -1) {
      let ancestor = entry.parent;
      while (ancestor !== -1 && entries[ancestor].depth % 2 !== 0) ancestor = entries[ancestor].parent;
      const owner = ownerByIndex.get(ancestor);
      if (owner) owner.push(entry.ring);
      else polygons.push([entry.ring]);
    }
  }
  return polygons;
}

export function polygonsToPathData(polygons, precision = 3) {
  const parts = [];
  for (const polygon of polygons || []) {
    for (const ring of polygon || []) {
      if (!ring || ring.length < 3) continue;
      const segments = [{ cmd: "M", x: ring[0][0], y: ring[0][1] }];
      for (let i = 1; i < ring.length; i += 1) segments.push({ cmd: "L", x: ring[i][0], y: ring[i][1] });
      segments.push({ cmd: "Z" });
      parts.push(segmentsToPathData(segments, precision));
    }
  }
  return parts.join(" ");
}

export function multiPolygonToRings(multiPolygon) {
  const rings = [];
  for (const polygon of multiPolygon || []) {
    for (const ring of polygon || []) rings.push(ring);
  }
  return rings;
}

export function booleanPolygons(op, polygonLists, polygonClipping) {
  const polygons = [];
  for (const list of polygonLists || []) {
    for (const polygon of list || []) polygons.push(polygon);
  }
  if (!polygons.length) throw new GeometryError("boolean_empty");
  const [first, ...rest] = polygons;
  let result;
  switch (op) {
    case "union":
      result = polygonClipping.union(first, ...rest);
      break;
    case "difference":
      result = polygonClipping.difference(first, ...rest);
      break;
    case "intersection":
      result = polygonClipping.intersection(first, ...rest);
      break;
    case "xor":
      result = polygonClipping.xor(first, ...rest);
      break;
    default:
      throw new GeometryError("boolean_unsupported");
  }
  return result || [];
}

// ---- Fabric object -> world rings -----------------------------------------

function rectSegments(obj) {
  const w = Number(obj.width) || 0;
  const h = Number(obj.height) || 0;
  const rx = Math.max(0, Math.min(w / 2, Number(obj.rx) || 0));
  const ry = Math.max(0, Math.min(h / 2, Number(obj.ry) || (obj.rx ? obj.rx : 0)));
  const x = -w / 2;
  const y = -h / 2;
  if (!rx && !ry) {
    return parsePathData(`M${x} ${y} L${x + w} ${y} L${x + w} ${y + h} L${x} ${y + h} Z`);
  }
  const rxs = rx || ry;
  const rys = ry || rx;
  const d =
    `M${x + rxs} ${y} L${x + w - rxs} ${y} A${rxs} ${rys} 0 0 1 ${x + w} ${y + rys} ` +
    `L${x + w} ${y + h - rys} A${rxs} ${rys} 0 0 1 ${x + w - rxs} ${y + h} ` +
    `L${x + rxs} ${y + h} A${rxs} ${rys} 0 0 1 ${x} ${y + h - rys} ` +
    `L${x} ${y + rys} A${rxs} ${rys} 0 0 1 ${x + rxs} ${y} Z`;
  return parsePathData(d);
}

function ellipseSegments(obj) {
  const rx = Math.max(0, (Number(obj.width) || 0) / 2);
  const ry = Math.max(0, (Number(obj.height) || 0) / 2);
  const k = 0.5522847498307936;
  const kx = rx * k;
  const ky = ry * k;
  return [
    { cmd: "M", x: rx, y: 0 },
    { cmd: "C", x1: rx, y1: ky, x2: kx, y2: ry, x: 0, y: ry },
    { cmd: "C", x1: -kx, y1: ry, x2: -rx, y2: ky, x: -rx, y: 0 },
    { cmd: "C", x1: -rx, y1: -ky, x2: -kx, y2: -ry, x: 0, y: -ry },
    { cmd: "C", x1: kx, y1: -ry, x2: rx, y2: -ky, x: rx, y: 0 },
    { cmd: "Z" }
  ];
}

function triangleSegments(obj) {
  const w = Number(obj.width) || 0;
  const h = Number(obj.height) || 0;
  return [
    { cmd: "M", x: -w / 2, y: h / 2 },
    { cmd: "L", x: 0, y: -h / 2 },
    { cmd: "L", x: w / 2, y: h / 2 },
    { cmd: "Z" }
  ];
}

function pathSegmentsFromFabric(obj) {
  const path = obj.path || [];
  const d = path
    .map((entry) => {
      if (!Array.isArray(entry)) return "";
      const [cmd, ...values] = entry;
      return `${cmd}${values.map((value) => Number(value)).join(" ")}`;
    })
    .join(" ");
  const segments = parsePathData(d);
  const offsetX = Number(obj.pathOffset?.x) || 0;
  const offsetY = Number(obj.pathOffset?.y) || 0;
  return transformSegments(segments, [1, 0, 0, 1, -offsetX, -offsetY]);
}

function polygonSegmentsFromFabric(obj) {
  const points = obj.points || [];
  const offsetX = Number(obj.pathOffset?.x) || 0;
  const offsetY = Number(obj.pathOffset?.y) || 0;
  if (!points.length) return [];
  const segments = [{ cmd: "M", x: points[0].x - offsetX, y: points[0].y - offsetY }];
  for (let i = 1; i < points.length; i += 1) {
    segments.push({ cmd: "L", x: points[i].x - offsetX, y: points[i].y - offsetY });
  }
  segments.push({ cmd: "Z" });
  return segments;
}

function localSegmentsForObject(obj) {
  const type = obj.type;
  if (type === "rect") return rectSegments(obj);
  if (type === "ellipse" || type === "circle") return ellipseSegments(obj);
  if (type === "triangle") return triangleSegments(obj);
  if (type === "polygon") return polygonSegmentsFromFabric(obj);
  if (type === "path") return pathSegmentsFromFabric(obj);
  return null;
}

// Returns world-space rings for one object (recursively for groups), or null.
export function objectToRings(obj, matrixOverride = null) {
  if (!obj) return null;
  if (obj.type === "group") {
    const rings = [];
    const children = obj.getObjects ? obj.getObjects() : obj._objects || [];
    for (const child of children) {
      const childRings = objectToRings(child, null);
      if (!childRings) return null;
      rings.push(...childRings);
    }
    return rings;
  }
  const segments = localSegmentsForObject(obj);
  if (!segments || !segments.length) return null;
  const matrix = matrixOverride || obj.calcTransformMatrix();
  const world = transformSegments(segments, matrix);
  const subpaths = flattenSegments(world, { steps: 18 });
  const rings = [];
  for (const subpath of subpaths) {
    if (subpath.points.length >= 3) rings.push(subpath.points);
  }
  return rings;
}

export function objectWorldSegments(obj) {
  const segments = localSegmentsForObject(obj);
  if (!segments || !segments.length) return [];
  return transformSegments(segments, obj.calcTransformMatrix());
}

// ---- Geometry operations on Fabric objects --------------------------------

export function clonePathStyle(source, fabric) {
  const style = {};
  const keys = [
    "fill", "stroke", "strokeWidth", "strokeDashArray", "strokeDashOffset", "strokeLineCap",
    "strokeLineJoin", "strokeMiterLimit", "strokeUniform", "opacity", "shadow", "fillRule",
    "globalCompositeOperation", "paintFirst", "visible"
  ];
  for (const key of keys) {
    if (!source || source[key] === undefined) continue;
    const value = source[key];
    if ((key === "fill" || key === "stroke") && value && typeof value.toObject === "function") {
      const raw = value.toObject();
      style[key] = fabric?.Gradient ? fabric.Gradient.fromObject(raw) : raw;
    } else if (key === "shadow" && value && typeof value.toObject === "function" && fabric?.Shadow) {
      style.shadow = new fabric.Shadow(value.toObject());
    } else if (value && typeof value === "object" && key === "strokeDashArray") {
      style.strokeDashArray = Array.isArray(value) ? [...value] : value;
    } else {
      style[key] = value;
    }
  }
  return style;
}

export function buildBooleanPath(op, objects, { fabric, polygonClipping, id, name }) {
  if (!objects || objects.length < 2) throw new GeometryError("boolean_needs_two");
  const polygonLists = [];
  for (const obj of objects) {
    const rings = objectToRings(obj);
    if (!rings || !rings.length) throw new GeometryError("boolean_unsupported_object");
    polygonLists.push(ringsToPolygons(rings));
  }
  const result = booleanPolygons(op, polygonLists, polygonClipping);
  const d = polygonsToPathData(result, 3);
  if (!d) throw new GeometryError("boolean_empty");
  const base = objects[0];
  const style = clonePathStyle(base, fabric);
  const path = new fabric.Path(d, {
    ...style,
    fillRule: "evenodd",
    fill: style.fill === undefined ? "#2877f5" : style.fill
  });
  path.id = id || null;
  path.name = name || "";
  return { path, pathData: d, rings: multiPolygonToRings(result) };
}

export function pathFromWorldData(d, source, fabric, extra = {}) {
  const style = clonePathStyle(source, fabric);
  const path = new fabric.Path(d, { ...style, ...extra });
  return path;
}

export function flattenObjectToPath(obj, fabric, extra = {}) {
  const segments = objectWorldSegments(obj);
  if (!segments.length) throw new GeometryError("convert_unsupported_object");
  const d = segmentsToPathData(segments, 3);
  return pathFromWorldData(d, obj, fabric, extra);
}

export function transformPathObject(obj, fabric, transformFn, extra = {}) {
  const segments = objectWorldSegments(obj);
  if (!segments.length) throw new GeometryError("path_unsupported_object");
  const anchors = segmentsToAnchors(segments);
  const updated = transformFn(anchors, segments);
  const finalSegments = updated || anchorsToSegments(anchors);
  const d = segmentsToPathData(finalSegments, 3);
  return pathFromWorldData(d, obj, fabric, extra);
}

export function simplifyObjectToPath(obj, fabric, tolerance = 1.5, extra = {}) {
  const segments = objectWorldSegments(obj);
  if (!segments.length) throw new GeometryError("path_unsupported_object");
  const simplified = simplifySegments(segments, tolerance);
  const d = segmentsToPathData(simplified, 3);
  return pathFromWorldData(d, obj, fabric, extra);
}

export function reverseObjectPath(obj, fabric, extra = {}) {
  const segments = objectWorldSegments(obj);
  if (!segments.length) throw new GeometryError("path_unsupported_object");
  return pathFromWorldData(segmentsToPathData(reverseSegments(segments), 3), obj, fabric, extra);
}

export function closeObjectPath(obj, fabric, extra = {}) {
  const segments = objectWorldSegments(obj);
  if (!segments.length) throw new GeometryError("path_unsupported_object");
  return pathFromWorldData(segmentsToPathData(closeSegments(segments), 3), obj, fabric, extra);
}

export function objectPathData(obj) {
  return segmentsToPathData(objectWorldSegments(obj), 3);
}


