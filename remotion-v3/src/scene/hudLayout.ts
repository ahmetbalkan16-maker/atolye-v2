import type { V3GeoMap, V3TitleCard } from "../../../src/lib/v3/render/RenderPlanTypes";
import { type ArmyDots, armyDots, dottedKind } from "./unitCrowd";

/** A shot's title cards as the legend reads them: the place-and-date stamps stand in the top-left corner too. */
export type HudCards = readonly Pick<V3TitleCard, "text" | "subtext" | "start" | "end" | "style">[];

/**
 * Where a map's screen marks stand (MapMarks' StrengthBar and DateStamp), shared with MapView, which writes no map name
 * under them. Sizes are 1080p pixels, scaled by the frame's short side.
 */

/** The strength bar's width. */
export const BAR_W = 860;

/**
 * The bar's top: under the date stamp in a Short's narrow frame, where the two meet (the Kosovo march as a Short: the
 * second side's name "SERBS" ran under "June 1389").
 */
export const barTop = (W: number, H: number) => (W < H ? 240 : 66);

/**
 * The date plate's top: below YouTube's Shorts top bar (search, menu) in a vertical frame — owner, 27 Nov 2026, the
 * quality standard: "Shorts arayüzünün kapatabileceği alanlara önemli yazılar yerleştirilmemeli"; the Iran, Cajamarca and
 * Stalingrad Shorts' dates stood at 30–94 px, under the player's icons. A 16:9 frame keeps 30.
 */
export const dateTop = (W: number, H: number) => (W < H ? 150 : 30);

/** The date plate's width for a date's text. */
export const plateWidth = (text: string) => Math.max(150, text.length * 25 + 56);

/**
 * The marks' boxes on a frame of W×H (its own pixels): the date stamp's corner and, while it is on, the strength bar with
 * its names and numbers.
 */
export function hudBoxes(map: Pick<V3GeoMap, "dates" | "strength" | "units" | "unitStyle">, frame: number, W: number, H: number, cards?: HudCards): { x0: number; y0: number; x1: number; y1: number }[] {
  const marks = markBoxes(map, frame, W, H);
  const legend = dotLegend(map, frame, W, H, cards);
  return legend ? [...marks, { x0: legend.x0, y0: legend.y0, x1: legend.x1, y1: legend.y1 }] : marks;
}

/** The date stamp's and the strength bar's boxes (hudBoxes without the legend, which keeps clear of them). */
function markBoxes(map: Pick<V3GeoMap, "dates" | "strength">, frame: number, W: number, H: number, barFrom?: number): Box[] {
  const u = Math.min(W, H) / 1080;
  // `barFrom`: the bar's box whenever any of its entries is on from that frame on (the legend's one place), else now.
  const barOn = (map.strength ?? []).some((s) => (barFrom !== undefined ? s.end === undefined || s.end > barFrom : s.start <= frame && (s.end === undefined || frame < s.end)));
  return [
    ...(map.dates?.length ? [{ x0: W - 56 * u - plateWidth(map.dates.reduce((a, d) => (d.text.length > a.length ? d.text : a), "")) * u, y0: 0, x1: W, y1: (dateTop(W, H) + 80) * u }] : []),
    ...(barOn ? [{ x0: (W - BAR_W * u) / 2 - 12 * u, y0: 0, x1: (W + BAR_W * u) / 2 + 12 * u, y1: (barTop(W, H) + 84) * u }] : []),
  ];
}

/**
 * The place-and-date stamp's box on a W×H frame (TitleCard's top-left `yer_tarih`: left 60, top 80, padding 14/30, a 6 px
 * border, a 54 px title over a 30 px subtitle), with room for its shadow and its tilt as it drops in.
 */
export function stampBox(card: Pick<V3TitleCard, "text" | "subtext">, W: number, H: number): Box {
  const k = Math.min(W, H) / 1080;
  const textW = Math.max(card.text.length * 54 * 0.62, (card.subtext ?? "").length * 30 * 0.58);
  const textH = 54 + (card.subtext ? 4 + 30 * 1.33 : 0);
  return { x0: 52 * k, y0: 72 * k, x1: (60 + 2 * 36 + textW + 16) * k, y1: (80 + 2 * 20 + textH + 16) * k };
}

const armyCache = new WeakMap<object, ArmyDots>();
/** A dotted map's circles (unitCrowd.armyDots), once per map's units. */
export function armyDotsOf(map: Pick<V3GeoMap, "units" | "strength">): ArmyDots {
  const units = map.units ?? [];
  const hit = armyCache.get(units);
  if (hit) return hit;
  const out = armyDots(units, (map.strength ?? []).map((s) => ({ sides: s.sides.map((x) => ({ label: x.label, value: x.value })) })));
  armyCache.set(units, out);
  return out;
}

/** The legend's text size, row height and inner margin (1080p px). */
const LEGEND_FONT = 22;
const LEGEND_ROW = 32;
const LEGEND_PAD = 14;
/** How far apart a side's colour dots stand in its legend row (1080p px), and the scale row's neutral dot. */
export const LEGEND_DOT_STEP = 19;
export const LEGEND_SCALE_DOT = "#d8d2c4";

/** The legend's scale line in the narration's language ("= 1,000 men", "= 1.000 asker"). */
export function legendScaleText(menPerDot: number, language: "tr" | "en"): string {
  return language === "tr" ? `= ${menPerDot.toLocaleString("tr-TR")} asker` : `= ${menPerDot.toLocaleString("en-US")} men`;
}

/**
 * The dotted map's legend (owner, 13 Nov 2026: "her yuvarlak birlik 1000 askere denk gelsin"): a small plate in the top
 * left corner (in a Short below the player's top bar) — the date stamp holds the top right, the strength bar the top middle, the atlas corner the bottom left,
 * the captions the bottom middle — and below the strength bar where a narrow frame's bar reaches that corner. Its rows:
 * "● = 1,000 men" at the map's scale (only when some unit's men are written: estimated armies get no number), then each
 * side's colour and name. Shown from the first unit on; none on a block map. Sized for the longer of its two languages,
 * so the box MapView keeps names out of is the same in both. Its place is chosen once per map, clear of every mark it
 * will meet: the strength bar whenever any of its entries is on (a vertical Short's legend jumped as the bar came and
 * went), and the shot's place-and-date stamps (`cards`, TitleCard's top-left plate: "BAGHDAD · 1638" lay over it).
 */
export function dotLegend(map: Pick<V3GeoMap, "dates" | "strength" | "units" | "unitStyle">, frame: number, W: number, H: number, cards?: HudCards): (Box & { u: number; rows: { colors: string[]; side?: string }[]; menPerDot: number; scale: boolean; first: number }) | undefined {
  const units = map.units ?? [];
  if (map.unitStyle !== "nokta" || !units.some((u) => dottedKind(u.kind))) return undefined;
  const first = Math.min(...units.map((u) => u.steps[0]?.start ?? Infinity));
  if (!Number.isFinite(first) || frame < first) return undefined;
  const army = armyDotsOf(map);
  const scale = army.written.some(Boolean);
  // A side's every colour (Cannae: Hannibal's Gauls red, his Africans and horse olive), up to three dots before its name.
  const sides: { colors: string[]; side: string }[] = [];
  for (const u of units) {
    const s = sides.find((x) => x.side === u.side);
    if (!s) sides.push({ colors: [u.color], side: u.side });
    else if (!s.colors.includes(u.color) && s.colors.length < 3) s.colors.push(u.color);
  }
  const rows = [...(scale ? [{ colors: [LEGEND_SCALE_DOT] }] : []), ...sides.slice(0, 4)];
  const u = Math.min(W, H) / 1080;
  const width = (row: { colors: readonly string[]; side?: string }) => (row.colors.length - 1) * LEGEND_DOT_STEP + (row.side ?? "").length * LEGEND_FONT * 0.56;
  const scaleChars = scale ? Math.max(legendScaleText(army.menPerDot, "en").length, legendScaleText(army.menPerDot, "tr").length) * LEGEND_FONT * 0.56 : 0;
  const w = (LEGEND_PAD * 2 + 26 + Math.max(scaleChars, ...rows.map(width))) * u;
  const h = (LEGEND_PAD * 2 + rows.length * LEGEND_ROW - 6) * u;
  // A vertical frame's legend starts below the Shorts top bar, like the date plate (Gaugamela Short, 27 Nov 2026: at
  // 30 px the legend stood 88 % under the player's search bar).
  const top = dateTop(W, H) * u;
  let box: Box = { x0: 40 * u, y0: top, x1: 40 * u + w, y1: top + h };
  const stamps = (cards ?? []).filter((c) => c.style === "yer_tarih" && c.end > first).map((c) => stampBox(c, W, H));
  const marks = [...markBoxes(map, frame, W, H, first), ...stamps];
  const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  if (marks.some((m) => meets(box, m))) {
    const below = Math.max(...marks.filter((m) => m.x0 < box.x1 && box.x0 < m.x1).map((m) => m.y1)) + 14 * u;
    box = { ...box, y0: below, y1: below + h };
  }
  return { ...box, u, rows, menPerDot: army.menPerDot, scale, first };
}

/**
 * A map badge's size round its place, in screen px at 1080p (multiply by the map's k): half its width and how far it
 * reaches up from the place. Relief: the portrait ring over a parchment scroll as wide as the name, a point down to
 * the place; cartoon: the ring with the name plate on top. (src/lib/v3/maps/CloseLabels.badgeBox is the same shape,
 * with room for the talking swell.)
 */
export function badgeExtent(label: string, relief: boolean): { half: number; up: number } {
  return relief ? { half: Math.max(49, (label.length * 11.5 + 34) / 2 + 12), up: 131 } : { half: Math.max(54, label.length * 9 + 18), up: 175 };
}

/**
 * Where a map badge stands so the frame shows it whole (Zanzibar Short, 3 Nov 2026: in the vertical window "Sultan
 * Khalid bin Barghash" stood 310 px past the right edge, "Rawson" cut on the left): slid in from an edge (`dx`, `dy`,
 * world px) while its place is in view — its point still reaches the place — and fading out (`alpha`) as its place
 * leaves the view, gone `fade` px past the edge. `half`/`up`: the badge's size in world px; `view`: the world the frame
 * shows; `margin`: room kept from the edge.
 */
export function badgeEdgeFit(
  at: { x: number; y: number },
  size: { half: number; up: number },
  view: { x0: number; y0: number; x1: number; y1: number },
  margin: number,
  fade: number,
): { dx: number; dy: number; alpha: number } {
  const outside = Math.max(view.x0 - at.x, at.x - view.x1, view.y0 - at.y, at.y - view.y1, 0);
  const alpha = Math.max(0, Math.min(1, 1 - outside / Math.max(1e-6, fade)));
  const lo = view.x0 + margin;
  const hi = view.x1 - margin;
  const dx = hi - lo < 2 * size.half ? (lo + hi) / 2 - at.x : at.x - size.half < lo ? lo - (at.x - size.half) : at.x + size.half > hi ? hi - (at.x + size.half) : 0;
  const dy = at.y - size.up < view.y0 + margin ? view.y0 + margin - (at.y - size.up) : 0;
  return { dx, dy, alpha };
}

export type Box = { x0: number; y0: number; x1: number; y1: number };
const boxOf =(at: { x: number; y: number }, size: { half: number; up: number }, d = { dx: 0, dy: 0 }): Box => ({ x0: at.x + d.dx - size.half, x1: at.x + d.dx + size.half, y0: at.y + d.dy - size.up, y1: at.y + d.dy });
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * All the badges on a map frame at once (badgeEdgeFit each), so a badge slid in from the edge never lands on another:
 * the Zanzibar remake (4 Nov 2026) slid Rawson's scroll, cut by the window's left edge, onto Khalid's beside it —
 * spaceBadges had set them apart, wider than a Short's window. Badges are settled in turn — the one speaking
 * (`priority`) first, then the least cut — and each keeps its slide unless it would land on one already settled; then
 * it stays and is gone as soon as the edge cuts into it (a tenth). Two half-cut, half-faded badges read worse than
 * one whole. `shown`: each badge's own visibility now (0 = not on the map). `view`: the world the frame shows, or each
 * badge's own (a tilted map shows a wider strip at its far rows: MapView's viewAt).
 */
export function badgeEdgeFits(
  badges: readonly { readonly at: { x: number; y: number }; readonly size: { half: number; up: number }; readonly shown: number; readonly priority?: number }[],
  views: Box | readonly Box[],
  margin: number,
  fade: number,
): { dx: number; dy: number; alpha: number }[] {
  const viewOf = (i: number): Box => (Array.isArray(views) ? (views as readonly Box[])[i]! : (views as Box));
  const first = badges.map((b, i) => badgeEdgeFit(b.at, b.size, viewOf(i), margin, fade));
  const cutOf = (i: number) => {
    const own = boxOf(badges[i]!.at, badges[i]!.size);
    const view = viewOf(i);
    return Math.max(0, view.x0 - own.x0, own.x1 - view.x1, view.y0 - own.y0) / Math.max(1e-6, 2 * badges[i]!.size.half);
  };
  const order = badges.map((_, i) => i).sort((a, b) => (badges[b]!.priority ?? 0) - (badges[a]!.priority ?? 0) || cutOf(a) - cutOf(b) || a - b);
  const settled: Box[] = [];
  const out: { dx: number; dy: number; alpha: number }[] = badges.map(() => ({ dx: 0, dy: 0, alpha: 0 }));
  for (const i of order) {
    const b = badges[i]!;
    const f = first[i]!;
    const slid = boxOf(b.at, b.size, f);
    const fits = (!f.dx && !f.dy) || !settled.some((s) => meets(slid, s));
    const r = fits ? f : { dx: 0, dy: 0, alpha: f.alpha * Math.max(0, 1 - cutOf(i) * 10) };
    out[i] = r;
    if (b.shown > 0 && r.alpha > 0) settled.push(boxOf(b.at, b.size, r));
  }
  return out;
}

/**
 * Where a label on a battle map stands so it is read whole (Waterloo Short, 6 Nov 2026: "French infantry" stood 173 px
 * and "French cavalry" 309 px past the left edge, "Prussian infantry" lay wholly inside Blücher's badge, "74,326 men"
 * under the date stamp, "BATTLE OF WATERLOO" cut by the left edge as the camera moved on): slid inside the view, then,
 * when it lands on a badge, a screen mark or a label settled before it (`avoid`), moved the shortest way — above, below
 * or beside a box it meets — to a place in the view free of all of them. With no such place within `reach` it fades out
 * rather than print over them; it fades too as what it names (`anchor`) leaves the view, gone `fade` past the edge.
 * World px: `at` the label's centre, `half` its half size, `margin` room kept from the edge.
 */
export function labelSpot(
  at: { x: number; y: number },
  half: { x: number; y: number },
  anchor: { x: number; y: number },
  view: Box,
  avoid: readonly Box[],
  o: { readonly margin: number; readonly fade: number; readonly reach: number },
): { x: number; y: number; alpha: number } {
  const outside = Math.max(view.x0 - anchor.x, anchor.x - view.x1, view.y0 - anchor.y, anchor.y - view.y1, 0);
  const alpha = Math.max(0, Math.min(1, 1 - outside / Math.max(1e-6, o.fade)));
  const lo = { x: view.x0 + o.margin, y: view.y0 + o.margin };
  const hi = { x: view.x1 - o.margin, y: view.y1 - o.margin };
  // Inside on one axis: centred when the view is narrower than the label.
  const into = (c: number, h: number, a: number, b: number) => (b - a < 2 * h ? (a + b) / 2 : Math.min(b - h, Math.max(a + h, c)));
  const start = { x: into(at.x, half.x, lo.x, hi.x), y: into(at.y, half.y, lo.y, hi.y) };
  const own = (p: { x: number; y: number }): Box => ({ x0: p.x - half.x, x1: p.x + half.x, y0: p.y - half.y, y1: p.y + half.y });
  const free = (p: { x: number; y: number }) => !avoid.some((b) => meets(own(p), b));
  if (free(start)) return { ...start, alpha };
  const fits = (p: { x: number; y: number }) => p.x - half.x >= lo.x - 0.5 && p.x + half.x <= hi.x + 0.5 && p.y - half.y >= lo.y - 0.5 && p.y + half.y <= hi.y + 0.5;
  const gap = half.y * 0.25;
  const tries = avoid.flatMap((b) => [
    { x: start.x, y: b.y0 - half.y - gap },
    { x: start.x, y: b.y1 + half.y + gap },
    { x: b.x0 - half.x - gap, y: start.y },
    { x: b.x1 + half.x + gap, y: start.y },
  ]);
  let best: { x: number; y: number } | undefined;
  let bestD = Infinity;
  for (const p of tries) {
    const d = Math.hypot(p.x - start.x, p.y - start.y);
    if (d < bestD && d <= o.reach && fits(p) && free(p)) [best, bestD] = [p, d];
  }
  return best ? { ...best, alpha } : { ...start, alpha: 0 };
}

/**
 * How far a map name gives way to a speaker's words over it (Eiffel Tower Short, 30 Nov 2026: at 14 s Lustig's words
 * were printed over a name on the map, "okunabilirlik çok kötü"): the most shown (`alpha`) of the words' boxes covering
 * more than a tenth of the name's box, the share a badge needs to hide a name (MapView's nameShown). 0: the name stays.
 */
export function wordsCover(name: Box, words: readonly (Box & { readonly alpha: number })[]): number {
  const area = (name.x1 - name.x0) * (name.y1 - name.y0);
  if (area <= 0) return 0;
  let give = 0;
  for (const w of words) {
    const ox = Math.max(0, Math.min(name.x1, w.x1) - Math.max(name.x0, w.x0));
    const oy = Math.max(0, Math.min(name.y1, w.y1) - Math.max(name.y0, w.y0));
    if ((ox * oy) / area > 0.1) give = Math.max(give, Math.min(1, Math.max(0, w.alpha)));
  }
  return give;
}

/**
 * Where a place's name on the close map stands so the frame never cuts it (Constantinople Short, 20 Nov 2026: "OTTOMAN
 * CAMP" stood 18 px past the left edge at 27–28 s while the camera held the land wall): a name wholly inside the view,
 * `margin` from its edges, stays exactly where placeCloseLabels put it; one the edge cuts slides in (labelSpot, off the
 * screen marks in `avoid`, faded where no free place is near) and fades as what it names (`anchor`) leaves the view —
 * from where the name's own distance from its mark no longer keeps it in (so it never jumps), gone `fade` further out.
 * World px, like labelSpot.
 */
export function nameInFrame(
  at: { x: number; y: number },
  half: { x: number; y: number },
  anchor: { x: number; y: number },
  view: Box,
  avoid: readonly Box[],
  o: { readonly margin: number; readonly fade: number },
): { x: number; y: number; alpha: number } {
  const m = o.margin;
  if (at.x - half.x >= view.x0 + m && at.x + half.x <= view.x1 - m && at.y - half.y >= view.y0 + m && at.y + half.y <= view.y1 - m) return { x: at.x, y: at.y, alpha: 1 };
  const spot = labelSpot(at, half, at, view, avoid, { margin: m, fade: Number.MAX_VALUE, reach: half.y * 6 });
  const outside = Math.max(view.x0 - anchor.x, anchor.x - view.x1, view.y0 - anchor.y, anchor.y - view.y1, 0);
  const leaving = Math.max(0, outside - Math.hypot(at.x - anchor.x, at.y - anchor.y));
  return { x: spot.x, y: spot.y, alpha: spot.alpha * Math.max(0, Math.min(1, 1 - leaving / Math.max(1e-6, o.fade))) };
}
