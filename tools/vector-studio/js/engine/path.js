// SVG path data parsing, normalisation and geometry helpers for Vector Studio.
// Pure JavaScript (no DOM, no Fabric) so the same code is unit-testable in Node.
// Normalised segments use only absolute commands: M (move), L (line), C (cubic), Z (close).
// Quadratic (Q/T) and arcs (A) are converted to cubic Bezier segments.

const COMMAND_ARITY = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER_TOKEN = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?$/;

function numberToken(token) {
  if (token === undefined || token === null) return null;
  if (!NUMBER_TOKEN.test(token)) return null;
  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

function cubicFromQuadratic(x0, y0, qx, qy, x, y) {
  return {
    cmd: "C",
    x1: x0 + (2 / 3) * (qx - x0),
    y1: y0 + (2 / 3) * (qy - y0),
    x2: x + (2 / 3) * (qx - x),
    y2: y + (2 / 3) * (qy - y),
    x,
    y
  };
}

function vectorAngle(ux, uy, vx, vy) {
  const dot = ux * vx + uy * vy;
  const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (!len) return 0;
  let angle = Math.acos(Math.max(-1, Math.min(1, dot / len)));
  if (ux * vy - uy * vx < 0) angle = -angle;
  return angle;
}

// SVG endpoint arc -> one or more cubic Bezier segments.
function arcToCubics(x0, y0, rxIn, ryIn, rotationDeg, largeArc, sweep, x, y) {
  if (Math.abs(x - x0) < 1e-12 && Math.abs(y - y0) < 1e-12) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (!rx || !ry) return [{ cmd: "L", x, y }];
  const phi = ((rotationDeg % 360) * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const sign = Boolean(largeArc) === Boolean(sweep) ? -1 : 1;
  const coef = denominator === 0 ? 0 : sign * Math.sqrt(Math.max(0, numerator / denominator));
  const cxp = (coef * (rx * y1p)) / ry;
  const cyp = (-coef * (ry * x1p)) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2;
  const theta1 = vectorAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = vectorAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const count = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
  const step = delta / count;
  const handle = (4 / 3) * Math.tan(step / 4);
  const pointAt = (angle) => {
    const px = rx * Math.cos(angle);
    const py = ry * Math.sin(angle);
    return { x: cosPhi * px - sinPhi * py + cx, y: sinPhi * px + cosPhi * py + cy };
  };
  const derivativeAt = (angle) => {
    const px = -rx * Math.sin(angle);
    const py = ry * Math.cos(angle);
    return { x: cosPhi * px - sinPhi * py, y: sinPhi * px + cosPhi * py };
  };
  const out = [];
  let theta = theta1;
  for (let i = 0; i < count; i += 1) {
    const next = theta + step;
    const p1 = pointAt(theta);
    const p2 = pointAt(next);
    const d1 = derivativeAt(theta);
    const d2 = derivativeAt(next);
    out.push({
      cmd: "C",
      x1: p1.x + handle * d1.x,
      y1: p1.y + handle * d1.y,
      x2: p2.x - handle * d2.x,
      y2: p2.y - handle * d2.y,
      x: p2.x,
      y: p2.y
    });
    theta = next;
  }
  if (out.length) {
    out[out.length - 1].x = x;
    out[out.length - 1].y = y;
  }
  return out;
}

export function parsePathData(input) {
  const text = String(input ?? "").trim();
  if (!text) return [];
  const tokens = text.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const segments = [];
  let index = 0;
  let command = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let prevUpper = "";
  let lastCubic = null;
  let lastQuad = null;
  while (index < tokens.length) {
    const token = tokens[index];
    if (/^[a-zA-Z]$/.test(token)) {
      command = token;
      index += 1;
    } else if (!command) {
      index += 1;
      continue;
    }
    const upper = command.toUpperCase();
    const relative = command !== upper;
    if (!Object.prototype.hasOwnProperty.call(COMMAND_ARITY, upper)) {
      command = "";
      continue;
    }
    if (upper === "Z") {
      segments.push({ cmd: "Z" });
      cx = sx;
      cy = sy;
      prevUpper = "Z";
      lastCubic = null;
      lastQuad = null;
      command = "";
      continue;
    }
    const arity = COMMAND_ARITY[upper];
    const args = [];
    let complete = true;
    for (let i = 0; i < arity; i += 1) {
      const value = numberToken(tokens[index + i]);
      if (value === null) {
        complete = false;
        break;
      }
      args.push(value);
    }
    if (!complete) {
      command = "";
      continue;
    }
    index += arity;
    const absX = (value) => (relative ? cx + value : value);
    const absY = (value) => (relative ? cy + value : value);
    switch (upper) {
      case "M": {
        const x = absX(args[0]);
        const y = absY(args[1]);
        segments.push({ cmd: "M", x, y });
        cx = x;
        cy = y;
        sx = x;
        sy = y;
        lastCubic = null;
        lastQuad = null;
        // Subsequent coordinate pairs after M are implicit L commands.
        command = relative ? "l" : "L";
        prevUpper = "M";
        continue;
      }
      case "L": {
        const x = absX(args[0]);
        const y = absY(args[1]);
        segments.push({ cmd: "L", x, y });
        cx = x;
        cy = y;
        lastCubic = null;
        lastQuad = null;
        break;
      }
      case "H": {
        const x = absX(args[0]);
        segments.push({ cmd: "L", x, y: cy });
        cx = x;
        lastCubic = null;
        lastQuad = null;
        break;
      }
      case "V": {
        const y = absY(args[0]);
        segments.push({ cmd: "L", x: cx, y });
        cy = y;
        lastCubic = null;
        lastQuad = null;
        break;
      }
      case "C": {
        const x1 = absX(args[0]);
        const y1 = absY(args[1]);
        const x2 = absX(args[2]);
        const y2 = absY(args[3]);
        const x = absX(args[4]);
        const y = absY(args[5]);
        segments.push({ cmd: "C", x1, y1, x2, y2, x, y });
        cx = x;
        cy = y;
        lastCubic = { x: x2, y: y2 };
        lastQuad = null;
        break;
      }
      case "S": {
        const x1 = prevUpper === "C" || prevUpper === "S" ? 2 * cx - lastCubic.x : cx;
        const y1 = prevUpper === "C" || prevUpper === "S" ? 2 * cy - lastCubic.y : cy;
        const x2 = absX(args[0]);
        const y2 = absY(args[1]);
        const x = absX(args[2]);
        const y = absY(args[3]);
        segments.push({ cmd: "C", x1, y1, x2, y2, x, y });
        cx = x;
        cy = y;
        lastCubic = { x: x2, y: y2 };
        lastQuad = null;
        break;
      }
      case "Q": {
        const qx = absX(args[0]);
        const qy = absY(args[1]);
        const x = absX(args[2]);
        const y = absY(args[3]);
        segments.push(cubicFromQuadratic(cx, cy, qx, qy, x, y));
        lastQuad = { x: qx, y: qy };
        lastCubic = null;
        cx = x;
        cy = y;
        break;
      }
      case "T": {
        const qx = prevUpper === "Q" || prevUpper === "T" ? 2 * cx - lastQuad.x : cx;
        const qy = prevUpper === "Q" || prevUpper === "T" ? 2 * cy - lastQuad.y : cy;
        const x = absX(args[0]);
        const y = absY(args[1]);
        segments.push(cubicFromQuadratic(cx, cy, qx, qy, x, y));
        lastQuad = { x: qx, y: qy };
        lastCubic = null;
        cx = x;
        cy = y;
        break;
      }
      case "A": {
        const x = absX(args[5]);
        const y = absY(args[6]);
        const cubics = arcToCubics(cx, cy, args[0], args[1], args[2], Boolean(args[3]), Boolean(args[4]), x, y);
        for (const seg of cubics) segments.push(seg);
        const last = segments[segments.length - 1];
        lastCubic = last && last.cmd === "C" ? { x: last.x2, y: last.y2 } : null;
        lastQuad = null;
        cx = x;
        cy = y;
        break;
      }
      default:
        break;
    }
    prevUpper = upper;
  }
  return segments;
}

function formatNumber(value, precision) {
  const rounded = Number(value.toFixed(precision));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function segmentsToPathData(segments, precision = 3) {
  const parts = [];
  for (const seg of segments || []) {
    if (!seg) continue;
    switch (seg.cmd) {
      case "M":
        parts.push(`M${formatNumber(seg.x, precision)} ${formatNumber(seg.y, precision)}`);
        break;
      case "L":
        parts.push(`L${formatNumber(seg.x, precision)} ${formatNumber(seg.y, precision)}`);
        break;
      case "C":
        parts.push(
          `C${formatNumber(seg.x1, precision)} ${formatNumber(seg.y1, precision)} ` +
            `${formatNumber(seg.x2, precision)} ${formatNumber(seg.y2, precision)} ` +
            `${formatNumber(seg.x, precision)} ${formatNumber(seg.y, precision)}`
        );
        break;
      case "Z":
        parts.push("Z");
        break;
      default:
        break;
    }
  }
  return parts.join(" ");
}

export function flattenSegments(segments, { steps = 16 } = {}) {
  const subpaths = [];
  let current = null;
  let startPoint = [0, 0];
  let closedPending = false;
  const pointCount = Math.max(4, Math.round(steps));
  for (const seg of segments || []) {
    if (seg.cmd === "M") {
      if (current) subpaths.push(current);
      current = { points: [[seg.x, seg.y]], closed: false };
      startPoint = [seg.x, seg.y];
      closedPending = false;
      continue;
    }
    if (closedPending) {
      if (current) subpaths.push(current);
      current = { points: [[startPoint[0], startPoint[1]]], closed: false };
      closedPending = false;
    }
    if (!current) current = { points: [[startPoint[0], startPoint[1]]], closed: false };
    if (seg.cmd === "L") {
      current.points.push([seg.x, seg.y]);
    } else if (seg.cmd === "C") {
      const p0 = current.points[current.points.length - 1];
      for (let i = 1; i <= pointCount; i += 1) {
        const t = i / pointCount;
        const mt = 1 - t;
        current.points.push([
          mt * mt * mt * p0[0] + 3 * mt * mt * t * seg.x1 + 3 * mt * t * t * seg.x2 + t * t * t * seg.x,
          mt * mt * mt * p0[1] + 3 * mt * mt * t * seg.y1 + 3 * mt * t * t * seg.y2 + t * t * t * seg.y
        ]);
      }
    } else if (seg.cmd === "Z") {
      current.closed = true;
      const points = current.points;
      if (points.length > 1) {
        const first = points[0];
        const last = points[points.length - 1];
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9) points.pop();
      }
      closedPending = true;
    }
  }
  if (current) subpaths.push(current);
  return subpaths.filter((subpath) => subpath.points.length > 1);
}

function readMatrix(matrix) {
  if (Array.isArray(matrix)) {
    return { a: matrix[0], b: matrix[1], c: matrix[2], d: matrix[3], e: matrix[4], f: matrix[5] };
  }
  const m = matrix || {};
  return {
    a: Number(m.a ?? 1),
    b: Number(m.b ?? 0),
    c: Number(m.c ?? 0),
    d: Number(m.d ?? 1),
    e: Number(m.e ?? 0),
    f: Number(m.f ?? 0)
  };
}

export function applyMatrix(matrix, x, y) {
  const m = readMatrix(matrix);
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
}

export function transformSegments(segments, matrix) {
  const m = readMatrix(matrix);
  const point = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
  return (segments || []).map((seg) => {
    if (seg.cmd === "M" || seg.cmd === "L") {
      const [x, y] = point(seg.x, seg.y);
      return { cmd: seg.cmd, x, y };
    }
    if (seg.cmd === "C") {
      const [x1, y1] = point(seg.x1, seg.y1);
      const [x2, y2] = point(seg.x2, seg.y2);
      const [x, y] = point(seg.x, seg.y);
      return { cmd: "C", x1, y1, x2, y2, x, y };
    }
    return { cmd: "Z" };
  });
}

export function segmentsBounds(segments) {
  const subpaths = flattenSegments(segments, { steps: 12 });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const subpath of subpaths) {
    for (const [x, y] of subpath.points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY, right: maxX, bottom: maxY };
}

export function segmentsToAnchors(segments) {
  const subpaths = [];
  let current = null;
  for (const seg of segments || []) {
    if (seg.cmd === "M") {
      if (current) subpaths.push(current);
      current = { closed: false, anchors: [{ x: seg.x, y: seg.y, in: null, out: null }] };
      continue;
    }
    if (!current) current = { closed: false, anchors: [] };
    if (seg.cmd === "L") {
      current.anchors.push({ x: seg.x, y: seg.y, in: null, out: null });
    } else if (seg.cmd === "C") {
      const previous = current.anchors[current.anchors.length - 1];
      if (previous) previous.out = [seg.x1, seg.y1];
      current.anchors.push({ x: seg.x, y: seg.y, in: [seg.x2, seg.y2], out: null });
    } else if (seg.cmd === "Z") {
      current.closed = true;
    }
  }
  if (current) subpaths.push(current);
  for (const subpath of subpaths) {
    if (!subpath.closed || subpath.anchors.length < 2) continue;
    const first = subpath.anchors[0];
    const last = subpath.anchors[subpath.anchors.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) {
      first.in = last.in || first.in;
      subpath.anchors.pop();
    }
  }
  return subpaths.filter((subpath) => subpath.anchors.length > 0);
}

export function anchorsToSegments(subpaths) {
  const segments = [];
  for (const subpath of subpaths || []) {
    const anchors = subpath.anchors || [];
    if (!anchors.length) continue;
    segments.push({ cmd: "M", x: anchors[0].x, y: anchors[0].y });
    const count = subpath.closed ? anchors.length : anchors.length - 1;
    for (let i = 0; i < count; i += 1) {
      const a = anchors[i];
      const b = anchors[(i + 1) % anchors.length];
      if (a.out || b.in) {
        segments.push({
          cmd: "C",
          x1: a.out ? a.out[0] : a.x,
          y1: a.out ? a.out[1] : a.y,
          x2: b.in ? b.in[0] : b.x,
          y2: b.in ? b.in[1] : b.y,
          x: b.x,
          y: b.y
        });
      } else {
        segments.push({ cmd: "L", x: b.x, y: b.y });
      }
    }
    if (subpath.closed) segments.push({ cmd: "Z" });
  }
  return segments;
}

export function reverseSegments(segments) {
  const subpaths = segmentsToAnchors(segments).map((subpath) => ({
    closed: subpath.closed,
    anchors: [...subpath.anchors].reverse().map((anchor) => ({
      x: anchor.x,
      y: anchor.y,
      in: anchor.out ? [anchor.out[0], anchor.out[1]] : null,
      out: anchor.in ? [anchor.in[0], anchor.in[1]] : null
    }))
  }));
  return anchorsToSegments(subpaths);
}

export function closeSegments(segments) {
  const result = [];
  let open = false;
  for (const seg of segments || []) {
    if (seg.cmd === "M") {
      if (open && result.length && result[result.length - 1].cmd !== "Z") result.push({ cmd: "Z" });
      open = true;
    } else if (seg.cmd === "Z") {
      open = false;
    }
    result.push(seg);
  }
  if (open && result.length && result[result.length - 1].cmd !== "Z") result.push({ cmd: "Z" });
  return result;
}

export function segmentsFromPoints(points, closed = false) {
  if (!points || !points.length) return [];
  const segments = [{ cmd: "M", x: points[0][0], y: points[0][1] }];
  for (let i = 1; i < points.length; i += 1) {
    segments.push({ cmd: "L", x: points[i][0], y: points[i][1] });
  }
  if (closed) segments.push({ cmd: "Z" });
  return segments;
}

function distanceToSegment(point, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  if (!lengthSq) return Math.hypot(point[0] - a[0], point[1] - a[1]);
  let t = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy));
}

export function simplifyPoints(points, tolerance = 1) {
  if (!points || points.length <= 2) return points ? points.slice() : [];
  const tol = Math.max(0, Number(tolerance) || 0);
  if (tol === 0) return points.slice();
  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    let maxDistance = 0;
    let maxIndex = -1;
    for (let i = start + 1; i < end; i += 1) {
      const distance = distanceToSegment(points[i], points[start], points[end]);
      if (distance > maxDistance) {
        maxDistance = distance;
        maxIndex = i;
      }
    }
    if (maxDistance > tol && maxIndex > start) {
      keep[maxIndex] = true;
      stack.push([start, maxIndex]);
      stack.push([maxIndex, end]);
    }
  }
  return points.filter((_, index) => keep[index]);
}

export function simplifySegments(segments, tolerance = 1) {
  const subpaths = flattenSegments(segments, { steps: 12 });
  const result = [];
  for (const subpath of subpaths) {
    let points = subpath.points;
    if (subpath.closed && points.length > 3) {
      const closedPoints = [...points, points[0]];
      points = simplifyPoints(closedPoints, tolerance).slice(0, -1);
    } else {
      points = simplifyPoints(points, tolerance);
    }
    if (points.length < 2) continue;
    result.push(...segmentsFromPoints(points, subpath.closed));
  }
  return result;
}

export function rotateSegments(segments, degrees, cx = 0, cy = 0) {
  const rad = (Number(degrees) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const matrix = {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    e: cx - cos * cx + sin * cy,
    f: cy - sin * cx - cos * cy
  };
  return transformSegments(segments, matrix);
}

