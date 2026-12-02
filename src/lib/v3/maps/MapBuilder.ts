import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { CLOSE_MAP_MAX_KM, type MapVehicle, type SceneMap, type UnitFormation } from "../episode/EpisodeTypes";
import type { V3GeoMap, V3ReliefDetail, V3StrengthSide } from "../render/RenderPlanTypes";
import { type AdminUnit, assignUnits, coastEdges, dissolve, inOutline, loadAdminUnits, unitPolygons, unitsIn } from "./AdminUnits";
import { castleRing, castleStyleFor, kmBetween } from "./CastleShapes";
import { nameBox, placeCloseLabels } from "./CloseLabels";
import { narrateLegs, narrateMoves, type StepSource } from "./NarratedMoves";
import { isPolity } from "./HistoricalBorders";
import { LABEL_CHAR_W, labelLines } from "./LabelText";
import type { SideBadge } from "./MapSpeakers";
import { landOf, landUnit, nearestLand } from "./LandUnits";

/**
 * OverSimplified-style maps from Natural Earth (public domain) vector data: land, lakes and rivers of the view,
 * territories (real historical borders of the period from HistoricalBorders, modern countries by ISO code, or rough
 * lon/lat outlines the script draws — clipped to the coast so they look exact), cities, armies and arrows. Everything is projected here (equirectangular, x scaled by the cosine
 * of the centre latitude) into frame pixels and clipped to the view, so the renderer only draws SVG paths.
 */
export interface MapData {
  readonly land: Polygon[];
  readonly lakes: Polygon[];
  readonly rivers: Line[];
  readonly countries: ReadonlyMap<string, Polygon[]>;
  /** Historical borders by snapshot year → polity name (lower case) → polygons (HistoricalBorders). */
  readonly historical?: ReadonlyMap<number, ReadonlyMap<string, Polygon[]>>;
  /** Today's provinces the states are rebuilt from, for realistic borders (AdminUnits); absent: atlas outlines. */
  readonly admin?: readonly AdminUnit[];
  /** Named seas and gulfs (Natural Earth marine polygons, public domain) for the atlas-like sea names. */
  readonly seas?: readonly { readonly name: string; readonly nameTr?: string; readonly polys: Polygon[] }[];
  /** A close map's rivers with their widths (OpenStreetMap), drawn as water in place of the thin Natural Earth lines. */
  readonly wideRivers?: readonly { readonly line: readonly (readonly [number, number])[]; readonly km: number; readonly name?: string }[];
  /** The close map's water is OpenStreetMap's (its coast or rivers): a ship's route over land there is a haul. */
  readonly closeWater?: boolean;
}

/** The sea names file (Natural Earth 1:50m marine polygons; scripts/v3/il-sinirlari-hazirla.ts fetches it). */
export const SEAS_FILE = "ne_50m_geography_marine_polys.geojson";

type Ring = readonly (readonly [number, number])[];
export type Polygon = readonly Ring[];
type Line = Ring;

interface GeoJson {
  readonly features: readonly { readonly properties: Record<string, unknown>; readonly geometry: { readonly type: string; readonly coordinates: unknown } | null }[];
}

function polygonsOf(g: { type: string; coordinates: unknown } | null): Polygon[] {
  if (!g) return [];
  if (g.type === "Polygon") return [g.coordinates as Polygon];
  if (g.type === "MultiPolygon") return g.coordinates as Polygon[];
  return [];
}

function linesOf(g: { type: string; coordinates: unknown } | null): Line[] {
  if (!g) return [];
  if (g.type === "LineString") return [g.coordinates as Line];
  if (g.type === "MultiLineString") return g.coordinates as Line[];
  return [];
}

/**
 * The map data with a close map's own coast (OpenStreetMap) in place of Natural Earth's; its enclosed water and lakes
 * join the lakes, its rivers come with their widths.
 */
export function withCoast(data: MapData, coast: { readonly land: Polygon[]; readonly water: Polygon[]; readonly rivers?: MapData["wideRivers"]; readonly closeWater?: boolean } | undefined): MapData {
  if (!coast) return data;
  const base = coast.land.length ? { ...data, land: coast.land, lakes: [...coast.water, ...data.lakes], closeWater: coast.closeWater !== false } : coast.water.length ? { ...data, lakes: [...coast.water, ...data.lakes] } : data;
  return coast.rivers?.length ? { ...base, wideRivers: coast.rivers, closeWater: true } : base;
}


let cached: MapData | undefined;

/** Natural Earth 1:50m files from `dir` (ne_50m_land, _lakes, _rivers_lake_centerlines, _admin_0_countries). */
export async function loadMapData(dir: string): Promise<MapData> {
  if (cached) return cached;
  const read = async (n: string) => JSON.parse(await fs.readFile(path.join(dir, `${n}.geojson`), "utf8")) as GeoJson;
  const [land, lakes, rivers, countries] = await Promise.all([read("ne_50m_land"), read("ne_50m_lakes"), read("ne_50m_rivers_lake_centerlines"), read("ne_50m_admin_0_countries")]);
  const byIso = new Map<string, Polygon[]>();
  for (const f of countries.features) {
    for (const k of ["ISO_A3", "ADM0_A3", "ISO_A3_EH"]) {
      const iso = String(f.properties[k] ?? "");
      if (/^[A-Z]{3}$/.test(iso) && !byIso.has(iso)) byIso.set(iso, polygonsOf(f.geometry));
    }
  }
  const admin = await loadAdminUnits(dir);
  // Seas and gulfs a viewer knows (scale rank up to 5); oceans are too large to name on a regional map.
  const seas = existsSync(path.join(dir, SEAS_FILE))
    ? (await read(SEAS_FILE.replace(/\.geojson$/, ""))).features
        .filter((f) => ["sea", "gulf"].includes(String(f.properties.featurecla)) && Number(f.properties.scalerank ?? 9) <= 5)
        .map((f) => ({ name: String(f.properties.name ?? ""), ...(f.properties.name_tr ? { nameTr: String(f.properties.name_tr) } : {}), polys: polygonsOf(f.geometry) }))
    : undefined;
  cached = {
    ...(seas?.length ? { seas } : {}),
    land: land.features.flatMap((f) => polygonsOf(f.geometry)),
    lakes: lakes.features.flatMap((f) => polygonsOf(f.geometry)),
    rivers: rivers.features.filter((f) => Number(f.properties.scalerank ?? 9) <= 6).flatMap((f) => linesOf(f.geometry)),
    countries: byIso,
    ...(admin ? { admin } : {}),
  };
  return cached;
}

export interface MapView {
  readonly lon0: number;
  readonly lat0: number;
  /** Degrees of longitude and latitude the frame spans. */
  readonly spanLon: number;
  readonly spanLat: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The narrowest share of the writer's `genislik_km` a tall frame spans across its width (23 Nov 2026, the first native
 * vertical Short, Stalingrad: the writer's 1200 km across 607.5 px put Kalach and Stalingrad 35 px apart and their names
 * on each other — everything 3.2 times as crowded as on the 16:9 map). See tallWidthKm.
 */
export const TALL_MAP_SPAN = 9 / 16;
/** A tall map's marks keep this share of the frame's width clear on each side (a badge's ring and name reach ~70 px). */
const TALL_MARGIN = 0.14;

/**
 * How wide (km) a tall frame's first view is: wide enough for every mark the writer put on the map (cities, armies and
 * their roads, badges and their roads, arrows, battles, fires, white flags, unit steps, vehicles' routes) with
 * TALL_MARGIN on each side, measured from the map's centre — never narrower than TALL_MAP_SPAN of the writer's width
 * (marks 1.8 times closer than on a 16:9 map, not 3.2) and never wider than it (all a 16:9 map showed stays in). The
 * Stalingrad preview at a flat 9/16 cut Zhukov's badge and the north pincer at Serafimovich off the left edge.
 */
export function tallWidthKm(map: SceneMap): number {
  const g = map.genislik_km!;
  const [lon0] = map.merkez!;
  const kx = Math.max(0.2, Math.cos((map.merkez![1] * Math.PI) / 180));
  const pts: (readonly [number, number])[] = [
    ...(map.sehirler ?? []).map((c) => c.konum),
    ...(map.ordular ?? []).flatMap((a) => [a.konum, ...(a.yol ?? [])]),
    ...(map.rozetler ?? []).flatMap((r) => [r.konum, ...(r.yol ?? [])]),
    ...(map.oklar ?? []).flatMap((a) => a.noktalar),
    ...(map.savaslar ?? []).map((b) => b.konum),
    ...(map.teslim ?? []).map((t) => t.konum),
    ...(map.yanginlar ?? []).map((y) => y.konum),
    ...(map.birlikler ?? []).flatMap((u) => (u.yerler ?? []).flatMap((y): (readonly [number, number])[] => ("cephe" in y ? [...y.cephe] : "kume" in y ? [y.kume] : "kusatma" in y ? [y.kusatma] : []))),
    ...(map.araclar ?? []).flatMap((v) => (v.yol ?? []) as readonly (readonly [number, number])[]),
  ];
  const reach = Math.max(0, ...pts.map((p) => Math.abs(p[0] + 360 * Math.round((lon0 - p[0]) / 360) - lon0) * 111.32 * kx));
  const needed = (2 * reach) / (1 - 2 * TALL_MARGIN);
  return Math.min(g, Math.max(g * TALL_MAP_SPAN, needed));
}

/**
 * How much a Short's map pulse (Director.mapPulse: MAP_PULSE_ZOOM 1.2 on a ×1.035 hold) narrows the frame at its
 * closest; a tall camera stop keeps its marks inside that narrower frame (kept here, MapBuilder does not import Director).
 */
const TALL_PULSE_ZOOM = 1.25;
/** A badge's name plate reaches about this share of a tall frame's width each side of its pin ("Alexander the Great": ~0.47 of the width). */
const TALL_BADGE_HALF = 0.24;

/**
 * A tall frame's camera stop shifted (never zoomed) so the marks of its own line stay in the picture (owner, 27 Nov 2026,
 * the Gaugamela Short: "ne anlattığını göstermesi gerekiyor"; the writer's opening stop at 39.6° E, 1,012 km across the
 * vertical frame, put Alexander's and Darius' badges and the Gaugamela ring at its right edge, and the map's pulse cut
 * them off from 1 s to 12 s). The marks are the badges shown by the stop's line, the rings and battles of its lines, and —
 * when they fit too — the arrows and roads its lines draw; they must lie inside TALL_MARGIN of the pulsed frame (a badge's
 * plate: TALL_BADGE_HALF). The
 * smallest shift that does it is taken; marks too far apart for the stop keep the writer's centre. 16:9 frames are not
 * touched.
 */
export function tallKeyCentre(map: SceneMap, satir: number, next: number, view: MapView): [number, number] {
  const lon0 = view.lon0;
  const near = (p: readonly [number, number]): [number, number] => [p[0] + 360 * Math.round((lon0 - p[0]) / 360), p[1]];
  const inStop = (l: number | undefined) => (l ?? 0) >= satir && (l ?? 0) < next;
  const must: [number, number][] = [
    // A badge on a road is somewhere along it: only standing badges are held in the frame.
    ...(map.rozetler ?? []).flatMap((r) => ((r.satir ?? 0) < next && !r.yol?.length && r.konum ? [near(r.konum)] : [])),
    ...(map.vurgular ?? []).flatMap((v) => (inStop(v.satir) && v.konum ? [near(v.konum)] : [])),
    ...(map.savaslar ?? []).filter((b) => inStop(b.satir)).map((b) => near(b.konum)),
  ];
  const also: [number, number][] = [
    ...(map.oklar ?? []).filter((a) => inStop(a.satir)).flatMap((a) => a.noktalar.map(near)),
    ...(map.ordular ?? []).filter((a) => inStop(a.yol_satir ?? a.satir)).flatMap((a) => (a.yol ?? []).map(near)),
  ];
  const fit = (pts: [number, number][], margin: number): [number, number] | undefined => {
    const usable = view.spanLon * (0.5 / TALL_PULSE_ZOOM - margin);
    const usableLat = view.spanLat * (0.5 / TALL_PULSE_ZOOM - margin * (view.width / view.height));
    if (!pts.length) return [view.lon0, view.lat0];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [w, e, s, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (e - w > 2 * usable || n - s > 2 * usableLat) return undefined;
    // The smallest move: the centre clamped into the band where every mark is within reach.
    return [Math.min(Math.max(view.lon0, e - usable), w + usable), Math.min(Math.max(view.lat0, n - usableLat), s + usableLat)];
  };
  // Badges with their whole name plate; when the arrows and roads do not fit with them, the badges and rings alone.
  const margin = (map.rozetler ?? []).length ? TALL_BADGE_HALF : TALL_MARGIN;
  return fit([...must, ...also], margin) ?? fit(must, margin) ?? [view.lon0, view.lat0];
}

export function mapView(center: readonly [number, number], widthKm: number, width: number, height: number): MapView {
  const [lon0, lat0] = center;
  const kx = Math.max(0.2, Math.cos((lat0 * Math.PI) / 180));
  const spanLon = widthKm / (111.32 * kx);
  const spanLat = (spanLon * kx * height) / width;
  return { lon0, lat0, spanLon, spanLat, width, height };
}

export function project(v: MapView, lon: number, lat: number): [number, number] {
  return [((lon - v.lon0) / v.spanLon + 0.5) * v.width, (0.5 - (lat - v.lat0) / v.spanLat) * v.height];
}

/**
 * The whole turns of the globe (±360°) that bring a longitude nearest the view's centre: on a Pacific map Hawaii
 * (−158°) is drawn at 202° next to Japan. A shape moves as one, by its first point (Natural Earth cuts shapes at ±180).
 * On a map away from the 180th meridian it is always 0.
 */
export function shiftFor(v: Pick<MapView, "lon0">, lon: number): number {
  return 360 * Math.round((v.lon0 - lon) / 360) || 0;
}

/** A point projected on the copy of the globe nearest the view's centre. */
export function projectNear(v: MapView, lon: number, lat: number): [number, number] {
  return project(v, lon + shiftFor(v, lon), lat);
}

/** Sutherland–Hodgman clip of a closed ring to a rectangle (enough for land and territories in a frame). */
export function clipRing(ring: readonly (readonly [number, number])[], x0: number, y0: number, x1: number, y1: number): [number, number][] {
  let out: [number, number][] = ring.map((p) => [p[0], p[1]]);
  const edges: [(p: [number, number]) => boolean, (a: [number, number], b: [number, number]) => [number, number]][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i]!;
      const prev = input[(i + input.length - 1) % input.length]!;
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Projected, clipped polygons as one SVG path (even-odd holes kept). */
function polygonsPath(v: MapView, polys: readonly Polygon[]): string {
  const m = Math.max(v.width, v.height) * 0.1;
  const parts: string[] = [];
  for (const poly of polys) {
    const s = shiftFor(v, poly[0]?.[0]?.[0] ?? v.lon0);
    for (const ring of poly) {
      const clipped = clipRing(ring.map(([lon, lat]) => project(v, lon + s, lat)), -m, -m, v.width + m, v.height + m);
      if (clipped.length < 3) continue;
      // Drop points closer than half a pixel to the previous one.
      const pts: [number, number][] = [];
      for (const p of clipped) {
        const last = pts[pts.length - 1];
        if (!last || Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) > 0.5) pts.push(p);
      }
      if (pts.length >= 3) parts.push(`M${pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join("L")}Z`);
    }
  }
  return parts.join("");
}

function linesPath(v: MapView, lines: readonly Line[]): string {
  const parts: string[] = [];
  for (const line of lines) {
    let run: string[] = [];
    const s = shiftFor(v, line[0]?.[0] ?? v.lon0);
    for (const [lon, lat] of line) {
      const [x, y] = project(v, lon + s, lat);
      if (x < -50 || y < -50 || x > v.width + 50 || y > v.height + 50) {
        if (run.length > 1) parts.push(`M${run.join("L")}`);
        run = [];
        continue;
      }
      run.push(`${r1(x)} ${r1(y)}`);
    }
    if (run.length > 1) parts.push(`M${run.join("L")}`);
  }
  return parts.join("");
}

function insideRing(x: number, y: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export { labelLines };

/**
 * Where a state's name goes and how big: the area centre of its largest piece in view (a point inside it: for a
 * crescent the middle of its widest span through that centre), at a height that fits the piece — big for an empire,
 * small for a beylik, like the reference maps. The old anchor, the mean of the outline's points, could fall outside a
 * bent state. `zoom`: the first view's scale against the drawn world, `frameHeight`: the picture's (a moving map's
 * world is far taller) — sizes are for the screen. `clip`: the part of the world the name may go in (world px; the whole
 * world when absent — a tilted map's: framedBox).
 */
export function labelPoint(v: MapView, polys: readonly Polygon[], label: string, zoom = 1, frameHeight = v.height, clip?: Rect): { x: number; y: number; size: number; ring: readonly (readonly [number, number])[] } | undefined {
  let best: [number, number][] | undefined;
  let bestArea = 0;
  for (const poly of polys) {
    const s = shiftFor(v, poly[0]?.[0]?.[0] ?? v.lon0);
    const ring = clipRing((poly[0] ?? []).map(([lon, lat]) => project(v, lon + s, lat)), clip?.x0 ?? 0, clip?.y0 ?? 0, clip?.x1 ?? v.width, clip?.y1 ?? v.height);
    if (ring.length < 3) continue;
    let a = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x0, y0] = ring[i]!;
      const [x1, y1] = ring[(i + 1) % ring.length]!;
      a += x0 * y1 - x1 * y0;
    }
    if (Math.abs(a / 2) > bestArea) {
      bestArea = Math.abs(a / 2);
      best = ring;
    }
  }
  if (!best || bestArea < 1) return undefined;
  let cx = 0, cy = 0, a2 = 0;
  for (let i = 0; i < best.length; i++) {
    const [x0, y0] = best[i]!;
    const [x1, y1] = best[(i + 1) % best.length]!;
    const c = x0 * y1 - x1 * y0;
    a2 += c;
    cx += (x0 + x1) * c;
    cy += (y0 + y1) * c;
  }
  let x = cx / (3 * a2);
  const y = cy / (3 * a2);
  // The widest span of the piece along the centre's row: its middle when the centre falls outside, and the room the
  // name has across.
  const hits: number[] = [];
  for (let i = 0; i < best.length; i++) {
    const [x0, y0] = best[i]!;
    const [x1, y1] = best[(i + 1) % best.length]!;
    if (y0 > y !== y1 > y) hits.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
  }
  hits.sort((p, q) => p - q);
  let span: [number, number] | undefined;
  for (let i = 0; i + 1 < hits.length; i += 2) if (!span || hits[i + 1]! - hits[i]! > span[1] - span[0]) span = [hits[i]!, hits[i + 1]!];
  if (span && !insideRing(x, y, best)) x = (span[0] + span[1]) / 2;
  const across = ((span ? span[1] - span[0] : Math.sqrt(bestArea)) * zoom * 1080) / frameHeight;
  const lines = labelLines(label);
  const longest = Math.max(...lines.map((l) => l.length));
  // Condensed capitals are a little over half as wide as they are tall; the name takes at most 75% of the span. A bit
  // smaller than at first (owner, 21 Oct 2026: "biraz daha küçük"); placeStateLabels then fits it inside the state.
  const size = Math.round(Math.max(LABEL_MIN, Math.min(50, (Math.sqrt(bestArea) * zoom * 1080) / frameHeight / 6, (across * 0.75) / (longest * LABEL_CHAR_W))));
  return { x: r1(x), y: r1(y), size, ring: best };
}

/** The smallest state name (a condensed capital's width against its height: LABEL_CHAR_W). */
const LABEL_MIN = 20;

/**
 * Colours of the period's other states: strong and distinct like the reference maps (teal Byzantium, green Ottomans,
 * orange and pink beyliks, brown Serbia, purple Bulgaria), never the colour of a neighbour.
 */
export const STATE_COLOURS: readonly string[] = ["#3a9e9a", "#3fae3a", "#e07b24", "#9a6a34", "#7a64b8", "#d27fb0", "#a9be3a", "#8a9cbc", "#c9a227", "#b85450", "#4f86c6", "#6fa36b"];

type Box = { readonly west: number; readonly east: number; readonly south: number; readonly north: number };

function boxOf(polys: readonly Polygon[]): Box {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const p of polys)
    for (const [lon, lat] of p[0] ?? []) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  return { west, east, south, north };
}

const touches = (a: Box, b: Box, pad = 0) => a.west - pad <= b.east && b.west - pad <= a.east && a.south - pad <= b.north && b.south - pad <= a.north;
/** Whether two boxes meet on the globe (a box at 170° W meets a Pacific world running to 200°). */
export const touchesRound = (a: Box, b: Box) => [-360, 0, 360].some((d) => touches({ ...a, west: a.west + d, east: a.east + d }, b));

/**
 * The period's states in the world that the scene does not name: the reference maps colour every state's land, so the
 * named ones stand among their neighbours instead of on bare ground. Nameless (the atlas's own names are not always the
 * period's: "Seljuk Caliphate" in 1400), largest first, each in a colour no touching state has.
 */
export function backgroundStates(snapshot: ReadonlyMap<string, readonly Polygon[]>, world: Box, named: readonly { readonly name: string; readonly color: string; readonly polys: readonly Polygon[] }[], isPolity: (name: string) => boolean): { name: string; color: string; polys: readonly Polygon[] }[] {
  const skip = new Set(named.map((n) => n.name.toLowerCase()));
  const found = [...snapshot]
    .filter(([name, polys]) => !skip.has(name) && isPolity(name) && polys.length && touchesRound(boxOf(polys), world))
    .map(([name, polys]) => ({ name, polys, box: boxOf(polys) }))
    .sort((a, b) => (b.box.east - b.box.west) * (b.box.north - b.box.south) - (a.box.east - a.box.west) * (a.box.north - a.box.south));
  const placed: { box: Box; color: string }[] = named.map((n) => ({ box: boxOf(n.polys), color: n.color.toLowerCase() }));
  return found.map((s) => {
    const near = new Set(placed.filter((p) => touches(p.box, s.box, 0.5)).map((p) => p.color));
    let h = 0;
    for (let i = 0; i < s.name.length; i++) h = (h * 31 + s.name.charCodeAt(i)) >>> 0;
    const color = STATE_COLOURS.map((_, j) => STATE_COLOURS[(h + j) % STATE_COLOURS.length]!).find((c) => !near.has(c)) ?? STATE_COLOURS[h % STATE_COLOURS.length]!;
    placed.push({ box: s.box, color });
    return { name: s.name, color, polys: s.polys };
  });
}

/** Half the size of an army block with its name above it, in 1080p pixels (MapView draws 68×44 and the name 48 above). */
const ARMY_HALF_W = 40;
const ARMY_REACH_UP = 70;

/**
 * Keeps a map readable (the Rubicon map showed "CAESAR" twice and an army block on top of "Ariminum"): an arrow whose
 * label repeats an army's name loses its label, and an army standing on a city moves beside it — to the left, since
 * the city's name is written to its right, or above when the left is off the frame.
 */
export function declutterMap(m: V3GeoMap, height: number): V3GeoMap {
  const k = height / 1080;
  const armyNames = new Set(m.armies.map((a) => a.label.trim().toLowerCase()));
  const arrows = m.arrows.map((ar) => (ar.label && armyNames.has(ar.label.trim().toLowerCase()) ? { points: ar.points, color: ar.color, start: ar.start } : ar));
  // A city with a battle of its name on the same spot is written once, by the battle ("Pearl Harbor" twice on Oahu).
  const bare = (s: string) => s.replace(/\s*\d{3,4}\s*(BC|AD)?\s*$/i, "").replace(/^(battle|siege|attack) (of|on) /i, "").trim().toLowerCase();
  const cities = m.cities.filter((c) => !(m.battles ?? []).some((b) => bare(b.label) === bare(c.label) && Math.hypot(b.x - c.x, b.y - c.y) < 80 * k));
  const armies = m.armies.map((a) => {
    const city = cities.find((c) => Math.abs(c.x - a.x) < (ARMY_HALF_W + 30) * k && Math.abs(c.y - a.y) < 50 * k);
    if (!city) return a;
    const left = city.x - (ARMY_HALF_W + 40) * k;
    return left - ARMY_HALF_W * k >= 20 * k ? { ...a, x: r1(left), y: city.y } : { ...a, x: city.x, y: r1(Math.max(ARMY_REACH_UP * k, city.y - 90 * k)) };
  });
  return { ...m, cities, armies, arrows };
}

type Rect = { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Keeps every state's name inside the picture and off the marks near its spot (map still, 21 Oct 2026: "OTTOMAN
 * EMPIRE" covered Bursa, "KINGDOM OF HUNGARY" ran off the top under the crusaders' arrow): the name moves up or down a
 * little, then sideways, to the first place where it covers no city, badge, battle, arrow name or other state's name.
 * `px`: drawn pixels per 1080p screen pixel (MapView keeps names and marks at a constant screen size). `tall`: how much
 * more of the map an upright name takes up and down (TILT_BADGE_TALL on a tilted map, whose ground is foreshortened under
 * it; Gallipoli s4, 14 Nov 2026: "OTTOMAN EMPIRE", clear of Gallipoli's name on the flat map, sat on it once tilted).
 * `frame`: the stage the map is seen on, given for a native vertical Short's tall map (23 Nov 2026: the Stalingrad
 * preview's "NORTH PINCER", pushed 340 px aside by the badges and tanks round the arrow, stood outside the 607-px-wide
 * view and was cut at the frame's edge): an arrow's name then also keeps inside the camera's view when the arrow shows.
 */
export function placeStateLabels(m: V3GeoMap, width: number, height: number, px: number, inside?: readonly (readonly (readonly [number, number])[] | undefined)[], tall = 1, frame?: { readonly width: number; readonly height: number }): V3GeoMap {
  const cityMarks: Rect[] = m.cities.map((c) => ({ x0: c.x - 10 * px, y0: c.y - 16 * px, x1: c.x + (16 + c.label.length * 13) * px, y1: c.y + 16 * px }));
  // An arrow's name goes above the first point along it (middle first) where it covers no city ("CRUSADERS" sat on
  // "Belgrade" in the Nicopolis map trial).
  const arrowRect = (x: number, y: number, label: string) => ({ x0: x - label.length * 10 * px, y0: y - 22 * px, x1: x + label.length * 10 * px, y1: y + 22 * px });
  // Nor on a badge or under the words its speaker says over it, nor on the tokens standing while it shows (Kosovo 1389:
  // "Bayezid's counterattack" sat between the two fronts under the Serbian tokens, and "New management!" rose over it
  // from Bayezid's badge at the arrow's tail). The name's box is the one MapView writes (two lines on the relief map).
  const relief = Boolean(m.relief);
  const badgeTalk: Rect[] = (m.badges ?? []).flatMap((b) => b.path.slice(0, 1).concat(b.path.length > 1 ? [b.path[b.path.length - 1]!] : []).map((p) => ({ x0: p.x - 200 * px, y0: p.y - 240 * px, x1: p.x + 200 * px, y1: p.y + 6 * px })));
  const arrows = m.arrows.map((ar) => {
    if (!ar.label || ar.points.length < 2) return ar;
    // The camera's view when the arrow shows (the last key begun by then), on a stage given as `frame` (a tall map): the
    // name is sized for that view's zoom — not the first, widest one's — and a name cut off the frame is worse than one
    // over a badge or tokens.
    const key = frame && m.camera?.length ? ([...m.camera].reverse().find((k) => k.frame <= ar.start) ?? m.camera[0]!) : undefined;
    const view = key && frame ? { x0: key.x - frame.width / 2 / key.zoom, x1: key.x + frame.width / 2 / key.zoom, y0: key.y - frame.height / 2 / key.zoom, y1: key.y + frame.height / 2 / key.zoom } : undefined;
    const apx = key && frame ? frame.height / 1080 / key.zoom : px;
    const cities = apx === px ? cityMarks : m.cities.map((c) => ({ x0: c.x - 10 * apx, y0: c.y - 16 * apx, x1: c.x + (16 + c.label.length * 13) * apx, y1: c.y + 16 * apx }));
    const talks = apx === px ? badgeTalk : (m.badges ?? []).flatMap((b) => b.path.slice(0, 1).concat(b.path.length > 1 ? [b.path[b.path.length - 1]!] : []).map((p) => ({ x0: p.x - 200 * apx, y0: p.y - 240 * apx, x1: p.x + 200 * apx, y1: p.y + 6 * apx })));
    const box = nameBox(ar.label, ar.plan ? 28 : 32, relief);
    const boxAt = (s: XY): Rect => ({ x0: s.x - (box.w / 2) * apx, y0: s.y - (box.h / 2) * apx, x1: s.x + (box.w / 2) * apx, y1: s.y + (box.h / 2) * apx });
    const tokens: Rect[] = (m.units ?? []).flatMap((u) =>
      u.steps
        .filter((st, i) => (u.steps[i + 1]?.start ?? Infinity) > ar.start && (ar.end === undefined || st.start < ar.end))
        .flatMap((st) => st.points.map((p) => ({ x0: p.x - 34 * apx, y0: p.y - 34 * apx, x1: p.x + 34 * apx, y1: p.y + 34 * apx }))),
    );
    const fractions = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];
    // Above the line first, then below it; then to either side of it, further out each time (a north–south arrow's
    // "above" lies on the line itself), then past its two ends.
    const spots: XY[] = [-40, 40].flatMap((dy) => fractions.map((f) => ({ x: alongPoints(ar.points, f).x, y: alongPoints(ar.points, f).y + dy * apx })));
    for (const gap of [24, 120, 220, 320])
      for (const f of [0.5, 0.3, 0.7])
        for (const side of [1, -1]) {
          const [a, b] = [alongPoints(ar.points, Math.max(0, f - 0.05)), alongPoints(ar.points, Math.min(1, f + 0.05))];
          const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          const n = { x: (-(b.y - a.y) / len) * side, y: ((b.x - a.x) / len) * side };
          const ext = (Math.abs(n.x) * box.w) / 2 + (Math.abs(n.y) * box.h) / 2 + gap;
          const p = alongPoints(ar.points, f);
          spots.push({ x: p.x + n.x * ext * apx, y: p.y + n.y * ext * apx });
        }
    for (const [f, dir] of [[1, 1], [0, -1]] as const) {
      const [a, b] = [alongPoints(ar.points, f === 1 ? 0.95 : 0), alongPoints(ar.points, f === 1 ? 1 : 0.05)];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const t = { x: ((b.x - a.x) / len) * dir, y: ((b.y - a.y) / len) * dir };
      const ext = (Math.abs(t.x) * box.w) / 2 + (Math.abs(t.y) * box.h) / 2 + 40;
      const p = alongPoints(ar.points, f);
      spots.push({ x: p.x + t.x * ext * apx, y: p.y + t.y * ext * apx });
    }
    const hits = (r: Rect, marks: readonly Rect[]) => marks.reduce((a, q) => a + (overlaps(q, r) ? 1 : 0), 0);
    const outside = (r: Rect) => r.x0 < 0 || r.y0 < 0 || r.x1 > width || r.y1 > height;
    const offView = (r: Rect) => !!view && (r.x0 < view.x0 || r.x1 > view.x1 || r.y0 < view.y0 || r.y1 > view.y1);
    const cost = (s: XY, i: number) => {
      const r = boxAt(s);
      return i * 0.05 + hits(r, cities) * 30 + hits(r, talks) * 25 + hits(r, tokens) * 8 + (outside(r) ? 20 : 0) + (offView(r) ? 60 : 0);
    };
    const spot = spots.reduce((best, s, i) => (cost(s, i) < cost(best.s, best.i) ? { s, i } : best), { s: spots[0]!, i: 0 }).s;
    return { ...ar, labelX: r1(spot.x), labelY: r1(spot.y) };
  });
  const marks: Rect[] = [
    ...cityMarks,
    // A badge: the portrait with its name scroll under it stands up to 131 px above its place (MapView, relief map).
    ...(m.badges ?? []).flatMap((b) => (b.path[0] ? [{ x0: b.path[0].x - 75 * px, y0: b.path[0].y - 140 * px, x1: b.path[0].x + 75 * px, y1: b.path[0].y + 6 * px }] : [])),
    ...(m.battles ?? []).map((b) => ({ x0: b.x - (40 + b.label.length * 8) * px, y0: b.y - 92 * px, x1: b.x + (40 + b.label.length * 8) * px, y1: b.y + 50 * px })),
    ...arrows.flatMap((ar) => (ar.label && ar.labelX !== undefined && ar.labelY !== undefined ? [arrowRect(ar.labelX, ar.labelY, ar.label)] : [])),
    // A sea's spaced capitals: about one letter and a half of room per character.
    ...(m.seas ?? []).map((s) => ({ x0: s.x - (s.label.length * s.size * 0.52 * px), y0: s.y - s.size * 0.6 * px, x1: s.x + s.label.length * s.size * 0.52 * px, y1: s.y + s.size * 0.6 * px })),
  ];
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const placed: (Rect & { label: string })[] = [];
  const territories = m.territories.map((t, i) => {
    if (t.labelX === undefined || t.labelY === undefined || !t.label) return t;
    // A state that changes hands is written twice under one name (old colour out, new colour in): same place.
    const same = placed.find((p) => p.label === t.label);
    if (same) return { ...t, labelX: r1((same.x0 + same.x1) / 2), labelY: r1((same.y0 + same.y1) / 2) };
    const lines = labelLines(t.label.toLocaleUpperCase("en-US"));
    const ring = inside?.[i];
    const box = (x: number, y: number, size: number) => {
      const w = Math.max(...lines.map((l) => l.length)) * LABEL_CHAR_W * size * px;
      const h = lines.length * size * px * tall;
      return { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
    };
    // The whole name inside its own state (owner, 21 Oct 2026: "harita sınırına sığdır, başka ülkeye girmesin"): five
    // points along each of three rows of its box must lie in the state's outline.
    const fits = (r: Rect) => !ring || [0, 0.5, 1].every((fy) => [0, 0.25, 0.5, 0.75, 1].every((fx) => insideRing(r.x0 + (r.x1 - r.x0) * fx, r.y0 + (r.y1 - r.y0) * fy, ring)));
    // A place, moved into the picture (40 px from its edges) for this size.
    const placeAt = (x: number, y: number, size: number) => {
      const b = box(0, 0, size);
      const cx = clamp(x, b.x1 + 40 * px, width - b.x1 - 40 * px);
      const cy = clamp(y, b.y1 + 40 * px, height - b.y1 - 40 * px);
      return { x: cx, y: cy, size, r: box(cx, cy, size) };
    };
    const free = (r: Rect) => fits(r) && ![...marks, ...placed].some((o) => overlaps(o, r));
    // Places to try: the state's visual centre first, then a grid over the state nearest the centre first (without an
    // outline: a little up, down and sideways).
    const full = t.labelSize ?? 46;
    const spots: [number, number][] = [[t.labelX, t.labelY]];
    if (!ring) {
      const b = box(0, 0, full);
      const s = (b.y1 - b.y0) * 0.6;
      const w = (b.x1 - b.x0) * 0.45;
      spots.push(...([[0, s], [0, -s], [0, 2 * s], [0, -2 * s], [w, 0], [-w, 0], [w, s], [-w, s], [w, -s], [-w, -s]] as const).map(([dx, dy]): [number, number] => [t.labelX! + dx, t.labelY! + dy]));
    } else {
      const xs = ring.map((p) => p[0]);
      const ys = ring.map((p) => p[1]);
      const [gx0, gx1, gy0, gy1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const step = Math.max(8 * px, Math.min(gx1 - gx0, gy1 - gy0) / 14);
      const grid: [number, number][] = [];
      for (let gy = gy0; gy <= gy1; gy += step) for (let gx = gx0; gx <= gx1; gx += step) grid.push([gx, gy]);
      spots.push(...grid.sort((p, q) => Math.hypot(p[0] - t.labelX!, p[1] - t.labelY!) - Math.hypot(q[0] - t.labelX!, q[1] - t.labelY!)).slice(0, 220));
    }
    // Full size first, then smaller: the first size with a free place inside the state wins.
    const sizes = [...new Set([full, Math.round(full * 0.85), Math.round(full * 0.72), Math.round(full * 0.6), LABEL_MIN].map((s) => Math.max(LABEL_MIN, s)))];
    let spot: { x: number; y: number; size: number; r: Rect } | undefined;
    for (const size of sizes) {
      spot = spots.map(([x, y]) => placeAt(x, y, size)).find((c) => free(c.r));
      if (spot) break;
    }
    // Nowhere free inside (a sliver of a state at the frame's edge, an island with its town on its centre — the
    // Zanzibar Short, 4 Nov 2026: "ZANZIBAR (BRITISH OCCUPATION)" was written over "Zanzibar Town"): the smallest name
    // where it covers the fewest marks — inside the state first, else just beside it, nearest first — kept in the picture.
    if (!spot) {
      const size = ring ? LABEL_MIN : full;
      const b = box(0, 0, size);
      const [bw, bh] = [b.x1 - b.x0, b.y1 - b.y0];
      const beside: [number, number][] = [];
      for (let r = 1; r <= 4; r++) for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) beside.push([t.labelX + dx * r * bw * 0.6, t.labelY + dy * r * bh * 0.9]);
      const covers = (r: Rect) => [...marks, ...placed].reduce((a, o) => a + (overlaps(o, r) ? 1 : 0), 0);
      const tries = [...spots, ...beside].map(([x, y], i) => {
        const c = placeAt(x, y, size);
        return { c, cost: covers(c.r) * 100 + (fits(c.r) ? 0 : 10) + i * 0.01 };
      });
      spot = tries.reduce((best, x) => (x.cost < best.cost ? x : best)).c;
    }
    placed.push({ ...spot.r, label: t.label });
    return { ...t, labelX: r1(spot.x), labelY: r1(spot.y), ...(spot.size !== full ? { labelSize: spot.size } : {}) };
  });
  return { ...m, territories, arrows };
}

/**
 * How far apart two badges' places must be, across and up/down, so neither covers the other (world px at `k` = the
 * frame's px per world px): the boxes MapView draws (hudLayout.badgeExtent: the scroll's ends too, the relief or the
 * flat map's badge — remotion-v3 is not imported from the studio's modules), room for the speaker to swell (+14 %) and,
 * up and down, for its words over its ring (MapView's labelAvoid, ShotView's bubble ~120 px).
 */
export function badgeRoom(a: string, b: string, k: number, relief = true, tall = 1): { x: number; y: number } {
  const extent = (label: string) => (relief ? { half: Math.max(49, (label.length * 11.5 + 34) / 2 + 12), up: 131 } : { half: Math.max(54, label.length * 9 + 18), up: 175 });
  const [ea, eb] = [extent(a), extent(b)];
  return { x: (ea.half + eb.half + 0.14 * Math.max(ea.half, eb.half) + 16) * k, y: (Math.max(ea.up, eb.up) * 1.14 + 6 + 120) * k * tall };
}

/**
 * Badges never rest on each other (the Kosovo 1389 trial: Murad's badge marched to Pristina and stopped on Lazar's,
 * their names one over the other). Where two badges are on the map at the same time and their resting places (a route's
 * end, or where they stand) are closer than the badges and their name scrolls are wide — at the camera's zoom when the
 * later one arrives — the later one moves aside, away from the other. World pixels; `camera` as in V3GeoMap.
 *
 * Sizes are the boxes MapView draws (hudLayout.badgeExtent: the scroll's ends too, the relief or the flat map's badge),
 * with room for the one that speaks to swell (talkSwell, +14 %) and for its words over its ring when one stands below
 * another. The badges are settled in arrival order, each at the nearest place — beside or under/over one already there —
 * free of all of them: Guadalcanal (12 Nov 2026) set Callaghan's badge just wide enough from Abe's by the scroll alone,
 * then away from Scott's back towards Abe's, and the swollen speaker covered both (14 %, his words 32 % of Scott's).
 * `tall`: how much more of the map an upright badge and its words take up and down (TILT_BADGE_TALL on a tilted map,
 * whose ground is foreshortened under them; the Siege of Baghdad Short: one set over a speaker landed under his words).
 */
export function spaceBadges<B extends { readonly label: string; readonly start: number; readonly end?: number; readonly moveStart?: number; readonly path: readonly { readonly x: number; readonly y: number }[] }>(badges: readonly B[], camera: V3GeoMap["camera"], height: number, relief = true, tall = 1): B[] {
  const zoomAt = (frame: number) => (camera?.length ? ([...camera].reverse().find((c) => c.frame <= frame) ?? camera[0]!).zoom : 1);
  const out = badges.map((b) => ({ ...b, path: b.path.map((p) => ({ x: p.x, y: p.y })) }));
  const rest = (b: (typeof out)[number]) => b.path[b.path.length - 1];
  const arrives = (b: (typeof out)[number]) => (b.path.length > 1 ? (b.moveStart ?? b.start) : b.start);
  const order = out.map((_, i) => i).sort((a, b) => arrives(out[a]!) - arrives(out[b]!) || a - b);
  const settled: (typeof out)[number][] = [];
  for (const i of order) {
    const b = out[i]!;
    const pb = rest(b);
    if (!pb) continue;
    // The later arrival moves; its zoom then decides how big the badges are on the world.
    const k = height / 1080 / zoomAt(arrives(b));
    const others = settled.filter((a) => !((a.end ?? Infinity) <= b.start || (b.end ?? Infinity) <= a.start)).map((a) => ({ at: rest(a)!, ...badgeRoom(a.label, b.label, k, relief, tall) }));
    settled.push(b);
    // The tries stand exactly one room away; a hair of slack so float rounding never counts one as a clash (the Siege of
    // Baghdad Short tilted, 14 Nov 2026: 5211.5 + 653.27 − 5211.5 came out below 653.27, every try "clashed" and Bektash
    // Khan's badge stayed on Murad IV's).
    const clashes = (x: number, y: number) => others.filter((o) => Math.abs(x - o.at.x) < o.x - 1e-6 && Math.abs(y - o.at.y) < o.y - 1e-6).length;
    if (!clashes(pb.x, pb.y)) continue;
    const tries = [
      { x: pb.x, y: pb.y },
      ...others.flatMap((o) => [{ x: o.at.x - o.x, y: pb.y }, { x: o.at.x + o.x, y: pb.y }, { x: pb.x, y: o.at.y + o.y }, { x: pb.x, y: o.at.y - o.y }]),
    ].map((p) => ({ ...p, clash: clashes(p.x, p.y), d: Math.hypot(p.x - pb.x, p.y - pb.y) }));
    const best = tries.reduce((a, p) => (p.clash < a.clash || (p.clash === a.clash && p.d < a.d) ? p : a));
    // Rounded away from where it was, so the tenth never takes back the room it moved for.
    const away = (v: number, from: number) => (v === from ? v : (v > from ? Math.ceil(v * 10 - 1e-9) : Math.floor(v * 10 + 1e-9)) / 10);
    [pb.x, pb.y] = [away(best.x, pb.x), away(best.y, pb.y)];
  }
  return out as unknown as B[];
}

/**
 * A standing badge never rests on an army marker (Gallipoli, 10 Nov 2026: the writer put Hamilton's badge on the ANZAC
 * marker and Mustafa Kemal's on the 19th Division's, both at the army's own place — "ANZAC" was 100% under Hamilton's
 * scroll and "OTTOMAN 19TH DIVISION" 38% under Kemal's, and the retouch round could not move them; owner, 11 Nov 2026:
 * "bir daha yapmasın"). The commander stands beside the army instead — left, right or above its name, where the badge
 * meets the fewest other armies and badges, away from the nearest other army first. World px; sizes as MapView draws
 * them at the camera's zoom when the badge comes up (the marker: a token 84 px wide under its name, ~125 px tall; the
 * badge: hudLayout.badgeExtent). A travelling badge keeps its route.
 */
export function badgesBesideArmies<B extends { readonly label: string; readonly start: number; readonly end?: number; readonly path: readonly { readonly x: number; readonly y: number }[] }>(
  badges: readonly B[],
  armies: readonly { readonly x: number; readonly y: number; readonly label: string; readonly start: number; readonly path?: readonly { readonly x: number; readonly y: number }[] }[],
  camera: V3GeoMap["camera"],
  height: number,
): B[] {
  if (!armies.length) return [...badges];
  const zoomAt = (frame: number) => (camera?.length ? ([...camera].reverse().find((c) => c.frame <= frame) ?? camera[0]!).zoom : 1);
  // The marker's name breaks into two lines past ~14 letters (MapView.labelLines), at ~20 px a letter.
  const armyHalf = (label: string) => Math.max(42, (label.length > 14 ? Math.ceil(label.length / 2) + 2 : label.length) * 10.5 + 14);
  const badgeHalf = (label: string) => Math.max(49, (label.length * 11.5 + 34) / 2 + 12);
  const ARMY_UP = 130;
  const BADGE_UP = 131;
  type R = { x0: number; x1: number; y0: number; y1: number };
  const meets = (a: R, b: R) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const out = badges.map((b) => ({ ...b, path: b.path.map((p) => ({ x: p.x, y: p.y })) }));
  for (const b of out) {
    if (b.path.length !== 1) continue;
    const p = b.path[0]!;
    const k = height / 1080 / zoomAt(b.start);
    // Every army on the map while the badge is: where it stands and where its march ends.
    const marks = armies.flatMap((a) => (a.start < (b.end ?? Infinity) ? [{ x: a.x, y: a.y }, ...(a.path?.length ? [a.path[a.path.length - 1]!] : [])].map((q) => ({ ...q, half: armyHalf(a.label) * k, label: a.label })) : []));
    const armyBox = (m: (typeof marks)[number]): R => ({ x0: m.x - m.half, x1: m.x + m.half, y0: m.y - ARMY_UP * k, y1: m.y });
    const half = badgeHalf(b.label) * k;
    const boxAt = (q: { x: number; y: number }): R => ({ x0: q.x - half, x1: q.x + half, y0: q.y - BADGE_UP * k, y1: q.y });
    const others = out.filter((o) => o !== b && o.path.length && o.start < (b.end ?? Infinity) && b.start < (o.end ?? Infinity)).map((o) => boxAt(o.path[o.path.length - 1]!));
    // The army it stands on is the nearest of those it meets (two armies close together may both be under it).
    const hits = marks.filter((m) => meets(boxAt(p), armyBox(m))).sort((a, c) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(c.x - p.x, c.y - p.y));
    const on = hits[0];
    if (!on) continue;
    const gap = 12 * k;
    // Beside its own army first, then beside each other army it meets, then twice as far out.
    const tries = [...hits, ...hits].flatMap((m, j) => {
      const far = j >= hits.length ? 2 : 1;
      return [
        { x: m.x + far * (m.half + half + gap), y: p.y, rank: j },
        { x: m.x - far * (m.half + half + gap), y: p.y, rank: j },
        { x: p.x, y: m.y - far * (ARMY_UP * k + gap), rank: j + 0.5 },
      ];
    });
    // Away from the nearest other army first (the commander on his own side's outer flank).
    const rival = marks.filter((m) => m.label !== on.label).sort((a, c) => Math.hypot(a.x - on.x, a.y - on.y) - Math.hypot(c.x - on.x, c.y - on.y))[0];
    const away = (q: { x: number; y: number }) => (rival ? -Math.hypot(q.x - rival.x, q.y - rival.y) : 0);
    const cost = (q: { x: number; y: number; rank: number }) => marks.filter((m) => meets(boxAt(q), armyBox(m))).length * 100 + others.filter((o) => meets(boxAt(q), o)).length * 100 + q.rank + away(q) / 1e6;
    const best = tries.map((q) => ({ q, c: cost(q) })).sort((a, c) => a.c - c.c)[0]!;
    b.path = [{ x: r1(best.q.x), y: r1(best.q.y) }];
  }
  return out as unknown as B[];
}

/**
 * Two sides never stand on one line (the Kosovo 1389 trial: the writer put the Serbian and Ottoman fronts at the same
 * latitude, and the blocks of both armies made one jumbled row). On every line where two sides' formations are closer
 * than `minPx` (world px, their middles), they are pushed apart, half each — or the whole way for the side whose
 * formation begins on that line, when the other's is older — along the line between where they stood before (else north
 * for the first side). The fight still brings them together while the losses fall. Mutates `units`' points.
 */
export function separateFronts(units: { readonly steps: readonly { readonly start: number; readonly points: { x: number; y: number }[] }[] }[], minPx: number): void {
  const centre = (pts: readonly XY[]) => ({ x: pts.reduce((a, p) => a + p.x, 0) / Math.max(1, pts.length), y: pts.reduce((a, p) => a + p.y, 0) / Math.max(1, pts.length) });
  const at = (u: (typeof units)[number], frame: number) => {
    let k = -1;
    u.steps.forEach((s, i) => (s.start <= frame ? (k = i) : undefined));
    return k;
  };
  for (let a = 0; a < units.length; a++)
    for (let b = a + 1; b < units.length; b++) {
      const frames = [...new Set([...units[a]!.steps, ...units[b]!.steps].map((s) => s.start))].sort((x, y) => x - y);
      for (const f of frames) {
        const [ia, ib] = [at(units[a]!, f), at(units[b]!, f)];
        if (ia < 0 || ib < 0) continue;
        const [sa, sb] = [units[a]!.steps[ia]!, units[b]!.steps[ib]!];
        const [ca, cb] = [centre(sa.points), centre(sb.points)];
        const d = Math.hypot(ca.x - cb.x, ca.y - cb.y);
        if (d >= minPx) continue;
        // Which way apart: from where they stood before this line, else the way they stand now, else a north of b.
        const pa = ia > 0 ? centre(units[a]!.steps[ia - 1]!.points) : ca;
        const pb = ib > 0 ? centre(units[b]!.steps[ib - 1]!.points) : cb;
        let ux = pa.x - pb.x;
        let uy = pa.y - pb.y;
        if (Math.hypot(ux, uy) < 1e-6) [ux, uy] = [ca.x - cb.x, ca.y - cb.y];
        if (Math.hypot(ux, uy) < 1e-6) [ux, uy] = [0, -1];
        const len = Math.hypot(ux, uy);
        [ux, uy] = [ux / len, uy / len];
        const along = (ca.x - cb.x) * ux + (ca.y - cb.y) * uy;
        const push = minPx - along;
        if (push <= 0) continue;
        // A formation set on this very line moves; one standing from an earlier line stays put, and so does one that
        // holds on this line (its places are the line before's — NarratedMoves; pushed, it turned with the enemy).
        const holds = (u: (typeof units)[number], i: number) => i > 0 && (u.steps[i]!.points === u.steps[i - 1]!.points || u.steps[i]!.points.every((p, k) => p.x === u.steps[i - 1]!.points[k]?.x && p.y === u.steps[i - 1]!.points[k]?.y));
        const moveA = sa.start === f && !holds(units[a]!, ia);
        const moveB = sb.start === f && !holds(units[b]!, ib);
        const share = moveA && moveB ? 0.5 : 1;
        if (moveA) for (const p of sa.points) [p.x, p.y] = [r1(p.x + ux * push * share), r1(p.y + uy * push * share)];
        if (moveB) for (const p of sb.points) [p.x, p.y] = [r1(p.x - ux * push * share), r1(p.y - uy * push * share)];
      }
    }
}

/** The point a fraction of the way along a polyline (MapView's `along`, for placing names). */
function alongPoints(points: readonly { x: number; y: number }[], f: number): { x: number; y: number } {
  const seg = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let rest = Math.max(0, Math.min(1, f)) * seg.reduce((a, b) => a + b, 0);
  for (let i = 0; i < seg.length; i++) {
    if (rest <= seg[i]! || i === seg.length - 1) {
      const u = seg[i]! ? Math.min(1, rest / seg[i]!) : 1;
      return { x: points[i]!.x + (points[i + 1]!.x - points[i]!.x) * u, y: points[i]!.y + (points[i + 1]!.y - points[i]!.y) * u };
    }
    rest -= seg[i]!;
  }
  return points[points.length - 1]!;
}

/**
 * A map's names as boxes on the stage (px, at the map's own view — mapOnScreen for a camera stop): cities with their
 * labels, armies, state names, arrow heads and arrow names. What a character standing on the map must not cover.
 */
export function mapNameBoxes(m: V3GeoMap, height: number): { x0: number; x1: number; y: number }[] {
  const k = height / 1080;
  return [
    ...m.cities.map((c) => ({ x0: c.x - 12 * k, x1: c.x + (18 + c.label.length * 17) * k, y: c.y })),
    ...m.armies.map((a) => ({ x0: a.x - ARMY_HALF_W * k, x1: a.x + ARMY_HALF_W * k, y: a.y })),
    ...m.territories.flatMap((t) => (t.labelX !== undefined && t.labelY !== undefined ? [{ x0: t.labelX - t.label.length * 14 * k, x1: t.labelX + t.label.length * 14 * k, y: t.labelY }] : [])),
    ...m.arrows.flatMap((ar) => (ar.points.length ? [{ x0: ar.points[ar.points.length - 1]!.x - 20 * k, x1: ar.points[ar.points.length - 1]!.x + 20 * k, y: ar.points[ar.points.length - 1]!.y }] : [])),
    ...m.arrows.flatMap((ar) => (ar.label && ar.labelX !== undefined && ar.labelY !== undefined ? [{ x0: ar.labelX - ar.label.length * 10 * k, x1: ar.labelX + ar.label.length * 10 * k, y: ar.labelY }] : [])),
  ];
}

/**
 * Where a lone character stands on a map (stage x 0..1): the place that hides the fewest names, cities and armies
 * (the Rubicon map's character stood on "Rome"). The figure covers about a fifth of the width and the lower 60% of
 * the frame; the middle wins a tie.
 */
export function mapStageX(m: V3GeoMap, width: number, height: number): number {
  const k = height / 1080;
  const marks: { x0: number; x1: number; y: number }[] = [
    ...mapNameBoxes(m, height),
    // The living map's own marks (the Mongol test's Kublai stood on his badge and the fleet's name): badges where they
    // start and arrive, battles.
    ...(m.badges ?? []).flatMap((b) => [b.path[0], b.path[b.path.length - 1]].flatMap((p) => (p ? [{ x0: p.x - 70 * k, x1: p.x + 70 * k, y: p.y }] : []))),
    ...(m.battles ?? []).map((b) => ({ x0: b.x - 60 * k, x1: b.x + 60 * k, y: b.y })),
  ];
  const hidden = (x: number) => marks.filter((p) => p.y > height * 0.38 && p.x1 > (x - 0.11) * width && p.x0 < (x + 0.11) * width).length;
  let best = 0.5;
  for (const x of [0.5, 0.26, 0.74, 0.16, 0.84]) if (hidden(x) < hidden(best)) best = x;
  return best;
}

/**
 * A moving map's marks where they stand on the screen at `frame` (the camera stop reached by then), so a character on
 * the map can stand clear of them (mapStageX works on the screen).
 */
export function mapOnScreen(m: V3GeoMap, frame: number, width: number, height: number): V3GeoMap {
  if (!m.world || !m.camera?.length) return m;
  const key = [...m.camera].reverse().find((c) => c.frame <= frame) ?? m.camera[0]!;
  const s = (p: { readonly x: number; readonly y: number }) => ({ x: (p.x - key.x) * key.zoom + width / 2, y: (p.y - key.y) * key.zoom + height / 2 });
  const at = (x: number | undefined, y: number | undefined) => (x !== undefined && y !== undefined ? (({ x: sx, y: sy }) => ({ labelX: sx, labelY: sy }))(s({ x, y })) : {});
  return {
    ...m,
    cities: m.cities.map((c) => ({ ...c, ...s(c) })),
    armies: m.armies.map((a) => ({ ...a, ...s(a) })),
    arrows: m.arrows.map((a) => ({ ...a, points: a.points.map(s), ...at(a.labelX, a.labelY) })),
    territories: m.territories.map((t) => ({ ...t, ...at(t.labelX, t.labelY) })),
    ...(m.badges ? { badges: m.badges.map((b) => ({ ...b, path: b.path.map(s) })) } : {}),
    ...(m.battles ? { battles: m.battles.map((b) => ({ ...b, ...s(b) })) } : {}),
  };
}

/**
 * `sideBadges`: close-map speakers the writer gave no badge, placed at their side's tokens (MapSpeakers); `badgeLines`:
 * the lines each badged character speaks, so their badge stays in view for them.
 */
/** `lineEnd`: the frame a line ends (a glow lasts while its line is told). */
type GeoMapOptions = {
  readonly relief?: string;
  readonly reliefDetails?: readonly V3ReliefDetail[];
  readonly castName?: (id: string) => string | undefined;
  readonly language?: "tr" | "en";
  readonly era?: V3GeoMap["era"];
  readonly year?: number;
  readonly sideBadges?: readonly SideBadge[];
  readonly badgeLines?: ReadonlyMap<string, readonly number[]>;
  readonly lineEnd?: (index: number) => number | undefined;
  /** The scene's length in frames: a fight's losses fall inside it (fitLossDelaysS). */
  readonly sceneFrames?: number;
  readonly fps?: number;
  /**
   * The frame a scene's line says a word matching `word` (the first such word; the scene's other lines when its own
   * has none, nearest first), or undefined: map events land on the word that tells them.
   */
  readonly toldAt?: (index: number | undefined, word: RegExp) => number | undefined;
  /**
   * The world the scene's ground was cut for and the tilt, both from the writer's map (UnitFraming.groundOf; the map
   * given here carries the director's own camera stops too): the map is drawn on that world, so its relief lies under it.
   */
  readonly ground?: { readonly world: MapWorld; readonly tilt: number | undefined };
  /** What the plan put right on the writer's map (a land unit's tokens pulled out of the water), for the log. */
  readonly note?: (s: string) => void;
};

/**
 * Words that tell a map event, English and Turkish (owner's approved proposal, 2 Nov 2026: "anlatılan metinle senkronize
 * hareket"). The Zanzibar Short of 3 Nov 2026 told "the British ships open fire. The palace is hit. The royal yacht? Sunk"
 * in one line: the palace burned from the line's first frame, before a shot was fired, and the yacht went down 2.4 s in,
 * three seconds before "Sunk" — off the window too.
 */
// (\p{L}, not \w: a Turkish ending's "ı" is no \w — "batırıldı" slipped.)
export const TOLD_WORDS = {
  /** A ship, gun or unit lost. */
  kayip: /^(?:sunk|sink\p{L}*|sank|scuttl\p{L}*|wreck\p{L}*|destroy\p{L}*|blown|blew|lost|capsiz\p{L}*|bat(?:ı|ar|tı|ır)\p{L}*|yok\s?edil\p{L}*|parçala\p{L}*|kaybed\p{L}*)$/iu,
  /** Fire opened (a plane's: its torpedoes or bombs). */
  ates: /^(?:fire[sd]?|firing|torpedo\p{L}*|torpido\p{L}*|bombs?|bombed|bombing|shell\p{L}*|bombard\p{L}*|cannon\p{L}*|guns?|blast\p{L}*|ateş\p{L}*|bombala\p{L}*|döv\p{L}*|topa)$/iu,
  /**
   * A place hit and burning. "fire" alone is the guns' word ("open fire" came before "the palace is hit"); with the word
   * before it, it is the place's ("caught fire", "on fire", "set fire").
   */
  yangin: /^(?:hit|struck|burn\p{L}*|ablaze|flames?|blaze\p{L}*|explod\p{L}*|vurul\p{L}*|yan(?:ar|dı|ıyor|gın)\p{L}*|alev\p{L}*|tutuş\p{L}*|isabet\p{L}*|(?:caught|catch\p{L}*|on|set\p{L}*) fire)$/iu,
  /** A wall breached (the breach line's own words: "a breach", "the wall cracks", "gives way", "collapses"). */
  gedik: /^(?:breach\p{L}*|crack\p{L}*|crumbl\p{L}*|collaps\p{L}*|shatter\p{L}*|gedik\p{L}*|yıkıl\p{L}*|çök\p{L}*|(?:gives?|gave|giving) way|(?:walls?|gate) (?:breaks?|broke|falls?|fell|yields?|opens?|bursts?))$/iu,
  /**
   * A person killed: their badge's X (the Siege of Baghdad Short, 13 Nov 2026: Tayyar Mehmed Pasha was crossed out at
   * the first word of "… leads the charge — and is shot down", seven seconds early).
   */
  olum: /^(?:killed|kills?|slain|slays?|shot|dies|died|dead|death|falls|fell|fallen|perish\p{L}*|executed|beheaded|öl(?:dü|ür|üm)\p{L}*|şehit\p{L}*|can\s?verdi)$/iu,
} as const;

/** Seconds from a ship's or gun's first shot to the fire it starts where it aims. */
const FIRE_LANDS_S = 1;

/** The frame a told event starts: the word that tells it, else its line's start; never before `notBefore`. */
function toldStart(opts: GeoMapOptions, lineStart: (index: number | undefined, order: number) => number, index: number | undefined, order: number, word: RegExp, notBefore = 0): number {
  const at = opts.toldAt?.(index, word);
  return Math.max(notBefore, at ?? lineStart(index, order));
}

/**
 * What a side's number on the strength bar counts for (the bar's share): the middle of a range ("15,000–25,000" →
 * 20,000), a thousands group in either style ("1.000", "1,000", "80 000"), "2.5 million". Numbers far apart are a count
 * and a unit ("11 legions, 47,000 men"): the largest counts.
 */
export function strengthValue(count: string): number {
  const t = count.toLowerCase();
  const nums = [...t.matchAll(/\d[\d.,\s  ]*\d|\d/g)]
    .map((m) => {
      const raw = m[0].replace(/[\s  ]/g, "");
      // A separator followed by exactly three digits groups thousands; otherwise it is a decimal point ("2.5").
      return Number(/^\d{1,3}([.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, "") : raw.replace(",", "."));
    })
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) return 0;
  const mult = /\b(million|milyon)\b/.test(t) ? 1e6 : /\b(thousand|bin)\b/.test(t) ? 1e3 : 1;
  const base = Math.max(...nums) / Math.min(...nums) > 10 ? Math.max(...nums) : nums.reduce((a, b) => a + b, 0) / nums.length;
  return Math.round(base * mult);
}

/** How long a glow stays when its line's end is not known (seconds) — and at least, so it is seen. */
const GLOW_MIN_S = 3;

/**
 * The render map of a scene's geographic `harita` (needs `merkez` and `genislik_km`). Line indexes (`satir`) become
 * frames through `lineStart`, so a territory or an arrow appears when the narrator mentions it.
 */
export function buildGeoMap(
  map: SceneMap,
  data: MapData,
  width: number,
  height: number,
  lineStart: (index: number | undefined, order: number) => number,
  opts: GeoMapOptions = {},
): V3GeoMap {
  return placeCloseLabels(declutterMap(projectGeoMap(map, data, width, height, lineStart, opts), height), width, height);
}

/** A point `km` east and `north` km north of `c` (small distances; enough to lay tokens out round a place). */
function offsetKm(c: readonly [number, number], east: number, north: number): [number, number] {
  return [c[0] + east / (111.32 * Math.max(0.2, Math.cos((c[1] * Math.PI) / 180))), c[1] + north / 110.57];
}

/** A settlement's size when the script gives none (km across). */
const SETTLEMENT_KM = { sehir: 2.5, koy: 0.6, ordugah: 1.5 } as const;
/** Ground the script names, when it gives no size (km across). */
const GROUND_KM = { tepe: 1.5, orman: 1, tarla: 0.8 } as const;
/** At most this many houses or tents in a settlement (a big city is drawn a little sparser). */
const MAX_ITEMS = 520;

type XY = { x: number; y: number };

function hash01(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function inPolygonXY(p: XY, ring: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The point of a polyline nearest to `p`, the direction of the line there (radians), and the distance. */
export function nearestOnLine(line: readonly XY[], p: XY): { x: number; y: number; angle: number; d: number } {
  let best = { x: line[0]!.x, y: line[0]!.y, angle: 0, d: Infinity };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < best.d) best = { ...q, angle: Math.atan2(b.y - a.y, b.x - a.x), d };
  }
  return best;
}

/** Points every `gap` along a polyline (its ends included). */
function pointsAlong(line: readonly XY[], gap: number): XY[] {
  const out: XY[] = [line[0]!];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let s = gap - carry; s < len; s += gap) out.push({ x: r1(a.x + ((b.x - a.x) * s) / len), y: r1(a.y + ((b.y - a.y) * s) / len) });
    carry = (carry + len) % gap;
  }
  out.push(line[line.length - 1]!);
  return out;
}

/**
 * A formation's tokens ([lon, lat]) on dry land: each one on water moves to the nearest land within `maxKm` (one further
 * out stays). `pulled`: how many moved.
 */
export function pullAshore(points: readonly (readonly [number, number])[], onLand: (p: readonly [number, number]) => boolean, maxKm: number): { points: [number, number][]; pulled: number } {
  let pulled = 0;
  const out = points.map((p): [number, number] => {
    if (onLand(p)) return [p[0], p[1]];
    const q = nearestLand(p, onLand, maxKm);
    if (!q) return [p[0], p[1]];
    pulled++;
    return q;
  });
  return { points: out, pulled };
}

/** The share of a [lon, lat] line off the land (nine points along it, its ends included). */
export function wetShare(line: readonly (readonly [number, number])[], onLand: (p: readonly [number, number]) => boolean): number {
  if (!line.length) return 0;
  const pts = Array.from({ length: 9 }, (_, k) => alongLonLat(line, k / 8));
  return pts.filter((p) => !onLand(p)).length / pts.length;
}

/** At most this many fog banks on a map (each a soft gradient ellipse; fewer are enlarged to cover). */
const FOG_MAX_BANKS = 64;

/**
 * The close map's fog (SceneMap.sis) as soft banks in world pixels: long low ellipses laid in staggered rows over its
 * outline (the whole world when it gives none), each with a seed for its own drift (remotion-v3 MapFog). A bank about a
 * sixth of the map across, a third as tall; on a narrow outline smaller, so the fog keeps to it. Deterministic.
 */
export function fogPlan(sis: NonNullable<SceneMap["sis"]>, v: MapView, toPx: (p: readonly [number, number]) => XY, pxPerKm: number, widthKm: number, lineStart: (index: number | undefined, order: number) => number): NonNullable<V3GeoMap["fog"]> {
  const area = sis.alan && sis.alan.length >= 3 ? sis.alan.map((p) => toPx(p)) : [{ x: 0, y: 0 }, { x: v.width, y: 0 }, { x: v.width, y: v.height }, { x: 0, y: v.height }];
  const [x0, x1] = [Math.min(...area.map((p) => p.x)), Math.max(...area.map((p) => p.x))];
  const [y0, y1] = [Math.min(...area.map((p) => p.y)), Math.max(...area.map((p) => p.y))];
  let rx = Math.min(widthKm * 0.16 * pxPerKm, (x1 - x0) / 2.5);
  let ry = Math.min(rx * 0.38, (y1 - y0) / 2);
  const lay = () => {
    const out: { x: number; y: number; rx: number; ry: number; seed: number }[] = [];
    const [gx, gy] = [rx * 1.05, ry * 1.25];
    for (let row = 0, y = y0 + ry * 0.4; y <= y1 - ry * 0.2; row++, y += gy)
      for (let x = x0 + (row % 2 ? gx / 2 : 0) + rx * 0.3; x <= x1 - rx * 0.2; x += gx) {
        const seed = Math.round(hash01(out.length + row * 31 + 1) * 1000) / 1000;
        const p = { x: r1(x + (hash01(seed * 97) - 0.5) * gx * 0.35), y: r1(y + (hash01(seed * 53) - 0.5) * gy * 0.3) };
        if (inPolygonXY(p, area)) out.push({ ...p, rx: r1(rx * (0.8 + hash01(seed * 13) * 0.45)), ry: r1(ry * (0.8 + hash01(seed * 7) * 0.4)), seed });
      }
    return out;
  };
  let banks = lay();
  for (let k = 0; banks.length > FOG_MAX_BANKS && k < 6; k++) {
    rx *= 1.25;
    ry *= 1.25;
    banks = lay();
  }
  // An outline too thin for a row: one bank at its middle.
  if (!banks.length) banks = [{ x: r1((x0 + x1) / 2), y: r1((y0 + y1) / 2), rx: r1(Math.max(rx, (x1 - x0) / 2)), ry: r1(Math.max(ry, (y1 - y0) / 2)), seed: 0.5 }];
  return { start: sis.satir !== undefined ? lineStart(sis.satir, 0) : 0, ...(sis.bitis_satir !== undefined ? { end: lineStart(sis.bitis_satir, 0) } : {}), banks };
}

/**
 * The close battle map's ground features in world pixels (owner, 22 Oct 2026): the script's walls with towers and
 * gates, its settlements filled with houses or tents (on land only), its buildings, roads and named ground, and woods
 * and fields scattered over the rest of the land so the place reads like a painted battle map (hills come from the
 * real elevation under it). Deterministic: the same map is laid out the same way.
 */
export function closeGround(map: SceneMap, v: MapView, toPx: (p: readonly [number, number]) => XY, onLand: (p: [number, number]) => boolean, lineStart: (index: number | undefined, order: number) => number, year?: number, flat?: MapView): NonNullable<V3GeoMap["close"]> {
  const kmPerPx = (v.spanLon * 111.32 * Math.max(0.2, Math.cos((v.lat0 * Math.PI) / 180))) / v.width;
  const km = (n: number) => n / kmPerPx;
  // A house is ~120 m across, but never smaller than 9 px on the closest view.
  const unit = Math.round(Math.max(9, km(0.12)) * 10) / 10;
  // A wall's own size: about 45 m of stone and towers, never less than 9 px nor more than a house (on a 7 km map the
  // house-sized walls of the Belgrade trial were 120 m thick and buried the fortress under their towers).
  const wallUnit = Math.round(Math.min(unit, Math.max(9, km(0.045))) * 10) / 10;
  const lonLatOf = (p: XY): [number, number] => [v.lon0 - v.spanLon / 2 + (p.x / v.width) * v.spanLon, v.lat0 + v.spanLat / 2 - (p.y / v.height) * v.spanLat];
  const walls = (map.surlar ?? []).map((w, i) => {
    // A castle the preparer found no trace of is drawn in its period's manner round its centre.
    const points = (w.noktalar ?? (w.kale ? castleRing(w.kale.merkez, w.kale.km, w.kale.bicim ?? castleStyleFor(year)) : [])).map((p) => toPx(p));
    return {
      ...(w.ad ? { label: w.ad } : {}),
      points,
      // A tower every few hundred metres, at least half a dozen on a small castle; none on a short inner stretch (a
      // castle mapped in OSM is dozens of short pieces).
      towers: ((length) => (length < km(0.15) ? [] : pointsAlong(points, Math.min(unit * 5.5, Math.max(wallUnit * 4, length / 6)))))(points.slice(1).reduce((a, p, j) => a + Math.hypot(p.x - points[j]!.x, p.y - points[j]!.y), 0)),
      gates: (w.kapilar ?? []).map((g) => {
        const n = nearestOnLine(points, toPx(g));
        return { x: r1(n.x), y: r1(n.y), angle: Math.round(n.angle * 1000) / 1000 };
      }),
      ...(w.gedik ? { breach: { ...((n) => ({ x: r1(n.x), y: r1(n.y) }))(nearestOnLine(points, toPx(w.gedik.konum))), start: lineStart(w.gedik.satir, i) } } : {}),
    };
  });
  const settlements = (map.yerlesimler ?? []).map((s, i) => {
    const outline = s.noktalar && s.noktalar.length >= 3 ? s.noktalar.map((p) => toPx(p)) : undefined;
    const centre = outline ? { x: outline.reduce((a, p) => a + p.x, 0) / outline.length, y: outline.reduce((a, p) => a + p.y, 0) / outline.length } : toPx(s.konum!);
    const radius = km((s.km ?? SETTLEMENT_KM[s.tur]) / 2);
    // A walled town fills its walls: inside a closed ring, or on the town's side of an open wall (a land wall from sea
    // to sea), never spilling out past them.
    const walled = (p: XY) =>
      walls.every((w) => {
        if (w.points.length < 2) return true;
        const closed = w.points.length >= 4 && Math.hypot(w.points[0]!.x - w.points[w.points.length - 1]!.x, w.points[0]!.y - w.points[w.points.length - 1]!.y) < 1;
        if (closed) return !inPolygonXY(centre, w.points) || inPolygonXY(p, w.points);
        let crossings = 0;
        for (let j = 1; j < w.points.length; j++) if (segmentsCross(p, centre, w.points[j - 1]!, w.points[j]!)) crossings++;
        return crossings % 2 === 0;
      });
    const inside = (p: XY) => (outline ? inPolygonXY(p, outline) : Math.hypot(p.x - centre.x, p.y - centre.y) <= radius) && (!s.sur_ici || walled(p));
    const box = outline ? { x0: Math.min(...outline.map((p) => p.x)), x1: Math.max(...outline.map((p) => p.x)), y0: Math.min(...outline.map((p) => p.y)), y1: Math.max(...outline.map((p) => p.y)) } : { x0: centre.x - radius, x1: centre.x + radius, y0: centre.y - radius, y1: centre.y + radius };
    // Houses a little apart on a loose grid, tents further; a village is scattered, a camp in rows.
    const area = (box.x1 - box.x0) * (box.y1 - box.y0);
    const spacing = Math.max(unit * (s.tur === "ordugah" ? 2.3 : 1.55), Math.sqrt(area / MAX_ITEMS));
    const items: { x: number; y: number; angle: number; seed: number }[] = [];
    let n = 0;
    for (let y = box.y0 + spacing / 2; y < box.y1; y += spacing)
      for (let x = box.x0 + spacing / 2; x < box.x1; x += spacing) {
        const seed = i * 100_003 + n++;
        if (s.tur === "koy" && hash01(seed * 3) < 0.45) continue;
        const jitter = s.tur === "ordugah" ? 0.12 : 0.35;
        const p = { x: x + (hash01(seed) - 0.5) * spacing * jitter, y: y + (hash01(seed + 7) - 0.5) * spacing * jitter };
        if (!inside(p) || !onLand(lonLatOf(p))) continue;
        items.push({ x: r1(p.x), y: r1(p.y), angle: s.tur === "ordugah" ? 0 : Math.round((hash01(seed + 13) - 0.5) * 50), seed });
      }
    const drawn = { kind: s.tur, ...(s.ad ? { label: s.ad } : {}), x: r1(centre.x), y: r1(centre.y), start: s.satir !== undefined ? lineStart(s.satir, i) : 0, ...(s.yanma_satir !== undefined ? { burn: lineStart(s.yanma_satir, i) } : {}), items };
    return { drawn, x: centre.x, y: centre.y, inside, radius, outline };
  });
  // A coarse or unavailable shoreline must never put a named castle, church or tower in the sea. Explicit city outlines
  // are added to fallback land by MapGround; any remaining off-land structure is omitted rather than mislocated.
  const buildings = buildingsOnLand(map, onLand).map(({ building: b, index: i }) => ({ kind: b.tur, ...toPx(b.konum), ...(b.ad ? { label: b.ad } : {}), start: b.satir !== undefined ? lineStart(b.satir, i) : 0 }));
  const roads = (map.yollar ?? []).map((r, i) => windingRoad(r.noktalar.map((p) => toPx(p)), i + 1, unit * 2, (p) => onLand(lonLatOf(p))));
  const roadNames = (map.yollar ?? []).flatMap((r, i) => (r.ad ? [{ road: i, label: r.ad, angle: 0 }] : []));
  // A burning town catches fire where the walls broke (owner, 23 Oct 2026: "the fire should start at the breach and
  // spread"): the breach next to its houses, if there is one.
  const breaches = walls.flatMap((w) => (w.breach ? [w.breach] : []));
  const burnFrom = (items: readonly XY[]) => breaches.find((b) => items.some((it) => Math.hypot(it.x - b.x, it.y - b.y) < km(0.8)));
  // Woods and fields over the free land: none in a settlement, on a wall or a road, or under a building.
  const named = (map.arazi ?? []).map((g, i) => ({ kind: g.tur, ...toPx(g.konum), size: r1(km(g.km ?? GROUND_KM[g.tur])), seed: 9000 + i }));
  const free = (p: XY, margin: number) =>
    !settlements.some((s) => s.inside(p) || (s.outline ? nearestOnLine([...s.outline, s.outline[0]!], p).d < margin : Math.hypot(p.x - s.x, p.y - s.y) < s.radius + margin)) &&
    !walls.some((w) => nearestOnLine(w.points, p).d < margin * 1.5) &&
    !roads.some((r) => nearestOnLine(r, p).d < margin) &&
    !buildings.some((b) => Math.hypot(p.x - b.x, p.y - b.y) < margin * 2) &&
    !named.some((g) => Math.hypot(p.x - g.x, p.y - g.y) < g.size / 2 + margin);
  const cell = unit * 9;
  const scattered: NonNullable<V3GeoMap["close"]>["ground"][number][] = [];
  const scatter = (x: number, y: number, seed: number) => {
    const roll = hash01(seed * 5 + 1);
    const kind = roll < 0.3 ? "orman" : roll < 0.52 ? "tarla" : undefined;
    if (!kind) return;
    const p = { x: x + (hash01(seed) - 0.5) * cell * 0.7, y: y + (hash01(seed + 3) - 0.5) * cell * 0.7 };
    const size = unit * (kind === "orman" ? 3 + hash01(seed + 11) * 3 : 3.5 + hash01(seed + 11) * 2.5);
    if (!free(p, size * 0.6 + unit) || !onLand(lonLatOf(p))) return;
    scattered.push({ kind, x: r1(p.x), y: r1(p.y), size: r1(size), seed });
  };
  if (!flat) {
    let k = 0;
    for (let y = cell / 2; y < v.height; y += cell) for (let x = cell / 2; x < v.width; x += cell) scatter(x, y, k++);
  } else {
    // A tilted close map's world reaches past the flat one (mapWorld): the flat world's grid and seeds are kept, so its
    // woods and fields stand where they stood on the flat map, and the grid goes on round it with seeds of its own.
    const o = toPx([flat.lon0 - flat.spanLon / 2, flat.lat0 + flat.spanLat / 2]);
    let cols = 0;
    let rows = 0;
    for (let x = cell / 2; x < flat.width; x += cell) cols++;
    for (let y = cell / 2; y < flat.height; y += cell) rows++;
    for (let r = Math.floor((-o.y - cell / 2) / cell); o.y + cell / 2 + r * cell < v.height; r++)
      for (let c = Math.floor((-o.x - cell / 2) / cell); o.x + cell / 2 + c * cell < v.width; c++)
        scatter(o.x + cell / 2 + c * cell, o.y + cell / 2 + r * cell, r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : 100_000 + (r + 500) * 1000 + (c + 500));
  }
  return {
    unit,
    ...(wallUnit !== unit ? { wallUnit } : {}),
    ground: [...scattered, ...named],
    roads,
    ...(roadNames.length ? { roadNames } : {}),
    walls,
    settlements: settlements.map((s) => {
      const from = s.drawn.burn !== undefined ? burnFrom(s.drawn.items) : undefined;
      return from ? { ...s.drawn, burnFrom: { x: from.x, y: from.y } } : s.drawn;
    }),
    buildings,
  };
}

/**
 * A road as it runs over the land (owner, 23 Oct 2026, on the 1453 map: "what are those two straight lines?"): between
 * the script's points it bends gently — one or two long bends with a small wobble, about 7% of the stretch at most —
 * fading out at each point, so it still meets the gate it leads to. A bend that would leave the land stays straight.
 */
export function windingRoad(points: readonly XY[], seed: number, step: number, onLand: (p: XY) => boolean = () => true): XY[] {
  const out: XY[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.ceil(len / step);
    if (count < 4) {
      out.push(b);
      continue;
    }
    const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    const [p1, p2] = [hash01(seed * 7 + i) * Math.PI * 2, hash01(seed * 7 + i + 3) * Math.PI * 2];
    const bends = 1 + Math.floor(hash01(seed * 7 + i + 5) * 2);
    for (let j = 1; j < count; j++) {
      const t = j / count;
      const off = Math.sin(Math.PI * t) * len * (0.05 * Math.sin(Math.PI * bends * t + p1) + 0.018 * Math.sin(Math.PI * (bends * 2 + 3) * t + p2));
      const straight = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const bent = { x: straight.x + n.x * off, y: straight.y + n.y * off };
      const p = onLand(bent) ? bent : straight;
      out.push({ x: r1(p.x), y: r1(p.y) });
    }
    out.push(b);
  }
  return out;
}

/** Whether segment a–b crosses segment c–d. */
function segmentsCross(a: XY, b: XY, c: XY, d: XY): boolean {
  const side = (p: XY, q: XY, r: XY) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** A breach opens this long after its guns' first shot lands, at the earliest (seconds): the wall is seen to be hit first. */
const BREACH_AFTER_LAND_S = 0.4;
/** A breach opens at least this long (seconds) before its scene ends. */
const BREACH_SEEN_S = 1.5;
/** A breach told this long (seconds) before its guns fire is held back for them; one told earlier was the writer's own order. */
const BREACH_HELD_MAX_S = 6;
/** A breach opens this long (seconds) before the first token goes through it, so the gap is open when they set off. */
const BREACH_BEFORE_CROSS_S = 0.3;

/** When the siege's events are told (frames local to the shot): the narration's own timing for what the close map draws. */
export interface SiegeTold {
  /** When wall `wi`'s breach is told: its word ("a breach", "the wall cracks"), else its line. */
  readonly breachAt?: (wi: number) => number | undefined;
  /** When the first token sets off through wall `wi`'s breach (the narrated starts of NarratedMoves). */
  readonly crossAt?: (wi: number) => number | undefined;
  /** When settlement `si` is told burning: its word, else its line. */
  readonly burnAt?: (si: number) => number | undefined;
}

/**
 * A siege's events in the order the narration tells them (owner, 27 Nov 2026: "bunların hepsinin anlatılanla
 * konumlandırmaları … senkronize olacak"; "aynı anda değil, anlatılana göre"): the guns open fire on the word that tells
 * the bombardment (MapBuilder's `fireStart`), the wall breaks on the word or line that tells the breach — never before it,
 * never before the first shot of the guns aimed at it has landed (the Constantinople Short's wall opened 2 s before its
 * guns fired; a breach told ahead of its guns by more than BREACH_HELD_MAX_S is the writer's own order and stays) and never
 * after the first token set off through it (a gap that is shut while the column is in it) — and a town burns on the word
 * that tells its fire, from where the wall broke, no sooner than the wall opened. Tokens led through the breach
 * (throughBreach) were decided against the line's start, so every one of them sets off at or after the breach's frame.
 * Everything else is as the writer's lines put it. Pure.
 */
export function siegeAfterShots(close: NonNullable<V3GeoMap["close"]>, vehicles: NonNullable<V3GeoMap["vehicles"]>, fps: number, sceneFrames?: number, told: SiegeTold = {}): NonNullable<V3GeoMap["close"]> {
  const reach = Math.max(40, (close.wallUnit ?? close.unit) * 4);
  const walls = close.walls.map((w, wi) => {
    if (!w.breach) return w;
    const b = w.breach;
    const lands = vehicles.filter((v) => v.kind === "top" && v.target && v.fireStart !== undefined && Math.hypot(v.target.x - b.x, v.target.y - b.y) <= reach).map((v) => v.fireStart! + Math.round(FIRE_LANDS_S * fps));
    const land = lands.length ? Math.min(...lands) : undefined;
    const held = land !== undefined && land - b.start <= BREACH_HELD_MAX_S * fps ? land + Math.round(BREACH_AFTER_LAND_S * fps) : 0;
    let opens = Math.max(b.start, told.breachAt?.(wi) ?? 0, held);
    if (sceneFrames !== undefined) opens = Math.min(opens, Math.max(b.start, sceneFrames - Math.round(BREACH_SEEN_S * fps)));
    const cross = told.crossAt?.(wi);
    if (cross !== undefined) opens = Math.min(opens, Math.max(b.start, cross - Math.round(BREACH_BEFORE_CROSS_S * fps)));
    return opens === b.start ? w : { ...w, breach: { ...b, start: opens } };
  });
  const settlements = close.settlements.map((s, si) => {
    if (s.burn === undefined) return s;
    const wall = s.burnFrom ? walls.find((w) => w.breach && w.breach.x === s.burnFrom!.x && w.breach.y === s.burnFrom!.y) : undefined;
    const at = Math.max(s.burn, told.burnAt?.(si) ?? 0, wall?.breach?.start ?? 0);
    return at === s.burn ? s : { ...s, burn: at };
  });
  const moved = walls.some((w, i) => w !== close.walls[i]) || settlements.some((s, i) => s !== close.settlements[i]);
  return moved ? { ...close, walls, settlements } : close;
}

/**
 * Tokens that cross a wall to their next formation go through its breach, once it is open (owner's 1453 flow: "the
 * wall gives way at the gate and the city falls" — the tokens slid straight through the stone): the breach, and which
 * tokens pass it. A wall without an open breach is crossed as before. Only a token that goes on past the breach takes
 * it: one whose start or goal lies at the breach itself, so the breach is behind it (the Siege of Baghdad Short, 13 Nov
 * 2026: the storming column and the garrison lining the breach both overshot to it and turned back, ~175°, 72 px a
 * frame), slides straight — it is in the gap.
 */
export function throughBreach(from: readonly XY[], to: readonly XY[], start: number, walls: NonNullable<V3GeoMap["close"]>["walls"]): { via?: XY; through?: number[] } {
  for (const w of walls) {
    if (!w.breach || w.breach.start > start) continue;
    const via = { x: w.breach.x, y: w.breach.y };
    const through = to.flatMap((b, i) => {
      const a = from[Math.min(i, from.length - 1)];
      if (!a || !w.points.slice(1).some((p, j) => segmentsCross(a, b, w.points[j]!, p))) return [];
      return (via.x - a.x) * (b.x - via.x) + (via.y - a.y) * (b.y - via.y) > 0 ? [i] : [];
    });
    if (through.length) return { via, through };
  }
  return {};
}

/** The part of a polyline between two fractions of its length (a ship's route kept to the water). */
export function cutRoute(points: readonly XY[], from: number, to: number): XY[] {
  if (points.length < 2 || to <= from) return points.slice(0, 1).map((p) => ({ ...p }));
  const total = points.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
  const at = (f: number) => alongPoints(points, f);
  const out: XY[] = [at(from)];
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    run += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    const f = total ? run / total : 1;
    if (f > from && f < to) out.push({ ...points[i]! });
  }
  out.push(at(to));
  return out.map((p) => ({ x: r1(p.x), y: r1(p.y) }));
}

/** How near the water (km) a fleet's first point may stand and still put off from that shore. */
const SHORE_KM = 0.4;

/** The script's vehicles that float. */
const SHIPS = new Set(["gemi", "kadirga", "yelkenli", "denizalti"]);

/** A close map's badge moves off what it hides this far a step (px at 1080p in the map's widest view), up to three steps. */
export const BADGE_STEP_PX = 55;

/** A vehicle token's size at 1080p (remotion-v3 MapVehicles' SIZE). */
export const VEHICLE_TOKEN_PX = 30;

/**
 * How far (screen px at 1080p) a group of `count` vehicles reaches round its leader's point: MapVehicles draws the rest in
 * a wedge behind it, 1.5 tokens a row, two to a row, and each token is about 0.6 of its size across from its centre.
 */
export function shipReachPx(count: number): number {
  return VEHICLE_TOKEN_PX * (1.5 * Math.ceil((Math.max(1, count) - 1) / 2) + 0.6);
}

/** Named buildings are only renderable when their point falls on the map's final land mask. */
export function buildingsOnLand(map: SceneMap, onLand: (p: [number, number]) => boolean) {
  return (map.yapilar ?? []).flatMap((building, index) => onLand([building.konum[0], building.konum[1]]) ? [{ building, index }] : []);
}

/**
 * A map's land test (lon/lat) in view `v`: its land outside its lakes and — on the close map — outside OpenStreetMap's
 * wide rivers (Natural Earth's 1:50m rivers are a straight line a kilometre or two off at this scale: the Belgrade trial,
 * 23 Oct 2026, drew the Danube through the fields; they stay a thin line). Also the rivers' bands in `v`'s pixels.
 */
export function landTest(map: SceneMap, data: MapData, v: MapView): { onLand: (p: [number, number]) => boolean; riverBands: { pts: XY[]; half: number }[] } {
  const closeMap = map.genislik_km !== undefined && map.genislik_km <= CLOSE_MAP_MAX_KM;
  const toPx = (p: readonly [number, number]) => {
    const [x, y] = projectNear(v, p[0], p[1]);
    return { x: r1(x), y: r1(y) };
  };
  const pxPerKm = v.width / (v.spanLon * 111.32 * Math.max(0.2, Math.cos((v.lat0 * Math.PI) / 180)));
  const inWorld = (p: XY) => p.x > -v.width * 0.1 && p.x < v.width * 1.1 && p.y > -v.height * 0.1 && p.y < v.height * 1.1;
  const riverBands = closeMap
    ? (data.wideRivers ?? [])
        .map((r) => ({ pts: r.line.map((p) => toPx(p)), half: (r.km * pxPerKm) / 2 }))
        .filter((r) => r.pts.length >= 2 && r.pts.some(inWorld))
    : [];
  const onLand = (p: [number, number]) => inOutline(p[0], p[1], data.land) && !inOutline(p[0], p[1], data.lakes) && (!riverBands.length || !riverBands.some((r) => nearestOnLine(r.pts, toPx(p)).d < r.half));
  return { onLand, riverBands };
}

/**
 * Where a script's vehicles appear (lon/lat): a ship the writer set on land where the water is known (`knownWater`:
 * OpenStreetMap's coast or rivers on a close map) stands in the nearest water — within a few hundred metres to a few km,
 * by the map's width (Belgrade's trials: the Ottoman fleet "at Belgrade" drawn in the fields beside the Sava); further
 * inland the writer pointed at a place, and it is left there. A group of ships stands in a wedge round its leader
 * (MapVehicles), so it needs water that far round its point: the Taranto Short (11 Nov 2026) set three battleships at
 * the town's centre, the nearest water was a dock's mouth and two of the three hulls were drawn on the quay. Clear water
 * is sought first (a group already in clear water stays), the nearest water only when there is none. Planes that set
 * out on land to attack a ship come in over the water (seawardStart).
 */
export function shipStarts(map: SceneMap, onLand: (p: [number, number]) => boolean, knownWater: boolean, width: number): (readonly [number, number])[] {
  const floatKm = Math.max(1.5, (map.genislik_km ?? 0) * 0.08);
  const afloat = (p: readonly [number, number], count: number): readonly [number, number] => {
    const kx = 111.32 * Math.max(0.2, Math.cos((p[1] * Math.PI) / 180));
    const near = (q: readonly [number, number], km: number, a: number): [number, number] => [q[0] + (Math.cos(a) * km) / kx, q[1] + (Math.sin(a) * km) / 110.57];
    const clearKm = (shipReachPx(count) * (map.genislik_km ?? 0)) / Math.max(1, width);
    const clear = (q: [number, number]) => !onLand(q) && [0.5, 1].every((f) => Array.from({ length: 8 }, (_, j) => near(q, clearKm * f, (j * Math.PI) / 4)).every((o) => !onLand(o)));
    const land = onLand([p[0], p[1]]);
    if (!land && (count < 2 || clear([p[0], p[1]]))) return p;
    const step = floatKm / 15;
    let water: [number, number] | undefined;
    for (let r = step; r <= floatKm + 1e-9; r += step)
      for (let j = 0; j < 24; j++) {
        const q = near(p, r, (j * Math.PI) / 12);
        if (count >= 2 && clear(q)) return q;
        // A little past the shore, so the hull is on the water and not on the bank.
        if (!water && !onLand(q)) water = !onLand(near(p, r + step * 0.6, (j * Math.PI) / 12)) ? near(p, r + step * 0.6, (j * Math.PI) / 12) : q;
        if (water && count < 2) return water;
      }
    return land ? (water ?? p) : p;
  };
  const ships = (map.araclar ?? []).map((a) => (knownWater && SHIPS.has(a.tur) ? afloat(a.konum, Math.max(1, Math.min(6, Math.round(a.sayi ?? 1)))) : a.konum));
  return knownWater ? ships.map((s, i) => seawardStart(map, map.araclar![i]!, ships, onLand) ?? s) : ships;
}

/**
 * Where a plane raid on a close map whose water is known sets out (lon/lat), when the writer started it on land: a route
 * that attacks a ship (its end or "hedef" at one) or ends over the water comes in over the water, from the water nearest
 * its written start that is no nearer its end, a little past the shore (the Taranto Short, 11 Nov 2026: both waves of
 * torpedo planes took off from the town's streets). A start at a ship (the carrier) or at a place drawn on the map (the
 * airfield the story names) is kept, and so is one with no water within half the map's width: undefined then.
 */
export function seawardStart(map: SceneMap, a: MapVehicle, ships: readonly (readonly [number, number])[], onLand: (p: [number, number]) => boolean): readonly [number, number] | undefined {
  const way = a.yol ?? [];
  if (a.tur !== "ucak" || !way.length || !map.genislik_km || !onLand([a.konum[0], a.konum[1]])) return undefined;
  const kx = 111.32 * Math.max(0.2, Math.cos((a.konum[1] * Math.PI) / 180));
  const km = (p: readonly [number, number], q: readonly [number, number]) => Math.hypot((p[0] - q[0]) * kx, (p[1] - q[1]) * 110.57);
  const baseKm = Math.max(AT_SHIP_KM, map.genislik_km * 0.02);
  const atShip = (p: readonly [number, number]) => (map.araclar ?? []).some((o, oi) => SHIPS.has(o.tur) && (km(o.konum, p) < baseKm || km(ships[oi] ?? o.konum, p) < baseKm));
  if (atShip(a.konum) || (map.sehirler ?? []).some((c) => km(c.konum, a.konum) < baseKm)) return undefined;
  const end = atDrawnShip(map, ships)(way[way.length - 1]!);
  if (onLand([end[0], end[1]]) && !atShip(end) && !(a.hedef && atShip(a.hedef))) return undefined;
  const from = km(a.konum, end);
  const at = (r: number, j: number): [number, number] => [a.konum[0] + (Math.cos((j * Math.PI) / 12) * r) / kx, a.konum[1] + (Math.sin((j * Math.PI) / 12) * r) / 110.57];
  const reach = map.genislik_km / 2;
  const step = reach / 50;
  let nearest: [number, number] | undefined;
  for (let r = step; r <= reach + 1e-9; r += step)
    for (let j = 0; j < 24; j++) {
      const past = at(r + step * 0.6, j);
      if (onLand(at(r, j)) || onLand(past)) continue;
      if (km(past, end) >= from) return past;
      nearest ??= past;
    }
  return nearest;
}

/** One vehicle group as the plan carries it (V3GeoMap.vehicles[]). */
type VehiclePlan = NonNullable<V3GeoMap["vehicles"]>[number];

/**
 * The narrated vehicle groups (owner, 27 Nov 2026: "gemilerin sıralanması anlatıldığı şekilde gitmesi ve hareket etmesi",
 * then "aynı anda değil, anlatılana göre hareket edip konumlanacak"): a group's `dizilis` becomes its formation, its
 * `yerler` steps become legs (each from where the group will be: a new route, a turn, a new formation, other fire), and a
 * group with an `ad` or steps sets off, turns and fires on the word that names it (NarratedMoves.narrateLegs: the named
 * groups in the order told, the others after them; a group with nothing on a line holds). A map with none of the new
 * fields comes back as it was (the same objects).
 */
export function narratedVehicles(map: SceneMap, written: readonly VehiclePlan[], toPx: (p: readonly [number, number]) => XY, aimAt: (p: readonly [number, number]) => readonly [number, number], lineStart: (index: number | undefined, order: number) => number, opts: GeoMapOptions): VehiclePlan[] {
  const given = map.araclar ?? [];
  if (!given.some((a) => a.ad !== undefined || a.dizilis !== undefined || a.yerler?.length)) return [...written];
  const fps = opts.fps ?? 30;
  const same = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
  const plans = given.map((a, i) => {
    const w = written[i]!;
    let at: XY = w.path[w.path.length - 1]!;
    const legs: { line: number; ates: number; route: XY[]; moves: boolean; dizilis?: NonNullable<VehiclePlan["formation"]>; target?: XY }[] = [];
    [...(a.yerler ?? [])]
      .map((y, k) => ({ y, k }))
      .sort((p, q) => p.y.satir - q.y.satir || p.k - q.k)
      .forEach(({ y }) => {
        const pts = [...(y.konum ? [y.konum] : []), ...(y.yol ?? [])].map((p) => toPx(p));
        const route = [at, ...pts].filter((p, k, all) => k === 0 || !same(p, all[k - 1]!));
        const moves = route.length >= 2;
        if (!moves && !y.dizilis && !y.hedef) return;
        legs.push({ line: y.satir, ates: y.ates_satir ?? y.satir, route, moves, ...(y.dizilis ? { dizilis: y.dizilis } : {}), ...(y.hedef ? { target: toPx(aimAt(y.hedef)) } : {}) });
        if (moves) at = route[route.length - 1]!;
      });
    const narrated = a.ad !== undefined || legs.length > 0;
    return { a, w, legs, narrated };
  });
  const starts = narrateLegs(
    plans.map((p) => ({
      ...(p.a.ad !== undefined ? { name: p.a.ad } : {}),
      side: p.a.renk,
      kind: p.a.tur,
      steps: p.narrated ? [...(p.w.moveStart !== undefined ? [{ line: p.a.yol_satir ?? p.a.satir, moves: true }] : []), ...p.legs.map((l) => ({ line: l.line, moves: l.moves }))] : [],
    })),
    { start: (l) => lineStart(l, 0), end: (l) => opts.lineEnd?.(l), told: (l, word) => opts.toldAt?.(l, word) },
    fps,
  );
  return plans.map(({ a, w, legs, narrated }, gi) => {
    const first = narrated && w.moveStart !== undefined ? Math.max(w.start, starts.get(`${gi}|0`) ?? w.moveStart) : w.moveStart;
    let prev = first ?? w.start;
    const built = legs.map((l, k) => {
      const si = (w.moveStart !== undefined ? 1 : 0) + k;
      const start = Math.max(prev + 1, w.start, starts.get(`${gi}|${si}`) ?? lineStart(l.line, gi));
      prev = start;
      return {
        start,
        path: l.route,
        ...(l.dizilis ? { formation: l.dizilis } : {}),
        ...(l.target ? { target: l.target, fireStart: Math.max(start, toldStart(opts, lineStart, l.ates, gi, TOLD_WORDS.ates, start)) } : {}),
      };
    });
    return { ...w, ...(a.dizilis ? { formation: a.dizilis } : {}), ...(first !== undefined ? { moveStart: first } : {}), ...(built.length ? { legs: built } : {}) };
  });
}

/** A plane's route from `start`: the writer's first point, where it stood at the plane's written place, moves with it. */
function routeFrom(a: MapVehicle, start: readonly [number, number], way: readonly (readonly [number, number])[]): readonly (readonly [number, number])[] {
  const kx = 111.32 * Math.max(0.2, Math.cos((a.konum[1] * Math.PI) / 180));
  return start !== a.konum && way.length > 1 && Math.hypot((way[0]![0] - a.konum[0]) * kx, (way[0]![1] - a.konum[1]) * 110.57) < AT_SHIP_KM ? way.slice(1) : way;
}

/** A point this near (km) a ship's written place points at that ship. */
const AT_SHIP_KM = 0.3;

/**
 * Where a point the writer gave at a ship's written place is drawn: where the ship is drawn when shipStarts moved it into
 * the water, else the point itself. Fire aimed at it (the Hungarian fleet's shots fell in the fields), a plane's route
 * ending on it and a badge standing on it (the Taranto Short, 11 Nov 2026: the torpedo planes flew to the quay of the
 * town the writer had put the battleships in, and the admiral's badge stayed there, while the ships lay in the water).
 */
export function atDrawnShip(map: SceneMap, starts: readonly (readonly [number, number])[]): (p: readonly [number, number]) => readonly [number, number] {
  return (p) => {
    const kx = 111.32 * Math.max(0.2, Math.cos((p[1] * Math.PI) / 180));
    const j = (map.araclar ?? []).findIndex((o, oi) => starts[oi] !== o.konum && Math.hypot((o.konum[0] - p[0]) * kx, (o.konum[1] - p[1]) * 110.57) < AT_SHIP_KM);
    return j >= 0 ? starts[j]! : p;
  };
}

/**
 * The map as it is drawn, for deciding what the camera frames before it is built: its ships where shipStarts puts them
 * (a fleet written on land is drawn in the water), and what points at them with them (atDrawnShip: the fire, the planes'
 * route's end, a badge on them), so a frame chosen for them holds them.
 */
export function withShipsAfloat(map: SceneMap, data: MapData, width: number, height: number): SceneMap {
  if (!map.araclar?.length || !map.merkez || !map.genislik_km) return map;
  const closeMap = map.genislik_km <= CLOSE_MAP_MAX_KM;
  const starts = shipStarts(map, landTest(map, data, mapWorld(map, width, height).view).onLand, closeMap && Boolean(data.closeWater), width);
  if (starts.every((s, i) => s === map.araclar![i]!.konum)) return map;
  const aim = atDrawnShip(map, starts);
  const xy = (p: readonly [number, number]): [number, number] => [aim(p)[0], aim(p)[1]];
  return {
    ...map,
    araclar: map.araclar.map((a, i) => ({
      ...a,
      konum: [starts[i]![0], starts[i]![1]] as [number, number],
      ...(a.tur === "ucak" && a.yol?.length ? { yol: (starts[i] !== a.konum ? [starts[i]!, ...routeFrom(a, starts[i]!, a.yol)] : a.yol).map((p, k, all) => (k === all.length - 1 ? xy(p) : ([p[0], p[1]] as [number, number]))) } : {}),
      ...(a.hedef ? { hedef: xy(a.hedef) } : {}),
      ...(a.yerler?.length ? { yerler: a.yerler.map((y) => (y.hedef ? { ...y, hedef: xy(y.hedef) } : y)) } : {}),
    })),
    ...(map.rozetler ? { rozetler: map.rozetler.map((r) => ({ ...r, konum: xy(r.konum) })) } : {}),
  };
}
/** A stretch of land shorter than this share of the route is the shore it leaves from, not a haul. */
const MIN_OVERLAND_SHARE = 0.04;

/**
 * Where a ship's route crosses land, as fractions of its drawn length (1453: Mehmed's ships hauled from the Bosphorus
 * over the hill behind Galata into the Golden Horn). The route is checked every few dozen metres; a short touch of the
 * shore at its ends or a cape it cuts is left out, and two stretches a little sea apart join.
 */
export function overlandStretches(route: readonly (readonly [number, number])[], toPx: (p: readonly [number, number]) => XY, onLand: (p: [number, number]) => boolean): { from: number; to: number }[] {
  const samples: { d: number; land: boolean }[] = [];
  let run = 0;
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1]!, route[i]!];
    const [pa, pb] = [toPx(a), toPx(b)];
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const n = Math.max(2, Math.ceil(len / 4));
    for (let j = i === 1 ? 0 : 1; j <= n; j++) samples.push({ d: run + (len * j) / n, land: onLand([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]) });
    run += len;
  }
  if (!run) return [];
  const out: { from: number; to: number }[] = [];
  for (const s of samples) {
    const f = s.d / run;
    const last = out[out.length - 1];
    if (!s.land) continue;
    if (last && f - last.to <= MIN_OVERLAND_SHARE) last.to = f;
    else out.push({ from: f, to: f });
  }
  return out.filter((o) => o.to - o.from >= MIN_OVERLAND_SHARE).map((o) => ({ from: Math.round(o.from * 1000) / 1000, to: Math.round(o.to * 1000) / 1000 }));
}

/**
 * A ship as its period built them: an oared galley (the Mediterranean's fleets were galleys till about 1600 — the
 * Ottoman fleet of 1453, Lepanto in 1571), a sailing ship, a steel warship (no year: the last).
 */
export function shipLook(year: number | undefined): "kadirga" | "yelkenli" | "gemi" {
  if (year === undefined) return "gemi";
  return year < 1600 ? "kadirga" : year < 1860 ? "yelkenli" : "gemi";
}

/** How far a state's colour is carried past its provinces' coast (km). */
const COAST_PAD_KM = 3.2;

/** When a fight's first token falls after its line starts (s), and the time between the next ones (the tokens have met by then). */
export const UNIT_LOSS_FIRST_S = 2.4;
export const UNIT_LOSS_GAP_S = 1;

/** The seconds after its line at which each of `lost` tokens falls (shared with the mix: a sword on every one). */
export function unitLossDelaysS(lost: number): number[] {
  return Array.from({ length: lost }, (_, j) => Math.round((UNIT_LOSS_FIRST_S + j * UNIT_LOSS_GAP_S) * 100) / 100);
}

/** The last of a fight's losses falls at least this long before its scene ends (it falls, lies a moment, fades). */
export const LOSS_TAIL_S = 1.2;

/**
 * Losses that would fall after their scene has ended, brought into it (owner, 12 Nov 2026, "taktikler" must read): a
 * fight told on a scene's last line lost its climax — Cannae's Romans were to fall 2.4–6.4 s into a 3-second quip, after
 * the cut, so the encirclement never showed a loss. With `roomS` (seconds from the step to the scene's end) the delays
 * keep their pace when they fit and are pressed together, first one sooner, when they do not. Shared with the mix, so
 * every sword still lands on a falling token.
 */
export function fitLossDelaysS(delays: readonly number[], roomS: number | undefined): number[] {
  if (roomS === undefined || !delays.length) return [...delays];
  const avail = roomS - LOSS_TAIL_S;
  if (delays[delays.length - 1]! <= avail) return [...delays];
  const n = delays.length;
  const first = Math.max(0.3, Math.min(delays[0]!, avail * 0.3));
  const gap = n > 1 ? Math.max(0.15, (avail - first) / (n - 1)) : 0;
  return delays.map((_, j) => Math.round((first + j * gap) * 100) / 100);
}

/**
 * A close map's formation without its own `km`: a tenth of the map across (Belgrade's fourth trial: a 10 km map's
 * clusters, at the wide map's 30 km, put three of four defenders and the retreating army off the map).
 */
const CLOSE_FORMATION_SHARE = 0.1;

/** Siege rings are tried at this many places round the city, to keep the tokens on the land. */
const RING_SAMPLES = 72;

/**
 * Where `n` tokens of a formation stand ([lon, lat]): spaced evenly along a front line; on a ring round a besieged
 * place; or in a loose hexagonal cluster round a point. Deterministic, so the same formation is laid out the same way.
 * With `onLand`, a siege ring keeps to the land round a coastal city (its sea side is left to ships), and a cluster
 * takes its land places first. `sizeKm`: a ring's radius and a cluster's width when the formation gives no `km` (a
 * close map's own scale; else 40 and 30 km, which flung a 10 km map's tokens off it).
 */
export function formationPoints(f: UnitFormation & { readonly hatlar?: number }, n: number, onLand?: (p: [number, number]) => boolean, sizeKm?: number, deep?: { readonly gapKm: number; readonly enemy?: readonly [number, number] }): [number, number][] {
  if ("cephe" in f) {
    const line = f.cephe;
    const depth = Math.max(1, Math.min(4, Math.round(f.hatlar ?? 1)));
    if (depth > 1 && line.length >= 2 && n > depth && deep) return deepFront(line, n, depth, deep.gapKm, deep.enemy);
    if (line.length === 1) return Array.from({ length: n }, () => [line[0]![0], line[0]![1]]);
    const seg = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]));
    const total = seg.reduce((a, b) => a + b, 0) || 1;
    return Array.from({ length: n }, (_, k) => {
      let rest = (n === 1 ? 0.5 : k / (n - 1)) * total;
      for (let i = 0; i < seg.length; i++) {
        if (rest <= seg[i]! || i === seg.length - 1) {
          const u = seg[i]! ? Math.min(1, rest / seg[i]!) : 0;
          return [line[i]![0] + (line[i + 1]![0] - line[i]![0]) * u, line[i]![1] + (line[i + 1]![1] - line[i]![1]) * u];
        }
        rest -= seg[i]!;
      }
      return [line[line.length - 1]![0], line[line.length - 1]![1]];
    });
  }
  if ("kusatma" in f) {
    const r = f.km ?? sizeKm ?? 40;
    const at = (u: number) => offsetKm(f.kusatma, Math.cos(u * Math.PI * 2 - Math.PI / 2) * r, Math.sin(u * Math.PI * 2 - Math.PI / 2) * r);
    const ring = Array.from({ length: RING_SAMPLES }, (_, k) => ({ p: at(k / RING_SAMPLES), land: onLand?.(at(k / RING_SAMPLES)) ?? true }));
    const land = ring.filter((s) => s.land).length;
    if (land === RING_SAMPLES || land < 3) return Array.from({ length: n }, (_, k) => at(k / n));
    // Round a coast (the reference channel's sieges): the ring's land part, read from just past its widest stretch of
    // sea, so an arc on land is laid out end to end.
    let best = -1;
    let bestLen = 0;
    for (let k = 0; k < RING_SAMPLES; k++) {
      if (ring[k]!.land || !ring[(k + RING_SAMPLES - 1) % RING_SAMPLES]!.land) continue;
      let len = 0;
      while (len < RING_SAMPLES && !ring[(k + len) % RING_SAMPLES]!.land) len++;
      if (len > bestLen) [best, bestLen] = [k, len];
    }
    const arc = Array.from({ length: RING_SAMPLES }, (_, j) => ring[(best + bestLen + j) % RING_SAMPLES]!).filter((s) => s.land);
    return Array.from({ length: n }, (_, k) => arc[Math.min(arc.length - 1, Math.floor(((k + 0.5) / n) * arc.length))]!.p);
  }
  // A cluster: rings of 1, 6, 12 … round the point, about km/2 apart; on the coast the land places come first.
  const step = (f.km ?? sizeKm ?? 30) / 2;
  const out: [number, number][] = [];
  for (let ring = 0; out.length < n * (onLand ? 3 : 1); ring++) {
    const count = ring === 0 ? 1 : ring * 6;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + ring * 0.4;
      out.push(offsetKm(f.kume, Math.cos(a) * ring * step, Math.sin(a) * ring * step));
    }
  }
  return (onLand ? [...out.filter((p) => onLand(p)), ...out.filter((p) => !onLand(p))] : out).slice(0, n);
}

/** A front within this angle of the line to the enemy points at it end-on (a column, not a front). */
const END_ON_DEG = 35;

/**
 * A front faces its enemy (Gallipoli, 10 Nov 2026: the writer drew the 19th Division and the ANZACs on one diagonal, end
 * to end, and the close battle map showed the two armies as one single-file column; owner, 11 Nov 2026: "bir daha
 * yapmasın"). A front whose line points at the enemy's middle (within END_ON_DEG) is turned round its own middle until
 * it lies across the way to the enemy; its length and middle stay. A front on top of the enemy (the clash, the middles
 * closer than a fifth of its length) lies along the enemy's own front when one is given (`enemyFront`: the charge's
 * line met the ANZACs' crosswise, an X of tokens), else is left as written, as is one oblique enough to read as a front.
 * [lon, lat].
 */
export function faceEnemy(cephe: readonly (readonly [number, number])[], enemy: readonly [number, number], enemyFront?: readonly (readonly [number, number])[]): [number, number][] {
  const line = cephe.map((p) => [p[0], p[1]] as [number, number]);
  if (line.length < 2) return line;
  const c = formationCentre({ cephe: line });
  const kx = Math.cos((c[1] * Math.PI) / 180);
  // In km-like units, so a degree of longitude counts for what it is at this latitude.
  const a = line[0]!;
  const b = line[line.length - 1]!;
  const fx = (b[0] - a[0]) * kx;
  const fy = b[1] - a[1];
  const ex = (enemy[0] - c[0]) * kx;
  const ey = enemy[1] - c[1];
  const flen = Math.hypot(fx, fy);
  const elen = Math.hypot(ex, ey);
  if (!flen) return line;
  let want: number;
  if (elen < flen / 5) {
    const ef = enemyFront && enemyFront.length >= 2 ? [enemyFront[0]!, enemyFront[enemyFront.length - 1]!] : undefined;
    const gx = ef ? (ef[1][0] - ef[0][0]) * kx : 0;
    const gy = ef ? ef[1][1] - ef[0][1] : 0;
    if (!ef || !Math.hypot(gx, gy) || Math.abs(fx * gx + fy * gy) / (flen * Math.hypot(gx, gy)) >= Math.cos((END_ON_DEG * Math.PI) / 180)) return line;
    want = Math.atan2(gy, gx);
  } else {
    const cos = Math.abs(fx * ex + fy * ey) / (flen * elen);
    if (cos < Math.cos((END_ON_DEG * Math.PI) / 180)) return line;
    want = Math.atan2(ey, ex) + Math.PI / 2;
  }
  // Turn (counter-clockwise, east = x, north = y) by the smaller angle that brings the front to the wanted direction.
  const turn = want - Math.atan2(fy, fx);
  const t = Math.atan2(Math.sin(turn), Math.cos(turn));
  const r = Math.abs(t) > Math.PI / 2 ? t - Math.sign(t) * Math.PI : t;
  const [s, co] = [Math.sin(r), Math.cos(r)];
  return line.map((p) => {
    const dx = (p[0] - c[0]) * kx;
    const dy = p[1] - c[1];
    return [c[0] + (dx * co - dy * s) / kx, c[1] + (dx * s + dy * co)] as [number, number];
  });
}

/** A formation's middle ([lon, lat]). */
export function formationCentre(f: UnitFormation): [number, number] {
  if ("kume" in f) return [f.kume[0], f.kume[1]];
  if ("kusatma" in f) return [f.kusatma[0], f.kusatma[1]];
  return [f.cephe.reduce((a, p) => a + p[0], 0) / Math.max(1, f.cephe.length), f.cephe.reduce((a, p) => a + p[1], 0) / Math.max(1, f.cephe.length)];
}

/** The point a fraction of the way along a [lon, lat] polyline (by degrees: enough for a front a few km long). */
function alongLonLat(line: readonly (readonly [number, number])[], f: number): [number, number] {
  const p = alongPoints(line.map(([x, y]) => ({ x, y })), f);
  return [p.x, p.y];
}

/**
 * A front `depth` lines deep (owner, 23 Oct 2026, after DFT Tarih's Pharsalus: Caesar's three lines): the front line
 * gets the most tokens, each line behind it `gapKm` further from the enemy (the side of the front away from `enemy`; no
 * enemy: south of a west–east front), every second line staggered by half a place like a legion's checkerboard.
 */
export function deepFront(line: readonly (readonly [number, number])[], n: number, depth: number, gapKm: number, enemy?: readonly [number, number]): [number, number][] {
  const a = line[0]!;
  const b = line[line.length - 1]!;
  const mid = alongLonLat(line, 0.5);
  const kx = 111.32 * Math.max(0.2, Math.cos((mid[1] * Math.PI) / 180));
  // The front's normal in km, turned away from the enemy.
  let nx = -(b[1] - a[1]) * 110.57;
  let ny = (b[0] - a[0]) * kx;
  const len = Math.hypot(nx, ny) || 1;
  [nx, ny] = [nx / len, ny / len];
  const toward = enemy ? (enemy[0] - mid[0]) * kx * nx + (enemy[1] - mid[1]) * 110.57 * ny : ny;
  if (toward > 0) [nx, ny] = [-nx, -ny];
  const per = Array.from({ length: depth }, (_, j) => Math.floor(n / depth) + (j < n % depth ? 1 : 0));
  return per.flatMap((m, j) =>
    Array.from({ length: m }, (_, k) => {
      const stagger = j % 2 ? 0.5 : 0;
      const f = m === 1 ? 0.5 : Math.min(1, (k + stagger) / (m - 1 + stagger));
      const p = alongLonLat(line, f);
      return [p[0] + (nx * gapKm * j) / kx, p[1] + (ny * gapKm * j) / 110.57] as [number, number];
    }),
  );
}

/**
 * A routed side's places (owner, 23 Oct 2026: "the broken units turn, scatter and run"): the formation the writer gave
 * them to flee to, each token thrown a little off it — further back and to the sides, never in step — so the side
 * breaks up instead of sliding away in order. Deterministic.
 */
export function routScatter(points: readonly (readonly [number, number])[], spreadKm: number, seed: number): [number, number][] {
  return points.map((p, i) => {
    const a = hash01(seed * 31 + i * 7) * Math.PI * 2;
    const d = spreadKm * (0.4 + hash01(seed * 17 + i * 3) * 0.9);
    const kx = 111.32 * Math.max(0.2, Math.cos((p[1] * Math.PI) / 180));
    return [p[0] + (Math.cos(a) * d) / kx, p[1] + (Math.sin(a) * d) / 110.57];
  });
}

/** Kilometres along a [lon, lat] polyline. */
export function lineKm(points: readonly (readonly [number, number])[]): number {
  return points.slice(1).reduce((s, p, i) => {
    const q = points[i]!;
    const kx = 111.32 * Math.max(0.2, Math.cos((((p[1] + q[1]) / 2) * Math.PI) / 180));
    return s + Math.hypot((p[0] - q[0]) * kx, (p[1] - q[1]) * 110.57);
  }, 0);
}

/** How long a siege line takes to draw when the script gives no time (seconds). */
const SIEGE_LINE_S = 6;

/** Bands a conquest sweeps in: enough for a front to read, few enough to stay a handful of paths. */
const SPREAD_BANDS = 16;

/**
 * A conquest's front (owner, 22 Oct 2026: "the map shows nothing happening"): the state's provinces grouped by their
 * distance from where the army came, nearest first, each band coming in a little after the one before, so the colour
 * sweeps over the land province by province. Without provinces there are no bands (the state grows from its name).
 */
export function spreadBands(v: MapView, units: readonly AdminUnit[], from: readonly [number, number], bands = SPREAD_BANDS): { d: string; delay: number; rings: [number, number][][] }[] {
  if (units.length < 2) return [];
  const dist = (u: AdminUnit) => Math.hypot((u.centre[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180), u.centre[1] - from[1]);
  const sorted = [...units].sort((a, b) => dist(a) - dist(b));
  const near = dist(sorted[0]!);
  const far = dist(sorted[sorted.length - 1]!);
  const span = Math.max(1e-9, far - near);
  const groups = Array.from({ length: bands }, () => [] as AdminUnit[]);
  for (const u of sorted) groups[Math.min(bands - 1, Math.floor(((dist(u) - near) / span) * bands))]!.push(u);
  return groups.flatMap((g, i) => {
    if (!g.length) return [];
    const polys = unitPolygons(g);
    // The band's land in world pixels too, to tell which state's name the sweep passes over.
    const rings = polys.map((poly) => poly[0]!.map(([lon, lat]) => projectNear(v, lon, lat)));
    return [{ d: polygonsPath(v, polys as Polygon[]), delay: Math.round((i / Math.max(1, bands - 1)) * 1000) / 1000, rings }];
  });
}

/** The largest world (pixels a side) a moving map is drawn in; a closer view is then enlarged a little. */
const MAX_WORLD_PX = 16_000;

export interface MapWorld {
  /** The world's own view: every feature is projected with it. */
  readonly view: MapView;
  /** The world in degrees (the relief image is cut to exactly this). */
  readonly bounds: { readonly west: number; readonly east: number; readonly south: number; readonly north: number };
  /** The scene's views: the first at `merkez`, then one per `kamera` key. */
  readonly keys: readonly { readonly satir?: number; readonly view: MapView }[];
}

/** The close map's tilted camera: degrees from straight down (owner, 12 Nov 2026, "Kings and Generals"-like). */
export const CLOSE_MAP_TILT_DEG = 30;
/**
 * How much wider and taller than each camera view the tilted close map's world is: the tilted camera sees ground beyond
 * the framed view (most at the far side's corners, ~1.43× the view's half height above its middle at 30°); the renderer
 * never shows ground past it (remotion-v3 scene/tilt.ts TILT_WORLD_PAST), and the smoke checks the two agree.
 */
export const TILT_WORLD_SPAN = 1.5;
/**
 * How much more of a tilted close map an upright badge and its words take up and down than on a flat one: the ground under
 * them is foreshortened (remotion-v3 tiltRoom: ~1.05 in the middle to ~1.35 at the far side), the badge is not.
 */
export const TILT_BADGE_TALL = 1.35;

/**
 * A medium map's gentler tilt (owner, 13 Nov 2026: "videolarda daha fazla 2.5D kullanılmasını istiyorum"): 24° just past
 * a close map down to 18° at MEDIUM_TILT_MAX_KM (log in the width), so borders and state names stay readable; a wider map
 * the writer asks tilted ("egik") goes on down to MIN_TILT_DEG.
 */
export const MEDIUM_TILT_DEG = { near: 24, far: 18 } as const;
/** The widest map tilted by itself (with action): past it a map is an overview of a continent, read straight down. */
export const MEDIUM_TILT_MAX_KM = 2000;
const MIN_TILT_DEG = 12;
/** A camera key this much narrower than the map's widest view pushes in on the action (Baghdad's 1,800 → 300 km). */
const PUSH_SHARE = 0.6;
/** A camera key this much wider than the one before pulls back to read the whole region again. */
const PULL_SHARE = 1.6;

type Env = Readonly<Record<string, string | undefined>>;

/** The widest view a map's camera shows (km). */
function widestKm(map: SceneMap): number {
  return Math.max(map.genislik_km ?? 0, ...(map.kamera ?? []).map((k) => k.genislik_km));
}

/** The tilt a map this wide gets (degrees): 30 on a close map, then 24 → 18 at 2,000 km, never under 12. */
export function tiltDegFor(km: number): number {
  if (km <= CLOSE_MAP_MAX_KM) return CLOSE_MAP_TILT_DEG;
  const f = Math.log(km / CLOSE_MAP_MAX_KM) / Math.log(MEDIUM_TILT_MAX_KM / CLOSE_MAP_MAX_KM);
  return Math.max(MIN_TILT_DEG, Math.round(MEDIUM_TILT_DEG.near - (MEDIUM_TILT_DEG.near - MEDIUM_TILT_DEG.far) * f));
}

/**
 * The lines on which something acts on a map (owner: "armies move, battle, losses"), sorted: an army or badge setting
 * out, a unit's later formation, a loss or rout, a vehicle sailing, firing or lost, a campaign arrow (not a plan's), a
 * battle, a siege line, a fire, a burning settlement, a breach, a white flag, a conquest's sweep, and the camera pushing in
 * on the action (a key ≤ 0.6 of the map's widest view). A unit's first formation is its deployment, read before it moves.
 */
export function mapActionLines(map: SceneMap): number[] {
  const out = new Set<number>();
  const at = (l: number | undefined) => out.add(l ?? 0);
  for (const o of map.ordular ?? []) if (o.yol?.length) at(o.yol_satir ?? o.satir);
  for (const u of map.birlikler ?? [])
    [...u.yerler].sort((a, b) => a.satir - b.satir).forEach((y, i) => {
      if (i > 0 || (y.kayip ?? 0) > 0 || y.bozgun || (y.hareket && y.hareket !== "tut")) at(y.satir);
    });
  for (const a of map.araclar ?? []) {
    if (a.yol?.length) at(a.yol_satir ?? a.satir);
    if (a.hedef) at(a.ates_satir ?? a.yol_satir ?? a.satir);
    if (a.kayip_satir !== undefined && (a.kayip ?? 0) > 0) at(a.kayip_satir);
    // Its later steps (narratedVehicles: a new route, a turn, a new arrangement, other fire) act on their lines too.
    for (const y of a.yerler ?? []) {
      if (y.konum || y.yol?.length || y.dizilis) at(y.satir);
      if (y.hedef) at(y.ates_satir ?? y.satir);
    }
  }
  for (const o of map.oklar ?? []) if (o.stil !== "plan") at(o.satir);
  for (const w of map.savaslar ?? []) at(w.satir);
  for (const s of map.kusatma_hatlari ?? []) at(s.satir);
  for (const y of map.yanginlar ?? []) at(y.satir);
  for (const t of map.teslim ?? []) at(t.satir);
  for (const s of map.yerlesimler ?? []) if (s.yanma_satir !== undefined) at(s.yanma_satir);
  for (const w of map.surlar ?? []) if (w.gedik) at(w.gedik.satir);
  for (const b of map.bolgeler ?? []) if (b.yayilma) at(b.yayilma.satir);
  for (const r of map.rozetler ?? []) if (r.yol?.length) at(r.yol_satir ?? r.satir);
  const wide = widestKm(map);
  for (const k of map.kamera ?? []) if (k.genislik_km <= wide * PUSH_SHARE) at(k.satir);
  return [...out].sort((a, b) => a - b);
}

/**
 * A map's camera tilt (degrees), or none (owner, 12–13 Nov 2026: "Kings and Generals"-like, "daha fazla 2.5D … ama dikey
 * de kullanabilir"): `gorunus` "dikey" never; "egik" or "ikisi" always (by its widest view: tiltDegFor); else every close
 * map (genislik_km ≤ 120, 30°) and a medium one up to 2,000 km across with action (mapActionLines; 24° → 18°) — an
 * overview without action, or wider, stays straight down. Off for every map with `ATOLYE_V3_EGIK_HARITA=0` when the plan is
 * made (the renderer runs in Chrome and reads no settings). Every map-world consumer (the ground's relief and coast, the
 * castle lookup, the plan) asks this, so they agree.
 */
export function mapTilt(map: SceneMap, env: Env = process.env): number | undefined {
  if (env.ATOLYE_V3_EGIK_HARITA?.trim() === "0" || map.genislik_km === undefined || map.gorunus === "dikey") return undefined;
  if (map.genislik_km <= CLOSE_MAP_MAX_KM) return CLOSE_MAP_TILT_DEG;
  const wide = widestKm(map);
  if (map.gorunus === "egik" || map.gorunus === "ikisi") return tiltDegFor(wide);
  return wide <= MEDIUM_TILT_MAX_KM && mapActionLines(map).length ? tiltDegFor(wide) : undefined;
}

/** The close battle map's tilt as before (only a close map): mapTilt. */
export function closeMapTilt(map: SceneMap, env: Env = process.env): number | undefined {
  return map.genislik_km !== undefined && map.genislik_km <= CLOSE_MAP_MAX_KM ? mapTilt(map, env) : undefined;
}

/**
 * When a tilted map is seen tilted (owner, 13 Nov 2026: "bu iki görünüşü de kullansın" — top-down for the overview, the
 * borders and the routes; the 2.5D tilt when the action starts): line by line, each entry from its line on. "egik": tilted
 * all through. Otherwise the map opens straight down while its first lines set the scene and tilts on the first line
 * something acts (mapActionLines) — tilted from the start when that is the first line ("ikisi" then tilts a little later:
 * `late`) — and goes back straight down when, after the last action, the camera pulls back over the region or a state's
 * border comes in or glows (the narration reads the map again). Undefined on a map seen straight down (mapTilt; `deg`:
 * the tilt decided on the writer's map when this one carries the director's camera stops too, null for none).
 */
export function mapViews(map: SceneMap, env: Env = process.env, deg: number | null = mapTilt(map, env) ?? null): { deg: number; views: { satir: number; on: boolean }[]; late?: boolean } | undefined {
  if (deg === null) return undefined;
  if (map.gorunus === "egik") return { deg, views: [{ satir: 0, on: true }] };
  const acts = mapActionLines(map);
  const first = acts[0];
  // "ikisi" with nothing acting after the first line: the camera's first move, else a little into the scene.
  const move = (map.kamera ?? []).map((k) => k.satir).filter((l) => l > 0).sort((a, b) => a - b)[0];
  const tiltAt = first !== undefined && first > 0 ? first : map.gorunus === "ikisi" ? (move ?? -1) : 0;
  const views = tiltAt === 0 ? [{ satir: 0, on: true }] : [{ satir: 0, on: false }, ...(tiltAt > 0 ? [{ satir: tiltAt, on: true }] : [])];
  const last = acts[acts.length - 1];
  if (last !== undefined) {
    // Reading the region again after the action: a pull back, a state coming in (not a conquest) or glowing.
    const keys = [...(map.kamera ?? [])].sort((a, b) => a.satir - b.satir);
    const reads = [
      ...keys.filter((k, i) => k.satir > last && k.genislik_km >= (i ? keys[i - 1]!.genislik_km : map.genislik_km!) * PULL_SHARE).map((k) => k.satir),
      ...(map.bolgeler ?? []).filter((b) => !b.yayilma && (b.satir ?? 0) > last).map((b) => b.satir!),
      ...(map.vurgular ?? []).filter((v) => v.bolge && v.satir > last).map((v) => v.satir),
    ];
    const back = reads.length ? Math.min(...reads) : undefined;
    if (back !== undefined && views[views.length - 1]!.on) views.push({ satir: back, on: false });
  }
  return { deg, views, ...(map.gorunus === "ikisi" && tiltAt <= 0 ? { late: true } : {}) };
}

/** How far into a scene an "ikisi" map with nothing to wait for tilts: 2 s, or a third of a short scene. */
const LATE_TILT_S = 2;

/**
 * The plan's view changes (V3GeoMap.tiltViews) from mapViews' lines: each from its line's first frame, only where the
 * view changes; none when the map is tilted all through (the plan as before).
 */
function tiltViewFrames(looks: NonNullable<ReturnType<typeof mapViews>>, lineStart: (index: number | undefined, order: number) => number, opts: GeoMapOptions): Pick<V3GeoMap, "tiltViews"> {
  const fps = opts.fps ?? 30;
  const at = looks.views.map((v) => ({ frame: v.satir === 0 ? 0 : Math.max(1, lineStart(v.satir, 0)), on: v.on }));
  if (looks.late) at.push({ frame: Math.max(1, Math.round(Math.min(LATE_TILT_S * fps, (opts.sceneFrames ?? Infinity) / 3))), on: true });
  const out: { frame: number; on: boolean }[] = [];
  for (const v of at.sort((a, b) => a.frame - b.frame)) {
    if (out.length && out[out.length - 1]!.frame === v.frame) out[out.length - 1] = v;
    else if (!out.length || out[out.length - 1]!.on !== v.on) out.push(v);
  }
  return out.length === 1 && out[0]!.on ? {} : { tiltViews: out };
}

/** A map's scene id's chapter in a long video ("b3-…", LongForm.prefixScenes); one group for a Short. */
export function chapterOf(sceneId: string): string {
  return /^(b\d+)-/.exec(sceneId)?.[1] ?? "";
}

/** Which views a map shows (mapViews): straight down at some point, tilted at some point. */
export function mapLooksUsed(map: SceneMap, env: Env = process.env): { flat: boolean; tilted: boolean } {
  const v = mapViews(map, env);
  return v ? { flat: v.views.some((x) => !x.on) || Boolean(v.late), tilted: true } : { flat: true, tilted: false };
}

/**
 * Every video's maps show both views (owner, 13 Nov 2026: "bu iki görünüşü de kullansın"; "uzun videolarda da olsun" —
 * a long video's every chapter): when a video's (a chapter's) map scenes would all be seen one way, one is set to
 * "ikisi" — the first tilted one the writer left to the studio (else the first tilted one) opens straight down; or, all
 * straight down, the one with the most action (else a camera move, else the first) opens straight down and tilts. The
 * writer's own "dikey" stays. Nothing changes with `ATOLYE_V3_EGIK_HARITA=0`. Pure.
 */
export function withBothViews<E extends { readonly sahneler: readonly { readonly id: string; readonly harita?: SceneMap }[] }>(episode: E, env: Env = process.env): { episode: E; scenes: string[] } {
  if (env.ATOLYE_V3_EGIK_HARITA?.trim() === "0") return { episode, scenes: [] };
  const maps = episode.sahneler.flatMap((s, i) => (s.harita?.merkez && s.harita.genislik_km ? [{ i, s, map: s.harita }] : []));
  const set = new Map<number, SceneMap>();
  for (const chapter of new Set(maps.map((m) => chapterOf(m.s.id)))) {
    const group = maps.filter((m) => chapterOf(m.s.id) === chapter);
    const used = group.map((m) => mapLooksUsed(m.map, env));
    if (used.some((u) => u.flat) && used.some((u) => u.tilted)) continue;
    const pick = used.some((u) => u.tilted)
      ? (group.find((m, j) => used[j]!.tilted && !m.map.gorunus) ?? group.find((m, j) => used[j]!.tilted && m.map.gorunus !== "dikey"))
      : [...group].filter((m) => m.map.gorunus !== "dikey").sort((a, b) => mapActionLines(b.map).length - mapActionLines(a.map).length || Number(Boolean(b.map.kamera?.length)) - Number(Boolean(a.map.kamera?.length)) || a.i - b.i)[0];
    if (pick) set.set(pick.i, { ...pick.map, gorunus: "ikisi" });
  }
  if (!set.size) return { episode, scenes: [] };
  return { episode: { ...episode, sahneler: episode.sahneler.map((s, i) => (set.has(i) ? { ...s, harita: set.get(i)! } : s)) }, scenes: [...set.keys()].map((i) => episode.sahneler[i]!.id) };
}

/**
 * How a close map draws its unit blocks (owner, 13 Nov 2026, of the Siege of Baghdad Short: "kaleden askerler taşıyor;
 * öyle yapacağına askerleri küçük yuvarlak halinde yapılsa hem daha fazla asker görüntüsü olur hem daha güzel görünür",
 * after DFT Tarih's close battle maps): "nokta", small round tokens, one per thousand men, unless
 * `ATOLYE_V3_BIRLIK_STILI=blok` when the plan is made brings the regiment blocks back (the renderer reads no settings).
 */
export function closeUnitStyle(env: Readonly<Record<string, string | undefined>> = process.env): "blok" | "nokta" {
  return env.ATOLYE_V3_BIRLIK_STILI?.trim().toLowerCase() === "blok" ? "blok" : "nokta";
}

/** How much closer than a wide map's first view its camera may dive (see worldDiveFloorKm). */
export const MAX_WORLD_DIVE = 5;

/**
 * The narrowest camera stop a wide (not close) map may take: its first view's width / MAX_WORLD_DIVE (Cajamarca Short,
 * 26 Nov 2026: a 1,200 km map dived to 60 km — the frame was one flat state colour, then blurry relief with no mark for
 * 14 s; the town itself is the next scene's close map). A close map (≤ CLOSE_MAP_MAX_KM) is not limited.
 */
export function worldDiveFloorKm(map: SceneMap): number {
  const first = map.genislik_km ?? 0;
  return first > CLOSE_MAP_MAX_KM ? first / MAX_WORLD_DIVE : 0;
}

/**
 * The map a scene draws: its own view, or — with `kamera` keys — a world spanning every view (and a margin), at the
 * scale of the closest one, so the camera can move from region to region over one map. A tilted map (mapTilt) always
 * gets such a world, each view widened by TILT_WORLD_SPAN: its far side shows ground beyond the view.
 */
export function mapWorld(map: SceneMap, width: number, height: number, tilted = mapTilt(map) !== undefined): MapWorld {
  // Camera stops are taken on the side of the 180th meridian nearest the first one: Japan (139° E) to Hawaii (158° W)
  // crosses the Pacific (Hawaii at 202°), not the whole world the other way.
  const lon0 = map.merkez![0];
  const near = (c: readonly [number, number]): [number, number] => [c[0] + 360 * Math.round((lon0 - c[0]) / 360), c[1]];
  // A tall frame (a native vertical Short) spans its first view to the map's marks (tallWidthKm) and each camera stop
  // the writer zoomed to at TALL_MAP_SPAN of its width; a 16:9 frame the writer's widths as before.
  const tall = height > width;
  const keyKm = (km: number) => Math.max(km, worldDiveFloorKm(map));
  const stops = [...(map.kamera ?? [])].sort((x, y) => x.satir - y.satir);
  const keys = [
    { view: mapView(map.merkez!, tall ? tallWidthKm(map) : map.genislik_km!, width, height) },
    ...stops.map((k, i) => {
      const km = tall ? keyKm(k.genislik_km) * TALL_MAP_SPAN : keyKm(k.genislik_km);
      const v = mapView(near(k.merkez), km, width, height);
      // A tall frame's stop keeps its own line's marks in the picture (tallKeyCentre); 16:9 as the writer gave it.
      return { satir: k.satir, view: tall ? mapView(tallKeyCentre(map, k.satir, stops[i + 1]?.satir ?? Infinity, v), km, width, height) : v };
    }),
  ];
  const span = tilted ? TILT_WORLD_SPAN : undefined;
  if (keys.length === 1 && !span) {
    const v = keys[0]!.view;
    return { view: v, bounds: { west: v.lon0 - v.spanLon / 2, east: v.lon0 + v.spanLon / 2, south: v.lat0 - v.spanLat / 2, north: v.lat0 + v.spanLat / 2 }, keys };
  }
  const f = span ?? 1;
  const west0 = Math.min(...keys.map((k) => k.view.lon0 - (k.view.spanLon * f) / 2));
  const east0 = Math.max(...keys.map((k) => k.view.lon0 + (k.view.spanLon * f) / 2));
  const south0 = Math.min(...keys.map((k) => k.view.lat0 - (k.view.spanLat * f) / 2));
  const north0 = Math.max(...keys.map((k) => k.view.lat0 + (k.view.spanLat * f) / 2));
  const mx = (east0 - west0) * 0.05;
  const my = (north0 - south0) * 0.05;
  // Longitudes are not cut at ±180: a Pacific world runs past it (the relief and every shape wrap round, see shiftFor).
  const bounds = { west: west0 - mx, east: Math.min(west0 - mx + 360, east0 + mx), south: Math.max(-85, south0 - my), north: Math.min(85, north0 + my) };
  const lat0 = (bounds.south + bounds.north) / 2;
  const kx = Math.max(0.2, Math.cos((lat0 * Math.PI) / 180));
  const spanLon = bounds.east - bounds.west;
  const spanLat = bounds.north - bounds.south;
  let pxPerLon = Math.max(...keys.map((k) => width / k.view.spanLon));
  pxPerLon = Math.min(pxPerLon, MAX_WORLD_PX / spanLon, (MAX_WORLD_PX * kx) / spanLat);
  const view: MapView = { lon0: (bounds.west + bounds.east) / 2, lat0, spanLon, spanLat, width: Math.round(spanLon * pxPerLon), height: Math.round((spanLat * pxPerLon) / kx) };
  return { view, bounds, keys };
}

/**
 * The part of a world its camera's views frame (world px): the views' union, with mapWorld's 5 % margin round several,
 * as the flat map's world is cut. A tilted map's world reaches TILT_WORLD_SPAN past it into ground only glimpsed at the far
 * corners; the names of states and seas go in this part (Baghdad s2, 14 Nov 2026: "MEDITERRANEAN SEA", centred on the
 * sea's part of the wider world, stood off the frame and vanished from the tilted map).
 */
export function framedBox(world: Pick<MapWorld, "view" | "keys">): Rect {
  const v = world.view;
  const corners = world.keys.flatMap((k) => [project(v, k.view.lon0 - k.view.spanLon / 2, k.view.lat0 + k.view.spanLat / 2), project(v, k.view.lon0 + k.view.spanLon / 2, k.view.lat0 - k.view.spanLat / 2)]);
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const mx = world.keys.length > 1 ? (x1 - x0) * 0.05 : 0;
  const my = world.keys.length > 1 ? (y1 - y0) * 0.05 : 0;
  return { x0: Math.max(0, x0 - mx), y0: Math.max(0, y0 - my), x1: Math.min(v.width, x1 + mx), y1: Math.min(v.height, y1 + my) };
}

function projectGeoMap(
  map: SceneMap,
  data: MapData,
  width: number,
  height: number,
  lineStart: (index: number | undefined, order: number) => number,
  opts: GeoMapOptions,
): V3GeoMap {
  // The tilt as decided on the writer's map, and the world its ground was cut for (opts.ground; without it, as before),
  // the camera's stops this map's own.
  const deg = opts.ground ? opts.ground.tilt : mapTilt(map);
  const own = mapWorld(map, width, height, deg !== undefined);
  const world = opts.ground ? { ...opts.ground.world, keys: own.keys } : own;
  const widened = world.view !== own.view && (world.view.width !== own.view.width || world.view.height !== own.view.height || world.view.lon0 !== own.view.lon0 || world.view.lat0 !== own.view.lat0);
  const v = world.view;
  // A tilted map is drawn on a world wider than its view (mapWorld), so its camera holds the view.
  const looks = mapViews(map, process.env, deg ?? null);
  const tilt = looks?.deg;
  // Where a tilted map's state and sea names go: the part its views frame (framedBox), not the wider world's margin.
  const nameClip = deg !== undefined ? framedBox(world) : undefined;
  const moving = world.keys.length > 1 || tilt !== undefined || widened;
  // The widest view's scale against the world: name sizes are for the screen, and a name that fits its state there
  // fits it in every closer view too (MapView keeps names at one screen size, so zooming out makes them relatively larger).
  const zoom0 = moving ? Math.min(...world.keys.map((k) => (width / k.view.spanLon) * (v.spanLon / v.width))) : 1;
  const named = (map.bolgeler ?? []).map((b) => ({
    b,
    polys: [
      ...(b.tarihi ? (data.historical?.get(b.tarihi.yil)?.get(b.tarihi.ad.toLowerCase()) ?? []) : []),
      ...(b.ulkeler ?? []).flatMap((iso) => data.countries.get(iso.toUpperCase()) ?? []),
      ...(b.noktalar && b.noktalar.length >= 3 ? [[b.noktalar.map(([lon, lat]) => [lon, lat] as const)]] : []),
    ] as Polygon[],
  }));
  // The period of the scene's first atlas state colours the rest of its map.
  const year = named.find((n) => n.b.tarihi)?.b.tarihi?.yil;
  const snapshot = year !== undefined ? data.historical?.get(year) : undefined;
  const others = snapshot ? backgroundStates(snapshot, world.bounds, named.flatMap((n) => (n.b.tarihi ? [{ name: n.b.tarihi.ad, color: n.b.renk, polys: n.polys }] : [])), isPolity) : [];
  // Realistic borders: each state is rebuilt from today's provinces whose centre lies in its outline (AdminUnits) —
  // the script's own regions first, then the named atlas states, then the rest; a state no province falls in keeps its
  // own outline. Modern countries ("ulkeler") are drawn as they are.
  const groups = [
    named.flatMap((n, i) => (n.b.noktalar && n.b.noktalar.length >= 3 && !n.b.tarihi && !n.b.ulkeler?.length ? [{ key: i, polys: n.polys }] : [])),
    named.flatMap((n, i) => (n.b.tarihi && !n.b.ulkeler?.length ? [{ key: i, polys: n.polys }] : [])),
    others.map((o, j) => ({ key: named.length + j, polys: o.polys })),
  ];
  const built = data.admin ? assignUnits(data.admin, groups, world.bounds) : new Map<number, AdminUnit[]>();
  const coast = data.admin ? coastEdges(unitsIn(data.admin, world.bounds)) : new Set<string>();
  const shape = (key: number, polys: readonly Polygon[]) => {
    const units = built.get(key);
    if (!units?.length) return { fill: polys, label: polys, border: undefined, coast: undefined };
    const outline = dissolve(units);
    // The border where it meets other land only; the coastline is drawn by the map, and the colour reaches it.
    const shore = linesPath(v, dissolve(units, (e) => coast.has(e)).lines);
    return { fill: unitPolygons(units) as Polygon[], label: outline.rings.length ? outline.rings.map((r) => [r] as Polygon) : polys, border: linesPath(v, dissolve(units, (e) => !coast.has(e)).lines), coast: shore || undefined };
  };
  // Each named state's largest piece in view: its name must fit inside it (placeStateLabels).
  const rings: (readonly (readonly [number, number])[] | undefined)[] = others.map(() => undefined);
  const sweeps: { territory: number; start: number; bands: ReturnType<typeof spreadBands> }[] = [];
  const territories: V3GeoMap["territories"][number][] = [
    ...others.map((s, j) => {
      const sh = shape(named.length + j, s.polys);
      return { d: polygonsPath(v, sh.fill), ...(sh.border !== undefined ? { border: sh.border } : {}), ...(sh.coast ? { coast: sh.coast } : {}), color: s.color, label: "", start: 0 };
    }),
    ...named.map(({ b, polys }, i) => {
      const sh = shape(i, polys);
      // A state's later land under the same name (its conquest drawn as a second region) carries no second name.
      const again = named.slice(0, i).some((n) => n.b.ad.trim().toLowerCase() === b.ad.trim().toLowerCase());
      const at = again ? undefined : labelPoint(v, sh.label, b.ad, zoom0, height, nameClip);
      rings.push(at?.ring);
      const pin = b.etiket_konum && !again ? projectNear(v, b.etiket_konum[0], b.etiket_konum[1]) : undefined;
      const anchor = pin ? { labelX: r1(pin[0]), labelY: r1(pin[1]) } : at ? { labelX: at.x, labelY: at.y } : {};
      const spread = b.yayilma ? spreadBands(v, built.get(i) ?? [], b.yayilma.kaynak) : undefined;
      if (spread?.length) sweeps.push({ territory: others.length + i, start: lineStart(b.yayilma!.satir, i), bands: spread });
      // With an army marching on the same line, the front keeps the army's pace: the land beyond where the march ends
      // falls after the army arrives, at the same speed (the Rubicon's red first ran ahead of Caesar to Calabria).
      const army = b.yayilma ? (map.ordular ?? []).find((o) => o.yol?.length && (o.yol_satir ?? o.satir) === b.yayilma!.satir) : undefined;
      const units = built.get(i) ?? [];
      let sweepScale: number | undefined;
      if (army && units.length > 1) {
        const from = b.yayilma!.kaynak;
        const dist = (p: readonly [number, number]) => Math.hypot((p[0] - from[0]) * Math.cos((from[1] * Math.PI) / 180), p[1] - from[1]);
        const ds = units.map((u) => dist(u.centre));
        const reach = dist(army.yol![army.yol!.length - 1]!) - Math.min(...ds);
        // At most a little over twice the march, so the sweep still ends within the scene's next lines.
        if (reach > 0) sweepScale = Math.round(Math.min(2.2, Math.max(1, (Math.max(...ds) - Math.min(...ds)) / reach)) * 100) / 100;
      }
      return {
        d: polygonsPath(v, sh.fill),
        ...(sh.border !== undefined ? { border: sh.border } : {}),
        ...(sh.coast ? { coast: sh.coast } : {}),
        color: b.renk,
        label: again ? "" : b.ad,
        ...anchor,
        ...(at ? { labelSize: at.size } : {}),
        start: b.yayilma ? lineStart(b.yayilma.satir, i) : lineStart(b.satir, i),
        ...(b.bitis_satir !== undefined ? { end: lineStart(b.bitis_satir, i) } : {}),
        ...(spread?.length ? { spread: spread.map(({ d, delay }) => ({ d, delay })), ...(sweepScale && sweepScale > 1 ? { sweepScale } : {}) } : {}),
      };
    }),
  ];
  // A state whose name a later conquest sweeps over loses the name as the front passes it (owner, 22 Oct 2026: the
  // Senate's name stayed on Caesar's red).
  for (const [ti, t] of territories.entries()) {
    if (t.labelX === undefined || t.labelY === undefined || !t.label) continue;
    for (const s of sweeps) {
      if (s.territory === ti || s.start <= t.start) continue;
      const band = s.bands.find((b) => b.rings.some((r) => insideRing(t.labelX!, t.labelY!, r)));
      if (band) territories[ti] = { ...t, covered: { start: s.start, delay: band.delay } };
    }
  }
  const toPx = (p: readonly [number, number]) => {
    const [x, y] = projectNear(v, p[0], p[1]);
    return { x: r1(x), y: r1(y) };
  };
  // A key's zoom: how much of the world's width its view shows against the frame (the closest view is 1).
  const camera = moving
    ? world.keys
        .map((k, i) => ({ frame: i === 0 ? 0 : lineStart(k.satir, i), ...toPx([k.view.lon0, k.view.lat0]), zoom: Math.round(((width / k.view.spanLon) * v.spanLon * 1000) / v.width) / 1000 }))
        .sort((a, b) => a.frame - b.frame)
    : undefined;
  const battles = (map.savaslar ?? []).map((w, i) => ({ ...toPx(w.konum), label: w.ad, start: lineStart(w.satir, i) }));
  // On the close map rivers are as wide as they are (OpenStreetMap's, else Natural Earth's at a default width): water
  // for ships, never land for houses, woods or tokens.
  const closeMap = map.genislik_km !== undefined && map.genislik_km <= CLOSE_MAP_MAX_KM;
  const pxPerKm = v.width / (v.spanLon * 111.32 * Math.max(0.2, Math.cos((v.lat0 * Math.PI) / 180)));
  const { riverBands, onLand } = landTest(map, data, v);
  // A ship is hauled over land only where the water is known (OpenStreetMap's coast or rivers on a close map): on
  // Natural Earth's coarse coast a sea route cutting a cape, or a river fleet, would look dragged over the fields.
  const knownWater = closeMap && Boolean(data.closeWater);
  // Water within `km` of a place: points on rings round it (eight ways, four distances).
  const nearWater = (p: readonly [number, number], km: number) => {
    const kx = 111.32 * Math.max(0.2, Math.cos((p[1] * Math.PI) / 180));
    for (let r = 1; r <= 4; r++)
      for (let a = 0; a < 8; a++) {
        const d = (km * r) / 4;
        if (!onLand([p[0] + (Math.cos((a * Math.PI) / 4) * d) / kx, p[1] + (Math.sin((a * Math.PI) / 4) * d) / 110.57])) return true;
      }
    return false;
  };
  // Tokens are spaced on screen by the renderer (MapUnits), for whatever zoom the camera is at.
  // Vehicles: a script's ship takes its period's look; the rest are drawn as named.
  // A ship the writer set on land where the water is known stands in the nearest water (Belgrade's trials: the Ottoman
  // fleet "at Belgrade" drawn in the fields beside the Sava) — within a few hundred metres to a few km, by the map's
  // width; further inland the writer pointed at a place, and the route rules below keep the ship afloat.
  const starts = shipStarts(map, onLand, knownWater, width);
  // What points at a ship's written place follows it into the water: fire, planes flying at it, a badge on it.
  const aimAt = atDrawnShip(map, starts);
  const badges = (map.rozetler ?? []).map((r, i) => ({ castId: r.karakter, label: opts.castName?.(r.karakter) ?? r.karakter, start: lineStart(r.satir, i), ...(r.bitis_satir !== undefined ? { end: lineStart(r.bitis_satir, i) } : {}), ...(r.yol_satir !== undefined && r.yol?.length ? { moveStart: lineStart(r.yol_satir, i) } : {}), ...(r.x_satir !== undefined ? { crossed: toldStart(opts, lineStart, r.x_satir, i, TOLD_WORDS.olum) } : {}), path: [aimAt(r.konum), ...(r.yol ?? [])].map((p) => toPx(p)) }));
  const written = (map.araclar ?? []).map((a, i) => {
    const route = [starts[i]!, ...(a.tur === "ucak" ? routeFrom(a, starts[i]!, a.yol ?? []).map((p, k, all) => (k === all.length - 1 ? aimAt(p) : p)) : (a.yol ?? []))];
    // A haul goes from water to water (1453: the Bosphorus to the Golden Horn). A ship's route that starts or ends on
    // land is the writer pointing at the place it sails for (the Belgrade run sent its fleet to the fortress itself):
    // the ship keeps to the water and stops at the shore, with no haul.
    // Land at the end: the fleet lands there, it stops at the shore. Land at the start: a fleet a few hundred metres
    // from the water puts off from that shore — a haul when the land goes on to more water (the 1453 haul's first
    // point stood up the Bosphorus shore); further inland the writer pointed at a place, and the route starts afloat.
    const stretches = knownWater && SHIPS.has(a.tur) && a.yol?.length ? overlandStretches(route, toPx, onLand) : [];
    const fromShore = stretches[0]?.from === 0 && nearWater(a.konum, SHORE_KM);
    const ends = { from: stretches[0]?.from === 0 && !fromShore ? stretches[0].to : 0, to: stretches[stretches.length - 1]?.to === 1 ? stretches[stretches.length - 1]!.from : 1 };
    const kept = ends.from > 0 || ends.to < 1 ? cutRoute(route.map((p) => toPx(p)), ends.from, ends.to) : route.map((p) => toPx(p));
    const hauls = stretches.filter((o) => (o.from > 0 || fromShore) && o.to < 1).map((o) => ({ from: Math.round(((o.from - ends.from) / (ends.to - ends.from || 1)) * 1000) / 1000, to: Math.round(((o.to - ends.from) / (ends.to - ends.from || 1)) * 1000) / 1000 }));
    const count = Math.max(1, Math.min(6, Math.round(a.sayi ?? 1)));
    const lost = a.kayip_satir !== undefined ? Math.min(count, Math.max(0, Math.round(a.kayip ?? 0))) : 0;
    const start = lineStart(a.satir, i);
    const losses = lost ? unitLossDelaysS(lost) : [];
    // The first one goes down on the word that tells it ("Sunk"), the rest after it as before.
    const fps = opts.fps ?? 30;
    const told = lost ? opts.toldAt?.(a.kayip_satir, TOLD_WORDS.kayip) : undefined;
    const lossStart = lost ? (told !== undefined ? Math.max(start, told - Math.round(losses[0]! * fps)) : lineStart(a.kayip_satir, i)) : undefined;
    return {
      kind: a.tur === "gemi" ? shipLook(opts.year) : a.tur,
      color: a.renk,
      count,
      ...(lost ? { lossStart: lossStart!, losses } : {}),
      start,
      ...(a.bitis_satir !== undefined ? { end: lineStart(a.bitis_satir, i) } : {}),
      path: kept,
      ...(a.yol?.length && kept.length > 1 ? { moveStart: lineStart(a.yol_satir ?? a.satir, i) } : {}),
      ...(a.hedef ? { target: toPx(aimAt(a.hedef)), fireStart: toldStart(opts, lineStart, a.ates_satir ?? a.yol_satir ?? a.satir, i, TOLD_WORDS.ates, start) } : {}),
      ...(hauls.length ? { overland: hauls } : {}),
    };
  });
  // A ship goes down no sooner than the shots aimed at it land (the Taranto Short, 11 Nov 2026: the battleship sank on the
  // line before the torpedo planes reached her), as a place catches fire (fires, below).
  const narratedWritten = narratedVehicles(map, written, (p) => toPx(p), aimAt, lineStart, opts);
  // Every shot a group fires: its first target and each later step's.
  const shotsOf = (v: VehiclePlan) => [...(v.target && v.fireStart !== undefined ? [{ at: v.target, from: v.fireStart }] : []), ...(v.legs ?? []).flatMap((l) => (l.target && l.fireStart !== undefined ? [{ at: l.target, from: l.fireStart }] : []))];
  const vehicles = narratedWritten.map((w) => {
    const at = w.path[w.path.length - 1];
    const land = at && w.lossStart !== undefined && SHIPS.has(w.kind) ? narratedWritten.filter((o) => o !== w).flatMap(shotsOf).filter((o) => Math.hypot(o.at.x - at.x, o.at.y - at.y) <= 40).map((o) => o.from + Math.round(FIRE_LANDS_S * (opts.fps ?? 30))) : [];
    return land.length && Math.min(...land) > w.lossStart! ? { ...w, lossStart: Math.min(...land) } : w;
  });
  const close = map.genislik_km !== undefined && map.genislik_km <= CLOSE_MAP_MAX_KM ? closeGround(map, v, toPx, onLand, lineStart, opts.year, tilt !== undefined ? mapWorld(map, width, height, false).view : undefined) : undefined;
  // Lines where tokens are lost are fights: the two sides close in and strike while the losses fall.
  const fightLines = [...new Set((map.birlikler ?? []).flatMap((u) => u.yerler.filter((y) => (y.kayip ?? 0) > 0).map((y) => y.satir)))];
  const fights = fightLines.map((l, i) => ({ start: lineStart(l, i), durationS: Math.round((UNIT_LOSS_FIRST_S + (Math.max(...(map.birlikler ?? []).flatMap((u) => u.yerler.filter((y) => y.satir === l).map((y) => Math.min(u.sayi, y.kayip ?? 0)))) - 1) * UNIT_LOSS_GAP_S + 1.2) * 10) / 10 }));
  const fps = opts.fps ?? 30;
  // A glow or a highlight lasts while its line is told, at least GLOW_MIN_S.
  const glowEnd = (satir: number, bitis: number | undefined, order: number) => {
    const start = lineStart(satir, order);
    return Math.max(start + Math.round(GLOW_MIN_S * fps), bitis !== undefined ? lineStart(bitis, order) : (opts.lineEnd?.(satir) ?? start) + Math.round(0.5 * fps));
  };
  // Where the other sides stand on a line (the middle of their latest formations): a deep front's rear lines and a
  // rout go away from it.
  const sides = map.birlikler ?? [];
  const latest = (u: (typeof sides)[number], line: number) => [...u.yerler].filter((y) => y.satir <= line).sort((a, b) => b.satir - a.satir)[0] ?? [...u.yerler].sort((a, b) => a.satir - b.satir)[0];
  const enemyAt = (ui: number, line: number): [number, number] | undefined => {
    // The other sides only: a side's wings and reserve are no enemies of its center.
    const cs = sides.flatMap((o) => (o.taraf === sides[ui]!.taraf || !latest(o, line) ? [] : [formationCentre(latest(o, line)!)]));
    return cs.length ? [cs.reduce((a, c) => a + c[0], 0) / cs.length, cs.reduce((a, c) => a + c[1], 0) / cs.length] : undefined;
  };
  // The one enemy front on a line, as written, when it is the one attacking there and this side is not: the side charged
  // lies along the charging line (faceEnemy). Both ways at once, each turned to the other's written line and they swapped.
  const attacking = (y: { readonly hareket?: string } | undefined) => y?.hareket === "hucum" || y?.hareket === "ilerle";
  const enemyFrontAt = (ui: number, line: number): readonly (readonly [number, number])[] | undefined => {
    const fs = sides.flatMap((o) => (o.taraf === sides[ui]!.taraf || !latest(o, line) ? [] : [latest(o, line)!]));
    const own = latest(sides[ui]!, line);
    return fs.length === 1 && "cephe" in fs[0]! && attacking(fs[0]) && fs[0]!.satir === line && !attacking(own) ? fs[0]!.cephe : undefined;
  };
  // A front's lines lie this far apart, and a routed side scatters about as far: a share of the map.
  const gapKm = (map.genislik_km ?? 1000) * 0.035;
  // The close map's lakes and sea (its own coast and lakes when the plan has them; rivers are crossed, not stood off):
  // a land unit's token on them is pulled to the nearest shore unless the step drives it into the water.
  const dryLand = closeMap ? landOf(data.land, data.lakes) : undefined;
  // A front written along one of the map's roads (every point within ~3% of the map of it) is a column on the march.
  const roadLines = (map.yollar ?? []).filter((r) => r.noktalar.length >= 2).map((r) => r.noktalar.map((p) => toPx(p)));
  const roadReachPx = Math.max(0.3, (map.genislik_km ?? 0) * 0.03) * pxPerKm;
  const alongRoad = (line: readonly (readonly [number, number])[]) => line.length >= 2 && roadLines.some((r) => line.every((p) => nearestOnLine(r, toPx(p)).d <= roadReachPx));
  // What each step came from (its line, whether the unit holds there) and the lines its name is shown on, for the
  // narrated order of the moves below (NarratedMoves).
  const stepSources: StepSource[][] = [];
  const calloutLines: number[][] = [];
  const builtUnits = sides.map((u, i) => {
    const count = Math.max(1, Math.min(24, Math.round(u.sayi)));
    let alive = count;
    const steps = [...u.yerler]
      .sort((a, b) => a.satir - b.satir)
      .map((y, si) => {
        const before = alive;
        alive = Math.max(0, alive - Math.max(0, Math.round(y.kayip ?? 0)));
        // A front written end-on to the enemy turns to face it (faceEnemy; a flanking sweep keeps its own route).
        const enemy = enemyAt(i, y.satir);
        // Not a column on the march along a road (an ambush's victims: Trasimene's Romans strung along the shore road), nor
        // a front the turn would carry into a lake or the sea (the beaten side pushed against the shore, enemies all round).
        const turned = "cephe" in y && enemy && !y.uzerinden && !alongRoad(y.cephe) ? faceEnemy(y.cephe, enemy, enemyFrontAt(i, y.satir)) : undefined;
        const wetter = turned && "cephe" in y && dryLand && landUnit(u) && !y.suya && wetShare(turned, dryLand) > wetShare(y.cephe, dryLand);
        const facing = turned && !wetter ? { ...y, cephe: turned } : y;
        // Driven into the water ("suya"): a cluster takes its water places first, as it takes its land ones otherwise.
        const placed = formationPoints(facing, count, y.suya ? (p) => !onLand(p) : onLand, closeMap ? map.genislik_km! * CLOSE_FORMATION_SHARE : undefined, { gapKm, ...(enemy ? { enemy } : {}) });
        const spread = y.bozgun ? routScatter(placed, gapKm * 1.3, i * 100 + si) : placed;
        const ashore = dryLand && !y.suya && landUnit(u) ? pullAshore(spread, dryLand, Math.max(1, map.genislik_km! * 0.25)) : { points: spread, pulled: 0 };
        if (ashore.pulled) opts.note?.(`"${u.ad ?? u.taraf}" ${y.satir}. satırda suda duruyordu: ${ashore.pulled} birliği en yakın kıyıya alındı (suya sürülüyorsa o adıma "suya": true)`);
        // Losses one by one as the fight goes on (owner, 22 Oct 2026: "then wiped out one by one with the narration").
        return {
          start: lineStart(y.satir, i),
          points: ashore.points.map((p) => toPx(p)),
          alive,
          ...(before > alive ? { losses: unitLossDelaysS(before - alive) } : {}),
          ...(y.bozgun ? { rout: true } : {}),
          ...(y.etiket ? { label: y.etiket } : {}),
          // A cluster's circles stand in a disc on a dotted map (closeUnitStyle), a front's in ranks.
          ...("kume" in y && !y.bozgun ? { heap: true } : {}),
          // A sweep round a flank (Tactics "kusat"): the tokens go the long way, one after another, a column.
          ...(si > 0 && y.uzerinden ? { via: toPx(y.uzerinden), through: Array.from({ length: count }, (_, k) => k) } : {}),
        };
      })
      .map((st, si, all) => (si > 0 && close ? { ...st, ...throughBreach(all[si - 1]!.points, st.points, st.start, close.walls) } : st));
    const highlights = (u.vurgu ?? []).map((l) => ({ start: lineStart(l, i), end: glowEnd(l, undefined, i) }));
    // The unit's name while the narrator speaks of it or it moves (the tactics are read as they happen).
    const named = [...new Set([...(u.vurgu ?? []), ...u.yerler.filter((y, yi) => yi > 0 && ((y.hareket && y.hareket !== "tut") || y.bozgun)).map((y) => y.satir)])].sort((a, b) => a - b);
    const callouts = u.ad ? named.map((l) => ({ start: lineStart(l, i), end: glowEnd(l, undefined, i) })) : [];
    // A unit holds where it is told to hold, or given no move and the same place: its formation does not turn as the
    // enemy moves (the narrator tells someone else's move then).
    const sorted = [...u.yerler].sort((a, b) => a.satir - b.satir);
    stepSources.push(sorted.map((y, si) => {
      const prev = sorted[si - 1];
      const still = !y.bozgun && !(y.kayip ?? 0) && !y.uzerinden && (y.hareket === "tut" || (!y.hareket && !!prev && kmBetween(formationCentre(prev), formationCentre(y)) < gapKm * 0.25));
      return { satir: y.satir, hold: si > 0 && still };
    }));
    calloutLines.push(u.ad ? named : []);
    return { side: u.taraf, color: u.renk, emblem: u.amblem, ...(u.harf ? { letters: u.harf.slice(0, 3) } : {}), ...(u.tur ? { kind: u.tur } : {}), ...(u.etiket ? { label: u.etiket } : {}), ...(u.ad ? { name: u.ad } : {}), ...(callouts.length ? { callouts } : {}), ...(highlights.length ? { highlights } : {}), steps };
  });
  // The moves in the narrator's order (owner, 9 Nov 2026): holds kept still, one step per line, each unit setting off
  // on the word that names it; its name callout goes with its move.
  const told = narrateMoves(builtUnits, stepSources, { start: (l) => lineStart(l, 0), end: (l) => opts.lineEnd?.(l), told: (l, w) => opts.toldAt?.(l, w) }, opts.fps ?? 30, unitLossDelaysS);
  const fitted = (u: (typeof told.units)[number]) =>
    opts.sceneFrames === undefined ? u : { ...u, steps: u.steps.map((st) => (st.losses ? { ...st, losses: fitLossDelaysS(st.losses, (opts.sceneFrames! - st.start) / (opts.fps ?? 30)) } : st)) };
  const units = told.units.map(fitted).map((u, ui) => (u.callouts ? { ...u, callouts: u.callouts.map((c, k) => ({ ...c, start: told.moved.get(`${ui}|${calloutLines[ui]![k]}`) ?? c.start })) } : u));
  separateFronts(units, gapKm * 1.15 * pxPerKm);
  // The siege's events in the order the narration tells them (siegeAfterShots): a wall opens on the word that tells its
  // breach, after its guns' first shot has landed and no later than the first column set off through it; a town burns on
  // the word that tells its fire, from where the wall broke.
  // A siege event's word only counts on its own line (toldAt also looks to the lines round it, for the guns' "open fire"):
  // a town told burning on line 0 does not wait for a "burns" the narrator says on line 4.
  const ownWord = (line: number, order: number, word: RegExp) => {
    const at = opts.toldAt?.(line, word);
    const end = opts.lineEnd?.(line);
    return at !== undefined && at >= lineStart(line, order) && (end === undefined || at <= end) ? at : undefined;
  };
  const siegeClose = close
    ? siegeAfterShots(close, vehicles, opts.fps ?? 30, opts.sceneFrames, {
        breachAt: (wi) => ((g) => (g ? ownWord(g.satir, wi, TOLD_WORDS.gedik) : undefined))(map.surlar?.[wi]?.gedik),
        crossAt: (wi) => {
          const at = close.walls[wi]?.breach;
          const starts = at ? units.flatMap((u) => u.steps.filter((st) => st.via && st.through?.length && Math.hypot(st.via.x - at.x, st.via.y - at.y) < 1).map((st) => st.start)) : [];
          return starts.length ? Math.min(...starts) : undefined;
        },
        burnAt: (si) => ((y) => (y?.yanma_satir !== undefined ? ownWord(y.yanma_satir, si, TOLD_WORDS.yangin) : undefined))(map.yerlesimler?.[si]),
      })
    : undefined;
  // A unit's move arrow is drawn as that unit sets off (its colour, its line; of two such units the one whose new place
  // is nearer the arrow's head), not with the line's first word.
  const arrowStart = (o: NonNullable<SceneMap["oklar"]>[number], order: number) => {
    const base = lineStart(o.satir, order);
    if (o.satir === undefined || !o.renk) return base;
    const head = o.noktalar.length ? toPx(o.noktalar[o.noktalar.length - 1]!) : undefined;
    const hits = units.flatMap((u, ui) => {
      const at = u.color === o.renk ? told.moved.get(`${ui}|${o.satir}`) : undefined;
      const st = at !== undefined ? u.steps.find((x) => x.start === at) : undefined;
      if (at === undefined || !st) return [];
      const c = { x: st.points.reduce((a, p) => a + p.x, 0) / Math.max(1, st.points.length), y: st.points.reduce((a, p) => a + p.y, 0) / Math.max(1, st.points.length) };
      return [{ at, d: head ? Math.hypot(c.x - head.x, c.y - head.y) : 0 }];
    });
    return hits.length ? hits.sort((x, y) => x.d - y.d)[0]!.at : base;
  };
  // Siege lines drawn stage by stage, each with its length (Dyrrhachium's "20 km").
  const siegeLines = (map.kusatma_hatlari ?? []).map((s, i) => {
    const km = lineKm(s.noktalar);
    const length = km >= 10 ? `${Math.round(km)} km` : km >= 1 ? `${Math.round(km * 10) / 10} km` : `${Math.round(km * 1000)} m`;
    return { points: s.noktalar.map((p) => toPx(p)), start: lineStart(s.satir, i), durationS: s.sure_sn ?? SIEGE_LINE_S, color: s.renk ?? "#7a5230", label: s.ad ? `${s.ad} · ${length}` : length };
  });
  // A close-map speaker with no badge of the writer's stands with their side from the line they first speak, at one of
  // its tokens. The badge rises ~140 px over its place, so it takes the token where it hides the least — walls,
  // buildings, cities, guns and ships, enemy tokens, other badges (Belgrade: the defender's badge sat on the fortress and
  // its name) — the formation's middle first (a siege ring's on its land arc).
  const px = height / 1080 / zoom0;
  const hides = (p: XY, q: XY) => q.x > p.x - 75 * px && q.x < p.x + 75 * px && q.y > p.y - 140 * px && q.y < p.y + 6 * px;
  // The words rise over the badge while it speaks (ShotView's map bubble): what lies there counts half (the Danube
  // trial: the sultan's shout covered his sinking ships).
  const under = (p: XY, q: XY) => q.x > p.x - 250 * px && q.x < p.x + 250 * px && q.y > p.y - 230 * px && q.y <= p.y - 140 * px;
  const fixed = [
    ...(close?.walls ?? []).flatMap((w) => [...w.points, ...w.towers, ...w.gates].map((q) => ({ q, w: 1 }))),
    ...(close?.buildings ?? []).map((q) => ({ q, w: 2 })),
    ...(map.sehirler ?? []).map((c) => ({ q: toPx(c.konum), w: 2 })),
    ...vehicles.flatMap((a) => [a.path[0], a.path[a.path.length - 1], a.target, ...(a.legs ?? []).flatMap((l) => [l.path[l.path.length - 1], l.target])].flatMap((q) => (q ? [{ q, w: 1 }] : []))),
  ];
  // While they speak, the badge and room for its bubble over it (~240 px) stay inside the view the camera rests on for
  // each of their lines (Belgrade: the camera closed in on the castle and left the defender's badge at the top edge).
  const viewsFor = (lines: readonly number[]) =>
    lines.map((l) => {
      const frame = lineStart(l, 0);
      const key = camera ? [...camera].reverse().find((c) => c.frame <= frame) ?? camera[0]! : { x: width / 2, y: height / 2, zoom: 1 };
      return { x: key.x, y: key.y, half: { x: width / 2 / key.zoom, y: height / 2 / key.zoom }, k: height / 1080 / key.zoom };
    });
  type View = ReturnType<typeof viewsFor>[number];
  const whole = (p: XY, vw: View, up: number) => p.x - 95 * vw.k > vw.x - vw.half.x && p.x + 95 * vw.k < vw.x + vw.half.x && p.y - up * vw.k > vw.y - vw.half.y && p.y + 20 * vw.k < vw.y + vw.half.y;
  // A badge on screen and silent is still seen whole (Kosovo 1389: Lazar's badge sat cut at the top edge while Bayezid
  // spoke, the camera resting on the armies below): every camera stop it is up for that has its place in view keeps
  // the portrait, its name scroll and a little room for the shot's slow push in (~160 px) inside.
  // The frame shows a little less than the map's own view: the set's 3% overscan and the shot's slow push to 1.08
  // (ShotView, Director) — whole means inside what is left of it.
  const PUSH = 1.12;
  const shownViews = (b: { readonly start: number; readonly end?: number }, p0: XY): View[] => {
    const keys = camera?.length ? camera : [{ frame: 0, x: width / 2, y: height / 2, zoom: 1 }];
    return keys.flatMap((c, i) => {
      const half = { x: width / 2 / c.zoom, y: height / 2 / c.zoom };
      const up = (keys[i + 1]?.frame ?? Infinity) > b.start && (b.end === undefined || c.frame < b.end);
      return up && Math.abs(p0.x - c.x) < half.x && Math.abs(p0.y - c.y) < half.y ? [{ x: c.x, y: c.y, half: { x: half.x / PUSH, y: half.y / PUSH }, k: height / 1080 / c.zoom }] : [];
    });
  };
  type Mark = { q: XY; w: number };
  const badgeCost = (p: XY, marks: readonly Mark[], views: readonly View[], shown: readonly View[] = []) => {
    const seen = views.filter((vw) => whole(p, vw, 240)).length;
    const cut = shown.filter((vw) => !whole(p, vw, 160)).length;
    return (views.length - seen) * 100 + cut * 30 + marks.reduce((a, m) => a + (m.q === p ? 0 : hides(p, m.q) ? m.w : under(p, m.q) ? m.w / 2 : 0), 0);
  };
  // A writer's badge standing on the close map moves a little off what it hides (Belgrade's fourth trial: Mehmed's badge
  // stood on his own retreating tokens): up to three steps of ~55 px round its place, each step costing a little, so it
  // stays beside the place it points at. A travelling badge keeps its route.
  // The writer's army markers as drawn (a token under its name, marching its route).
  const armyMarks = (map.ordular ?? []).map((a, i) => ({
    ...toPx(a.konum),
    label: a.ad,
    color: a.renk,
    start: lineStart(a.satir, i),
    ...(a.yol?.length ? { path: [a.konum, ...a.yol].map((p) => toPx(p)), moveStart: lineStart(a.yol_satir ?? a.satir, i) } : {}),
  }));
  const tokensFrom = (from: number): Mark[] => units.flatMap((u) => u.steps.filter((st, si) => (u.steps[si + 1]?.start ?? Infinity) > from).flatMap((st) => st.points.map((q) => ({ q, w: 1 }))));
  // Off the army markers on every map (a 70 km map is "close" too: Gallipoli's badges hid both armies' names there).
  const placed = spaceBadges(badgesBesideArmies(close
    ? badges.map((b) => {
        const p0 = b.path[0];
        if (!p0 || b.path.length !== 1) return b;
        const marks = [...fixed, ...tokensFrom(b.start), ...badges.flatMap((o) => (o !== b && o.path[0] ? [{ q: o.path[0], w: 5 }] : []))];
        const views = viewsFor(opts.badgeLines?.get(b.castId) ?? []);
        const shown = shownViews(b, p0);
        const spots = [p0, ...[1, 2, 3].flatMap((d) => Array.from({ length: 8 }, (_, j) => ({ x: r1(p0.x + Math.cos((j * Math.PI) / 4) * d * BADGE_STEP_PX * px), y: r1(p0.y + Math.sin((j * Math.PI) / 4) * d * BADGE_STEP_PX * px) })))];
        const cost = (p: XY, i: number) => badgeCost(p, marks, views, shown) + Math.ceil(i / 8) * 1.5;
        const best = spots.reduce((a, p, i) => (cost(p, i) < cost(a.p, a.i) ? { p, i } : a), { p: p0, i: 0 });
        return best.i ? { ...b, path: [best.p] } : b;
      })
    : badges, armyMarks, camera, height), camera, height, Boolean(opts.relief), tilt !== undefined ? TILT_BADGE_TALL : 1);
  const sideBadges: NonNullable<V3GeoMap["badges"]>[number][] = [];
  for (const [i, s] of (opts.sideBadges ?? []).entries()) {
    const yerler = [...(map.birlikler?.[s.taraf]?.yerler ?? [])].sort((a, b) => a.satir - b.satir);
    let k = 0;
    while (k + 1 < yerler.length && yerler[k + 1]!.satir <= s.satir) k++;
    const pts = units[s.taraf]?.steps[k]?.points ?? [];
    if (!pts.length) continue;
    // The other sides where they stand on that line.
    const enemies = units.flatMap((u, ui) => {
      if (ui === s.taraf) return [];
      let j = 0;
      while (j + 1 < u.steps.length && u.steps[j + 1]!.start <= lineStart(s.satir, 0)) j++;
      return u.steps[j]?.points ?? [];
    });
    const marks = [...fixed, ...enemies.map((q) => ({ q, w: 1 })), ...pts.map((q) => ({ q, w: 0.5 })), ...[...placed, ...sideBadges].flatMap((b) => (b.path[0] ? [{ q: b.path[0], w: 5 }] : []))];
    const middle = yerler[k] && "kume" in yerler[k]! ? 0 : Math.floor(pts.length / 2);
    const order = Array.from({ length: pts.length }, (_, j) => pts[(middle + (j % 2 ? (j + 1) / 2 : -j / 2) + pts.length * 2) % pts.length]!);
    const views = viewsFor(s.satirlar);
    // A token free of the other badges' whole boxes first (badgeRoom: their scrolls too, not hides' ~150 px).
    const label = opts.castName?.(s.karakter) ?? s.karakter;
    const start = lineStart(s.satir, (map.rozetler?.length ?? 0) + i);
    const zoom = camera?.length ? ([...camera].reverse().find((c) => c.frame <= start) ?? camera[0]!).zoom : 1;
    const near = [...placed, ...sideBadges].flatMap((o) => (o.path.at(-1) && !((o.end ?? Infinity) <= start) ? [{ at: o.path.at(-1)!, ...badgeRoom(o.label, label, height / 1080 / zoom, Boolean(opts.relief), tilt !== undefined ? TILT_BADGE_TALL : 1) }] : []));
    const covers = (p: XY) => near.filter((o) => Math.abs(p.x - o.at.x) < o.x && Math.abs(p.y - o.at.y) < o.y).length * 1000;
    const cost = (p: XY) => covers(p) + badgeCost(p, marks, views);
    const at = order.reduce((best, p) => (cost(p) < cost(best) ? p : best), order[0]!);
    sideBadges.push({ castId: s.karakter, label, start, path: [at] });
  }
  // A unit's spokesman stands on its tokens, the cheapest of them — but the badges counted there are only ~150 px wide
  // (hides), not their scrolls (the Siege of Baghdad Short, 13 Nov 2026: "Safavid Infantryman" landed 40 px beside
  // Bektash Khan's badge, his name under it). Spaced with the others like every badge (the earlier ones stay).
  const allBadges = sideBadges.length ? spaceBadges([...placed, ...sideBadges], camera, height, Boolean(opts.relief), tilt !== undefined ? TILT_BADGE_TALL : 1) : placed;
  // Marks over the map (DFT Tarih): the strength bar, white flags, flames, glows and the date stamp.
  // A state named by a glow: the territory under that name on screen when it starts (a conquest's later land shares it).
  const territoryNamed = (name: string, at: number) => {
    const key = name.trim().toLowerCase();
    const hits = named.flatMap((n, i) => (n.b.ad.trim().toLowerCase() === key ? [others.length + i] : []));
    return hits.filter((ti) => territories[ti]!.start <= at && (territories[ti]!.end === undefined || territories[ti]!.end! > at)).pop() ?? hits[0];
  };
  const strength = (map.guc ?? []).map((g, i) => ({
    start: lineStart(g.satir, i),
    ...(g.bitis_satir !== undefined ? { end: lineStart(g.bitis_satir, i) } : {}),
    sides: g.taraflar.map((t) => ({ label: t.ad, color: t.renk, count: t.sayi, value: strengthValue(t.sayi) })) as unknown as readonly [V3StrengthSide, V3StrengthSide],
  }));
  const flags = (map.teslim ?? []).map((t, i) => ({ ...toPx(t.konum), start: lineStart(t.satir, i), ...(t.ad ? { label: t.ad } : {}) }));
  const fireKm = Math.max(0.4, (map.genislik_km ?? 0) * 0.03);
  // A place catches fire on the word that tells it ("hit", "ablaze"), and never before the shots aimed at it land (a
  // second after they are fired).
  const fires = (map.yanginlar ?? []).map((y, i) => {
    const at = toPx(y.konum);
    const size = r1((y.km ?? fireKm) * pxPerKm);
    const shotsLand = vehicles.flatMap(shotsOf).filter((v) => Math.hypot(v.at.x - at.x, v.at.y - at.y) <= Math.max(size, 40)).map((v) => v.from + Math.round(FIRE_LANDS_S * (opts.fps ?? 30)));
    return { ...at, start: toldStart(opts, lineStart, y.satir, i, TOLD_WORDS.yangin, shotsLand.length ? Math.min(...shotsLand) : 0), ...(y.bitis_satir !== undefined ? { end: lineStart(y.bitis_satir, i) } : {}), size };
  });
  const glows = (map.vurgular ?? []).flatMap((g, i): NonNullable<V3GeoMap["glows"]>[number][] => {
    const start = lineStart(g.satir, i);
    const end = glowEnd(g.satir, g.bitis_satir, i);
    const territory = g.bolge ? territoryNamed(g.bolge, start) : undefined;
    if (territory !== undefined) return [{ start, end, territory }];
    return g.konum ? [{ start, end, ...toPx(g.konum), r: r1(((g.km ?? Math.max(1, (map.genislik_km ?? 0) * 0.05)) * pxPerKm) / 2) }] : [];
  });
  const dates = (map.tarih ?? []).map((d, i) => ({ start: lineStart(d.satir, i), text: d.metin })).sort((a, b) => a.start - b.start);
  const fog = closeMap && map.sis ? fogPlan(map.sis, v, toPx, pxPerKm, map.genislik_km!, lineStart) : undefined;
  const drawn: V3GeoMap = {
    land: polygonsPath(v, data.land),
    lakes: polygonsPath(v, data.lakes),
    rivers: linesPath(v, data.rivers),
    territories,
    cities: (map.sehirler ?? []).map((c) => ({ ...toPx(c.konum), label: c.ad })),
    armies: armyMarks,
    ...(map.cizgiler?.length ? { lines: map.cizgiler.map((c, i) => ({ points: c.noktalar.map((p) => toPx(p)), label: c.ad, color: c.renk ?? "#ffd166", start: lineStart(c.satir, i), ...(c.stil === "zincir" ? { chain: true } : {}) })) } : {}),
    arrows: (map.oklar ?? []).map((o, i) => ({ points: o.noktalar.map((p) => toPx(p)), color: o.renk ?? (o.stil === "plan" ? "#3fae3a" : "#e0283c"), ...(o.etiket ? { label: o.etiket } : {}), start: arrowStart(o, i), ...(o.bitis_satir !== undefined ? { end: lineStart(o.bitis_satir, i) } : {}), ...(o.stil === "plan" ? { plan: true } : {}) })),
    ...(siegeLines.length ? { siegeLines } : {}),
    ...(moving ? { world: { width: v.width, height: v.height }, camera } : {}),
    ...(opts.relief ? { relief: opts.relief } : {}),
    ...(opts.reliefDetails?.length ? { reliefDetails: opts.reliefDetails } : {}),
    ...(allBadges.length ? { badges: allBadges } : {}),
    ...(battles.length ? { battles } : {}),
    ...(units.length ? { units } : {}),
    ...(fights.length ? { fights } : {}),
    ...(vehicles.length ? { vehicles } : {}),
    ...(siegeClose ? { close: riverBands.length ? { ...siegeClose, rivers: riverBands.map((r) => ({ d: `M${r.pts.map((p) => `${r1(p.x)} ${r1(p.y)}`).join(" L")}`, width: r1(r.half * 2) })) } : siegeClose } : {}),
    // A province grid step and a bit (0.02° ≈ 2.2 km, ~3 km across the diagonal): the colour then always reaches the coast.
    ...(coast.size ? { coastPad: Math.round((COAST_PAD_KM / ((v.spanLon * 111.32 * Math.max(0.2, Math.cos((v.lat0 * Math.PI) / 180))) / v.width)) * 10) / 10 } : {}),
    ...(opts.era ? { era: opts.era } : {}),
    // The map's time of day (a night raid is drawn dark, with searchlights and flares).
    ...(map.zaman ? { zaman: map.zaman } : {}),
    ...(tilt !== undefined ? { tilt } : {}),
    ...(looks ? tiltViewFrames(looks, lineStart, opts) : {}),
    // The close map's units as small round tokens (or, switched back, as blocks): only where there are kinded units.
    ...(close && units.some((u) => u.kind) ? { unitStyle: closeUnitStyle() } : {}),
    ...(opts.relief || opts.reliefDetails?.length ? atlasMarks(data, v, world.bounds, zoom0, height, opts.language ?? "en", nameClip) : {}),
    // The story's main state (the script names it first) gets the stronger border, like the main state of an atlas map.
    ...(named.length ? { mainTerritory: others.length } : {}),
    ...(strength.length ? { strength } : {}),
    ...(flags.length ? { flags } : {}),
    ...(fires.length ? { fires } : {}),
    ...(glows.length ? { glows } : {}),
    ...(dates.length ? { dates } : {}),
    ...(fog?.banks.length ? { fog } : {}),
  };
  // A tall stage (a native vertical Short) keeps arrow names inside the camera's narrow view; a 16:9 map as before.
  return placeStateLabels(drawn, v.width, v.height, height / 1080 / zoom0, rings, tilt !== undefined ? TILT_BADGE_TALL : 1, height > width ? { width, height } : undefined);
}

/**
 * An atlas's sea names and scale (owner's example map, 21 Oct 2026): every named sea or gulf with room for its name
 * in the world gets it at its centre, in the narration's language; and kilometres per drawn pixel for the scale bar.
 * `clip`: the part of the world names go in (a tilted map's framedBox), else the whole world.
 */
function atlasMarks(data: MapData, v: MapView, bounds: MapWorld["bounds"], zoom: number, frameHeight: number, language: "tr" | "en", clip: Rect = { x0: 0, y0: 0, x1: v.width, y1: v.height }): Pick<V3GeoMap, "seas" | "kmPerPx"> {
  const seas = (data.seas ?? []).flatMap((s) => {
    const box = boxOf(s.polys);
    if (!touchesRound(box, bounds)) return [];
    const label = language === "tr" && s.nameTr ? s.nameTr : s.name;
    const at = labelPoint(v, s.polys, label, zoom, frameHeight, clip);
    // Spaced capitals take about twice the room of a state's name: a sea too small for that stays unnamed.
    if (!at || at.size < 28) return [];
    const size = Math.min(30, Math.round(at.size * 0.6));
    // Kept whole inside the picture, 40 px from its edges (a sea at the edge was cut: "…ENIAN SEA").
    const px = frameHeight / 1080 / zoom;
    const halfW = label.length * size * 0.52 * px + 40 * px;
    const halfH = size * 0.6 * px + 40 * px;
    if (2 * halfW > clip.x1 - clip.x0 || 2 * halfH > clip.y1 - clip.y0) return [];
    const x = Math.min(Math.max(at.x, clip.x0 + halfW), clip.x1 - halfW);
    const y = Math.min(Math.max(at.y, clip.y0 + halfH), clip.y1 - halfH);
    return [{ x: r1(x), y: r1(y), label: label.toLocaleUpperCase(language === "tr" ? "tr-TR" : "en-US"), size }];
  });
  const kmPerPx = Math.round(((v.spanLon * 111.32 * Math.max(0.2, Math.cos((v.lat0 * Math.PI) / 180))) / v.width) * 10000) / 10000;
  return { ...(seas.length ? { seas } : {}), kmPerPx };
}
