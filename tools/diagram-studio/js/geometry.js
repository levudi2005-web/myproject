// Pure geometry helpers: node bounds, edge routing, arrowheads, text wrapping.

export function nodeCenter(node) {
  return { x: node.x + node.w / 2, y: node.y + node.h / 2 };
}

export function nodesBounds(nodes) {
  if (!nodes.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.w);
    maxY = Math.max(maxY, node.y + node.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function boundaryPoint(node, tx, ty) {
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return { x: cx + node.w / 2, y: cy, side: "right" };
  }
  const hw = node.w / 2;
  const hh = node.h / 2;
  const sx = dx === 0 ? Infinity : hw / Math.abs(dx);
  const sy = dy === 0 ? Infinity : hh / Math.abs(dy);
  const s = Math.min(sx, sy);
  const x = cx + dx * s;
  const y = cy + dy * s;
  const side = sx < sy ? (dx > 0 ? "right" : "left") : dy > 0 ? "bottom" : "top";
  return { x, y, side };
}

export function sideAnchor(node, side) {
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  if (side === "top") return { x: cx, y: node.y, side };
  if (side === "bottom") return { x: cx, y: node.y + node.h, side };
  if (side === "left") return { x: node.x, y: cy, side };
  return { x: node.x + node.w, y: cy, side: "right" };
}

function outward(side) {
  if (side === "top") return { x: 0, y: -1 };
  if (side === "bottom") return { x: 0, y: 1 };
  if (side === "left") return { x: -1, y: 0 };
  return { x: 1, y: 0 };
}

function angleOf(dx, dy) {
  return Math.atan2(dy, dx);
}

function fmt(value) {
  return Math.round(value * 10) / 10;
}

export function arrowPolygon(x, y, travelAngle, size = 9) {
  const spread = Math.PI / 7;
  const x1 = x - Math.cos(travelAngle - spread) * size;
  const y1 = y - Math.sin(travelAngle - spread) * size;
  const x2 = x - Math.cos(travelAngle + spread) * size;
  const y2 = y - Math.sin(travelAngle + spread) * size;
  return `${fmt(x)},${fmt(y)} ${fmt(x1)},${fmt(y1)} ${fmt(x2)},${fmt(y2)}`;
}

export function selfLoopGeometry(node) {
  const x = node.x + node.w;
  const y = node.y + node.h / 2;
  const reach = Math.max(34, node.w * 0.3);
  const c1 = { x: x + reach, y: y - node.h / 2 - reach };
  const c2 = { x: x + reach, y: y + node.h / 2 + reach * 0.6 };
  const ex = node.x + node.w * 0.72;
  const ey = node.y + node.h * 0.5;
  const d = `M ${fmt(x)} ${fmt(y)} C ${fmt(c1.x)} ${fmt(c1.y)}, ${fmt(c2.x)} ${fmt(c2.y)}, ${fmt(ex)} ${fmt(ey)}`;
  return {
    d,
    start: { x, y },
    end: { x: ex, y: ey },
    startTravel: angleOf(c1.x - x, c1.y - y),
    endTravel: angleOf(ex - c2.x, ey - c2.y)
  };
}
export function normalizeWaypoints(value) {
  if (!Array.isArray(value)) return [];
  const points = [];
  for (const item of value.slice(0, 16)) {
    if (!item || typeof item !== "object") continue;
    const x = Number(item.x);
    const y = Number(item.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    points.push({ x: Math.max(-100000, Math.min(100000, x)), y: Math.max(-100000, Math.min(100000, y)) });
  }
  return points;
}

export function nearestSide(node, point) {
  if (!node || !point) return "right";
  let best = "right";
  let bestDistance = Infinity;
  for (const side of ["top", "right", "bottom", "left"]) {
    const anchor = sideAnchor(node, side);
    const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = side;
    }
  }
  return best;
}

function simplifyPoints(points) {
  const out = [];
  for (const point of points) {
    const rounded = { x: fmt(point.x), y: fmt(point.y) };
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - rounded.x) < 0.01 && Math.abs(last.y - rounded.y) < 0.01) continue;
    if (out.length >= 2) {
      const prev = out[out.length - 2];
      const collinearX = Math.abs(prev.x - last.x) < 0.01 && Math.abs(last.x - rounded.x) < 0.01;
      const collinearY = Math.abs(prev.y - last.y) < 0.01 && Math.abs(last.y - rounded.y) < 0.01;
      if (collinearX || collinearY) {
        out[out.length - 1] = rounded;
        continue;
      }
    }
    out.push(rounded);
  }
  return out;
}

function orthogonalizePoints(points, horizontalFirst = true) {
  const expanded = [points[0]];
  for (let index = 1; index < points.length; index += 1) {
    const current = points[index];
    const previous = expanded[expanded.length - 1];
    const dx = Math.abs(previous.x - current.x);
    const dy = Math.abs(previous.y - current.y);
    if (dx > 0.01 && dy > 0.01) {
      let corner;
      if (expanded.length === 1) {
        corner = horizontalFirst ? { x: current.x, y: previous.y } : { x: previous.x, y: current.y };
      } else {
        const beforePrevious = expanded[expanded.length - 2];
        const previousHorizontal = Math.abs(previous.y - beforePrevious.y) < 0.01;
        corner = previousHorizontal ? { x: previous.x, y: current.y } : { x: current.x, y: previous.y };
      }
      expanded.push(corner);
    }
    expanded.push(current);
  }
  return simplifyPoints(expanded);
}

function smoothPolyline(points) {
  if (points.length < 2) return "";
  if (points.length === 2) return `M ${fmt(points[0].x)} ${fmt(points[0].y)} L ${fmt(points[1].x)} ${fmt(points[1].y)}`;
  let d = `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    d += ` Q ${fmt(current.x)} ${fmt(current.y)} ${fmt((current.x + next.x) / 2)} ${fmt((current.y + next.y) / 2)}`;
  }
  const last = points[points.length - 1];
  const previous = points[points.length - 2];
  d += ` Q ${fmt(previous.x)} ${fmt(previous.y)} ${fmt(last.x)} ${fmt(last.y)}`;
  return d;
}

export function edgeGeometry(edge, fromNode, toNode) {
  if (!fromNode || !toNode) return { d: "", start: null, end: null, startTravel: 0, endTravel: 0 };
  if (fromNode.id === toNode.id) return selfLoopGeometry(fromNode);
  const fc = nodeCenter(fromNode);
  const tc = nodeCenter(toNode);
  const routing = edge.routing || "straight";
  const waypoints = normalizeWaypoints(edge.waypoints);
  const hasSides = Boolean(edge.fromSide || edge.toSide);

  if (routing === "orthogonal") {
    const dx = tc.x - fc.x;
    const dy = tc.y - fc.y;
    if (waypoints.length === 0 && !hasSides) {
      let start;
      let end;
      let points;
      if (Math.abs(dx) >= Math.abs(dy)) {
        start = sideAnchor(fromNode, dx >= 0 ? "right" : "left");
        end = sideAnchor(toNode, dx >= 0 ? "left" : "right");
        const midX = (start.x + end.x) / 2;
        points = [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
      } else {
        start = sideAnchor(fromNode, dy >= 0 ? "bottom" : "top");
        end = sideAnchor(toNode, dy >= 0 ? "top" : "bottom");
        const midY = (start.y + end.y) / 2;
        points = [start, { x: start.x, y: midY }, { x: end.x, y: midY }, end];
      }
      const d = points.map((p, i) => `${i === 0 ? "M" : "L"} ${fmt(p.x)} ${fmt(p.y)}`).join(" ");
      const beforeEnd = points[points.length - 2];
      const beforeStart = points[1];
      return {
        d,
        start,
        end,
        startTravel: angleOf(beforeStart.x - start.x, beforeStart.y - start.y),
        endTravel: angleOf(end.x - beforeEnd.x, end.y - beforeEnd.y),
        points
      };
    }
    const startSide = edge.fromSide || (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : (dy >= 0 ? "bottom" : "top"));
    const endSide = edge.toSide || (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "left" : "right") : (dy >= 0 ? "top" : "bottom"));
    const start = sideAnchor(fromNode, startSide);
    const end = sideAnchor(toNode, endSide);
    const horizontalFirst = startSide === "left" || startSide === "right";
    const points = orthogonalizePoints([start, ...waypoints, end], horizontalFirst);
    const d = points.map((p, i) => `${i === 0 ? "M" : "L"} ${fmt(p.x)} ${fmt(p.y)}`).join(" ");
    const beforeEnd = points[points.length - 2];
    const beforeStart = points[1];
    return {
      d,
      start,
      end,
      startTravel: angleOf(beforeStart.x - start.x, beforeStart.y - start.y),
      endTravel: angleOf(end.x - beforeEnd.x, end.y - beforeEnd.y),
      points
    };
  }

  const start = edge.fromSide ? sideAnchor(fromNode, edge.fromSide) : boundaryPoint(fromNode, tc.x, tc.y);
  const end = edge.toSide ? sideAnchor(toNode, edge.toSide) : boundaryPoint(toNode, fc.x, fc.y);

  if (routing === "curved") {
    const pathPoints = [start, ...waypoints, end];
    if (waypoints.length > 0) {
      const d = smoothPolyline(pathPoints);
      const beforeStart = pathPoints[1];
      const beforeEnd = pathPoints[pathPoints.length - 2];
      return {
        d,
        start,
        end,
        startTravel: angleOf(beforeStart.x - start.x, beforeStart.y - start.y),
        endTravel: angleOf(end.x - beforeEnd.x, end.y - beforeEnd.y),
        points: pathPoints
      };
    }
    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    const pull = Math.max(28, dist * 0.34);
    const ns = outward(start.side);
    const ne = outward(end.side);
    const c1 = { x: start.x + ns.x * pull, y: start.y + ns.y * pull };
    const c2 = { x: end.x + ne.x * pull, y: end.y + ne.y * pull };
    const d = `M ${fmt(start.x)} ${fmt(start.y)} C ${fmt(c1.x)} ${fmt(c1.y)}, ${fmt(c2.x)} ${fmt(c2.y)}, ${fmt(end.x)} ${fmt(end.y)}`;
    return {
      d,
      start,
      end,
      startTravel: angleOf(c1.x - start.x, c1.y - start.y),
      endTravel: angleOf(end.x - c2.x, end.y - c2.y),
      points: [start, end]
    };
  }

  const pathPoints = [start, ...waypoints, end];
  const d = pathPoints.map((p, index) => `${index === 0 ? "M" : "L"} ${fmt(p.x)} ${fmt(p.y)}`).join(" ");
  const beforeStart = pathPoints[1];
  const beforeEnd = pathPoints[pathPoints.length - 2];
  return {
    d,
    start,
    end,
    startTravel: angleOf(beforeStart.x - start.x, beforeStart.y - start.y),
    endTravel: angleOf(end.x - beforeEnd.x, end.y - beforeEnd.y),
    points: pathPoints
  };
}

export function edgeMidpoint(edge, fromNode, toNode) {
  if (!fromNode || !toNode) return { x: 0, y: 0 };
  if (fromNode.id === toNode.id) {
    return { x: fromNode.x + fromNode.w + 34, y: fromNode.y - 20 };
  }
  const fc = nodeCenter(fromNode);
  const tc = nodeCenter(toNode);
  return { x: (fc.x + tc.x) / 2, y: (fc.y + tc.y) / 2 };
}

export function wrapLabel(label, maxWidth, fontSize = 13) {
  const text = String(label ?? "");
  if (!text) return [];
  const charWidth = fontSize * 0.56;
  const maxChars = Math.max(4, Math.floor((maxWidth - 12) / charWidth));
  const lines = [];
  for (const paragraph of text.split(/\r?\n/)) {
    if (!paragraph) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of paragraph.split(/\s+/)) {
      let piece = word;
      while (piece.length > maxChars) {
        if (current) {
          lines.push(current);
          current = "";
        }
        lines.push(piece.slice(0, maxChars));
        piece = piece.slice(maxChars);
      }
      if (!piece) continue;
      if (!current) current = piece;
      else if (current.length + 1 + piece.length <= maxChars) current += ` ${piece}`;
      else {
        lines.push(current);
        current = piece;
      }
    }
    if (current) lines.push(current);
  }
  return lines.slice(0, 8);
}

export function snapTo(value, step) {
  const size = Number(step);
  if (!size || size <= 0) return value;
  return Math.round(value / size) * size;
}

