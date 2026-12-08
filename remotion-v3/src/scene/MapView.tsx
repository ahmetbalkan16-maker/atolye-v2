import React, { useId, useRef, useState } from "react";
import { continueRender, delayRender, Easing, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { V3CastMember, V3Extra, V3GeoMap, V3MapBadge } from "../../../src/lib/v3/render/RenderPlanTypes";
import { type AccessoryIndex, Character } from "../character/Character";
import { extraState } from "../character/extras";
import { performerState } from "../character/motion";
import { HEAD_CY, INK } from "../character/rig";
import { along, pathLength, smoothPoints } from "./mapGeometry";
import { CAMERA_MOVE_S, cameraAt } from "./mapCamera";
import { BattleBursts, UnitTokens } from "./MapUnits";
import { CloseGround } from "./MapCloseGround";
import { BadgeCross, crossedFilter, MapMarks } from "./MapMarks";
import { badgeEdgeFits, badgeExtent, type HudCards, hudBoxes, labelSpot, nameInFrame, wordsCover } from "./hudLayout";
import { MapVehicles } from "./MapVehicles";
import { SiegeSmoke, SiegeWorks } from "./MapSiege";
import { MapNight } from "./MapNight";
import { MapFog } from "./MapFog";
import { airbrushBorderStd, isNightMap, territoryBorderOpacity } from "./mapEffects";
import { smoothRiver } from "./mapNature";
import { yer } from "./LayoutProbe";
import { atlasCornerSeen, type Tilt, tiltAt, tiltMatrix, tiltProject, tiltRoom, tiltSeen, tiltUnproject, type Up, uprightScale } from "./tilt";

const OCEAN = "#22406a";
const OCEAN_DEEP = "#172e4f";
const LAND = "#cfd9a6";
const LAND_SHADE = "#b9c78d";
const COAST = "#f6f2e4";
const RIVER = "#4f8cc2";
const LABEL_FONT = "'Segoe UI Black', 'Arial Black', sans-serif";
/** State names on the relief map: tall condensed capitals like the reference channel's (Windows' Bahnschrift). */
const STATE_FONT = "'Bahnschrift', 'Arial Narrow', sans-serif";

/** Campaign routes and trails on the relief map, and the badges' parchment (the reference maps' look). */
const ROUTE_RED = "#d7263d";
const PARCHMENT = "#f1e0b5";
const SEPIA = "#5a3d1a";

/** The part of a polyline from its start to a fraction of its length, as an SVG path (a travelling badge's trail). */
function partialPath(points: readonly { x: number; y: number }[], f: number): string {
  const end = along(points, f);
  let rest = Math.max(0, Math.min(1, f)) * pathLength(points);
  let d = `M${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length; i++) {
    const seg = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    if (rest <= seg) break;
    d += ` L${points[i]!.x} ${points[i]!.y}`;
    rest -= seg;
  }
  return `${d} L${end.x} ${end.y}`;
}

/** The polyline from its start to a fraction of its length (a growing arrow's body). */
function partialPoints(points: readonly { x: number; y: number }[], f: number): { x: number; y: number }[] {
  if (points.length < 2) return [...points];
  const out = [points[0]!];
  let rest = Math.max(0, Math.min(1, f)) * pathLength(points);
  for (let i = 1; i < points.length; i++) {
    const seg = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    if (rest <= seg) {
      const u = seg ? rest / seg : 0;
      out.push({ x: points[i - 1]!.x + (points[i]!.x - points[i - 1]!.x) * u, y: points[i - 1]!.y + (points[i]!.y - points[i - 1]!.y) * u });
      return out;
    }
    out.push(points[i]!);
    rest -= seg;
  }
  return out;
}

/**
 * A campaign arrow like the history channels' (Kings and Generals, Hayalhanem): a body that tapers from its base to a
 * broad head, growing along the route as the line is told. `pts` is the part drawn so far; widths are in screen units.
 */
function taperedArrow(pts: readonly { x: number; y: number }[], base: number, neck: number, head: number, headLen: number): string {
  if (pts.length < 2) return "";
  const total = pathLength(pts);
  if (total < headLen * 0.6) return "";
  const body = partialPoints(pts, Math.max(0, (total - headLen) / total));
  const left: string[] = [];
  const right: string[] = [];
  let run = 0;
  body.forEach((p, i) => {
    const q = body[Math.min(body.length - 1, i + 1)]!;
    const o = body[Math.max(0, i - 1)]!;
    const dx = (i < body.length - 1 ? q.x - p.x : p.x - o.x) || 1e-6;
    const dy = i < body.length - 1 ? q.y - p.y : p.y - o.y;
    const len = Math.hypot(dx, dy) || 1;
    if (i > 0) run += Math.hypot(p.x - o.x, p.y - o.y);
    const w = (base + (neck - base) * (run / Math.max(1, total - headLen))) / 2;
    left.push(`${p.x - (dy / len) * w} ${p.y + (dx / len) * w}`);
    right.push(`${p.x + (dy / len) * w} ${p.y - (dx / len) * w}`);
  });
  const tip = pts[pts.length - 1]!;
  const neckP = body[body.length - 1]!;
  const dx = tip.x - neckP.x;
  const dy = tip.y - neckP.y;
  const len = Math.hypot(dx, dy) || 1;
  const hl = `${neckP.x - (dy / len) * (head / 2)} ${neckP.y + (dx / len) * (head / 2)}`;
  const hr = `${neckP.x + (dy / len) * (head / 2)} ${neckP.y - (dx / len) * (head / 2)}`;
  return `M${left.join(" L")} L${hl} L${tip.x} ${tip.y} L${hr} L${right.reverse().join(" L")} Z`;
}

/**
 * How long a conquest takes to sweep over its land, and an army to march (screen seconds per 1000 px of route). Owner,
 * 22 Oct 2026: "the map's progress should be a little slower, clearer and smoother" — the first pace (2.6 s, 2.4 s)
 * rushed; both are now about twice as slow, and never longer than what is left of the shot.
 */
const SPREAD_S = 4.5;
const MARCH_S_PER_1000PX = 4.6;
const MARCH_MIN_S = 4.5;
const MARCH_MAX_S = 12;
/** How long one band of a sweeping conquest takes to fade in: short, so the half-blended red over blue never shows as a grey band (benchmark 3, 22 Oct 2026); 16 bands keep the front smooth. */
const BAND_FADE_S = 0.6;

/**
 * A sea name's width per letter in its sizes (Georgia italic capitals ~0.72 plus the 0.45 letter spacing; measured on
 * the Baghdad s2 still, 14 Nov 2026: "MEDITERRANEAN SEA" at 30 px is 595 px wide). Used on a tilted map, whose flat map
 * keeps its old estimate (one size per letter) unchanged.
 */
const SEA_NAME_EM = 1.17;
/** Scale bar lengths a map would print. */
const SCALE_STEPS_KM = [1, 2, 5, 10, 25, 50, 100, 150, 200, 250, 300, 500, 750, 1000, 1500, 2000, 2500, 5000];

/**
 * An atlas's corner (owner's example map, 21 Oct 2026): a compass rose and a scale bar in kilometres that follows the
 * camera's zoom, in the badges' parchment and sepia, at the bottom left of the screen.
 */
export function AtlasCorner({ kmPerScreenPx, height: H, width = Infinity }: { kmPerScreenPx: number; height: number; width?: number }) {
  // Sized by the frame's short side (a Short's frame is 1080 wide).
  const u = Math.min(width, H) / 1080;
  const target = 230 * u * kmPerScreenPx;
  const km = [...SCALE_STEPS_KM].reverse().find((s) => s <= target) ?? SCALE_STEPS_KM[0]!;
  const bar = km / kmPerScreenPx;
  // Drawn fixed on the screen by ShotView, a comfortable margin from the picture's edge.
  const x0 = 96 * u;
  const y0 = H - 84 * u;
  const cx = x0 + 52 * u;
  const cy = H - 210 * u;
  const r = 44 * u;
  const point = (ang: number, len: number, half: "l" | "r") => {
    const a = (ang * Math.PI) / 180;
    const side = ((ang + (half === "l" ? -90 : 90)) * Math.PI) / 180;
    return `M${cx} ${cy} L${cx + Math.sin(a) * len} ${cy - Math.cos(a) * len} L${cx + Math.sin(side) * len * 0.18} ${cy - Math.cos(side) * len * 0.18} Z`;
  };
  const text = (s: string, x: number, y: number, size: number, anchor: "start" | "middle" = "middle") => (
    <text x={x} y={y} textAnchor={anchor} style={{ font: `700 ${size * u}px Georgia, 'Palatino Linotype', serif` }} fill={PARCHMENT} stroke="rgba(20,12,4,0.7)" strokeWidth={3 * u} paintOrder="stroke fill">
      {s}
    </text>
  );
  return (
    <g style={{ filter: `drop-shadow(0 ${2 * u}px ${3 * u}px rgba(0,0,0,0.5))` }}>
      <circle cx={cx} cy={cy} r={r * 0.62} fill="none" stroke={PARCHMENT} strokeWidth={2 * u} opacity={0.85} />
      {[45, 135, 225, 315].flatMap((ang) => [<path key={`d${ang}l`} d={point(ang, r * 0.62, "l")} fill={SEPIA} />, <path key={`d${ang}r`} d={point(ang, r * 0.62, "r")} fill={PARCHMENT} />])}
      {[0, 90, 180, 270].flatMap((ang) => [<path key={`m${ang}l`} d={point(ang, r, "l")} fill={PARCHMENT} stroke={SEPIA} strokeWidth={1.2 * u} />, <path key={`m${ang}r`} d={point(ang, r, "r")} fill={SEPIA} stroke={SEPIA} strokeWidth={1.2 * u} />])}
      {text("N", cx, cy - r - 8 * u, 22)}
      {[0, 1, 2, 3].map((j) => (
        <rect key={`b${j}`} x={x0 + (bar / 4) * j} y={y0 - 7 * u} width={bar / 4} height={9 * u} fill={j % 2 ? PARCHMENT : SEPIA} stroke={SEPIA} strokeWidth={1.5 * u} />
      ))}
      {text("0", x0, y0 + 24 * u, 18)}
      {text(`${km / 2}`, x0 + bar / 2, y0 + 24 * u, 18)}
      {text(`${km} km`, x0 + bar, y0 + 24 * u, 18)}
    </g>
  );
}

/** A colour darkened towards black (`f` = how much of it stays). */
function shade(hex: string, f: number): string {
  const n = parseInt(hex.replace("#", "").slice(0, 6).padEnd(6, "0"), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** The two lines a long name is written on (same rule as MapBuilder.labelLines, which sizes it). */
function labelLines(text: string): string[] {
  const t = text.trim();
  if (t.length <= 12 || !t.includes(" ")) return [t];
  const spaces = [...t.matchAll(/ /g)].map((m) => m.index!);
  const cut = spaces.reduce((a, b) => (Math.abs(b - t.length / 2) < Math.abs(a - t.length / 2) ? b : a));
  return [t.slice(0, cut), t.slice(cut + 1)];
}
/** How long a badge takes to travel its route (seconds; the camera's move: mapCamera.CAMERA_MOVE_S). */
const BADGE_TRAVEL_S = 3;

/**
 * Where a badge stands at a frame (world pixels) and how far along its route it is. A ruler's journey on the relief
 * map keeps the marches' unhurried pace (owner, 22 Oct 2026), ending before the cut.
 */
export function badgeAt(map: V3GeoMap, b: V3MapBadge, frame: number, fps: number, H: number, duration?: number): { at: { x: number; y: number }; progress: number } {
  const moveFrom = b.moveStart ?? b.start;
  const left = duration === undefined ? Infinity : Math.max(1.5, (duration - moveFrom) / fps - 0.6);
  const travelS = map.relief || map.reliefDetails?.length ? Math.min(left, MARCH_MAX_S, Math.max(MARCH_MIN_S, (pathLength(b.path) * 1080) / H / 150)) : BADGE_TRAVEL_S;
  const progress = interpolate(frame, [moveFrom, moveFrom + fps * travelS], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) });
  return { at: along(b.path, progress), progress };
}

/** Screen height (1080p px) from a badge's place up to the top of its ring, and its ring's radius: relief and flat maps. */
const BADGE_TOP = { relief: 131, flat: 175 } as const;
const BADGE_R = { relief: 44, flat: 48 } as const;

/**
 * A speaking badge on the screen of the map (before the shot's own camera): its x, the top of the badge (where a speech
 * bubble starts) and the ring's radius — for the bubble over the portrait.
 */
export function badgeAnchor(map: V3GeoMap, b: V3MapBadge, frame: number, fps: number, W: number, H: number, duration?: number): { x: number; top: number; r: number } {
  const cam = cameraAt(map.camera, frame, fps, W, H);
  const { at } = badgeAt(map, b, frame, fps, H, duration);
  const u = H / 1080;
  const kind = map.relief || map.reliefDetails?.length ? "relief" : "flat";
  // On a tilted map the badge stands upright where its place lands on the tilted ground, sized by its depth there
  // (MapView's upright layer).
  const t = tiltAt(map, frame, fps, W, H);
  const p = t ? ((q) => ({ ...q, scale: uprightScale(q) }))(tiltProject(t, W / 2 + cam.zoom * (at.x - cam.x), H / 2 + cam.zoom * (at.y - cam.y))) : { x: W / 2 + cam.zoom * (at.x - cam.x), y: H / 2 + cam.zoom * (at.y - cam.y), scale: 1 };
  return { x: p.x, top: p.y - BADGE_TOP[kind] * u * talkSwell(b, frame) * p.scale, r: BADGE_R[kind] * u * p.scale };
}

/** How much a speaking badge has swelled (1 at rest, up to 1.14 while its character speaks), easing in and out. */
export function talkSwell(b: V3MapBadge, frame: number): number {
  let a = 0;
  for (const s of b.talk?.speaking ?? []) a = Math.max(a, Math.min(1, Math.max(0, (frame - s.start) / 6), Math.max(0, (s.end - frame) / 6)));
  return 1 + 0.14 * a;
}

// The camera at a frame (pure, in mapCamera.ts for the smoke).
export { cameraAt };

/**
 * A drawn map in the reference channels' manner: OverSimplified's flat blue sea and green land, or — with a relief
 * image — Hayalhanem's terrain map with see-through state colours. Territories fade in (and out at a border change)
 * with their names, armies pop in, arrows draw themselves, rulers' badges sit on their capitals and travel their
 * routes, battles flash. With a world and camera keys the camera glides from region to region; names, marks and badges
 * keep their size on screen at every zoom. Coordinates arrive in world (or frame) pixels.
 */
/**
 * `seen`: the part of this picture (screen px) that ends up in the frame (ShotView's push and set camera; a Short's
 * window); `screen`: that frame's size, when it is not this picture's (a Short). `words`: the speech bubbles over the
 * map now, on this picture (its px, like `seen`; `alpha` how far each is shown): names under them give way.
 */
type MapViewProps = { map: V3GeoMap; width: number; height: number; cast?: ReadonlyMap<string, V3CastMember>; accessories?: AccessoryIndex; duration?: number; seen?: { x0: number; y0: number; x1: number; y1: number }; screen?: { width: number; height: number }; cards?: HudCards; words?: readonly { x0: number; y0: number; x1: number; y1: number; alpha: number }[] };

/**
 * One of a tilted map's two layers (owner's trial, 12 Nov 2026): the ground — the terrain, the states, the woods, the
 * walls, the armies' blocks, the ships — drawn on a picture larger than the frame (`ox`,`oy`: where the frame's picture
 * starts in it) that the browser turns in perspective; or the upright layer — names, badges, flags — drawn flat over it,
 * each at the place its point lands on the tilted ground.
 */
type TiltPass = { kind: "ground"; t: Tilt; ox: number; oy: number; width: number; height: number } | { kind: "upright"; t: Tilt };

export function MapView(props: MapViewProps) {
  const { map, width: W, height: H } = props;
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  // Framing the action this frame (tiltAt), the same tilt ShotView's speech bubbles ask for. A map without `tilt` (an
  // overview, or any with ATOLYE_V3_EGIK_HARITA=0), or a tilted one while it is seen straight down (V3GeoMap.tiltViews),
  // is drawn as it always was.
  const t = tiltAt(map, frame, fps, W, H);
  if (!t) return <MapPicture {...props} />;
  // The ground drawn wherever the frame sees it (the far rows see a wider strip), a few pixels more for the edges.
  const c = tiltSeen(t, { x0: 0, y0: 0, x1: W, y1: H }).cover;
  const ox = Math.ceil(Math.max(0, -c.x0)) + 8;
  const oy = Math.ceil(Math.max(0, -c.y0)) + 8;
  const width = Math.ceil(Math.max(W, c.x1)) + ox + 8;
  const height = Math.ceil(Math.max(H, c.y1)) + oy + 8;
  return (
    <>
      <div style={{ position: "absolute", left: 0, top: 0, width, height, transformOrigin: "0 0", transform: `matrix3d(${tiltMatrix(t, ox, oy).join(",")})` }}>
        <MapPicture {...props} tilt={{ kind: "ground", t, ox, oy, width, height }} />
      </div>
      <MapPicture {...props} tilt={{ kind: "upright", t }} />
    </>
  );
}

function MapPicture({ map, width: W, height: H, cast, accessories, duration, seen, screen, cards, words, tilt }: MapViewProps & { tilt?: TiltPass }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const world = map.world ?? { width: W, height: H };
  const cam = cameraAt(map.camera, frame, fps, W, H);
  // Screen sizes: 1 at 1080p, divided by the zoom so marks keep their size on screen.
  const k = H / 1080 / cam.zoom;
  const relief = Boolean(map.relief || map.reliefDetails?.length);
  const airbrush = airbrushBorderStd(map, k);
  // A tilted map's upright things: hidden on its ground layer; on the upright one moved to where their place lands on
  // the tilted ground and sized by its depth there (smaller far off, never larger than flat: uprightScale), so names
  // placed apart on the flat map stay apart (absent: as drawn).
  const up: Up | undefined = !tilt
    ? undefined
    : tilt.kind === "ground"
      ? () => null
      : (x, y, node) => {
          const p = tiltProject(tilt.t, W / 2 + cam.zoom * (x - cam.x), H / 2 + cam.zoom * (y - cam.y));
          return (
            <g key={React.isValidElement(node) ? (node.key ?? undefined) : undefined} visibility="visible" transform={`translate(${cam.x + (p.x - W / 2) / cam.zoom} ${cam.y + (p.y - H / 2) / cam.zoom}) scale(${uprightScale(p)}) translate(${-x} ${-y})`}>
              {node}
            </g>
          );
        };
  const U = (x: number, y: number, node: React.ReactNode) => (up ? up(x, y, node) : node);
  // The ground's own drawing (terrain, colours, woods, armies' blocks, trails): not drawn again on the upright layer,
  // which carries only the upright things (it re-ran the whole map hidden: +45 % render time on the trial).
  const upright = tilt?.kind === "upright";
  const G = (node: React.ReactNode) => (upright ? null : node);
  // How much of the flat picture an upright name or badge at a world point takes against its flat size (tiltRoom; 1 flat).
  const room = (x: number, y: number) => (tilt ? tiltRoom(tilt.t, W / 2 + cam.zoom * (x - cam.x), H / 2 + cam.zoom * (y - cam.y)) : { fx: 1, fy: 1 });
  // A name's place from placeCloseLabels' spot (an anchor plus a 1080p screen offset): on a tilted map the offset is
  // kept on the screen as it was on the flat map, so the name keeps to its mark up the foreshortened ground too.
  const spotAt = (s: { x: number; y: number; dx: number; dy: number }) => {
    if (!tilt) return { x: s.x + s.dx * k, y: s.y + s.dy * k };
    const f = room(s.x, s.y);
    return { x: s.x + s.dx * k * f.fx, y: s.y + s.dy * k * f.fy };
  };
  // The terrain picture is an SVG image, which Remotion does not wait for (Kosovo 1389: a render part opened on the
  // close map and its first two frames showed the land as all sea): the frame waits until the picture has loaded.
  // (A tilted map's upright layer draws no terrain.)
  const reliefSources = [...(map.relief ? [map.relief] : []), ...(map.reliefDetails ?? []).map((detail) => detail.src)];
  const [reliefWait] = useState(() => (reliefSources.length && tilt?.kind !== "upright" ? delayRender(`kabartma ${reliefSources.join(", ")}`) : undefined));
  const reliefRemaining = useRef(reliefSources.length);
  const reliefDone = useRef(false);
  const reliefLoaded = () => {
    if (reliefWait === undefined || reliefDone.current) return;
    reliefRemaining.current = Math.max(0, reliefRemaining.current - 1);
    if (reliefRemaining.current === 0) {
      reliefDone.current = true;
      continueRender(reliefWait);
    }
  };
  // On the close battle map the states are only tinted: the ground, the walls and the houses must show through.
  // A state's fill fades as the camera dives deep inside it (Cajamarca Short, 26 Nov 2026: a 1,200 km → 60 km dive into
  // "Inca Empire" filled the whole tall frame with flat yellow for 14 s): up to 4× closer than the map's widest view the
  // fill is unchanged; from 4× to 10× it eases down to a quarter, so the relief, rivers and marks show again.
  const widest = Math.min(...(map.camera ?? []).map((key) => key.zoom).filter((z) => z > 0), cam.zoom);
  const dive = widest > 0 ? cam.zoom / widest : 1;
  const fillK = (map.close ? 0.35 : 0.9) * interpolate(dive, [4, 10], [1, 0.25], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const label = (text: string, x: number, y: number, size: number, opacity = 1) => (
    <text {...yer("yazi")} x={x} y={y} textAnchor="middle" dominantBaseline="middle" opacity={opacity} style={{ font: `900 ${size * k}px ${LABEL_FONT}`, letterSpacing: 1.5 * k }} fill="#ffffff" stroke={INK} strokeWidth={8 * k} paintOrder="stroke fill" strokeLinejoin="round">
      {text.toLocaleUpperCase("en-US")}
    </text>
  );
  // A state's name on the relief map (owner, 21 Oct 2026: "nothing like that video"): white condensed capitals on one or
  // two lines with a soft shadow instead of the cartoon map's thick black outline.
  const stateLabel = (text: string, x: number, y: number, size: number, opacity: number) => {
    const lines = labelLines(text.toLocaleUpperCase("en-US"));
    const lh = size * 0.98 * k;
    // One <text> per line at its own height: tspans with dy under a middle baseline landed ~70 px off their anchor in
    // Remotion's Chrome (map still, 21 Oct 2026).
    return (
      <g {...yer("yazi", lines.join(" "))} opacity={opacity} style={{ filter: `drop-shadow(0 ${2 * k}px ${3 * k}px rgba(0,0,0,0.55))` }}>
        {lines.map((l, i) => (
          <text key={i} x={x} y={y + (i - (lines.length - 1) / 2) * lh + size * 0.36 * k} textAnchor="middle" style={{ font: `700 ${size * k}px ${STATE_FONT}`, fontStretch: "condensed", fontVariationSettings: "'wdth' 75, 'wght' 700", letterSpacing: 0.5 * k }} fill="#ffffff" stroke="rgba(20,20,20,0.5)" strokeWidth={2.5 * k} paintOrder="stroke fill" strokeLinejoin="round">
            {l}
          </text>
        ))}
      </g>
    );
  };
  // Names of armies, arrows and battles: the relief map's style there too, the cartoon map's on the flat one.
  const markLabel = (text: string, size: number, opacity = 1) => (relief ? stateLabel(text, 0, 0, size, opacity) : label(text, 0, 0, size, opacity));
  // What of the world the frame shows now: the camera's view, cut to what ShotView's push leaves in the frame.
  // On a tilted map: the flat picture's part surely seen through the tilted camera (the far rows see more).
  const seenFlat = tilt ? tiltSeen(tilt.t, { x0: seen?.x0 ?? 0, y0: seen?.y0 ?? 0, x1: seen?.x1 ?? W, y1: seen?.y1 ?? H }).inside : seen;
  const shownWorld = { x0: cam.x + ((seenFlat?.x0 ?? 0) - W / 2) / cam.zoom, y0: cam.y + ((seenFlat?.y0 ?? 0) - H / 2) / cam.zoom, x1: cam.x + ((seenFlat?.x1 ?? W) - W / 2) / cam.zoom, y1: cam.y + ((seenFlat?.y1 ?? H) - H / 2) / cam.zoom };
  // A tilted frame shows a wider strip of the flat picture at its far rows than at its near ones (shownWorld holds the
  // narrowest): what is kept in by its row — a badge by its point, a name by its middle — gets that row's strip (the
  // Cannae trial's Varro, in the far right, was slid in off his place).
  const viewAt = (y: number) => {
    if (!tilt) return shownWorld;
    const v = { x0: seen?.x0 ?? 0, y0: seen?.y0 ?? 0, x1: seen?.x1 ?? W, y1: seen?.y1 ?? H };
    const Y = Math.min(v.y1, Math.max(v.y0, tiltProject(tilt.t, tilt.t.cx, H / 2 + cam.zoom * (y - cam.y)).y));
    const a = tiltUnproject(tilt.t, v.x0, Y);
    const b = tiltUnproject(tilt.t, v.x1, Y);
    return { ...shownWorld, x0: cam.x + (a.x - W / 2) / cam.zoom, x1: cam.x + (b.x - W / 2) / cam.zoom };
  };
  // A state's or sea's name the camera has half out of the picture slides back in (the Kosovo map read "ERBIA" at the
  // left edge while the camera followed Murad's march); one mostly outside is not written ("C SEA" at the edge).
  const m = 14 * k;
  // The date stamp's corner (MapMarks' DateStamp, fixed on the screen): a name slid under it is not written either (a
  // lone "A" of "BLACK SEA" showed beside the stamp).
  // So is one slid under the strength bar at the top middle (MapMarks' StrengthBar: names, bar, numbers; "SERB" ran
  // under "OTTOMANS 30,000–40,000" while the camera glided to Kosovo). The marks stand on the output frame (a Short's
  // is 1080×1920), which shows the `seen` part of this picture.
  const out = screen ?? { width: W, height: H };
  const view = { x0: seen?.x0 ?? 0, y0: seen?.y0 ?? 0, x1: seen?.x1 ?? W, y1: seen?.y1 ?? H };
  const overlays = hudBoxes(map, frame, out.width, out.height, cards).map((b) => {
    const box = {
      x0: view.x0 + (b.x0 / out.width) * (view.x1 - view.x0),
      x1: view.x0 + (b.x1 / out.width) * (view.x1 - view.x0),
      y0: view.y0 + (b.y0 / out.height) * (view.y1 - view.y0),
      y1: view.y0 + (b.y1 / out.height) * (view.y1 - view.y0),
    };
    // Through a tilted camera: the flat picture's part under the mark (a name's place lands there).
    return tilt ? tiltSeen(tilt.t, box).cover : box;
  });
  // On a tilted map the near rows' ground is enlarged, so a name the flat map wrote just above the atlas corner (ShotView's
  // compass and scale bar, bottom left) lands on it: the part of the flat picture under the corner, which such a name
  // moves up off (Baghdad s2, 14 Nov 2026: "MEDITERRANEAN SEA" ran over the scale bar once tilted).
  const cornerBox = tilt ? atlasCornerSeen(tilt.t, view, out) : undefined;
  const slideInside = (x: number, y: number, half: { x: number; y: number }) => {
    const push = (c: number, h: number, lo: number, hi: number) => (c - h < lo + m ? lo + m - (c - h) : c + h > hi - m ? hi - m - (c + h) : 0);
    const row = viewAt(y);
    const dx = push(x, half.x, row.x0, row.x1);
    const dy = push(y, half.y, shownWorld.y0, shownWorld.y1);
    if (Math.abs(dx) > half.x || Math.abs(dy) > half.y) return undefined;
    const at = { x: x + dx, y: y + dy };
    const boxAt = (p: { x: number; y: number }) => ({ x0: W / 2 + cam.zoom * (p.x - half.x - cam.x), x1: W / 2 + cam.zoom * (p.x + half.x - cam.x), y0: H / 2 + cam.zoom * (p.y - half.y - cam.y), y1: H / 2 + cam.zoom * (p.y + half.y - cam.y) });
    const hit = (b: ReturnType<typeof boxAt>, o: ReturnType<typeof boxAt>) => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1;
    let box = boxAt(at);
    // Up off the tilted map's atlas corner, while it stays in the picture.
    if (cornerBox && hit(box, cornerBox)) {
      at.y -= (box.y1 - cornerBox.y0 + m * cam.zoom) / cam.zoom;
      if (at.y - half.y < shownWorld.y0 + m) return undefined;
      box = boxAt(at);
    }
    return overlays.some((o) => hit(box, o)) ? undefined : at;
  };
  const keepNameInside = (text: string, x: number, y: number, size: number) => {
    const lines = labelLines(text.toLocaleUpperCase("en-US"));
    const f = room(x, y);
    return slideInside(x, y, { x: ((Math.max(...lines.map((l) => l.length)) * (relief ? 0.58 : 0.78) * size * k) / 2) * f.fx, y: ((lines.length * size * (relief ? 0.98 : 1.1) * k) / 2) * f.fy });
  };
  // A city's name is written to the right of its dot: with the dot out of the picture it is not written ("istina" at the
  // left edge), and against the right edge it goes to the dot's left.
  const cityName = (c: { x: number; y: number; label: string }, size: number, gap: number) => {
    if (c.x < shownWorld.x0 || c.x > shownWorld.x1 || c.y < shownWorld.y0 || c.y > shownWorld.y1) return undefined;
    const left = c.x + gap + c.label.length * 0.55 * size * k > shownWorld.x1 - m;
    return { x: left ? c.x - gap : c.x + gap, anchor: left ? ("end" as const) : ("start" as const) };
  };
  // A function: its labels give way to the badges, placed further down (badgePlaces, labelAvoid).
  const battleMarks = () => (map.battles ?? []).map((b, i) => {
    if (frame < b.start) return null;
    const pop = spring({ frame: frame - b.start, fps, config: { damping: 9, stiffness: 220 } });
    const flash = interpolate(frame - b.start, [0, Math.round(fps * 0.5)], [1, 0], { extrapolateRight: "clamp" });
    // Above the swords, or where placeCloseLabels found room on the close map; slid into the frame and off the badges while
    // the battle's place is in view (Waterloo Short, 6 Nov 2026: "BATTLE OF WATERLOO" was cut by the left edge once the
    // camera moved on to the fighting).
    // On a tilted map its room on the flat picture is its screen size there (tiltRoom), the offset kept on the screen.
    const want = b.labelSpot ? spotAt(b.labelSpot) : { x: b.x, y: b.y - 70 * k * room(b.x, b.y).fy };
    const lines = labelLines(b.label.toLocaleUpperCase("en-US"));
    const f = room(want.x, want.y);
    const half = { x: ((Math.max(...lines.map((l) => l.length)) * (relief ? 0.58 : 0.78) * 30 * k) / 2) * f.fx, y: ((lines.length * 30 * (relief ? 0.98 : 1.1) * k) / 2) * f.fy };
    const spot = labelSpot(want, half, b, viewAt(want.y), labelAvoid, { margin: m, fade: 60 * k, reach: half.y * 6 });
    const blade = (rot: number) => (
      <g transform={`rotate(${rot})`}>
        <path d={`M0 ${-46 * k} L${7 * k} ${-36 * k} L${5 * k} ${22 * k} L${-5 * k} ${22 * k} L${-7 * k} ${-36 * k} Z`} fill="#e9edf2" stroke={INK} strokeWidth={4 * k} strokeLinejoin="round" />
        <rect x={-17 * k} y={20 * k} width={34 * k} height={8 * k} rx={3 * k} fill="#c99a2e" stroke={INK} strokeWidth={4 * k} />
        <rect x={-4.5 * k} y={28 * k} width={9 * k} height={20 * k} rx={3 * k} fill="#6b3f1d" stroke={INK} strokeWidth={4 * k} />
      </g>
    );
    // On a tilted map the swords and the name stand upright at their own places, outside the battle's group (inside its
    // translate they landed off their place by (1 − depth scale) × its position: the Cannae trial's swords on a badge).
    if (tilt)
      return (
        <g key={`b${i}`}>
          {G(
            <g transform={`translate(${b.x} ${b.y})`}>
              <BattleBursts x={0} y={0} start={b.start} frame={frame} fps={fps} k={k} era={map.era} seed={i + 1} />
              {flash > 0 ? <circle r={70 * k * (1.4 - flash * 0.4)} fill="#ffd34d" opacity={0.55 * flash} /> : null}
            </g>,
          )}
          {U(
            b.x,
            b.y,
            <g transform={`translate(${b.x} ${b.y}) scale(${pop})`}>
              {blade(-38)}
              {blade(38)}
            </g>,
          )}
          {spot.alpha > 0 ? U(spot.x, spot.y, <g transform={`translate(${spot.x} ${spot.y})`}>{markLabel(b.label, 30, Math.min(1, pop) * spot.alpha)}</g>) : null}
        </g>
      );
    return (
      <g key={`b${i}`} transform={`translate(${b.x} ${b.y})`}>
        {/* The fighting itself (owner, 22 Oct 2026): bursts round the place for a few seconds, in the era's way. */}
        <BattleBursts x={0} y={0} start={b.start} frame={frame} fps={fps} k={k} era={map.era} seed={i + 1} />
        {flash > 0 ? <circle r={70 * k * (1.4 - flash * 0.4)} fill="#ffd34d" opacity={0.55 * flash} /> : null}
        {U(
          b.x,
          b.y,
          <g transform={`scale(${pop})`}>
            {blade(-38)}
            {blade(38)}
          </g>,
        )}
        {spot.alpha > 0 ? U(spot.x, spot.y, <g transform={`translate(${spot.x - b.x} ${spot.y - b.y})`}>{markLabel(b.label, 30, Math.min(1, pop) * spot.alpha)}</g>) : null}
      </g>
    );
  });
  // What is left of the shot after a frame (an animation must end on screen, before the cut).
  const leftS = (from: number) => (duration === undefined ? Infinity : Math.max(1.5, (duration - from) / fps - 0.6));
  // How long an army's march takes on screen (by its route's length as seen at the camera's zoom then).
  const marchSeconds = (path: readonly { x: number; y: number }[], from: number) =>
    Math.min(leftS(from), MARCH_MAX_S, Math.max(MARCH_MIN_S, ((pathLength(path) * 1080 * cameraAt(map.camera, from + Math.round(fps * CAMERA_MOVE_S), fps, W, H).zoom) / H / 1000) * MARCH_S_PER_1000PX));
  // A conquest told with a march sweeps as fast as the army goes (town after town as it passes), else in SPREAD_S.
  const sweepSeconds = (start: number) => {
    const army = map.armies.find((a) => a.path && a.path.length > 1 && Math.abs((a.moveStart ?? a.start) - start) <= 1);
    // Land beyond the march's end falls after the army arrives, at its pace.
    const scale = map.territories.find((t) => t.spread?.length && t.start === start)?.sweepScale ?? 1;
    return Math.min(leftS(start) - BAND_FADE_S, army ? marchSeconds(army.path!, start) * scale : SPREAD_S);
  };
  const visible = (start: number, end: number | undefined) => {
    const a = interpolate(frame, [start, start + Math.round(fps * 0.6)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    return end === undefined ? a : a * interpolate(frame, [end, end + Math.round(fps * 0.6)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  };
  // Each badge where it stands this frame: on its route, swelling while it talks, slid whole into the frame from an
  // edge while its place is in view, fading as its place leaves (a Short's window shows a third of the map).
  const badgeBase = (map.badges ?? []).map((b) => {
    const { at, progress } = badgeAt(map, b, frame, fps, H, duration);
    const swell = talkSwell(b, frame);
    const pop = spring({ frame: frame - b.start, fps, config: { damping: 12, stiffness: 180 } }) * swell;
    const ext = badgeExtent(b.label, relief);
    // On a tilted map the room over a badge is kept while its words linger after the voice (ShotView's bubble): the
    // foreshortened ground leaves names nearer a badge than the flat map does (Waterloo trial: "74,326 men" under them).
    const lingers = tilt !== undefined && (b.talk?.speaking ?? []).some((s) => frame >= s.start && frame < s.end + Math.round(fps * 0.5));
    // Its room on the flat picture: on a tilted map its screen size there (tiltRoom: wider far off, taller up the
    // foreshortened ground), so one slid in from an edge stays whole and no name settles on it.
    const f = room(at.x, at.y);
    return { at, progress, swell, pop, size: { half: ext.half * k * pop * f.fx, up: ext.up * k * pop * f.fy }, shown: visible(b.start, b.end), priority: swell > 1.01 || lingers ? 1 : 0 };
  });
  // Together, so one slid in from an edge never lands on another (badgeEdgeFits).
  const badgeFits = badgeEdgeFits(badgeBase, tilt ? badgeBase.map((p) => viewAt(p.at.y)) : shownWorld, 14 * k, 60 * k);
  const badgePlaces = badgeBase.map((p, i) => {
    const fit = badgeFits[i]!;
    const placed = { x: p.at.x + fit.dx, y: p.at.y + fit.dy };
    return { ...p, fit, placed, alpha: p.shown * fit.alpha, box: { x0: placed.x - p.size.half, x1: placed.x + p.size.half, y0: placed.y - p.size.up, y1: placed.y + 6 * k } };
  });
  // The screen marks (in world px, from the picture's) and the badges on the map now: no unit's or battle's label is
  // printed over them (labelSpot). A speaking badge's words float just over its ring (ShotView's SpeechBubble at
  // MAP_BUBBLE size): room for two lines there too (Waterloo: "74,326 men" pushed off the date stamp met "Stay off the grass.").
  const screenMarks = overlays.map((o) => ({ x0: cam.x + (o.x0 - W / 2) / cam.zoom, x1: cam.x + (o.x1 - W / 2) / cam.zoom, y0: cam.y + (o.y0 - H / 2) / cam.zoom, y1: cam.y + (o.y1 - H / 2) / cam.zoom }));
  // The speakers' words over the map now (ShotView's bubbles), in world px like the screen marks: a name under them gives
  // way (wordsCover) and a unit's or battle's label moves off them (Eiffel Tower Short, 30 Nov 2026: at 14 s the words
  // were printed over a name on the map; the room kept over a speaking badge did not reach a Short's full-size words).
  const wordBoxes = (words ?? []).filter((w) => w.alpha > 0).map((w) => {
    const c = tilt ? tiltSeen(tilt.t, w).cover : w;
    return { x0: cam.x + (c.x0 - W / 2) / cam.zoom, x1: cam.x + (c.x1 - W / 2) / cam.zoom, y0: cam.y + (c.y0 - H / 2) / cam.zoom, y1: cam.y + (c.y1 - H / 2) / cam.zoom, alpha: w.alpha };
  });
  // A name's box from its centre and letters (as the names are written), for the words over it.
  const nameBox = (text: string, size: number, cx: number, cy: number) => {
    const lines = labelLines(text.toLocaleUpperCase("en-US"));
    const f = room(cx, cy);
    const hw = ((Math.max(...lines.map((l) => l.length)) * (relief ? 0.58 : 0.78) * size * k) / 2) * f.fx;
    const hh = ((lines.length * size * (relief ? 0.98 : 1.1) * k) / 2) * f.fy;
    return { x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh };
  };
  const underWords = (text: string, size: number, cx: number, cy: number) => (wordBoxes.length ? 1 - wordsCover(nameBox(text, size, cx, cy), wordBoxes) : 1);
  const labelAvoid = [
    ...screenMarks,
    ...wordBoxes.filter((w) => w.alpha > 0.05),
    ...badgePlaces
      .filter((p) => p.alpha > 0.05)
      .flatMap((p) => {
        // The words are drawn at their screen size over a tilted map's badge (ShotView's bubble, never shrunk by depth):
        // their room on the flat map grows by as much as the ground there shrinks on the screen — across, and up the
        // foreshortened ground (1 on a flat map).
        const d = tilt ? tiltProject(tilt.t, W / 2 + cam.zoom * (p.placed.x - cam.x), H / 2 + cam.zoom * (p.placed.y - cam.y)) : { scale: 1, scaleY: 1 };
        return [p.box, ...(p.priority ? [{ x0: p.placed.x - Math.max(p.size.half, (280 * k) / d.scale), x1: p.placed.x + Math.max(p.size.half, (280 * k) / d.scale), y0: p.box.y0 - (120 * k) / d.scaleY, y1: p.box.y0 }] : [])];
      }),
    // A white flag's name over its pole (MapMarks' WhiteFlag: 26 px, centred 23 px right of the pole and 108 px over its
    // foot): the Siege of Baghdad Short (13 Nov 2026) wrote "Defenders" under "BAGHDAD SURRENDERS".
    ...(map.flags ?? []).flatMap((f) => {
      if (!f.label || frame < f.start) return [];
      const lines = labelLines(f.label.toLocaleUpperCase("en-US"));
      const r = room(f.x, f.y);
      const hw = ((Math.max(...lines.map((l) => l.length)) * (relief ? 0.58 : 0.78) * 26 * k) / 2 + 8 * k) * r.fx;
      const hh = ((lines.length * 26 * (relief ? 0.98 : 1.1) * k) / 2 + 6 * k) * r.fy;
      const cx = f.x + 23 * k * r.fx;
      const cy = f.y - 108 * k * r.fy;
      // The flag itself too: its pole from the foot up, the cloth to its right.
      return [{ x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh }, { x0: f.x - 8 * k * r.fx, x1: f.x + 52 * k * r.fx, y0: f.y - 84 * k * r.fy, y1: f.y + 6 * k * r.fy }];
    }),
  ];
  // A place's name under a badge gives way while the badge is there (Zanzibar Short, 3 Nov 2026: "HOUSE OF WONDERS"
  // lay under the scroll of "Sultan Khalid bin Barghash", where no other place was free): the speaker is the moment's
  // focus. `cx`,`cy`: the name's centre (world px); its size by its letters, as the names are written. 1 = fully shown.
  // A name the frame's edge cuts fades as the edge cuts in, gone at a quarter (the Zanzibar Short's window left "ZA / PA"
  // of "ZANZIBAR PALACE" at its right edge).
  const nameShown = (text: string, size: number, cx: number, cy: number) => {
    const lines = labelLines(text.toLocaleUpperCase("en-US"));
    const f = room(cx, cy);
    const hw = ((Math.max(...lines.map((l) => l.length)) * (relief ? 0.58 : 0.78) * size * k) / 2) * f.fx;
    const hh = ((lines.length * size * (relief ? 0.98 : 1.1) * k) / 2) * f.fy;
    const area = 4 * hw * hh;
    const row = viewAt(cy);
    const inX = Math.max(0, Math.min(cx + hw, row.x1) - Math.max(cx - hw, row.x0));
    const inY = Math.max(0, Math.min(cy + hh, shownWorld.y1) - Math.max(cy - hh, shownWorld.y0));
    const cut = area > 0 ? 1 - (inX * inY) / area : 0;
    // Under a speaker's words too, as they show (wordsCover).
    const edge = Math.max(0, 1 - cut * 4) * underWords(text, size, cx, cy);
    if (edge <= 0 || !badgePlaces.length) return edge;
    let give = 0;
    for (const p of badgePlaces) {
      if (p.alpha <= 0) continue;
      const ox = Math.max(0, Math.min(cx + hw, p.box.x1) - Math.max(cx - hw, p.box.x0));
      const oy = Math.max(0, Math.min(cy + hh, p.box.y1) - Math.max(cy - hh, p.box.y0));
      if (area > 0 && (ox * oy) / area > 0.1) give = Math.max(give, p.alpha);
    }
    return edge * (1 - give);
  };
  // A close map's place name or a line's name the frame's edge would cut slides back inside it, off the screen marks,
  // while what it names is in view (Constantinople Short, 20 Nov 2026: "OTTOMAN CAMP" was cut 18 px by the left edge);
  // one already whole inside is left where placeCloseLabels put it. Sized as nameShown measures it.
  const keepName = (text: string, size: number, x: number, y: number, mx: number, my: number) => {
    const lines = labelLines(text.toLocaleUpperCase("en-US"));
    const f = room(x, y);
    const half = { x: ((Math.max(...lines.map((l) => l.length)) * (relief ? 0.58 : 0.78) * size * k) / 2) * f.fx, y: ((lines.length * size * (relief ? 0.98 : 1.1) * k) / 2) * f.fy };
    return nameInFrame({ x, y }, half, { x: mx, y: my }, viewAt(y), screenMarks, { margin: m, fade: 60 * k });
  };
  // A sweeping conquest gets its border (and its colour to the coast) once the sweep has covered the land.
  const borderAlpha = (t: V3GeoMap["territories"][number]) =>
    t.spread?.length ? visible(t.start + Math.round(sweepSeconds(t.start) * fps), t.end) : t.start > 0 ? visible(t.start - Math.round(fps * 0.6), t.end) : visible(t.start, t.end);
  // Everything but a state's own fill: its colour carried to the coast never doubles over the fill.
  // `edge`: the fill's own edge stroke (world px), left out too so no thin seam shows where the two meet.
  const outsideMask = (d: string, i: number, edge = 0) => (
    <mask key={`o${i}`} id={`${id}-out${i}`} maskUnits="userSpaceOnUse" x={0} y={0} width={world.width} height={world.height}>
      <rect x={0} y={0} width={world.width} height={world.height} fill="#ffffff" />
      <path d={d} fill="#000000" {...(edge ? { stroke: "#000000", strokeWidth: edge, strokeLinejoin: "round" as const } : {})} />
    </mask>
  );
  const coastPadOf = (t: V3GeoMap["territories"][number], i: number, opacity: number, growing: boolean) =>
    t.coast && opacity > 0 && frame >= t.start ? (
      <g key={`p${i}`} mask={`url(#${id}-out${i})`}>
        <path d={t.coast} fill="none" stroke={t.color} strokeOpacity={opacity} strokeWidth={map.coastPad! * 2} strokeLinejoin="round" strokeLinecap="butt" mask={growing ? `url(#${id}-grow${i})` : undefined} />
      </g>
    ) : null;
  return (
    <svg width={tilt?.kind === "ground" ? tilt.width : W} height={tilt?.kind === "ground" ? tilt.height : H} style={{ position: "absolute", left: 0, top: 0 }}>
      <defs>
        <radialGradient id={`${id}-sea`} cx="50%" cy="45%" r="75%">
          <stop offset="0%" stopColor={OCEAN} />
          <stop offset="100%" stopColor={OCEAN_DEEP} />
        </radialGradient>
        {/* Territories stay on land. A mask in the world's own coordinates: a clip path inside the moving camera let
            Byzantium's colour spill over the Marmara and the Aegean (map trial, 21 Oct 2026). */}
        <mask id={`${id}-land`} maskUnits="userSpaceOnUse" x={0} y={0} width={world.width} height={world.height}>
          <path d={map.land} fill="#ffffff" fillRule="evenodd" />
        </mask>
        <mask id={`${id}-sea`} maskUnits="userSpaceOnUse" x={0} y={0} width={world.width} height={world.height}>
          <rect x={0} y={0} width={world.width} height={world.height} fill="#ffffff" />
          <path d={map.land} fill="#000000" fillRule="evenodd" />
        </mask>
        <radialGradient id={`${id}-vignette`} cx="50%" cy="50%" r="72%">
          <stop offset="62%" stopColor="#000000" stopOpacity={0} />
          <stop offset="100%" stopColor="#000000" stopOpacity={0.38} />
        </radialGradient>
        {airbrush > 0 ? (
          <filter id={`${id}-airbrush`} x="-12%" y="-12%" width="124%" height="124%">
            <feGaussianBlur stdDeviation={airbrush} />
          </filter>
        ) : null}
        {(map.reliefDetails ?? []).map((detail, i) => (
          <React.Fragment key={`${detail.src}-${i}`}>
            <radialGradient id={`${id}-detail-fade-${i}`} cx="50%" cy="50%" r="72%">
              <stop offset="62%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#000000" />
            </radialGradient>
            <mask id={`${id}-detail-mask-${i}`} maskUnits="userSpaceOnUse" x={detail.x} y={detail.y} width={detail.width} height={detail.height}>
              <rect x={detail.x} y={detail.y} width={detail.width} height={detail.height} fill={`url(#${id}-detail-fade-${i})`} />
            </mask>
          </React.Fragment>
        ))}
      </defs>
      {tilt?.kind === "upright" ? null : <rect x={0} y={0} width={tilt ? tilt.width : W} height={tilt ? tilt.height : H} fill={`url(#${id}-sea)`} />}
      <g transform={tilt?.kind === "ground" ? `translate(${W / 2 + tilt.ox} ${H / 2 + tilt.oy}) scale(${cam.zoom}) translate(${-cam.x} ${-cam.y})` : `translate(${W / 2} ${H / 2}) scale(${cam.zoom}) translate(${-cam.x} ${-cam.y})`} {...(tilt?.kind === "upright" ? { visibility: "hidden" } : {})}>
        {tilt?.kind === "upright" ? null : relief ? (
          <>
            {/* The terrain on the vector land only (its water filled with land by relief_crop.py): on a close view the
                image's own coarse coast showed as steps of sea in the land (map trial, 22 Oct 2026). */}
            <g mask={`url(#${id}-land)`}>
              {map.relief ? <image href={staticFile(map.relief)} x={0} y={0} width={world.width} height={world.height} preserveAspectRatio="none" onLoad={reliefLoaded} onError={reliefLoaded} /> : <path d={map.land} fill={LAND} fillRule="evenodd" />}
              {(map.reliefDetails ?? []).map((detail, i) => (
                <image
                  key={`${detail.src}-${i}`}
                  href={staticFile(detail.src)}
                  x={detail.x}
                  y={detail.y}
                  width={detail.width}
                  height={detail.height}
                  preserveAspectRatio="none"
                  mask={`url(#${id}-detail-mask-${i})`}
                  onLoad={reliefLoaded}
                  onError={reliefLoaded}
                />
              ))}
            </g>
            {/* Shallow water: a light band along every coast on the sea side, like the reference maps' bright shores. */}
            <g mask={`url(#${id}-sea)`}>
              <path d={map.land} fill="none" stroke="#7fc4d8" strokeOpacity={0.16} strokeWidth={(map.close ? 12 : 34) * k} strokeLinejoin="round" />
              <path d={map.land} fill="none" stroke="#a6dcea" strokeOpacity={0.22} strokeWidth={(map.close ? 5 : 14) * k} strokeLinejoin="round" />
            </g>
          </>
        ) : (
          <>
            {/* A soft shadow under the land lifts it off the sea. */}
            <path d={map.land} transform={`translate(${5 * k} ${7 * k})`} fill="#0d1b30" opacity={0.35} fillRule="evenodd" />
            <path d={map.land} fill={LAND} fillRule="evenodd" />
          </>
        )}
        {G(relief ? (
          <>
            {/* On the relief (owner, 21 Oct 2026: the 55% fill with white lines looked washed out; a plain 84% fill hid
                the terrain — "only paint, nothing like a map"): the states' colours are laid on in hard-light, so each
                is strong yet the mountains and valleys show through it like the reference maps; the border is a dark
                shade of each state's own colour on top, so where two states meet it reads sharp. */}
            {/* A state that comes in during the scene (a conquest, a new border) spreads out from its name instead of
                fading in, so the map shows it growing. */}
            <defs>
              {map.territories.map((t, i) => {
                const grow = t.start > 0 ? interpolate(frame, [t.start, t.start + Math.round(fps * 1.6)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) }) : 1;
                return grow < 1 ? (
                  <mask key={i} id={`${id}-grow${i}`} maskUnits="userSpaceOnUse" x={0} y={0} width={world.width} height={world.height}>
                    <circle cx={t.labelX ?? world.width / 2} cy={t.labelY ?? world.height / 2} r={Math.max(1, grow * Math.hypot(world.width, world.height))} fill="#ffffff" />
                  </mask>
                ) : null;
              })}
              {map.coastPad ? map.territories.map((t, i) => (t.coast ? outsideMask(t.d, i, t.border !== undefined && !t.spread?.length ? 5 * k : 0) : null)) : null}
            </defs>
            <g mask={`url(#${id}-land)`} style={{ mixBlendMode: "hard-light" }} filter={airbrush > 0 ? `url(#${id}-airbrush)` : undefined}>
              {/* Each state's colour carried from its provinces' stepped coast to the coastline, outside its own fill
                  (map trial, 22 Oct 2026: bare steps of land along every coast on a close view). */}
              {map.coastPad ? map.territories.map((t, i) => coastPadOf(t, i, fillK * borderAlpha(t), !t.spread?.length && t.start > 0 && frame < t.start + Math.round(fps * 1.6))) : null}
              {map.territories.map((t, i) => {
                // A conquest sweeps over its land band by band from where the army came (owner, 22 Oct 2026).
                if (t.spread?.length) {
                  const fade = t.end === undefined ? 1 : visible(t.end - 1, t.end);
                  const sweep = sweepSeconds(t.start);
                  return (
                    <g key={i} opacity={fade}>
                      {t.spread.map((b, j) => {
                        const at = t.start + Math.round(b.delay * sweep * fps);
                        const a = interpolate(frame, [at, at + Math.round(fps * BAND_FADE_S)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) });
                        return a > 0 ? <path key={j} d={b.d} fill={t.color} fillRule="evenodd" stroke={t.color} strokeWidth={5 * k} strokeLinejoin="round" opacity={fillK * a} /> : null;
                      })}
                    </g>
                  );
                }
                const a = t.start > 0 ? visible(t.start - Math.round(fps * 0.6), t.end) : visible(t.start, t.end);
                const growing = t.start > 0 && frame < t.start + Math.round(fps * 1.6);
                // A state built from provinces is drawn opaque with a 5 px edge in its own colour and faded as a whole:
                // the edge closes the slivers between provinces, and no inner edge shows darker.
                return a > 0 && frame >= t.start ? <path key={i} d={t.d} fill={t.color} fillRule="evenodd" {...(t.border !== undefined ? { stroke: t.color, strokeWidth: 5 * k, strokeLinejoin: "round" as const, opacity: fillK * a } : { fillOpacity: fillK * a })} mask={growing ? `url(#${id}-grow${i})` : undefined} /> : null;
              })}
            </g>
            <g mask={`url(#${id}-land)`}>
              {map.territories.map((t, i) => {
                const a = borderAlpha(t);
                const growing = !t.spread?.length && t.start > 0 && frame < t.start + Math.round(fps * 1.6);
                return a > 0 && frame >= t.start ? <path key={i} d={t.border ?? t.d} fill="none" stroke={shade(t.color, i === map.mainTerritory ? 0.4 : 0.5)} strokeOpacity={territoryBorderOpacity(map, 0.95 * a)} strokeWidth={(i === map.mainTerritory ? 4.4 : 2.6) * k} strokeLinejoin="round" mask={growing ? `url(#${id}-grow${i})` : undefined} /> : null;
              })}
            </g>
            {/* Rivers over the colours (the reference maps name and draw them), thin and light — on the close map as
                wide as they are (a front, a crossing, a fleet's road), drawn as a real river (owner, 12 Nov 2026:
                "harita ortamı daha gerçekçi"): grassy then sandy banks, darker water at the edges, a lighter channel,
                and glints drifting slowly downstream instead of the old cartoon dark outline. */}
            {map.close?.rivers?.length ? (
              ((u) => {
                // Layer by layer over all rivers, so a tributary's bank never covers the water it joins; on land only
                // (a river's last stretch reached into the sea with its sandy bank).
                const rivers = map.close!.rivers!.map((r) => ({ d: smoothRiver(r.d, Math.max(r.width, u) * 1.2), w: r.width }));
                const round = { fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
                const bank = Math.max(u * 0.32, 4 * k);
                const sand = Math.max(u * 0.12, 1.6 * k);
                const layer = (key: string, stroke: string, width: (w: number) => number, extra: React.SVGProps<SVGPathElement> = {}) =>
                  rivers.map((r, i) => <path key={`${key}${i}`} d={r.d} {...round} stroke={stroke} strokeWidth={width(r.w)} {...extra} />);
                return (
                  <g mask={`url(#${id}-land)`}>
                    {layer("gb", "#4f6d34", (w) => w + 2 * bank, { strokeOpacity: 0.14 })}
                    {layer("gn", "#4f6d34", (w) => w + bank, { strokeOpacity: 0.14 })}
                    {layer("sd", "#c9bb8a", (w) => w + 2 * sand, { strokeOpacity: 0.75 })}
                    {layer("we", "#2f5a7e", (w) => w)}
                    {layer("wm", "#3b6b91", (w) => w * 0.75)}
                    {layer("wc", "#4a7ea3", (w) => w * 0.45)}
                    {layer("gl", "#e4f3f7", (w) => Math.max(0.8 * k, w * 0.22), { strokeOpacity: 0.13, strokeDasharray: `${u * 1.6} ${u * 1.1} ${u * 0.6} ${u * 2.3}`, strokeDashoffset: -(frame / fps) * u * 0.3 })}
                  </g>
                );
              })(map.close.unit)
            ) : (
              <path d={map.rivers} fill="none" stroke="#7cc3ea" strokeOpacity={0.85} strokeWidth={2.2 * k} strokeLinecap="round" strokeLinejoin="round" />
            )}
          </>
        ) : (
          <g mask={`url(#${id}-land)`}>
            <path d={map.land} fill="none" stroke={LAND_SHADE} strokeWidth={26 * k} opacity={0.6} />
            {map.coastPad ? (
              <defs>{map.territories.map((t, i) => (t.coast ? outsideMask(t.d, i) : null))}</defs>
            ) : null}
            {map.coastPad ? map.territories.map((t, i) => coastPadOf(t, i, 0.78 * visible(t.start, t.end), false)) : null}
            <g filter={airbrush > 0 ? `url(#${id}-airbrush)` : undefined}>
              {map.territories.map((t, i) => {
                const a = visible(t.start, t.end);
                if (a <= 0) return null;
                const borderOpacity = territoryBorderOpacity(map, a);
                // A state built from provinces: its fill has their inner edges, so only its own outline is stroked.
                return t.border !== undefined ? (
                  <g key={i}>
                    <path d={t.d} fill={t.color} fillOpacity={0.78 * a} fillRule="evenodd" />
                    <path d={t.border} fill="none" stroke="#ffffff" strokeOpacity={borderOpacity} strokeWidth={4 * k} strokeLinejoin="round" strokeLinecap="round" />
                  </g>
                ) : (
                  <path key={i} d={t.d} fill={t.color} fillOpacity={0.78 * a} stroke="#ffffff" strokeOpacity={borderOpacity} strokeWidth={4 * k} strokeLinejoin="round" fillRule="evenodd" />
                );
              })}
            </g>
          </g>
        ))}
        {relief ? (
          <>
            {/* Lakes drawn too, now that the terrain image carries no water of its own; on the close map with a sandy
                shore and a soft edge like its rivers', not a dark outline. */}
            {G(map.close ? (
              <>
                <path d={map.lakes} fill="none" stroke="#c9bb8a" strokeOpacity={0.8} strokeWidth={2 * Math.max(map.close.unit * 0.11, 1.6 * k)} strokeLinejoin="round" mask={`url(#${id}-land)`} />
                <path d={map.lakes} fill={OCEAN} stroke="rgba(20,50,64,0.35)" strokeWidth={1 * k} fillRule="evenodd" />
              </>
            ) : (
              <path d={map.lakes} fill={OCEAN} stroke="rgba(8,20,38,0.75)" strokeWidth={1.8 * k} fillRule="evenodd" />
            ))}
            {/* A thin dark coastline: the coloured states end cleanly at the sea. */}
            {G(<path d={map.land} fill="none" stroke="rgba(8,20,38,0.75)" strokeWidth={1.8 * k} strokeLinejoin="round" />)}
            {/* Sea names like an atlas (owner's example map): pale spaced italic capitals. */}
            {(map.seas ?? []).map((s, i) => {
              // Spaced capitals: about a full size per letter; slid in like a state's name. On a tilted map, slid along the
              // narrower near rows, by their measured width (SEA_NAME_EM: "MEDITERRANEAN SEA" lost its M at the left edge).
              const f = room(s.x, s.y);
              const at = slideInside(s.x, s.y, { x: ((s.label.length * s.size * k * (tilt ? SEA_NAME_EM : 1)) / 2) * f.fx, y: ((s.size * k) / 2) * f.fy });
              if (!at) return null;
              return U(
                at.x,
                at.y,
                <text key={`s${i}`} x={at.x} y={at.y + s.size * 0.36 * k} textAnchor="middle" style={{ font: `italic 400 ${s.size * k}px Georgia, 'Palatino Linotype', serif`, letterSpacing: s.size * 0.45 * k }} fill="#cfe4f0" fillOpacity={0.78}>
                  {s.label}
                </text>,
              );
            })}
          </>
        ) : (
          G(
            <>
              <path d={map.lakes} fill={OCEAN} stroke={COAST} strokeWidth={2 * k} fillRule="evenodd" />
              <path d={map.rivers} fill="none" stroke={RIVER} strokeWidth={3 * k} strokeLinecap="round" strokeLinejoin="round" />
              <path d={map.land} fill="none" stroke={COAST} strokeWidth={3.5 * k} strokeLinejoin="round" />
            </>,
          )
        )}
        {/* The close battle map's ground: woods, fields, roads, the city's roofs, the camp, the walls and the buildings —
            and over them the fog where the story tells it (on the ground, under the names, the armies and the badges). */}
        {map.close ? <CloseGround close={map.close} frame={frame} fps={fps} era={map.era} label={(t, s) => markLabel(t, s)} k={k} nameShown={nameShown} keep={keepName} gid={id} clouds={isNightMap(map) ? undefined : world} vehicles={map.vehicles} {...(up && tilt ? { up, layer: tilt.kind, room } : {})} veil={map.fog && !upright ? <MapFog fog={map.fog} frame={frame} fps={fps} gid={id} /> : null} /> : map.fog ? G(<MapFog fog={map.fog} frame={frame} fps={fps} gid={id} />) : null}
        {map.cities.map((c, i) =>
          relief || upright ? null : (
            <g key={`c${i}`}>
              <circle cx={c.x} cy={c.y} r={11 * k} fill="#ffffff" stroke={INK} strokeWidth={5 * k} />
              <text x={c.x + 18 * k} y={c.y + 2 * k} dominantBaseline="middle" style={{ font: `800 ${30 * k}px 'Segoe UI', Arial, sans-serif` }} fill="#ffffff" stroke={INK} strokeWidth={7 * k} paintOrder="stroke fill">
                {c.label}
              </text>
            </g>
          ),
        )}
        {map.territories.map((t, i) => {
          if (t.labelX === undefined || t.labelY === undefined) return null;
          // A name a later conquest sweeps over goes as the front reaches it.
          const gone = t.covered ? t.covered.start + Math.round(t.covered.delay * sweepSeconds(t.covered.start) * fps) : undefined;
          const a = visible(t.start + 6, gone !== undefined && (t.end === undefined || gone < t.end) ? gone : t.end);
          if (a <= 0) return null;
          const size = relief ? (t.labelSize ?? 46) : 46;
          const at = keepNameInside(t.label, t.labelX, t.labelY, size);
          if (!at) return null;
          // Giving way to a speaker's words over it (underWords).
          const shown = a * underWords(t.label, size, at.x, at.y);
          if (shown <= 0) return null;
          return U(at.x, at.y, <g key={`tl${i}`}>{relief ? stateLabel(t.label, at.x, at.y, size, shown) : label(t.label, at.x, at.y, 46, shown)}</g>);
        })}
        {/* Lines the story is about (the Rubicon, a wall): a soft glow and a bright core drawing along, then the name. */}
        {(map.lines ?? []).map((ln, i) => {
          if (frame < ln.start || ln.points.length < 2) return null;
          const pts = smoothPoints(ln.points);
          const grow = interpolate(frame, [ln.start, ln.start + Math.round(fps * 1.4)], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
          const part = partialPoints(pts, grow);
          const d = `M${part.map((p) => `${p.x} ${p.y}`).join(" L")}`;
          const pulse = 0.75 + 0.25 * Math.sin((frame - ln.start) * 0.18);
          // The name beside the line on the side farthest from any town (the Rubicon's name first sat on Ariminum's).
          const c = along(pts, 0.5);
          const sides = [
            { x: c.x - 95 * k, y: c.y },
            { x: c.x + 95 * k, y: c.y },
            { x: c.x, y: c.y - 60 * k },
            { x: c.x, y: c.y + 60 * k },
          ];
          const room = (s: { x: number; y: number }) => Math.min(Infinity, ...map.cities.map((t) => Math.hypot((t.x + 60 * k - s.x) / 2, t.y - s.y)));
          // On the close map placeCloseLabels has found the name a place clear of every other mark.
          const mid = ln.labelSpot ? spotAt(ln.labelSpot) : sides.reduce((best, s) => (room(s) > room(best) ? s : best), sides[0]!);
          // A chain across the water (the Golden Horn's): dark iron links on wooden floats, rocking a little.
          if (ln.chain) {
            const links = Math.max(4, Math.round(pathLength(part) / (9 * k)));
            return (
              <g key={`ln${i}`}>
                {G(<path d={d} fill="none" stroke="#1d1b18" strokeOpacity={0.5} strokeWidth={5 * k} strokeLinecap="round" transform={`translate(${2 * k} ${3 * k})`} />)}
                {upright ? null : Array.from({ length: links }, (_, j) => {
                  const p = along(part, (j + 0.5) / links);
                  const q = along(part, Math.min(1, (j + 1) / links));
                  const ang = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
                  return <ellipse key={j} cx={p.x} cy={p.y + Math.sin(frame * 0.12 + j * 0.6) * 0.8 * k} rx={5.5 * k} ry={(j % 2 ? 1.6 : 3) * k} transform={`rotate(${ang} ${p.x} ${p.y})`} fill="none" stroke={j % 2 ? "#3a3632" : "#55504a"} strokeWidth={2.2 * k} />;
                })}
                {upright ? null : Array.from({ length: Math.max(2, Math.round(links / 6)) }, (_, j, ) => {
                  const p = along(part, (j + 0.5) / Math.max(2, Math.round(links / 6)));
                  return <rect key={`f${j}`} x={p.x - 5 * k} y={p.y - 3.5 * k + Math.sin(frame * 0.12 + j) * 1.2 * k} width={10 * k} height={7 * k} rx={2 * k} fill="#8a5a2b" stroke="#2b1d10" strokeWidth={1.5 * k} />;
                })}
                {grow > 0.6 ? ((n) => (n.alpha > 0 ? U(n.x, n.y, <g transform={`translate(${n.x} ${n.y})`}>{markLabel(ln.label, 30, Math.min(1, (grow - 0.6) / 0.3) * n.alpha * underWords(ln.label, 30, n.x, n.y))}</g>) : null))(keepName(ln.label, 30, mid.x, mid.y, ln.labelSpot?.x ?? c.x, ln.labelSpot?.y ?? c.y)) : null}
              </g>
            );
          }
          return (
            <g key={`ln${i}`}>
              {G(<path d={d} fill="none" stroke={ln.color} strokeOpacity={0.35 * pulse} strokeWidth={26 * k} strokeLinecap="round" strokeLinejoin="round" style={{ filter: `blur(${6 * k}px)` }} />)}
              {G(<path d={d} fill="none" stroke={ln.color} strokeWidth={7 * k} strokeLinecap="round" strokeLinejoin="round" />)}
              {G(<path d={d} fill="none" stroke="#fffbe6" strokeWidth={2.5 * k} strokeLinecap="round" strokeLinejoin="round" />)}
              {grow > 0.6 ? ((n) => (n.alpha > 0 ? U(n.x, n.y, <g transform={`translate(${n.x} ${n.y})`}>{markLabel(ln.label, 34, Math.min(1, (grow - 0.6) / 0.3) * n.alpha * underWords(ln.label, 34, n.x, n.y))}</g>) : null))(keepName(ln.label, 34, mid.x, mid.y, ln.labelSpot?.x ?? c.x, ln.labelSpot?.y ?? c.y)) : null}
            </g>
          );
        })}
        {/* Siege lines growing stage by stage (DFT Tarih's Dyrrhachium): a ditch, an earth bank and a palisade of stakes
            along the route, the length written beside it once drawn. */}
        {(map.siegeLines ?? []).map((sl, i) => {
          if (frame < sl.start || sl.points.length < 2) return null;
          const grow = interpolate(frame, [sl.start, sl.start + Math.round(fps * sl.durationS)], [0, 1], { extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) });
          const part = partialPoints(sl.points, grow);
          if (part.length < 2) return null;
          const d = `M${part.map((p) => `${p.x} ${p.y}`).join(" L")}`;
          const stakes = Math.max(2, Math.floor(pathLength(part) / (13 * k)));
          const head = part[part.length - 1]!;
          const mid = along(sl.points, 0.5);
          return (
            <g key={`sl${i}`}>
              {G(<path d={d} fill="none" stroke="#2b1d10" strokeOpacity={0.55} strokeWidth={11 * k} strokeLinecap="round" strokeLinejoin="round" />)}
              {G(<path d={d} fill="none" stroke="#b08a57" strokeWidth={5.5 * k} strokeLinecap="round" strokeLinejoin="round" />)}
              {upright ? null : Array.from({ length: stakes }, (_, j) => {
                const p = along(part, (j + 0.5) / stakes);
                const q = along(part, Math.min(1, (j + 0.6) / stakes));
                const ang = Math.atan2(q.y - p.y, q.x - p.x);
                const nx = -Math.sin(ang);
                const ny = Math.cos(ang);
                return <path key={j} d={`M${p.x - nx * 6 * k} ${p.y - ny * 6 * k} L${p.x + nx * 6 * k} ${p.y + ny * 6 * k}`} stroke={sl.color} strokeWidth={3 * k} strokeLinecap="round" />;
              })}
              {grow < 1 ? G(<circle cx={head.x} cy={head.y} r={7 * k} fill="#fff3a0" opacity={0.6 + 0.4 * Math.sin(frame * 0.5)} />) : null}
              {grow >= 1 ? U(mid.x, mid.y - 34 * k, <g transform={`translate(${mid.x} ${mid.y - 34 * k})`} opacity={interpolate(frame, [sl.start + Math.round(fps * sl.durationS), sl.start + Math.round(fps * (sl.durationS + 0.5))], [0, 1], { extrapolateRight: "clamp" })}>{markLabel(sl.label, 26)}</g>) : null}
            </g>
          );
        })}
        {map.armies.map((a, i) => {
          if (frame < a.start) return null;
          const pop = spring({ frame: frame - a.start, fps, config: { damping: 11, stiffness: 200 } });
          // On the march (owner, 22 Oct 2026: "no animation on the map"): the unit goes along its route at a pace by
          // its length, a dotted trail behind it, bobbing a little with the step; it points the way it goes.
          const path = a.path && a.path.length > 1 ? a.path : undefined;
          const from = a.moveStart ?? a.start;
          const travel = path ? marchSeconds(path, from) : 0;
          const progress = path ? interpolate(frame, [from, from + fps * travel], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) }) : 0;
          const at = path ? along(path, progress) : { x: a.x, y: a.y };
          const marching = path && progress > 0 && progress < 1;
          const ahead = path ? along(path, Math.min(1, progress + 0.02)) : at;
          const dir = marching && ahead.x < at.x ? -1 : 1;
          const bob = marching ? Math.abs(Math.sin((frame - from) * 0.45)) * -5 * k : 0;
          // Behind the army, the campaign arrow grows as it advances (the history channels' march): broad at its base,
          // tapering to the unit, translucent so towns and terrain show through. On the flat map, a dotted trail.
          const smooth = path ? smoothPoints(path) : undefined;
          const body = smooth && progress > 0.01 ? taperedArrow(partialPoints(smooth, progress), 30 * k, 16 * k, 0, 1) : "";
          return (
            <g key={`a${i}`}>
              {relief && body && !upright ? <path d={body} fill={a.color} fillOpacity={0.72} stroke="rgba(40,8,12,0.75)" strokeWidth={2.5 * k} strokeLinejoin="round" style={{ filter: `drop-shadow(0 ${3 * k}px ${4 * k}px rgba(0,0,0,0.45))` }} /> : null}
              {!relief && path && progress > 0 && !upright ? <path d={partialPath(path, progress)} fill="none" stroke={a.color} strokeWidth={7 * k} strokeLinecap="round" strokeDasharray={`0.1 ${16 * k}`} /> : null}
              {/* The unit stands just above its place, so the town's dot and name under it stay readable. */}
              {U(
                at.x,
                at.y,
                <g transform={`translate(${at.x} ${at.y - 46 * k + bob}) scale(${pop})`} style={{ filter: `drop-shadow(0 ${3 * k}px ${4 * k}px rgba(0,0,0,0.5))` }}>
                  <path d={`M0 ${27 * k} L0 ${46 * k}`} stroke="#ffffff" strokeWidth={3.5 * k} />
                  <rect x={-42 * k} y={-27 * k} width={84 * k} height={54 * k} rx={7 * k} fill={a.color} stroke="#ffffff" strokeWidth={5.5 * k} />
                  <path d={`M${-42 * k} ${-27 * k} L${42 * k} ${27 * k} M${42 * k} ${-27 * k} L${-42 * k} ${27 * k}`} stroke="#ffffff" strokeWidth={4.5 * k} opacity={0.85} />
                  {marching ? <path d={`M${dir * 48 * k} ${-12 * k} L${dir * 64 * k} 0 L${dir * 48 * k} ${12 * k} Z`} fill="#ffffff" stroke={INK} strokeWidth={2 * k} /> : null}
                  <g transform={`translate(0 ${-56 * k})`}>{markLabel(a.label, 34)}</g>
                </g>,
              )}
            </g>
          );
        })}
        {map.arrows.map((ar, i) => {
          if (frame < ar.start || ar.points.length < 2) return null;
          const draw = interpolate(frame, [ar.start, ar.start + Math.round(fps * 1.2)], [1, 0], { extrapolateRight: "clamp" });
          const gone = ar.end !== undefined ? interpolate(frame, [ar.end - Math.round(fps * 0.4), ar.end], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1;
          if (gone <= 0) return null;
          // A battle plan's arrow (DFT Tarih): dashed and see-through, curving where the move will go, before it happens.
          if (ar.plan) {
            const shape = taperedArrow(partialPoints(smoothPoints(ar.points), 1 - draw), 26 * k, 18 * k, 50 * k, 44 * k);
            const mid = ar.points[Math.floor((ar.points.length - 1) / 2)]!;
            return (
              <g key={`r${i}`} opacity={gone}>
                {shape && !upright ? <path d={shape} fill={ar.color} fillOpacity={0.3} stroke={ar.color} strokeWidth={4.5 * k} strokeDasharray={`${16 * k} ${10 * k}`} strokeDashoffset={-frame * 1.2 * k} strokeLinejoin="round" style={{ filter: `drop-shadow(0 ${2 * k}px ${3 * k}px rgba(0,0,0,0.55))` }} /> : null}
                {ar.label && draw < 0.5 ? U(ar.labelX ?? mid.x, ar.labelY ?? mid.y - 40 * k, <g transform={`translate(${ar.labelX ?? mid.x} ${ar.labelY ?? mid.y - 40 * k})`}>{markLabel(ar.label, 28, underWords(ar.label, 28, ar.labelX ?? mid.x, ar.labelY ?? mid.y - 40 * k))}</g>) : null}
              </g>
            );
          }
          // A smooth path through the points (quadratic midpoints), so marches curve like the reference maps.
          const p = ar.points;
          let d = `M${p[0]!.x} ${p[0]!.y}`;
          for (let j = 1; j < p.length - 1; j++) d += ` Q${p[j]!.x} ${p[j]!.y} ${(p[j]!.x + p[j + 1]!.x) / 2} ${(p[j]!.y + p[j + 1]!.y) / 2}`;
          const last = p[p.length - 1]!;
          const prev = p[p.length - 2]!;
          d += ` L${last.x} ${last.y}`;
          const ang = (Math.atan2(last.y - prev.y, last.x - prev.x) * 180) / Math.PI;
          const mid = p[Math.floor((p.length - 1) / 2)]!;
          // On the relief map a campaign is a broad red arrow that tapers to its head and grows along the route as it is
          // told (the history channels' arrow; owner, 22 Oct 2026). Semi-opaque, so cities and terrain show through.
          if (relief) {
            const grown = smoothPoints(p);
            const shape = taperedArrow(partialPoints(grown, 1 - draw), 34 * k, 22 * k, 62 * k, 52 * k);
            return (
              <g key={`r${i}`} opacity={gone}>
                {shape && !upright ? <path d={shape} fill={ar.color} fillOpacity={0.82} stroke="rgba(40,8,12,0.85)" strokeWidth={3 * k} strokeLinejoin="round" style={{ filter: `drop-shadow(0 ${3 * k}px ${4 * k}px rgba(0,0,0,0.5))` }} /> : null}
                {ar.label && draw < 0.5 ? U(ar.labelX ?? mid.x, ar.labelY ?? mid.y - 40 * k, <g transform={`translate(${ar.labelX ?? mid.x} ${ar.labelY ?? mid.y - 40 * k})`}>{markLabel(ar.label, 32, underWords(ar.label, 32, ar.labelX ?? mid.x, ar.labelY ?? mid.y - 40 * k))}</g>) : null}
              </g>
            );
          }
          return (
            <g key={`r${i}`} opacity={gone}>
              <path d={d} fill="none" stroke={INK} strokeWidth={24 * k} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={draw} />
              <path d={d} fill="none" stroke={ar.color} strokeWidth={14 * k} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={draw} />
              {draw < 0.02 ? <path transform={`translate(${last.x} ${last.y}) rotate(${ang})`} d={`M${22 * k} 0 L${-24 * k} ${-28 * k} L${-12 * k} 0 L${-24 * k} ${28 * k} Z`} fill={ar.color} stroke={INK} strokeWidth={5 * k} strokeLinejoin="round" /> : null}
              {ar.label && draw < 0.5 ? U(ar.labelX ?? mid.x, ar.labelY ?? mid.y - 40 * k, <g transform={`translate(${ar.labelX ?? mid.x} ${ar.labelY ?? mid.y - 40 * k})`}>{markLabel(ar.label, 32, underWords(ar.label, 32, ar.labelX ?? mid.x, ar.labelY ?? mid.y - 40 * k))}</g>) : null}
            </g>
          );
        })}
        {/* At night the ground goes dark under the tokens and searchlights sweep it (absent `zaman`: nothing drawn). */}
        {isNightMap(map) && !upright ? <MapNight map={map} frame={frame} fps={fps} k={k} id={id} view={shownWorld} /> : null}
        {/* Each side's unit tokens: fronts, clusters, sieges, sliding with the lines; clashes where they meet. */}
        <UnitTokens map={map} frame={frame} fps={fps} k={k} view={shownWorld} avoid={labelAvoid} {...(up && tilt ? { up, layer: tilt.kind, room, viewAt } : {})} />
        {G(<SiegeWorks map={map} frame={frame} fps={fps} k={k} />)}
        {G(<MapVehicles map={map} frame={frame} fps={fps} k={k} travelS={marchSeconds} />)}
        {G(<SiegeSmoke map={map} frame={frame} fps={fps} k={k} />)}
        {/* Glowing states, rings round places, flames, white flags (DFT Tarih's marks). */}
        <MapMarks map={map} frame={frame} fps={fps} k={k} label={(t, s) => markLabel(t, s)} {...(up && tilt ? { up, layer: tilt.kind } : {})} />
        {/* On the relief map cities are written over the routes: a dotted march through Belgrade cut its name. */}
        {relief
          ? map.cities.map((c, i) => {
              const name = cityName(c, 25, 12 * k);
              // The name's centre beside its dot, for giving way to a speaking badge (cities are written in sentence case,
              // about 0.55 of the size a letter; nameShown counts capitals, a little wider).
              const half = (c.label.length * 0.55 * 25 * k) / 2;
              const shownName = name ? nameShown(c.label, 25 * 0.95, name.anchor === "start" ? name.x + half : name.x - half, c.y) : 1;
              return (
              <g key={`c${i}`} opacity={shownName < 1 ? 0.25 + 0.75 * shownName : 1}>
                {G(<circle cx={c.x} cy={c.y} r={6 * k} fill="#ffffff" stroke="rgba(20,20,20,0.7)" strokeWidth={2.5 * k} />)}
                {name ? U(c.x, c.y, <text {...yer("yazi")} x={name.x} y={c.y + 1 * k} textAnchor={name.anchor} dominantBaseline="middle" style={{ font: `700 ${25 * k}px ${STATE_FONT}`, filter: `drop-shadow(0 ${1.5 * k}px ${2 * k}px rgba(0,0,0,0.6))` }} fill="#ffffff" stroke="rgba(20,20,20,0.55)" strokeWidth={2.5 * k} paintOrder="stroke fill">
                  {c.label}
                </text>) : null}
              </g>
              );
            })
          : battleMarks()}
        {(map.badges ?? []).map((b, i) => {
          const a = visible(b.start, b.end);
          const m = cast?.get(b.castId);
          if (a <= 0) return null;
          // A campaign (owner, 21 Oct 2026: "Bayezid sets out, the badge moves showing where he goes"): the badge sets off
          // with its line, takes longer on a longer road, and leaves a dotted trail behind it.
          // Where it stands (badgePlaces): whole in the frame, its point still reaching the place. A speaking badge swells
          // a little and its ring turns gold, so the viewer sees who talks.
          const { progress, swell, pop, fit, placed } = badgePlaces[i]!;
          if (fit.alpha <= 0) return null;
          const tip = { x: -fit.dx / Math.max(pop, 1e-3), y: -fit.dy / Math.max(pop, 1e-3) };
          const ringStroke = swell > 1.02 ? "#e8b23a" : undefined;
          const facing = progress > 0 && progress < 1 && b.path.length > 1 && b.path[b.path.length - 1]!.x < b.path[0]!.x ? "left" : "right";
          const extra: V3Extra = { castId: b.castId, x: 0, depth: 0, facing, scale: 1, mood: "notr", seed: i * 97 + 13 };
          // The portrait talks: its mouth with the voice, its face with the line (owner, 23 Oct 2026, the leaders' speech on
          // the reference documentary's map).
          const head = b.talk ? performerState({ castId: b.castId, x: 0, depth: 0, facing, moves: [], gestures: [], faces: b.talk.faces, visemes: b.talk.visemes, effects: [], speaking: b.talk.speaking }, frame, fps) : extraState(extra, frame, fps);
          if (relief) {
            // The reference maps' badge: a portrait in a parchment ring, the name on a scroll under it touching only the
            // ring's rim (owner, 21 Oct 2026: a scroll across the ring's lower half covered the face), a short point
            // down to the place (about 130 px).
            const r = 44 * k;
            const s = (r * 0.62) / 100;
            const scrollY = -27 * k;
            const cy = scrollY - r - 11 * k;
            const sw = (b.label.length * 11.5 + 34) * k;
            const trail = progress > 0 && b.path.length > 1 ? partialPath(b.path, progress) : undefined;
            return (
              <g key={`g${i}`}>
                {trail && !upright ? <path d={trail} fill="none" stroke={ROUTE_RED} strokeWidth={9 * k} strokeLinecap="round" strokeDasharray={`0.1 ${17 * k}`} opacity={a} style={{ filter: `drop-shadow(0 ${1.5 * k}px ${1.5 * k}px rgba(0,0,0,0.55))` }} /> : null}
                {U(placed.x, placed.y, <g transform={`translate(${placed.x} ${placed.y}) scale(${pop})`} opacity={a * fit.alpha}>
                  <defs>
                    <clipPath id={`${id}-badge${i}`}>
                      <circle cy={cy} r={r} />
                    </clipPath>
                  </defs>
                  {/* The badge's outline for the layout check (ring, scroll, point): the portrait inside is clipped, a
                      group's own box would count the unclipped puppet. */}
                  <rect {...yer("rozet", b.label)} x={-Math.max(r + 5 * k, sw / 2 + 12 * k)} y={cy - r - 5 * k} width={2 * Math.max(r + 5 * k, sw / 2 + 12 * k)} height={r + 5 * k - cy} fill="none" />
                  <g style={{ filter: `drop-shadow(0 ${3 * k}px ${4 * k}px rgba(0,0,0,0.5))` }}>
                    <path d={`M${-10 * k} ${scrollY} L${tip.x} ${tip.y} L${10 * k} ${scrollY} Z`} fill={PARCHMENT} stroke={SEPIA} strokeWidth={2.5 * k} strokeLinejoin="round" />
                    <circle cy={cy} r={r + 5 * k} fill={PARCHMENT} stroke={ringStroke ?? SEPIA} strokeWidth={(ringStroke ? 6 : 3) * k} />
                  </g>
                  <circle cy={cy} r={r} fill="#d9c9a3" />
                  {m && accessories ? (
                    <g clipPath={`url(#${id}-badge${i})`} style={{ filter: crossedFilter(b.crossed, frame, fps) }}>
                      <g transform={`translate(0 ${cy - HEAD_CY * s + r * 0.18}) scale(${s})`}>
                        <Character member={m} state={head} accessories={accessories} cheap />
                      </g>
                    </g>
                  ) : null}
                  {b.crossed !== undefined ? <BadgeCross crossed={b.crossed} frame={frame} fps={fps} cy={cy} r={r} k={k} /> : null}
                  <g transform={`translate(0 ${scrollY})`}>
                    <path d={`M${-sw / 2 - 12 * k} ${-9 * k} L${-sw / 2 + 4 * k} ${-9 * k} L${-sw / 2 + 4 * k} ${15 * k} L${-sw / 2 - 12 * k} ${15 * k} L${-sw / 2 - 6 * k} ${3 * k} Z M${sw / 2 + 12 * k} ${-9 * k} L${sw / 2 - 4 * k} ${-9 * k} L${sw / 2 - 4 * k} ${15 * k} L${sw / 2 + 12 * k} ${15 * k} L${sw / 2 + 6 * k} ${3 * k} Z`} fill="#c9a46a" stroke={SEPIA} strokeWidth={2 * k} strokeLinejoin="round" />
                    <rect x={-sw / 2} y={-15 * k} width={sw} height={28 * k} rx={4 * k} fill={PARCHMENT} stroke={SEPIA} strokeWidth={2 * k} />
                    <text x={0} y={6 * k} textAnchor="middle" style={{ font: `italic 700 ${20 * k}px Georgia, 'Times New Roman', serif` }} fill="#3a2410">
                      {b.label}
                    </text>
                  </g>
                </g>)}
              </g>
            );
          }
          const r = 48 * k;
          // The head (radius 100, centre HEAD_CY in character space) fills the ring with the shoulders below it.
          const s = (r * 0.62) / 100;
          // A pin: the badge stands above its place with a point down to it and the name plate on top, so the place's
          // own name and the territory's stay readable (the map trial's badge sat on "Söğüt" and "OTTOMANS").
          const cy = -(r + 34 * k);
          return U(
            placed.x,
            placed.y,
            <g key={`g${i}`} transform={`translate(${placed.x} ${placed.y}) scale(${pop})`} opacity={a * fit.alpha}>
              <defs>
                <clipPath id={`${id}-badge${i}`}>
                  <circle cy={cy} r={r} />
                </clipPath>
              </defs>
              <rect {...yer("rozet", b.label)} x={-Math.max(r + 6 * k, (b.label.length * 9 + 18) * k)} y={cy - r - 45 * k} width={2 * Math.max(r + 6 * k, (b.label.length * 9 + 18) * k)} height={r + 45 * k - cy} fill="none" />
              <path d={`M${-14 * k} ${cy + r} L${tip.x} ${tip.y} L${14 * k} ${cy + r} Z`} fill="#ffffff" stroke={INK} strokeWidth={4 * k} strokeLinejoin="round" />
              <circle cy={cy} r={r + 6 * k} fill={ringStroke ?? "#ffffff"} stroke={INK} strokeWidth={5 * k} />
              <circle cy={cy} r={r} fill="#d9c9a3" />
              {m && accessories ? (
                <g clipPath={`url(#${id}-badge${i})`} style={{ filter: crossedFilter(b.crossed, frame, fps) }}>
                  <g transform={`translate(0 ${cy - HEAD_CY * s + r * 0.18}) scale(${s})`}>
                    <Character member={m} state={head} accessories={accessories} cheap />
                  </g>
                </g>
              ) : null}
              {b.crossed !== undefined ? <BadgeCross crossed={b.crossed} frame={frame} fps={fps} cy={cy} r={r} k={k} /> : null}
              <g transform={`translate(0 ${cy - r - 28 * k})`}>
                <rect x={(-b.label.length * 9 - 18) * k} y={-17 * k} width={(b.label.length * 18 + 36) * k} height={34 * k} rx={6 * k} fill="#2a1f14" stroke="#c99a2e" strokeWidth={3 * k} />
                <text x={0} y={1 * k} textAnchor="middle" dominantBaseline="middle" style={{ font: `800 ${22 * k}px 'Segoe UI', Arial, sans-serif` }} fill="#f6e7c1">
                  {b.label}
                </text>
              </g>
            </g>,
          );
        })}
        {/* On the relief map a battle is drawn over the badges: a ruler arriving there must not hide its name. */}
        {relief ? battleMarks() : null}
      </g>
      {/* A soft dark edge holds the eye in the middle of the relief map (cinematic, like the reference). */}
      {relief && tilt?.kind !== "ground" ? <rect x={0} y={0} width={W} height={H} fill={`url(#${id}-vignette)`} pointerEvents="none" /> : null}
    </svg>
  );
}
