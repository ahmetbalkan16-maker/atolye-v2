import { scaleUsesLog } from "../../../src/lib/v3/episode/CardUnits";

/**
 * Pure layout of the category info cards `chart`, `scale` and `orbit` (plan 13): where each mark goes on a 1080-unit screen.
 * InfoCard's category views draw them; scripts/smoke-v3-category-cards.ts checks them without Remotion. Nothing here reads
 * a frame, so the cards stay a pure function of the frame (Remotion renders frames in any order).
 */

/** The card's drawing box in px (a chart's plot area, the scale row, the orbit disc's room). */
export interface CardBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** About `count` round tick values covering [lo, hi] (1, 2, 5 × 10^k steps); the returned range may reach past lo and hi. */
export function niceTicks(lo: number, hi: number, count = 4): { readonly ticks: readonly number[]; readonly lo: number; readonly hi: number } {
  const span = hi - lo > 0 ? hi - lo : Math.max(1, Math.abs(hi));
  const raw = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const first = Math.floor(lo / step + 1e-9) * step;
  const last = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = first; v <= last + step / 2; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return { ticks, lo: first, hi: last };
}

/** A chart value as lettering: grouped, at most two decimals, big numbers short ("1.2M"), its unit after it ("%" attached). */
export function formatChartValue(value: number, unit?: string): string {
  const abs = Math.abs(value);
  const short = abs >= 1e9 ? `${(value / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B` : abs >= 1e6 ? `${(value / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M` : value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const clean = short.replace(/\.0(?=[BM]$)/, "");
  if (!unit) return clean;
  return unit === "%" ? `${clean}%` : `${clean} ${unit}`;
}

/** A label cut to what a slot of `slotPx` can hold at `fontPx` (condensed lettering is ~0.5 em a character); an ellipsis marks a cut. */
export function fitLabel(label: string, slotPx: number, fontPx: number): string {
  const max = Math.max(3, Math.floor(slotPx / (fontPx * 0.5)));
  return label.length <= max ? label : `${label.slice(0, max - 1).trimEnd()}…`;
}

export interface ChartMark {
  readonly x: number;
  readonly y: number;
  /** Bars: the bar's left edge and width. */
  readonly barX: number;
  readonly barW: number;
  /** Where a bar starts (the zero line, or the plot's floor). */
  readonly baseY: number;
  readonly label: string;
  readonly value: number;
}

export interface ChartPlan {
  readonly ticks: readonly { readonly value: number; readonly y: number }[];
  readonly marks: readonly ChartMark[];
  readonly floorY: number;
  /** Indexes whose value is lettered: all of up to 8 points, else the first, the last, the highest and the lowest. */
  readonly lettered: readonly number[];
}

/**
 * The plot of a `chart` card inside `box`: bars always start at zero; a line is padded 10 % so it never touches the frame.
 * A single flat series still gets a visible range.
 */
export function chartPlan(points: readonly { readonly label: string; readonly value: number }[], style: "line" | "bar", box: CardBox): ChartPlan {
  const values = points.map((p) => p.value);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (style === "bar") {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  } else {
    const pad = (hi - lo || Math.max(1, Math.abs(hi))) * 0.1;
    lo -= pad;
    hi += pad;
  }
  const nice = niceTicks(lo, hi, 4);
  const yOf = (v: number) => box.y + box.h - ((v - nice.lo) / (nice.hi - nice.lo)) * box.h;
  const slot = box.w / points.length;
  const marks = points.map((p, i): ChartMark => ({ x: box.x + slot * (i + 0.5), y: yOf(p.value), barX: box.x + slot * (i + 0.5) - slot * 0.3, barW: slot * 0.6, baseY: yOf(Math.max(0, nice.lo)), label: p.label, value: p.value }));
  const hiAt = values.indexOf(Math.max(...values));
  const loAt = values.indexOf(Math.min(...values));
  const lettered = points.length <= 8 ? points.map((_, i) => i) : [...new Set([0, points.length - 1, hiAt, loAt])].sort((a, b) => a - b);
  return { ticks: nice.ticks.map((value) => ({ value, y: yOf(value) })), marks, floorY: box.y + box.h, lettered };
}

export interface ScaleMark {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly label: string;
  readonly text: string;
}

/**
 * Circles in a row on one baseline inside `box`, the biggest `box.h`-limited. Linear: a diameter is proportional to its
 * size (the smallest never under `minR`). Log: radii step evenly with the logarithm of the size from `minR` to the biggest,
 * so a cell and a grain of sand can share a screen. Ordered as given.
 */
export function scalePlan(items: readonly { readonly label: string; readonly base: number; readonly text: string }[], box: CardBox, minR: number): { readonly log: boolean; readonly marks: readonly ScaleMark[] } {
  const bases = items.map((m) => m.base);
  const log = scaleUsesLog(bases);
  const gap = box.w * 0.04;
  const maxByWidth = (box.w - gap * (items.length - 1)) / 2 / items.length;
  const maxR = Math.max(minR * 1.5, Math.min(box.h / 2, maxByWidth * 1.4));
  const top = Math.max(...bases);
  const bottom = Math.min(...bases);
  const radius = (b: number) => {
    if (top === bottom) return maxR;
    const t = log ? Math.log(b / bottom) / Math.log(top / bottom) : b / top;
    return Math.max(minR, log ? minR + (maxR - minR) * t : maxR * t);
  };
  const radii = items.map((m) => radius(m.base));
  const used = radii.reduce((a, r) => a + r * 2, 0) + gap * (items.length - 1);
  let x = box.x + (box.w - used) / 2;
  // The biggest circle is centred in the box; every circle stands on the line its bottom makes.
  const baseline = box.y + box.h / 2 + maxR;
  return {
    log,
    marks: items.map((m, i) => {
      const r = radii[i]!;
      const mark: ScaleMark = { cx: x + r, cy: baseline - r, r, label: m.label, text: m.text };
      x += r * 2 + gap;
      return mark;
    }),
  };
}

export interface OrbitPoint {
  readonly x: number;
  readonly y: number;
}

export interface OrbitPlan {
  readonly centre: OrbitPoint;
  /** Concentric circles of the bodies' orbits (the path's own ellipse excluded). */
  readonly rings: readonly { readonly r: number; readonly label: string }[];
  /** The drawn path, in order from where the craft starts. */
  readonly path: readonly OrbitPoint[];
  /** Where each labelled body stands still: on its ring at a fixed angle. An ellipse's own body travels the path (the card's craft), so it is not here. */
  readonly bodies: readonly { readonly label: string; readonly x: number; readonly y: number }[];
}

/** A conic with a focus at the origin: radius at true anomaly `theta` for semi-latus `p` and eccentricity `e`. */
function conicRadius(p: number, e: number, theta: number): number {
  return p / (1 + e * Math.cos(theta));
}

/**
 * The geometry of an `orbit` card (a focus at the centre, perigee to the right):
 * - ellipse: the first body travels an ellipse of semi-major axis `radius` and the given eccentricity; the other bodies
 *   stand on circles of their own radius;
 * - transfer: the first and second bodies are circular orbits (inner and outer by radius) and the path is the half ellipse
 *   from the inner orbit's right side to the outer orbit's left side (a Hohmann arc: e = (r2 − r1) / (r2 + r1)).
 * Radii are only ratios: the widest extent is fitted to `fit` px.
 */
export function orbitPlan(spec: { readonly bodies: readonly { readonly label: string; readonly radius: number }[]; readonly path: "ellipse" | "transfer"; readonly eccentricity?: number }, centre: OrbitPoint, fit: number): OrbitPlan {
  const e = spec.path === "ellipse" ? spec.eccentricity ?? 0.5 : 0;
  const first = spec.bodies[0]!;
  let extent = Math.max(...spec.bodies.map((b) => b.radius));
  if (spec.path === "ellipse") extent = Math.max(extent, first.radius * (1 + e));
  const k = fit / extent;
  const at = (r: number, theta: number): OrbitPoint => ({ x: centre.x + r * Math.cos(theta), y: centre.y - r * Math.sin(theta) });
  const STEPS = 72;
  const path: OrbitPoint[] = [];
  const rings: { r: number; label: string }[] = [];
  const bodies: { label: string; x: number; y: number }[] = [];
  const ringAngles = [Math.PI * 0.62, Math.PI * 0.38, Math.PI * 1.25];
  if (spec.path === "transfer") {
    const [inner, outer] = [...spec.bodies].sort((a, b) => a.radius - b.radius) as [typeof first, typeof first];
    const r1 = inner.radius * k;
    const r2 = outer.radius * k;
    const ecc = (r2 - r1) / (r2 + r1);
    const p = r1 * (1 + ecc);
    for (let i = 0; i <= STEPS; i++) path.push(at(conicRadius(p, ecc, (Math.PI * i) / STEPS), (Math.PI * i) / STEPS));
    rings.push({ r: r1, label: inner.label }, { r: r2, label: outer.label });
    bodies.push({ label: inner.label, ...at(r1, Math.PI * 0.5) }, { label: outer.label, ...at(r2, Math.PI) });
  } else {
    const a = first.radius * k;
    const p = a * (1 - e * e);
    for (let i = 0; i <= STEPS; i++) path.push(at(conicRadius(p, e, (2 * Math.PI * i) / STEPS), (2 * Math.PI * i) / STEPS));
    spec.bodies.slice(1).forEach((b, i) => {
      rings.push({ r: b.radius * k, label: b.label });
      bodies.push({ label: b.label, ...at(b.radius * k, ringAngles[i % ringAngles.length]!) });
    });
  }
  return { centre, rings, path, bodies };
}

/** The point `t` (0..1) of the way along a polyline by its length. */
export function pointAlong(path: readonly OrbitPoint[], t: number): OrbitPoint {
  if (path.length === 1) return path[0]!;
  const lens = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
  const total = lens.reduce((a, b) => a + b, 0);
  let want = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (want <= lens[i]! || i === lens.length - 1) {
      const f = lens[i]! > 0 ? Math.min(1, want / lens[i]!) : 0;
      return { x: path[i]!.x + (path[i + 1]!.x - path[i]!.x) * f, y: path[i]!.y + (path[i + 1]!.y - path[i]!.y) * f };
    }
    want -= lens[i]!;
  }
  return path[path.length - 1]!;
}

/**
 * A hand-drawn line: the points joined with a small deterministic wobble (`seed` fixes it; never per frame), so the
 * axes and bars read as pen strokes like the rest of the studio's drawn look. SVG path data.
 */
export function wobblyPath(points: readonly OrbitPoint[], seed: number, amp: number): string {
  const jitter = (i: number, axis: number) => Math.sin(seed * 12.9898 + i * 78.233 + axis * 37.719) * amp;
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${(p.x + jitter(i, 0)).toFixed(1)} ${(p.y + jitter(i, 1)).toFixed(1)}`).join(" ");
}

/** A text label's place: `x`/`y` are the SVG text anchor point (y = baseline), `anchor` the text-anchor. */
export interface OrbitLabel {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly anchor: "start" | "middle" | "end";
  readonly size: number;
}

export interface LabelBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The box a label's lettering covers (condensed bold face: ~0.52 em a character, ascent 0.8 em, descent 0.25 em). */
export function labelBox(l: OrbitLabel): LabelBox {
  const w = l.text.length * l.size * 0.52;
  const x0 = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - w : l.x - w / 2;
  return { x0, y0: l.y - l.size * 0.8, x1: x0 + w, y1: l.y + l.size * 0.25 };
}

/** Overlapping area of two boxes (0 when they only touch or are apart). */
export function boxOverlap(a: LabelBox, b: LabelBox): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** A label set away from the centre of an orbit drawing, beside its mark, so it never lies across the orbit's own lines. */
export function outwardLabel(text: string, from: OrbitPoint, at: OrbitPoint, gap: number, size: number, u: number): OrbitLabel {
  const dx = at.x - from.x;
  const dy = at.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const anchor = nx < -0.5 ? "end" : nx > 0.5 ? "start" : "middle";
  return { text, x: at.x + nx * gap, y: at.y + ny * gap + 10 * u, anchor, size };
}

export interface OrbitLabelPlan {
  /** One label per standing body, in `plan.bodies` order. */
  readonly bodies: readonly OrbitLabel[];
  /** The travelling craft's label; null when it has no name or its name is already a body's label (never the same name twice). */
  readonly craft: OrbitLabel | null;
}

/**
 * Where every label of an orbit card stands for a craft at `craft`. Body labels go outward from the centre; the craft's label
 * tries outward first, then above, below, left and right of its mark, and takes the first place clear of every body label and
 * mark, the centre's mark and label and the frame (else the least covered one). The craft reaches its arc's end on top of the
 * target body (owner's still, 4 Dec 2026: "Apollo 13" drawn across "Moon"), so outward alone is not enough.
 * Pure: the same inputs give the same places on any frame.
 */
export function orbitLabels(
  plan: OrbitPlan,
  spec: { readonly center: string; readonly craft?: string; readonly path: "ellipse" | "transfer"; readonly bodies: readonly { readonly label: string }[] },
  craft: OrbitPoint,
  u: number,
  frame: { readonly w: number; readonly h: number },
): OrbitLabelPlan {
  const bodies = plan.bodies.map((b, i) =>
    outwardLabel(b.label, plan.centre, b, (i === 0 && spec.path === "transfer" ? 34 : 40) * u, 30, u),
  );
  const name = spec.craft ?? (spec.path === "ellipse" ? spec.bodies[0]?.label : undefined);
  const fold = (s: string) => s.trim().toLowerCase();
  if (!name || bodies.some((b) => fold(b.text) === fold(name))) return { bodies, craft: null };
  const size = 28;
  const pad = 4 * u;
  const disc = (c: OrbitPoint, r: number): LabelBox => ({ x0: c.x - r - pad, y0: c.y - r - pad, x1: c.x + r + pad, y1: c.y + r + pad });
  const grow = (b: LabelBox): LabelBox => ({ x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad });
  const obstacles: LabelBox[] = [
    ...bodies.map((b) => grow(labelBox(b))),
    ...plan.bodies.map((b, i) => disc(b, (i === 0 && spec.path === "transfer" ? 15 : 22) * u)),
    disc(plan.centre, 30 * u),
    grow(labelBox({ text: spec.center, x: plan.centre.x, y: plan.centre.y + 66 * u + 10 * u, anchor: "middle", size: 30 })),
    disc(craft, 17 * u),
  ];
  const near = 30 * u;
  const candidates: OrbitLabel[] = [
    outwardLabel(name, plan.centre, craft, 42 * u, size, u),
    { text: name, x: craft.x, y: craft.y - near - 2 * u, anchor: "middle", size },
    { text: name, x: craft.x, y: craft.y + near + 24 * u, anchor: "middle", size },
    { text: name, x: craft.x - near, y: craft.y + 10 * u, anchor: "end", size },
    { text: name, x: craft.x + near, y: craft.y + 10 * u, anchor: "start", size },
  ];
  const cost = (c: OrbitLabel): number => {
    const box = labelBox(c);
    const outside = Math.max(0, -box.x0) + Math.max(0, box.x1 - frame.w) + Math.max(0, -box.y0) + Math.max(0, box.y1 - frame.h);
    return obstacles.reduce((s, o) => s + boxOverlap(box, o), 0) + outside * 1000;
  };
  let best = candidates[0]!;
  let bestCost = cost(best);
  for (const c of candidates.slice(1)) {
    if (bestCost === 0) break;
    const k = cost(c);
    if (k < bestCost) {
      best = c;
      bestCost = k;
    }
  }
  return { bodies, craft: best };
}
