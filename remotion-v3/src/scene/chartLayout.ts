import type { V3InfoCard } from "../../../src/lib/v3/render/RenderPlanTypes";

/** Pure layout of an info card's chart (InfoCard draws it; the smoke test checks it without Remotion). */

type Node = NonNullable<V3InfoCard["nodes"]>[number];

/** Where each chart box goes: levels down the screen, each subtree as wide as its leaves, centred over its children. */
export function chartLayout(nodes: readonly Node[], W: number, top: number, bottom: number): { x: number; y: number; w: number; level: number }[] {
  const level: number[] = nodes.map(() => 0);
  nodes.forEach((n, i) => (level[i] = n.parent !== undefined && n.parent < i ? level[n.parent]! + 1 : 0));
  const children = nodes.map((_, i) => nodes.flatMap((n, j) => (n.parent === i && j > i ? [j] : [])));
  const width: number[] = nodes.map(() => 1);
  for (let i = nodes.length - 1; i >= 0; i--) width[i] = Math.max(1, children[i]!.reduce((a, c) => a + width[c]!, 0), (nodes[i]!.castIds?.length ?? 0) > 2 ? 1.4 : 1);
  const roots = nodes.flatMap((n, i) => (n.parent === undefined || n.parent >= i ? [i] : []));
  const units = roots.reduce((a, r) => a + width[r]!, 0);
  const unit = Math.min(420, (W * 0.84) / Math.max(1, units));
  const levels = Math.max(...level) + 1;
  const step = levels > 1 ? Math.min(260, (bottom - top) / (levels - 1)) : 0;
  const out = nodes.map(() => ({ x: 0, y: 0, w: 0, level: 0 }));
  const place = (i: number, left: number) => {
    out[i] = { x: left + (width[i]! * unit) / 2, y: top + level[i]! * step, w: Math.min(unit - 26, Math.max(230, nodes[i]!.label.length * 21 + 60)), level: level[i]! };
    let l = left;
    for (const c of children[i]!) {
      place(c, l);
      l += width[c]! * unit;
    }
  };
  let left = (W - units * unit) / 2;
  for (const r of roots) {
    place(r, left);
    left += width[r]! * unit;
  }
  return out;
}

/** Condensed bold lettering is ~0.5 em a character (measured: 0.465 em for capitals, 0.395 em for a figure); the layout takes the safe side. */
const STRENGTH_CHAR_EM = 0.5;
/** Room kept between a row's name and its number. */
const STRENGTH_GAP = 28;
/** A row's lettering is never shrunk below this share of its size; past it the number goes on its own line. */
const STRENGTH_MIN_SCALE = 0.6;

export interface StrengthRow {
  /** Font sizes (before the frame's scale `u`) of the name and the number. */
  readonly labelSize: number;
  readonly countSize: number;
  /** The number stands on a line above the name: the two do not fit side by side even shrunk. */
  readonly stacked: boolean;
}

/**
 * The lettering of one "guc" row (name left, number right, over the bar) so the two texts never meet. The tulip Short
 * (4 Dec 2026, 1080 px wide): "Semper Augustus, 1637" (527 px) and "10,000 guilders" (379 px) in an 821 px row printed
 * 86 px over each other, reading "SEMPER AUGUSTUS, 110,000 guilders". `full` is the row's width in px; `u` the frame's scale.
 */
export function strengthRow(label: string, count: string, full: number, u: number, labelSize = 54, countSize = 64): StrengthRow {
  const need = (label.length * labelSize + count.length * countSize) * STRENGTH_CHAR_EM * u + STRENGTH_GAP * u;
  if (need <= full) return { labelSize, countSize, stacked: false };
  const k = (full - STRENGTH_GAP * u) / (need - STRENGTH_GAP * u);
  if (k >= STRENGTH_MIN_SCALE) return { labelSize: labelSize * k, countSize: countSize * k, stacked: false };
  // Stacked: each text alone in its own line, shrunk only as far as its own width needs.
  const alone = (text: string, size: number) => Math.min(size, full / Math.max(1, text.length * STRENGTH_CHAR_EM * u));
  return { labelSize: alone(label, labelSize), countSize: alone(count, countSize), stacked: true };
}
