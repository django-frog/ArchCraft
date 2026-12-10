/** Pure geometry for ArchCraft edges: anchors, orthogonal routing, curves and label placement. */

export type Side = 'top' | 'right' | 'bottom' | 'left';
export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Anchor extends Pt {
  side: Side;
}

export const DIR: Record<Side, Pt> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

export const isHoriz = (side: Side) => side === 'left' || side === 'right';
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

export function anchorOn(r: Rect, side: Side, offset = 0.5): Anchor {
  const o = clamp(offset, 0.08, 0.92);
  switch (side) {
    case 'top':
      return { x: r.x + r.w * o, y: r.y, side };
    case 'bottom':
      return { x: r.x + r.w * o, y: r.y + r.h, side };
    case 'left':
      return { x: r.x, y: r.y + r.h * o, side };
    default:
      return { x: r.x + r.w, y: r.y + r.h * o, side };
  }
}

/** Sides that face each other, compared in "node units" so wide nodes prefer horizontal links. */
export function autoSides(a: Rect, b: Rect): [Side, Side] {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  const horizontal = Math.abs(dx) / (a.w / 2 + b.w / 2) >= Math.abs(dy) / (a.h / 2 + b.h / 2);
  if (horizontal) return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

/** Closest border of `r` to a point, with the position along that border (0-1). */
export function nearestSide(r: Rect, p: Pt): { side: Side; offset: number } {
  const outX = p.x < r.x ? r.x - p.x : p.x > r.x + r.w ? p.x - (r.x + r.w) : 0;
  const outY = p.y < r.y ? r.y - p.y : p.y > r.y + r.h ? p.y - (r.y + r.h) : 0;
  const candidates: Array<[Side, number, number]> = [
    ['top', Math.abs(p.y - r.y) + outX, (p.x - r.x) / r.w],
    ['bottom', Math.abs(p.y - (r.y + r.h)) + outX, (p.x - r.x) / r.w],
    ['left', Math.abs(p.x - r.x) + outY, (p.y - r.y) / r.h],
    ['right', Math.abs(p.x - (r.x + r.w)) + outY, (p.y - r.y) / r.h],
  ];
  const [side, , offset] = candidates.reduce((best, c) => (c[1] < best[1] ? c : best));
  return { side, offset: clamp(offset, 0.1, 0.9) };
}

function simplify(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    out.push(p);
  }
  // Drop points that sit on a straight run.
  return out.filter((p, i) => {
    if (i === 0 || i === out.length - 1) return true;
    const a = out[i - 1];
    const b = out[i + 1];
    const sameX = Math.abs(a.x - p.x) < 0.01 && Math.abs(p.x - b.x) < 0.01;
    const sameY = Math.abs(a.y - p.y) < 0.01 && Math.abs(p.y - b.y) < 0.01;
    return !(sameX || sameY);
  });
}

export interface BendInfo {
  x: number;
  y: number;
  axis: 'x' | 'y';
  from: number;
  to: number;
}

export interface OrthRoute {
  points: Pt[];
  /** Present when the middle segment can be dragged. */
  bend?: BendInfo;
}

/** Right-angle route between two anchors. `bend` places the middle segment, `stub` is the exit length. */
export function orthRoute(a: Anchor, b: Anchor, bend = 0.5, stub = 24): OrthRoute {
  const ha = isHoriz(a.side);
  const hb = isHoriz(b.side);
  const sa: Pt = { x: a.x + DIR[a.side].x * stub, y: a.y + DIR[a.side].y * stub };
  const sb: Pt = { x: b.x + DIR[b.side].x * stub, y: b.y + DIR[b.side].y * stub };

  if (ha && hb) {
    const facing =
      (a.side === 'right' && b.side === 'left' && b.x - a.x >= 2 * stub) ||
      (a.side === 'left' && b.side === 'right' && a.x - b.x >= 2 * stub);
    if (facing) {
      const mx = a.x + (b.x - a.x) * bend;
      return {
        points: simplify([a, { x: mx, y: a.y }, { x: mx, y: b.y }, b]),
        bend: { x: mx, y: (a.y + b.y) / 2, axis: 'x', from: a.x, to: b.x },
      };
    }
    if (a.side === b.side) {
      const mx = a.side === 'right' ? Math.max(sa.x, sb.x) : Math.min(sa.x, sb.x);
      return { points: simplify([a, { x: mx, y: a.y }, { x: mx, y: b.y }, b]) };
    }
    const my = Math.abs(a.y - b.y) < stub * 2 ? Math.min(a.y, b.y) - stub * 2 : (a.y + b.y) / 2;
    return { points: simplify([a, sa, { x: sa.x, y: my }, { x: sb.x, y: my }, sb, b]) };
  }

  if (!ha && !hb) {
    const facing =
      (a.side === 'bottom' && b.side === 'top' && b.y - a.y >= 2 * stub) ||
      (a.side === 'top' && b.side === 'bottom' && a.y - b.y >= 2 * stub);
    if (facing) {
      const my = a.y + (b.y - a.y) * bend;
      return {
        points: simplify([a, { x: a.x, y: my }, { x: b.x, y: my }, b]),
        bend: { x: (a.x + b.x) / 2, y: my, axis: 'y', from: a.y, to: b.y },
      };
    }
    if (a.side === b.side) {
      const my = a.side === 'bottom' ? Math.max(sa.y, sb.y) : Math.min(sa.y, sb.y);
      return { points: simplify([a, { x: a.x, y: my }, { x: b.x, y: my }, b]) };
    }
    const mx = Math.abs(a.x - b.x) < stub * 2 ? Math.min(a.x, b.x) - stub * 2 : (a.x + b.x) / 2;
    return { points: simplify([a, sa, { x: mx, y: sa.y }, { x: mx, y: sb.y }, sb, b]) };
  }

  if (ha) {
    const okX = a.side === 'right' ? b.x > a.x + stub / 2 : b.x < a.x - stub / 2;
    const okY = b.side === 'top' ? a.y < b.y - stub / 2 : a.y > b.y + stub / 2;
    if (okX && okY) return { points: simplify([a, { x: b.x, y: a.y }, b]) };
    return { points: simplify([a, sa, { x: sa.x, y: sb.y }, sb, b]) };
  }
  const okY = a.side === 'bottom' ? b.y > a.y + stub / 2 : b.y < a.y - stub / 2;
  const okX = b.side === 'left' ? a.x < b.x - stub / 2 : a.x > b.x + stub / 2;
  if (okX && okY) return { points: simplify([a, { x: a.x, y: b.y }, b]) };
  return { points: simplify([a, sa, { x: sb.x, y: sa.y }, sb, b]) };
}

/** SVG path through the points; `radius` rounds the corners (0 gives sharp right angles). */
export function polylinePath(points: Pt[], radius = 0): string {
  if (points.length < 2) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const l1 = dist(p0, p1);
    const l2 = dist(p1, p2);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 0.5) {
      d += ` L ${p1.x} ${p1.y}`;
      continue;
    }
    const s = { x: p1.x + ((p0.x - p1.x) / l1) * r, y: p1.y + ((p0.y - p1.y) / l1) * r };
    const e = { x: p1.x + ((p2.x - p1.x) / l2) * r, y: p1.y + ((p2.y - p1.y) / l2) * r };
    d += ` L ${s.x} ${s.y} Q ${p1.x} ${p1.y} ${e.x} ${e.y}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

/** Point at fraction t (0-1) of the polyline's length. */
export function pointAlong(points: Pt[], t: number): Pt {
  const total = points.slice(1).reduce((sum, p, i) => sum + dist(points[i], p), 0);
  if (total === 0) return points[0];
  let remaining = clamp(t, 0, 1) * total;
  for (let i = 1; i < points.length; i += 1) {
    const len = dist(points[i - 1], points[i]);
    if (remaining <= len || i === points.length - 1) {
      const f = len === 0 ? 0 : remaining / len;
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * f, y: points[i - 1].y + (points[i].y - points[i - 1].y) * f };
    }
    remaining -= len;
  }
  return points[points.length - 1];
}

export interface CubicCurve {
  a: Pt;
  c1: Pt;
  c2: Pt;
  b: Pt;
}

export function cubicCurve(a: Anchor, b: Anchor, curvature = 0.5): CubicCurve {
  const k = Math.max(30, dist(a, b) * clamp(curvature, 0.05, 1) * 0.6);
  return {
    a,
    b,
    c1: { x: a.x + DIR[a.side].x * k, y: a.y + DIR[a.side].y * k },
    c2: { x: b.x + DIR[b.side].x * k, y: b.y + DIR[b.side].y * k },
  };
}

export const cubicPath = (c: CubicCurve) => `M ${c.a.x} ${c.a.y} C ${c.c1.x} ${c.c1.y} ${c.c2.x} ${c.c2.y} ${c.b.x} ${c.b.y}`;

export function cubicPoint(c: CubicCurve, t: number): Pt {
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return {
    x: w[0] * c.a.x + w[1] * c.c1.x + w[2] * c.c2.x + w[3] * c.b.x,
    y: w[0] * c.a.y + w[1] * c.c1.y + w[2] * c.c2.y + w[3] * c.b.y,
  };
}

/**
 * Where the label goes. Always sits above the line: on the middle of the longest
 * horizontal run when there is one, otherwise above the centre of the route.
 */
export function labelSpot(points: Pt[], t?: number): Pt {
  if (t !== undefined) return pointAlong(points, t);
  let best: { len: number; mid: Pt } | null = null;
  for (let i = 1; i < points.length; i += 1) {
    const p = points[i - 1];
    const q = points[i];
    if (Math.abs(p.y - q.y) > 0.01) continue;
    const len = Math.abs(q.x - p.x);
    if (len >= 56 && (!best || len > best.len)) best = { len, mid: { x: (p.x + q.x) / 2, y: p.y } };
  }
  return best ? best.mid : pointAlong(points, 0.5);
}
