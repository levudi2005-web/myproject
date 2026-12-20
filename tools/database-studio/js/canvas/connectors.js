// Orthogonal connector routing with rounded corners and crow's foot geometry.

const STUB = 24;
const OBSTACLE_MARGIN = 8;
const OBSTACLE_PENALTY = 600;
const BEND_PENALTY = 24;

function anchorVariants(rect, side) {
  const fractions = [0.5, 0.3, 0.7];
  return fractions.map((fraction) => {
    if (side === "right") {
      return { x: rect.x + rect.width, y: rect.y + rect.height * fraction, dir: { x: 1, y: 0 }, side, fraction };
    }
    if (side === "left") {
      return { x: rect.x, y: rect.y + rect.height * fraction, dir: { x: -1, y: 0 }, side, fraction };
    }
    if (side === "top") {
      return { x: rect.x + rect.width * fraction, y: rect.y, dir: { x: 0, y: -1 }, side, fraction };
    }
    return { x: rect.x + rect.width * fraction, y: rect.y + rect.height, dir: { x: 0, y: 1 }, side, fraction };
  });
}

function simplify(points) {
  const out = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.01 && Math.abs(last.y - point.y) < 0.01) continue;
    if (out.length >= 2) {
      const prev = out[out.length - 2];
      const collinearX = Math.abs(prev.x - last.x) < 0.01 && Math.abs(last.x - point.x) < 0.01;
      const collinearY = Math.abs(prev.y - last.y) < 0.01 && Math.abs(last.y - point.y) < 0.01;
      if (collinearX || collinearY) {
        out[out.length - 1] = point;
        continue;
      }
    }
    out.push(point);
  }
  return out;
}

function buildPoints(a1, a2) {
  const s1 = { x: a1.x + a1.dir.x * STUB, y: a1.y + a1.dir.y * STUB };
  const s2 = { x: a2.x + a2.dir.x * STUB, y: a2.y + a2.dir.y * STUB };
  const h1 = a1.dir.x !== 0;
  const h2 = a2.dir.x !== 0;
  const mid = [];
  if (h1 && h2) {
    const facing = (s1.x <= s2.x && a1.dir.x > 0 && a2.dir.x < 0) || (s1.x >= s2.x && a1.dir.x < 0 && a2.dir.x > 0);
    if (facing) {
      const midX = (s1.x + s2.x) / 2;
      mid.push({ x: midX, y: s1.y }, { x: midX, y: s2.y });
    } else {
      const midY = (s1.y + s2.y) / 2;
      mid.push({ x: s1.x, y: midY }, { x: s2.x, y: midY });
    }
  } else if (!h1 && !h2) {
    const facing = (s1.y <= s2.y && a1.dir.y > 0 && a2.dir.y < 0) || (s1.y >= s2.y && a1.dir.y < 0 && a2.dir.y > 0);
    if (facing) {
      const midY = (s1.y + s2.y) / 2;
      mid.push({ x: s1.x, y: midY }, { x: s2.x, y: midY });
    } else {
      const midX = (s1.x + s2.x) / 2;
      mid.push({ x: midX, y: s1.y }, { x: midX, y: s2.y });
    }
  } else if (h1) {
    mid.push({ x: s2.x, y: s1.y });
  } else {
    mid.push({ x: s1.x, y: s2.y });
  }
  return simplify([{ x: a1.x, y: a1.y }, s1, ...mid, s2, { x: a2.x, y: a2.y }]);
}

function segmentLength(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function segmentHitsRect(a, b, rect, margin = OBSTACLE_MARGIN) {
  const x1 = Math.min(a.x, b.x);
  const x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const y2 = Math.max(a.y, b.y);
  const rx1 = rect.x - margin;
  const rx2 = rect.x + rect.width + margin;
  const ry1 = rect.y - margin;
  const ry2 = rect.y + rect.height + margin;
  if (Math.abs(a.x - b.x) < 0.01) {
    return a.x > rx1 && a.x < rx2 && y2 > ry1 && y1 < ry2;
  }
  if (Math.abs(a.y - b.y) < 0.01) {
    return a.y > ry1 && a.y < ry2 && x2 > rx1 && x1 < rx2;
  }
  return false;
}

function evaluateCandidate(a1, a2, fromRect, toRect, obstacles, limit) {
  const points = buildPoints(a1, a2);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  const margin = OBSTACLE_MARGIN + 1;
  let length = 0;
  let hits = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    length += segmentLength(points[i], points[i + 1]);
    for (const rect of obstacles) {
      if (rect === fromRect || rect === toRect) continue;
      if (rect.x > maxX + margin || rect.x + rect.width < minX - margin) continue;
      if (rect.y > maxY + margin || rect.y + rect.height < minY - margin) continue;
      if (segmentHitsRect(points[i], points[i + 1], rect)) hits += 1;
    }
    if (limit !== undefined && length + hits * OBSTACLE_PENALTY > limit) return null;
  }
  const bends = Math.max(0, points.length - 2);
  const facingPenalty = a1.dir.x === -a2.dir.x && a1.dir.y === -a2.dir.y ? 0 : 40;
  return { points, fromAnchor: a1, toAnchor: a2, score: length + hits * OBSTACLE_PENALTY + bends * BEND_PENALTY + facingPenalty };
}

function sideAnchorAt(rect, side, coordinate) {
  if (side === "right") return { x: rect.x + rect.width, y: coordinate, dir: { x: 1, y: 0 }, side };
  if (side === "left") return { x: rect.x, y: coordinate, dir: { x: -1, y: 0 }, side };
  if (side === "top") return { x: coordinate, y: rect.y, dir: { x: 0, y: -1 }, side };
  return { x: coordinate, y: rect.y + rect.height, dir: { x: 0, y: 1 }, side };
}

// Aligns both anchors on the same axis inside the overlapping span of the two
// tables. For side-by-side tables this yields one clean horizontal wire instead
// of a tiny zig-zag when the table heights differ.
function alignedAnchors(fromRect, fromSide, toRect, toSide) {
  const fromHorizontal = fromSide === "left" || fromSide === "right";
  const toHorizontal = toSide === "left" || toSide === "right";
  if (fromHorizontal && toHorizontal) {
    const lo = Math.max(fromRect.y, toRect.y);
    const hi = Math.min(fromRect.y + fromRect.height, toRect.y + toRect.height);
    if (lo > hi) return null;
    const y = (lo + hi) / 2;
    return [sideAnchorAt(fromRect, fromSide, y), sideAnchorAt(toRect, toSide, y)];
  }
  if (!fromHorizontal && !toHorizontal) {
    const lo = Math.max(fromRect.x, toRect.x);
    const hi = Math.min(fromRect.x + fromRect.width, toRect.x + toRect.width);
    if (lo > hi) return null;
    const x = (lo + hi) / 2;
    return [sideAnchorAt(fromRect, fromSide, x), sideAnchorAt(toRect, toSide, x)];
  }
  return null;
}

export function routeEdgeGeometry(fromRect, toRect, obstacles = []) {
  if (!fromRect || !toRect) return null;
  const same =
    fromRect === toRect ||
    (fromRect.x === toRect.x && fromRect.y === toRect.y && fromRect.width === toRect.width && fromRect.height === toRect.height);
  if (same) {
    const anchorTop = { x: fromRect.x + fromRect.width, y: fromRect.y + fromRect.height * 0.34, dir: { x: 1, y: 0 }, side: "right" };
    const anchorBottom = { x: fromRect.x + fromRect.width, y: fromRect.y + fromRect.height * 0.66, dir: { x: 1, y: 0 }, side: "right" };
    const loopX = fromRect.x + fromRect.width + 30;
    const points = simplify([
      { x: anchorTop.x, y: anchorTop.y },
      { x: loopX, y: anchorTop.y },
      { x: loopX, y: anchorBottom.y },
      { x: anchorBottom.x, y: anchorBottom.y }
    ]);
    return { points, fromAnchor: anchorTop, toAnchor: anchorBottom, score: 0 };
  }

  const sides = ["right", "left", "top", "bottom"];
  const coarse = [];
  for (const fromSide of sides) {
    const fromAnchor = anchorVariants(fromRect, fromSide)[0];
    for (const toSide of sides) {
      const aligned = alignedAnchors(fromRect, fromSide, toRect, toSide);
      if (aligned) {
        const alignedCandidate = evaluateCandidate(aligned[0], aligned[1], fromRect, toRect, obstacles);
        if (alignedCandidate) coarse.push(alignedCandidate);
      }
      const toAnchor = anchorVariants(toRect, toSide)[0];
      const candidate = evaluateCandidate(fromAnchor, toAnchor, fromRect, toRect, obstacles);
      if (candidate) coarse.push(candidate);
    }
  }
  coarse.sort((a, b) => a.score - b.score);
  let best = coarse[0] || null;
  for (const candidate of coarse.slice(0, 2)) {
    const fromAnchors = anchorVariants(fromRect, candidate.fromAnchor.side);
    const toAnchors = anchorVariants(toRect, candidate.toAnchor.side);
    for (const a1 of fromAnchors) {
      for (const a2 of toAnchors) {
        if (a1.fraction === 0.5 && a2.fraction === 0.5) continue;
        const refined = evaluateCandidate(a1, a2, fromRect, toRect, obstacles, best ? best.score : undefined);
        if (refined && (!best || refined.score < best.score)) best = refined;
      }
    }
  }
  return best;
}

export function roundedPath(points, radius = 8) {
  if (!points || points.length < 2) return "";
  if (points.length === 2) return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const d1 = segmentLength(prev, cur);
    const d2 = segmentLength(cur, next);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    if (r < 0.5) {
      d += ` L ${cur.x} ${cur.y}`;
      continue;
    }
    const p1 = { x: cur.x + ((prev.x - cur.x) / d1) * r, y: cur.y + ((prev.y - cur.y) / d1) * r };
    const p2 = { x: cur.x + ((next.x - cur.x) / d2) * r, y: cur.y + ((next.y - cur.y) / d2) * r };
    d += ` L ${p1.x} ${p1.y} Q ${cur.x} ${cur.y} ${p2.x} ${p2.y}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

export function labelPosition(points) {
  if (!points || points.length < 2) return { x: 0, y: 0 };
  let bestIndex = 0;
  let bestLength = -1;
  for (let i = 0; i < points.length - 1; i += 1) {
    const length = segmentLength(points[i], points[i + 1]);
    if (length > bestLength) {
      bestLength = length;
      bestIndex = i;
    }
  }
  const a = points[bestIndex];
  const b = points[bestIndex + 1];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function endpointMarker(anchor, kind, nullable) {
  const outward = anchor.dir;
  const perpendicular = { x: -outward.y, y: outward.x };
  const at = (along, across = 0) => ({
    x: anchor.x + outward.x * along + perpendicular.x * across,
    y: anchor.y + outward.y * along + perpendicular.y * across
  });
  const segments = [];
  if (kind === "many") {
    const origin = at(11);
    segments.push([origin, at(0, 6)], [origin, at(0)], [origin, at(0, -6)]);
  } else {
    segments.push([at(8, 7), at(8, -7)]);
  }
  const circle = nullable ? { x: at(20).x, y: at(20).y, r: 4.5 } : null;
  const textPos = at(16, 10);
  return { segments, circle, textPos };
}
