import { crowdId } from "../costumes/CastMapper";
import { type CastEntry, CLOSE_MAP_MAX_KM, type Episode, type EpisodeScene, type LineAct, type SceneCrowd, type SceneLine } from "../episode/EpisodeTypes";
import type {
  V3Accessory,
  V3Background,
  V3Bubble,
  V3CameraKey,
  V3CardBackdrop,
  V3CaptionPage,
  V3CastMember,
  V3EffectEvent,
  V3Emotion,
  V3Extra,
  V3FaceEvent,
  V3Gesture,
  V3GestureEvent,
  V3InfoCard,
  V3Insert,
  V3MapBadge,
  V3MoveEvent,
  V3NameTag,
  V3Performer,
  V3Prop,
  V3RenderPlan,
  V3ReliefDetail,
  V3Shake,
  V3Shot,
  V3Strip,
  V3StrengthSide,
  V3TitleCard,
  V3Transition,
  V3VisemeKey,
} from "../render/RenderPlanTypes";
import { scaleBases } from "../episode/CardUnits";
import { ARCHETYPE_GESTURES, archetypeOf } from "../episode/CharacterArchetypes";
import { eraOf, periodEndYear } from "../episode/Period";
import type { CloseCoast } from "../maps/CloseCoast";
import { buildGeoMap, type MapData, mapOnScreen, mapStageX, strengthValue, withCoast, withShipsAfloat } from "../maps/MapBuilder";
import { mapSpeakers } from "../maps/MapSpeakers";
import { actionAt, besideAction, clearAtEveryStop, frameLineAction, fullStage, groundOf, recentAction, shortWindow } from "../maps/UnitFraming";
import { toldKilled } from "../script/MapRules";
import { type BeatGrid, sceneBeatGrid, snapFrameToBeat } from "../mix/BeatSync";
import type { EpisodeTimeline, LineTiming } from "../timeline/Timeline";
import { STAGE_SIZE } from "../render/Format";

/** A scene's period image, cut in over the set while the narrator speaks. */
export interface SceneInsert {
  readonly src: string;
  readonly caption?: string;
  /** An archive film clip (mp4) instead of a still. */
  readonly video?: boolean;
  /**
   * A picture designed for this moment (none real existed): it shows what the stage cannot — an army, burning ships —
   * so a Short cuts to it even over a line its characters act out.
   */
  readonly designed?: boolean;
}

/** One of a scene's further pictures (`gorseller`), resolved into the render public dir: cut in over line `satir`. */
export interface SceneShotPicture {
  readonly satir: number;
  readonly src: string;
  readonly caption?: string;
  readonly video?: boolean;
}

export interface DirectorInput {
  readonly episode: Episode;
  /** Per scene: its further pictures of the moment (`gorseller`) that were found or designed. */
  readonly pictures?: readonly (readonly SceneShotPicture[] | undefined)[];
  readonly timeline: EpisodeTimeline;
  readonly cast: readonly V3CastMember[];
  readonly accessories: readonly V3Accessory[];
  /** One background per scene, already resolved into the render public dir. */
  readonly backgrounds: readonly V3Background[];
  /** Per scene: a period image for the narrator's lines, or nothing. */
  readonly inserts?: readonly (SceneInsert | undefined)[];
  readonly language?: "tr" | "en";
  /** The transitions the video's category recipe allows (CategoryMedia.transitionsOf); absent: every one, as before. */
  readonly transitions?: readonly V3Transition[];
  /**
   * The ground the video's category recipe gives a card whose scene is a drawn set (CategoryMedia.cardBackdropOf);
   * absent for war and for no recipe: every card then keeps the scene behind it, as before.
   */
  readonly cardBackdrop?: V3CardBackdrop;
  /** Natural Earth data for scenes with a geographic map (`harita.merkez`). */
  readonly mapData?: MapData;
  /** Per scene id: the terrain relief image cut for its map's world (public dir); absent, the flat drawn map. */
  readonly reliefs?: ReadonlyMap<string, string>;
  /** Per scene id: detailed elevation crops, blended over the map at closer camera stops. */
  readonly reliefDetails?: ReadonlyMap<string, readonly V3ReliefDetail[]>;
  /** Per scene id: a close battle map's own coast (OpenStreetMap), drawn instead of Natural Earth's. */
  readonly coasts?: ReadonlyMap<string, CloseCoast>;
  readonly fps: number;
  /** The stage every shot is laid out on (16:9). */
  readonly width: number;
  readonly height: number;
  /** The video's own frame when it is not the stage: a Short's 1080×1920 window over the stage (Format, ShotView). */
  readonly output?: { readonly width: number; readonly height: number };
  /**
   * A native vertical Short (Format.shortsLayout "dogal", owner 23 Nov 2026): every map scene is laid out on this tall
   * stage (Format.MAP_STAGE_TALL) and fills the frame; every other shot is the 16:9 stage shown whole across the frame
   * (V3RenderPlan.shortsView "butun") — no sliding window. Absent: as before.
   */
  readonly mapStage?: { readonly width: number; readonly height: number };
  /** The Short's question (its title, spoken first), written over a whole 16:9 shot's empty band in a native Short. */
  readonly question?: string;
  readonly showCaptions: boolean;
  readonly audio?: string;
  /** The closing subscribe card (default on); off for a single-scene preview (scripts/v3/harita-onizleme.ts). */
  readonly endCard?: boolean;
  /**
   * A Short (Format.isShorts of the ordered length): its opening keeps a picture change at least every
   * OPENING_CHANGE_S (openingBeats). Off by default, so a long video's plan is laid out exactly as before.
   */
  readonly short?: boolean;
  /** Optional per-scene measured music beat grids (falls back to `sceneBeatGrid(scene)` from the scene's music mood). */
  readonly musicBeats?: ReadonlyMap<number, BeatGrid>;
  /** What the maps' plan put right on the writer's map (MapBuilder's notes: a unit pulled out of the water), logged. */
  readonly log?: (s: string) => void;
}

const WALK_SPEED = 0.26; // stage widths per second
const RUN_SPEED = 0.62;
const OFFSTAGE_LEFT = -0.14;
const OFFSTAGE_RIGHT = 1.14;
/**
 * Camera centre of a medium shot, as a fraction of the frame height: a little below a front-row face (≈ 0.55), so the
 * head sits in the upper part of the frame and the body leaves it at the knees, as on the reference channel.
 */
const FACE_Y = 0.58;
/** A fallen speaker's close-up: the view's middle low on the stage (the clamp keeps the floor in) and not too near. */
const LYING_CAM_Y = 0.62;
const LYING_CAM_ZOOM = 1.3;
/** How much higher (share of the frame) a rider's face sits than a walker's. */
const MOUNT_FACE_LIFT = 0.15;
/** Two-shots and narrator shots sit lower still: the cast fills the frame and the legs leave it. */
const TWO_SHOT_Y = 0.6;

/** Gestures a silent character on stage makes to the narration, in turn. */
const SILENT_ACTS: readonly V3Gesture[] = ["isaret_et", "omuz_silk", "kollari_kavustur", "dusun"];

/**
 * Picks the non-speaking character reaction act on a line worth a micro-edit camera highlight (Kurgu brain proposal,
 * owner-approved 9 Dec 2026: highlight character reactions to important moments without breaking the 1.5 s shot rule).
 */
export function reactionHighlightAct<T extends { readonly karakter: string; readonly jest?: string; readonly duygu?: string; readonly efekt?: string; readonly at?: number }>(
  acts: readonly T[],
  speakerId: string,
): T | undefined {
  return acts.find(
    (a) =>
      a.karakter !== speakerId &&
      (a.efekt === "unlem" || a.efekt === "soru" || a.jest === "sasir" || a.duygu === "saskin" || a.duygu === "korkmus"),
  );
}

/**
 * Half-frame audio lead for lip-sync cues (Ses brain proposal, 20261208T070129-ses-204): shifting mouth-shape changes
 * half a frame ahead of the acoustic onset compensates for visual perception lag so syllables feel locked to the voice,
 * never earlier than the line's own start frame.
 */
export const LIP_SYNC_LEAD_FRAMES = 0.5;
export function visemeFrame(lineStartFrame: number, cueSeconds: number, fps: number): number {
  if (cueSeconds <= 0) return lineStartFrame;
  return Math.max(lineStartFrame, lineStartFrame + Math.round(cueSeconds * fps - LIP_SYNC_LEAD_FRAMES));
}

/** How a listener's face answers the speaker's emotion; others keep their own face. */
const LISTENER_REACTION: Partial<Record<V3Emotion, V3Emotion>> = { kizgin: "korkmus", saskin: "saskin", mutlu: "mutlu", korkmus: "saskin" };
/** A Short's hook: a character speaks or moves within this many seconds of the start (owner, 2 Nov 2026). */
export const HOOK_S = 2;
/** The lead's opening move in a Short whose first line is the narrator's, by that line's mood. */
const HOOK_GESTURE: Partial<Record<V3Emotion, V3Gesture>> = { kizgin: "yumruk_kaldir", kararli: "yumruk_kaldir", saskin: "sasir", korkmus: "sasir", mutlu: "kutla", uzgun: "yuz_avucla" };

interface Slot {
  x: number;
  depth: number;
  facing: "left" | "right";
  seated: boolean;
  mount?: "at";
}

export function autoSlots(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0.5];
  const margin = count === 2 ? 0.27 : count === 3 ? 0.18 : 0.12;
  return Array.from({ length: count }, (_, i) => margin + ((1 - 2 * margin) * i) / (count - 1));
}

/** Two standing characters whose blocking differs by less than this stand on top of each other (their bodies would overdraw). */
export const COINCIDENT_X = 0.03;
/** Where a character blocked on top of another is moved to: the first of these clear of every other slot by more than 0.12. */
const SPREAD_XS: readonly number[] = [0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.1, 0.9];

/**
 * Moves a standing character whose explicit blocking sits exactly on an earlier one's (same depth, neither seated nor
 * mounted) to the nearest free place; the earlier keeps its spot. The tulip Short's closing garden (4 Dec 2026) had two
 * characters at x 0.5: Maria stood hidden behind Adriaan, her red skirt showing under his green coat.
 */
function separateCoincident(slots: Map<string, Slot>, derivedFacing: ReadonlySet<string>): void {
  const placed: [string, Slot][] = [];
  for (const [id, slot] of slots) {
    const on = !slot.seated && !slot.mount && placed.some(([, o]) => !o.seated && !o.mount && Math.abs(o.x - slot.x) < COINCIDENT_X && Math.abs(o.depth - slot.depth) < 0.05);
    if (on) {
      const others = [...slots.entries()].filter(([k]) => k !== id).map(([, o]) => o.x);
      const x = SPREAD_XS.find((c) => others.every((t) => Math.abs(t - c) > 0.12));
      if (x !== undefined) {
        slot.x = x;
        if (derivedFacing.has(id)) slot.facing = x < 0.5 ? "right" : "left";
      }
    }
    placed.push([id, slot]);
  }
}

/** Where each visible character of a scene stands: explicit blocking first, then free slots. */
export function placeScene(scene: EpisodeScene, visibleIds: ReadonlySet<string>): Map<string, Slot> {
  const slots = new Map<string, Slot>();
  const derivedFacing = new Set<string>();
  for (const b of scene.sahne_duzeni ?? []) {
    if (!visibleIds.has(b.karakter)) continue;
    if (!b.yon) derivedFacing.add(b.karakter);
    slots.set(b.karakter, { x: b.x, depth: b.derinlik ?? 0.08, facing: b.yon ? (b.yon === "sol" ? "left" : "right") : b.x < 0.5 ? "right" : "left", seated: !!b.oturuyor, ...(b.binek ? { mount: b.binek } : {}) });
  }
  separateCoincident(slots, derivedFacing);
  const needed: string[] = [];
  for (const line of scene.satirlar) {
    for (const id of [line.karakter, typeof line.hedef === "string" ? line.hedef : undefined]) {
      if (id && visibleIds.has(id) && !slots.has(id) && !needed.includes(id)) needed.push(id);
    }
  }
  if (needed.length) {
    const taken = [...slots.values()].map((s) => s.x);
    const candidates = autoSlots(needed.length + taken.length).filter((x) => taken.every((t) => Math.abs(t - x) > 0.12));
    needed.forEach((id, i) => {
      const x = candidates[i] ?? autoSlots(needed.length)[i]!;
      slots.set(id, { x, depth: 0.08, facing: x < 0.5 ? "right" : "left", seated: false });
    });
  }
  return slots;
}

/** Where a character stood and looked when a stage scene ended: the next scene in the same place starts from it. */
export type ScreenSides = ReadonlyMap<string, { readonly x: number; readonly facing: "left" | "right" }>;

/**
 * Continuity editing across a cut (the 180-degree rule; Kurgu beyni's proposal, owner-approved 4 Dec 2026): when the next
 * scene stays in the same place, the characters it shares with the last one keep their sides of the screen — a pair that
 * swapped sides reads as a jump. Only a stage the writer did not block (no `sahne_duzeni`) is mirrored (x → 1 − x, facing
 * turned), and only when that puts the shared characters back in the order they ended in; the writer's blocking wins.
 */
export function keepScreenSides(prev: ScreenSides | undefined, slots: Map<string, Slot>, scene: Pick<EpisodeScene, "sahne_duzeni">): boolean {
  if (!prev || (scene.sahne_duzeni ?? []).some((b) => slots.has(b.karakter))) return false;
  const shared = [...slots.keys()].filter((id) => prev.has(id) && !slots.get(id)!.mount && !slots.get(id)!.seated);
  if (!shared.length) return false;
  // Each shared pair's left-right order (a lone character: its half of the screen), then and now.
  const order = (x: (id: string) => number) => (shared.length === 1 ? [x(shared[0]!) < 0.5] : shared.flatMap((a, i) => shared.slice(i + 1).map((b) => x(a) < x(b))));
  const was = order((id) => prev.get(id)!.x);
  const now = order((id) => slots.get(id)!.x);
  const mirrored = order((id) => 1 - slots.get(id)!.x);
  const fits = (o: boolean[]) => o.filter((v, i) => v === was[i]).length;
  if (fits(mirrored) <= fits(now)) return false;
  for (const slot of slots.values()) {
    slot.x = 1 - slot.x;
    slot.facing = slot.facing === "left" ? "right" : "left";
  }
  return true;
}

/** Splits a line's words into caption pages: at most 9 words and ~60 characters (two lines). */
export function captionPages(line: LineTiming, fps: number, emphasis: readonly string[], text: string): V3CaptionPage[] {
  const words = line.words.length ? line.words : proportionalWords(line.duration, text);
  const pages: V3CaptionPage[] = [];
  let current: { text: string; start: number; end: number }[] = [];
  const flush = () => {
    if (!current.length) return;
    const f = (t: number) => Math.round((line.start + t) * fps);
    pages.push({
      start: f(current[0]!.start),
      end: f(current[current.length - 1]!.end + 0.12),
      speaker: line.speaker,
      words: current.map((w) => ({ text: w.text, start: f(w.start), end: Math.max(f(w.start) + 1, f(w.end)), ...(isEmphasis(w.text, emphasis) ? { emphasis: true } : {}) })),
    });
    current = [];
  };
  for (const w of words) {
    const chars = current.reduce((n, c) => n + c.text.length + 1, 0) + w.text.length;
    if (current.length >= 9 || chars > 60) flush();
    current.push(w);
  }
  flush();
  // Pages of one line never overlap and the last one holds until the line ends.
  for (let i = 0; i < pages.length - 1; i++) pages[i] = { ...pages[i]!, end: pages[i + 1]!.start };
  return pages;
}

function isEmphasis(word: string, emphasis: readonly string[]): boolean {
  const w = word.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]/gu, "");
  return emphasis.some((e) => {
    const k = e.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]/gu, "");
    return k.length > 0 && w.startsWith(k);
  });
}

/** Fallback word timing when no recognizer is available: time shared by word length. */
export function proportionalWords(duration: number, text: string): { text: string; start: number; end: number }[] {
  const parts = text.split(/\s+/).filter(Boolean);
  const total = parts.reduce((n, p) => n + p.length + 1, 0) || 1;
  let t = 0;
  return parts.map((p) => {
    const d = (duration * (p.length + 1)) / total;
    const w = { text: p, start: t, end: t + d };
    t += d;
    return w;
  });
}

function sideOf(fromX: number, toX: number): "left" | "right" {
  return toX >= fromX ? "right" : "left";
}

function clampCam(zoom: number, cx: number, cy: number): { zoom: number; cx: number; cy: number } {
  const z = Math.max(1, zoom);
  const half = 0.5 / z;
  return { zoom: z, cx: Math.min(1 - half, Math.max(half, cx)), cy: Math.min(1 - half, Math.max(half, cy)) };
}

/** Half the width a front-row character takes on stage (body, open arms, headwear), in stage units. */
export const BODY_HALF = 0.065;

/**
 * Reframes a close shot so no character is cut by the frame edge (the pilot showed half a neighbour at the edge
 * of every close-up): a neighbour half in shot is panned fully out or fully in, whichever is the smaller move that
 * keeps `keep` in frame; when neither works the shot widens step by step.
 */
export function cleanFrame(zoom: number, cx: number, keep: readonly number[], others: readonly number[]): { zoom: number; cx: number } {
  const margin = 0.015;
  const fits = (z: number, c: number) => {
    const half = 0.5 / z;
    const l = c - half, r = c + half;
    if (keep.some((x) => x - BODY_HALF < l + margin || x + BODY_HALF > r - margin)) return false;
    return others.every((x) => x + BODY_HALF <= l || x - BODY_HALF >= r || (x - BODY_HALF >= l && x + BODY_HALF <= r));
  };
  for (let z = Math.max(1, zoom); z >= 1; z = z > 1.0001 ? Math.max(1, z * 0.92) : 0) {
    const half = 0.5 / z;
    const clamp = (c: number) => Math.min(1 - half, Math.max(half, c));
    const c0 = clamp(cx);
    if (fits(z, c0)) return { zoom: z, cx: c0 };
    // Every pan that puts one neighbour's edge exactly on a frame edge, nearest first.
    const options = others
      .flatMap((x) => [x + BODY_HALF + half, x - BODY_HALF + half, x - BODY_HALF - half, x + BODY_HALF - half])
      .map(clamp)
      .sort((a, b) => Math.abs(a - c0) - Math.abs(b - c0));
    const pick = options.find((c) => fits(z, c));
    if (pick !== undefined) return { zoom: z, cx: pick };
    if (z === 1) break;
  }
  return { zoom: 1, cx: 0.5 };
}

/** Deterministic 0..1 sequence from a string (the same crowd stands the same way in every render). */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * Where a scene's extras stand: rows well behind the actors (depth 0.72–1, so the actors stay in front and read
 * bigger), spread over
 * their side of the stage; council benches and army blocks stagger alternate rows. Extras face the middle of
 * the stage, an army faces the other side.
 */
/** A line a crowd cheers: an exclamation said with resolve, anger or joy, or with a raised fist or a celebration. */
export function rallyingCry(line: Pick<SceneLine, "metin" | "duygu" | "jest">): boolean {
  return /!\s*$/.test(line.metin.trim()) && (line.duygu === "kararli" || line.duygu === "kizgin" || line.duygu === "mutlu" || line.jest === "yumruk_kaldir" || line.jest === "kutla");
}

export function placeCrowd(groups: readonly SceneCrowd[], sceneId: string, lineFrame?: (line: number) => number, fps = 30): V3Extra[] {
  const out: V3Extra[] = [];
  groups.forEach((g, gi) => {
    const castId = crowdId(sceneId, gi);
    const rand = rng(castId);
    const first = out.length;
    const n = Math.max(2, Math.min(40, Math.round(g.sayi)));
    const [x0, x1] = g.taraf === "sol" ? [0.03, 0.42] : g.taraf === "sag" ? [0.58, 0.97] : [0.04, 0.96];
    const rows = g.duzen === "ordu" ? Math.min(5, Math.max(2, Math.ceil(n / 8))) : g.duzen === "meclis" ? Math.min(3, Math.max(2, Math.ceil(n / 7))) : n > 9 ? 2 : 1;
    const perRow = Math.ceil(n / rows);
    const step = (x1 - x0) / Math.max(1, perRow - 1);
    let k = 0;
    for (let r = 0; r < rows && k < n; r++) {
      const depth = rows === 1 ? 0.8 : 0.72 + (0.28 * r) / (rows - 1);
      const count = Math.min(perRow, n - k);
      const stagger = g.duzen !== "sira" && r % 2 === 1 ? step / 2 : 0;
      for (let c = 0; c < count; c++, k++) {
        const base = count === 1 ? (x0 + x1) / 2 : x0 + stagger + step * c;
        const x = Math.min(x1, Math.max(x0, base + (rand() - 0.5) * step * (g.duzen === "ordu" ? 0.15 : 0.4)));
        const facing: "left" | "right" = g.duzen === "ordu" ? (g.taraf === "sag" ? "left" : "right") : x < 0.5 ? "right" : "left";
        // Nearly the actors' size: the depth already makes the rows smaller (at 0.72–0.82 the Rubicon's legion looked
        // like children next to Caesar, owner 22 Oct 2026).
        out.push({ castId, x, depth, facing, scale: 0.94 + rand() * 0.08, mood: g.ruh_hali ?? "notr", seed: Math.floor(rand() * 1e6), ...(g.duzen === "ordu" ? { grip: true } : {}) });
      }
    }
    const m = g.hareket;
    if (!m || !lineFrame) return;
    // The march: the formation keeps its shape and moves with its line; the front sets off first and each rank a beat
    // later, so a column moves rather than a block. Fleeing runs back the way they came.
    const mine = out.slice(first);
    const xs = mine.map((e) => e.x);
    const forward = g.taraf === "sag" ? -1 : 1;
    const dir = m.tur === "kac" ? -forward : forward;
    const front = dir > 0 ? Math.max(...xs) : Math.min(...xs);
    const rear = dir > 0 ? Math.min(...xs) : Math.max(...xs);
    // With no target the crowd goes on until it has left the stage; with one, the front stops there. A march keeps a
    // soldier's slow pace and each rank sets off well after the one in front, so the column stretches out and is still
    // seen wading across while the narrator tells it (the Rubicon's legion first marched off before the last line).
    const shift = m.hedef !== undefined ? m.hedef - front : (dir > 0 ? 1.18 : -0.18) - rear;
    const run = m.tur !== "yuru";
    const speed = run ? RUN_SPEED * 0.8 : WALK_SPEED * 0.55;
    const at = lineFrame(m.satir);
    mine.forEach((e, i) => {
      const delay = Math.abs(front - e.x) * (run ? 1.2 : 2.6) + rand() * 0.3;
      const start = at + Math.round(delay * fps);
      out[first + i] = {
        ...e,
        mood: m.tur === "hucum" ? "coskulu" : m.tur === "kac" ? "korkmus" : e.mood,
        move: { start, end: start + Math.max(1, Math.round((Math.abs(shift) / speed) * fps)), toX: e.x + shift, run },
      };
    });
  });
  return out;
}

/**
 * Narrator stretches of a scene (consecutive off-screen lines) as insert windows, in shot frames. A scene with no
 * one on stage stays on the period image throughout; one where characters act silently cuts away only for its
 * first narrator line, so the acting is seen. With characters on stage a cutaway lasts at most MAX_INSERT_S: the
 * reference channel shows a real painting for a beat, then the story goes on with its characters (a 10-second still
 * painting was the slowest part of the Rubicon pilot).
 */
export const MAX_INSERT_S = 4.5;
/** A period picture cut in over a map's narration stays a little longer: the map is not waiting behind actors. */
export const MAP_INSERT_S = 6;

/**
 * A new map is on screen at least this long before a picture covers it (owner, 13 Nov 2026, the Baghdad 1638 Short:
 * "10. saniyeden 12. saniyeye geçerken çok hızlı geçiyor, 2 farklı harita daha görülmeden geçiyor" — every map scene's
 * picture came 0.5 s after its map, the close map at 41.5 s and 1:34 showed for half a second). Three seconds: the
 * transition in (≤ 0.5 s) and the time to read where we are — the states and their names, or the walls and the armies.
 */
export const MAP_SEEN_S = 3;
/** The map camera's glide to a new view: the renderer's `mapCamera.CAMERA_MOVE_S` (the director smoke pins them equal). */
export const MAP_CAMERA_MOVE_S = 2.4;
/** A view the map's camera glided to is held this long before a picture may cover it: the move's end is the look. */
export const MAP_VIEW_HOLD_S = 1;

/**
 * The first frame of a map scene at which a picture may cover the map: `MAP_SEEN_S` in, and never while the map's camera
 * is still on a move that began before then — a camera key before that point pushes it to the move's end plus
 * `MAP_VIEW_HOLD_S` (the close map's opening zoom at 1:34 was covered while it zoomed). Keys in shot frames.
 */
export function mapPictureFrom(camera: readonly { readonly frame: number }[] | undefined, fps: number): number {
  let from = Math.round(MAP_SEEN_S * fps);
  for (const k of [...(camera ?? [])].sort((a, b) => a.frame - b.frame)) if (k.frame > 0 && k.frame < from) from = Math.max(from, k.frame + Math.round((MAP_CAMERA_MOVE_S + MAP_VIEW_HOLD_S) * fps));
  return from;
}

/** The plates of a designed picture: `MomentPictures.designedCaption` in both languages (the smoke pins them equal). */
export const DESIGNED_CAPTIONS: readonly string[] = ["Designed illustration of the moment · not a period image", "Tasarlanmış görsel · dönem görseli değil"];

/**
 * Whether a picture is itself a map, told only by clean signals: its file title names a map ("Map of Persia, 1640"), or
 * it was designed from a moment text that is a map ("Map of the Ottoman and Safavid Empires in 1638…", the Baghdad
 * Short's wide-map "illustration of the moment", 13 Nov 2026 — an old-style map of the region over the map). A map over
 * a map scene shows nothing the scene does not; a moment that merely mentions a map ("Murad studies a map") stays.
 */
export function isMapPicture(caption: string | undefined, designedFrom?: string): boolean {
  if (caption && !DESIGNED_CAPTIONS.includes(caption) && /\b(maps?|karte|carte|kaart|mappa|harita(s[ıi])?)\b/i.test(caption.split("·")[0]!)) return true;
  // Up to four words before "map", each a proper name ("Ottoman Safavid war map") or a map's own adjective — never a
  // verb ("studies a map"). No `i` flag: it would make \p{Lu} match small letters too.
  const lead = "(?:[\\p{Lu}][\\p{L}'’-]*|\\d+(?:st|nd|rd|th)?|[Oo]ld|[Oo]ld-style|[Ee]arly|[Mm]odern|[Aa]ncient|[Aa]ntique|[Pp]eriod|[Hh]istoric(?:al)?|[Mm]edieval|[Ii]llustrated|[Ss]tyli[sz]ed|[Pp]ainted|[Hh]and-drawn|[Cc]ampaign|[Ww]ar|[Pp]olitical|[Dd]etailed|[Vv]intage|[Pp]archment|[Rr]egional|[Cc]entury)";
  return designedFrom !== undefined && new RegExp(`^\\s*(?:[Aa]n?\\s+|[Tt]he\\s+)?(?:${lead}\\s+){0,4}(?:[Mm]aps?|[Aa]tlas|[Cc]hart)\\b(?!\\s+(?:table|room|case|maker|tent))`, "u").test(designedFrom);
}

export function insertWindows(lines: readonly { start: number; end: number; onScreen: boolean }[], duration: number, fps: number, hasPerformers = true): { start: number; end: number }[] {
  if (!lines.some((l) => l.onScreen)) {
    if (!hasPerformers) return [{ start: 0, end: duration }];
    lines = lines.slice(0, 1);
  }
  const out: { start: number; end: number }[] = [];
  for (const l of lines) {
    if (l.onScreen) continue;
    const start = Math.max(0, l.start - Math.round(0.15 * fps));
    const end = Math.min(duration, l.end + Math.round(0.25 * fps));
    const last = out[out.length - 1];
    // Back-to-back narrator lines stay on the same picture.
    if (last && start - last.end < Math.round(0.8 * fps) && !lines.some((x) => x.onScreen && x.start >= last.end && x.start < start)) last.end = end;
    else out.push({ start, end });
  }
  // The first stretch of a scene starts with the scene (no flash of the empty set before it).
  if (out[0] && out[0].start <= Math.round(0.5 * fps)) out[0].start = 0;
  for (const w of out) w.end = Math.min(w.end, w.start + Math.round(MAX_INSERT_S * fps));
  return out.filter((w) => w.end - w.start >= Math.round(1.5 * fps));
}

/**
 * A narrated scene with no one on stage was a still period picture for its whole length (the Rubicon outro: 17.9 s
 * of one engraving, owner review 20 Oct 2026). Such a scene gets the episode's lead — the visible character with the
 * most lines — standing silently in the middle, so its set is drawn, the period picture becomes a cutaway of at most
 * MAX_INSERT_S and the character acts the narration out. Map scenes, scenes with a given background file and crowd
 * scenes are left alone.
 */
/**
 * True when the episode's first line is not a visible character's (the narrator's, or a map's) — in a Short the
 * director then has the lead act it out, and the script brain is taught to open on a character next time.
 */
export function opensOnNarrator(episode: Pick<Episode, "oyuncu_kadrosu" | "sahneler">): boolean {
  const first = episode.sahneler[0];
  const line = first?.satirlar[0];
  return !line || !!first.harita?.merkez || !episode.oyuncu_kadrosu.some((c) => c.id === line.karakter && c.gorunur);
}

/** The narration's verbs and how the characters they are said of act them out (English and Turkish stems). */
const TOLD_ACTS: readonly [RegExp, Omit<LineAct, "karakter">][] = [
  [/\blaugh|\bgiggl|\bchuckl|\bmock|\bgüld|\bgülü/i, { jest: "kutla", duygu: "mutlu" }],
  [/\bthreat|\bpromis|\bswore|\bvow|\bwarn|\btehdit|\byemin/i, { jest: "isaret_et", duygu: "kizgin" }],
  [/\bchase|\bhunt|\bpursu|\battack|\bcrucif|\bpunish|\bexecut|\bkovala|\bsald[ıi]r|\bcezaland/i, { jest: "yumruk_kaldir", duygu: "kizgin", efekt: "ofke" }],
  [/\bfear|\bafraid|\bscared|\btrembl|\bpanic|\bfled\b|\bflee|\bkork/i, { jest: "sasir", duygu: "korkmus", efekt: "ter" }],
  [/\bkidnap|\bcaptur|\bseiz|\bcaught|\bchained|\bimprison|\bkaç[ıi]r|\byakala|\besir/i, { jest: "sasir", duygu: "saskin", efekt: "unlem" }],
  [/\bpaid\b|\bpays?\b|\bransom|\btalents?\b|\bgold\b|\bmoney|\btreasure|\bfidye|\baltın/i, { jest: "kutla", duygu: "mutlu", efekt: "parilti" }],
  [/\bwon\b|\bwins?\b|\bvictor|\btriumph|\bcelebrat|\bkazand|\bzafer/i, { jest: "kutla", duygu: "mutlu", efekt: "parilti" }],
  [/\bplot|\bschem|\bplann|\bwonder|\bthought\b|\bdüşün/i, { jest: "dusun", duygu: "sinsi" }],
  [/\bmourn|\bwept\b|\bcried\b|\bgriev|\bdefeated|\bağla|\byenil/i, { jest: "yuz_avucla", duygu: "uzgun" }],
  // The Siege of Baghdad Short (13 Nov 2026, story 2–4/10 on "Sultan Murad IV is not a patient man", "Murad IV marches
  // from Istanbul", "prefers his sieges like his coffee", "the Ottomans lose their Grand Vizier"): impatience, loss
  // (before siege: "lose their Grand Vizier, but the breach…" is a loss), siege and march. Kept narrow: "a patient",
  // "pounds" (money or weight), "a storm", the month "March", "bir dahaki sefere", "lost his hat" and "never lost a
  // battle" act nothing.
  [/\bimpatien|\bnot (?:a |the )?(?:very |most )?patient\b|\b(?:los(?:e|es|t|ing)|out of) (?:(?:his|her|their|all|what little) )?patience|\bsabırsız|\bsabr[ıi]\S* (?:kalmad|tüken|taş)/i, { jest: "elleri_belde", duygu: "kizgin" }],
  [/(?<!\b(?:never|not|hardly)\s)(?<!n't\s)\blos(?:e|es|t|ing)\b(?:\s+[\p{L}'-]+){0,3}?\s+(?:battles?|war|siege|city|cities|throne|crown|kingdom|empire|capital|army|armies|fleet|navy|men|troops|soldiers|sons?|daughters?|wife|husband|brothers?|sisters?|father|mother|heir|friends?|ally|allies|vizier|general|commander|life|lives|eye|leg|arm)\b|(?<!\p{L})(?:savaş|muharebe|şehr|taht|tac|ordu|filo|oğl|eşi|kardeş|baba|sadrazam|vezir|komutan|başkent|hayat|can)\p{L}*\s+(?:kaybet|yitir)/iu, { jest: "yuz_avucla", duygu: "uzgun" }],
  [/\bsiege|\bbesieg|\bbombard|\bpound(?:ed|ing)\b|\bpounds? (?:the|its|their|his|her)\b|\bstorm(?:s|ed|ing)? (?:the|its|their|his|her)\b|\bbreach(?:es|ed|ing)?\b|\bkuşat|\bgedik/i, { jest: "yumruk_kaldir", duygu: "kararli" }],
  [/\b(?:[Mm]arching|march(?:es|ed))\b|\bmarch (?:on|to|into|from|against|across|north|south|east|west|through|towards?|upon|out|off|back)\b|\bsets? out (?:for|from|against|to)\b|\byürüd|\byürüyor|\bsefere çık/, { jest: "isaret_et", duygu: "kararli" }],
  // The Fall of Constantinople Short (20 Nov 2026, story 3/10 on "Constantine XI throws off his regalia and charges",
  // "Mehmed II enters Hagia Sophia"): a charge, a fight, a defence and an entry. Kept narrow: "charged with treason",
  // "in charge", "free of charge", "held the throne", "a fighter" and "entered into an alliance" act nothing.
  [/(?<!\b(?:in|of) )\bcharg(?:e|es|ed|ing)\b(?! (?:with|of|for)\b)|\bfight(?:s|ing)\b|\bfought\b|\bfight (?:on|back|off|to)\b|\bdefend|\b(?:hold(?:s|ing)?|held) (?:the |their |his |her |its )?(?:line|walls?|breach|gates?|pass|bridge|fort|out|firm|fast)\b|\bsavaşt[ıi]|\bsavaşıyor|\bsavun|\bhücum/i, { jest: "yumruk_kaldir", duygu: "kararli" }],
  [/\benter(?:s|ed)\b(?! into\b)|\b(?:rides?|rode) into\b|(?<!\p{L})gir(?:di|er|iyor)(?!\p{L})/iu, { jest: "isaret_et", duygu: "kararli" }],
  // The Eiffel Tower con Short (30 Nov 2026, story 0–2/10 on "Lustig returns to Paris to sell the Tower again", "Lustig
  // vanishes to Austria"): the first non-war Short told sales, cons, escapes, returns and arrests no verb above knew.
  // Kept last so a sentence an earlier verb acts stays as it was; kept narrow: "a fool", "tricks of the trade", "in
  // return", "forged an alliance", "satır" and "Acropolis" act nothing.
  [/\bsells?\b|\bsold\b|\bselling\b|\bswindl|\bscam|\bcon(?:s|ned|ning)? (?:the|his|her|their|them|him|a|an)\b|\bconned\b|\btrick(?:ed|ing)\b|\btricks (?:the|his|her|their|them|him)\b|\bfool(?:ed|ing)\b|\bdup(?:e|es|ed|ing)\b|\bbrib(?:e|es|ed|ing)\b|\bdolandır|\bkandır|\brüşvet|(?<!\p{L})sat(?:tı|ıyor|mak|maya|acak)(?!\p{L})/iu, { jest: "isaret_et", duygu: "sinsi" }],
  [/\bvanish|\bdisappear|\bescap(?:e|es|ed|ing)\b|\bslip(?:s|ped)? (?:away|out|off)\b|\bsneak|\bsnuck\b|\bkaybol|(?<!\p{L})kaç(?:tı|ar|ıyor)(?!\p{L})/iu, { jest: "el_salla", duygu: "sinsi" }],
  [/\barrest|\bpolice\b|\bhandcuff|\btutukla|\bpolis(?!\p{L})/iu, { jest: "sasir", duygu: "korkmus", efekt: "unlem" }],
  [/(?<!\bin )\breturn(?:s|ed|ing)? (?:to|home)\b|\b(?:comes?|came) back\b|(?<!\p{L})geri dön|(?<!\p{L})döndü(?!\p{L})/iu, { jest: "isaret_et", duygu: "kararli" }],
];
/** Words of a name too common to stand for it ("grand kiosks" is not the Grand Vizier). */
const NAME_STOP = new Set(["the", "of", "and", "de", "von", "van", "ibn", "bin", "al", "grand", "great"]);

/** A cast member as the narration may name them: `rol` gives the title they are also called by. */
type Named = Pick<CastEntry, "id" | "ad"> & Partial<Pick<CastEntry, "rol">>;

/**
 * Titles of a role the narration calls someone by: English after "the" ("the last emperor"), Turkish bare and by its
 * stem — so not şah, çar, dük, papa, han, which begin other words (şahit, çarşı, dükkân, papağan, hanım).
 */
const TITLES_EN = new Set("emperor empress sultan king queen pope caliph khan shah tsar czar kaiser pharaoh consul dictator general admiral vizier pasha duke prince princess captain commander chieftain doge regent".split(" "));
const TITLES_TR = new Set("imparator imparatoriçe padişah sultan kral kraliçe halife firavun konsül general amiral vezir sadrazam paşa prens prenses kaptan komutan".split(" "));
/** Lower case that keeps a Turkish capital İ a plain i ("İmparator" is "imparator", not a dotted twin). */
const lowered = (s: string) => s.replace(/İ/g, "I").toLocaleLowerCase("en-US");
/** The titles in a name or role; a Turkish one with its suffix ("İmparatoru" is "imparator"). */
const titlesIn = (text: string) =>
  lowered(text)
    .split(/[^\p{L}]+/u)
    .flatMap((w) => (TITLES_EN.has(w) ? [w] : [...TITLES_TR].filter((t) => w.startsWith(t)).sort((a, b) => b.length - a.length).slice(0, 1)));

/**
 * The titles each cast member alone holds (a word of their role no one else's name or role has): the Fall of
 * Constantinople Short (20 Nov 2026, story 3/10 at 126 s) told "The last emperor fights on" over a still Constantine XI —
 * his name was never said. Two sultans on the stage leave "the sultan" to no one.
 */
function soleTitles(cast: readonly Named[]): Map<string, string[]> {
  const held = (c: Named) => new Set([...titlesIn(c.ad), ...titlesIn(c.rol ?? "")]);
  return new Map(cast.map((c) => [c.id, [...new Set(titlesIn(c.rol ?? ""))].filter((t) => !cast.some((o) => o.id !== c.id && held(o).has(t)))]));
}

/**
 * The narration's acts on the stage, sentence by sentence: the first verb a sentence tells, acted by the characters it
 * names (a word of the name, or its plural: "the pirates" for the Pirate Captain; or a title of their role only they
 * hold: "the last emperor"). `at`: where the sentence starts in the line (0..1). Used when the writer gave no "oyun".
 */
export function toldActs(text: string, cast: readonly Named[]): (LineAct & { readonly at: number })[] {
  const out: (LineAct & { at: number })[] = [];
  const titles = soleTitles(cast);
  for (const { sentence, at } of sentencesOf(text)) {
    const act = TOLD_ACTS.find(([re]) => re.test(sentence))?.[1];
    if (!act) continue;
    for (const c of cast) if (namedAt(sentence, c.ad, titles.get(c.id)) >= 0) out.push({ karakter: c.id, ...act, at });
  }
  return out;
}

/** A text's sentences, each with where it starts in the text (0..1). */
function sentencesOf(text: string): { sentence: string; at: number }[] {
  let pos = 0;
  return text.split(/(?<=[.!?;])\s+/).map((sentence) => {
    const at = text.length ? pos / text.length : 0;
    pos += sentence.length + 1;
    return { sentence, at };
  });
}

/** Where a sentence first names a character (a word of the name, or its plural; or one of `titles`), or -1. */
function namedAt(sentence: string, name: string, titles: readonly string[] = []): number {
  const said = sentence.toLocaleLowerCase("en-US");
  const words = name.toLocaleLowerCase("en-US").split(/[^\p{L}]+/u).filter((w) => w.length >= 3 && !NAME_STOP.has(w));
  const at = words.map((w) => said.search(new RegExp(`(^|[^\\p{L}])${w}`, "u"))).filter((i) => i >= 0);
  const plain = lowered(sentence);
  for (const t of titles) {
    const i = TITLES_EN.has(t) ? plain.search(new RegExp(`\\bthe(?:\\s+[\\p{L}'-]+){0,2}?\\s+${t}(?![\\p{L}])`, "u")) : -1;
    // A word of both tongues ("general", "sultan") is the English one: "in general" names no one.
    const j = TITLES_TR.has(t) && !TITLES_EN.has(t) ? plain.search(new RegExp(`(?:^|[^\\p{L}])${t}`, "u")) : -1;
    at.push(...[i, j].filter((x) => x >= 0));
  }
  return at.length ? Math.min(...at) : -1;
}

const CHASE = /\bchase|\bhunt|\bpursu|\bran after|\bkovala|\bpeşine/i;

/**
 * The chases a narration tells, sentence by sentence: the character a chase sentence names first runs after the others
 * it names ("Caesar chased down the pirates": Caesar after the Pirate Captain; "Sezar korsanları kovaladı" alike).
 */
export function toldChases(text: string, cast: readonly Named[]): { chaser: string; chased: string[]; at: number }[] {
  const titles = soleTitles(cast);
  return sentencesOf(text).flatMap(({ sentence, at }) => {
    if (!CHASE.test(sentence)) return [];
    const named = cast.map((c) => ({ id: c.id, i: namedAt(sentence, c.ad, titles.get(c.id)) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
    return named.length >= 2 ? [{ chaser: named[0]!.id, chased: named.slice(1).map((x) => x.id), at }] : [];
  });
}

/** A Short's cast stands this far apart (stage widths), so two side by side fit its window (owner review, 3 Nov 2026). */
export const VERTICAL_SPACING = 0.15;
/** A Short's camera stays near the stage's own size: any closer, two side by side no longer fit the window. */
export const VERTICAL_MAX_ZOOM = 1.06;
/** How far a chased character flees, and how close the chaser stops behind them (stage widths). */
const CHASE_FLEE = 0.2;

/**
 * A Short's narration is seen, not only heard (owner review, 3 Nov 2026: "Caesar chased down the pirates and crucified
 * them" played over Caesar alone on an empty beach): the drawn characters a narrator line acts out ("oyun", else its
 * verbs) who are not on the stage come on beside the others, at most two per scene. Only for a Short — it tells one
 * moment in one place, while a long episode's narration may name someone far away. Returns who came on.
 */
export function toldOnStage(scene: Pick<EpisodeScene, "satirlar">, slots: Map<string, Slot>, cast: readonly Named[]): string[] {
  const drawn = new Set(cast.map((c) => c.id));
  const added: string[] = [];
  for (const line of scene.satirlar) {
    if (drawn.has(line.karakter)) continue;
    const named = line.oyun?.length ? line.oyun.map((a) => a.karakter) : toldActs(line.metin, cast).map((a) => a.karakter);
    for (const id of named) {
      if (!drawn.has(id) || slots.has(id) || added.length >= 2) continue;
      const xs = [...slots.values()].map((s) => s.x);
      const right = xs.length ? Math.max(...xs) + 0.2 : 0.5;
      const x = right <= 0.88 ? right : Math.max(0.12, Math.min(...xs) - 0.2);
      const mean = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0.5;
      slots.set(id, { x, depth: 0.08, facing: mean < x ? "left" : "right", seated: false });
      added.push(id);
    }
  }
  return added;
}

/**
 * A Short's stage: its cast side by side about the middle, VERTICAL_SPACING apart, in their order from the left (the
 * Caesar Short stood Caesar and the pirate half a stage apart, so the window never showed them together).
 */
export function squeezeForWindow(slots: Map<string, Slot>): void {
  const order = [...slots.entries()].sort((a, b) => a[1].x - b[1].x);
  order.forEach(([id, s], i) => slots.set(id, { ...s, x: 0.5 + (i - (order.length - 1) / 2) * VERTICAL_SPACING }));
}

const BUBBLE_STOP = new Set(
  "the a an and or but to of in on at for with from by is are was were be been am i you he she it we they me him her us them my your his its our their this that these those so just ve bir bu şu o da de mi mı mu mü ki ile için ama ben sen biz siz onlar beni seni bana sana".split(" "),
);
const bubbleWords = (s: string) => s.toLocaleLowerCase("en-US").replace(/[’`]/g, "'").split(/[^\p{L}\p{N}']+/u).map((w) => w.replace(/'.*$/, "")).filter((w) => w.length > 1 && !BUBBLE_STOP.has(w));

/** At most this many words float over a head when the bubble is cut from the line itself. */
const BUBBLE_MAX_WORDS = 9;

/**
 * The words floating over a speaker, faithful to what they say (owner review, 3 Nov 2026: "Fifty? Wait, what?" floated
 * over "Uh... Sure? Fifty it is!" — the viewer hears one sentence and reads another). The writer's bubble stays when
 * at least half of its own words are in the line (a word counts by its first five letters, for Turkish endings);
 * otherwise the line itself when it is short, else its last sentences that fit.
 */
export function faithfulBubble(balon: string, metin: string): string {
  const own = bubbleWords(balon);
  const said = bubbleWords(metin);
  const stem = (w: string) => w.slice(0, 5);
  const found = own.filter((w) => said.some((s) => stem(s) === stem(w))).length;
  if (own.length && found * 2 >= own.length) return balon;
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const line = metin.trim();
  if (words(line) <= BUBBLE_MAX_WORDS) return line;
  const sentences = sentencesOf(line).map((x) => x.sentence.trim()).filter(Boolean);
  let out = "";
  for (let i = sentences.length - 1; i >= 0; i--) {
    const next = out ? `${sentences[i]} ${out}` : sentences[i]!;
    if (words(next) > BUBBLE_MAX_WORDS) break;
    out = next;
  }
  return out || `${line.split(/\s+/).slice(0, BUBBLE_MAX_WORDS).join(" ").replace(/[,;:]$/, "")}…`;
}

/** The episode's lead: the drawn character with the most lines (the first in the cast on a tie). */
export function episodeLead(episode: Pick<Episode, "oyuncu_kadrosu" | "sahneler">): string | undefined {
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur && c.kostum).map((c) => c.id));
  const count = new Map<string, number>();
  for (const s of episode.sahneler) for (const l of s.satirlar) if (visible.has(l.karakter)) count.set(l.karakter, (count.get(l.karakter) ?? 0) + 1);
  return [...visible].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0))[0];
}

export function stageEmptyScenes(episode: Episode): { episode: Episode; fixes: string[] } {
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur && c.kostum).map((c) => c.id));
  const lead = episodeLead(episode);
  if (!lead) return { episode, fixes: [] };
  const fixes: string[] = [];
  const sahneler = episode.sahneler.map((s) => {
    const onStage = s.satirlar.some((l) => visible.has(l.karakter)) || (s.sahne_duzeni ?? []).some((b) => visible.has(b.karakter));
    if (onStage || s.harita?.merkez || s.arka_plan_sorgusu.dosya || s.kalabalik?.length || s.kip === "fotograf") return s;
    fixes.push(`${s.id}: sahnede kimse yoktu; ${lead} sessiz oyuncu olarak sahneye kondu`);
    return { ...s, sahne_duzeni: [{ karakter: lead, x: 0.5 }] };
  });
  return fixes.length ? { episode: { ...episode, sahneler }, fixes } : { episode, fixes };
}

/**
 * The longest run of the finished video with no character on screen, in seconds: a shot with no one on stage and no
 * drawn map counts whole, a period-picture cutaway counts its window (the opening cover is left out). The QC's
 * "event gap" missed the Rubicon outro because the camera's slow drift counts as an event.
 */
export function longestEmptyStretch(plan: V3RenderPlan): number {
  let best = 0;
  let run = 0;
  for (const s of plan.shots) {
    if (s.id === "kapak") continue;
    if (!s.performers.length && !s.geoMap) {
      run += s.duration;
      best = Math.max(best, run);
      continue;
    }
    // A cutaway at the very start of a shot continues the empty run of the shot before it.
    const first = (s.inserts ?? [])[0];
    best = Math.max(best, run + (first && first.start === 0 ? first.end : 0));
    run = 0;
    for (const w of s.inserts ?? []) best = Math.max(best, w.end - w.start);
  }
  return best / plan.fps;
}

/** The owner's shares for a long video (23 Oct 2026): map about 75–80%, stick figures about 15%, period pictures 6–10%. */
export const PICTURE_SHARE_TARGET = { harita: [0.72, 0.84], sahne: [0.1, 0.2], gorsel: [0.06, 0.1] } as const;

/**
 * A Short's shares on screen (owner, 3 Nov 2026, after DFT Tarih's Shorts; MapRules.SHORT_MAP_SHARE): map scenes ~70%,
 * stick figures ~30%. Since 11 Nov 2026 real period pictures are cut in over the map scenes' narration (owner, after the
 * Gallipoli video's 40/38/22): on screen ~50% map, ~30% stick figures, ~20% pictures. Since 23 Nov 2026 (owner, after
 * Knowledgia's Shorts, every one a vertical map from start to end — MapRules.SHORT_MAP_SHARE): ~85–95% map, the stick
 * figures and the period pictures each at most ~15–20%.
 */
export const SHORTS_PICTURE_SHARE_TARGET = { harita: [0.7, 1], sahne: [0, 0.2], gorsel: [0, 0.2] } as const;

/**
 * How the finished video divides between the map, the stage (the stick figures' scenes) and period pictures (cutaways,
 * and a scene that is one picture), as shares of its running time; the opening cover is left out.
 */
export function pictureShares(plan: V3RenderPlan): { harita: number; sahne: number; gorsel: number } {
  let map = 0;
  let stage = 0;
  let pictures = 0;
  for (const s of plan.shots) {
    if (s.id === "kapak") continue;
    const cut = (s.inserts ?? []).reduce((a, w) => a + Math.max(0, w.end - w.start), 0);
    if (s.geoMap) [map, pictures] = [map + s.duration - cut, pictures + cut];
    else if (!s.performers.length && !(s.extras ?? []).length && s.background.kind === "archival") pictures += s.duration;
    else [stage, pictures] = [stage + s.duration - cut, pictures + cut];
  }
  const total = map + stage + pictures || 1;
  const r = (x: number) => Math.round((x / total) * 1000) / 1000;
  return { harita: r(map), sahne: r(stage), gorsel: r(pictures) };
}

/**
 * How many different real pictures (period photographs, paintings, engravings, archive film — never a designed picture of
 * the moment, never a map) the finished video shows: its cutaways and its picture-only scenes, each picture once. The
 * owner (27 Nov 2026): every Short shows at least MapRules.SHORT_MIN_PICTURES of them.
 */
export function realPictureCount(plan: V3RenderPlan): number {
  const seen = new Set<string>();
  for (const s of plan.shots) {
    if (s.id === "kapak") continue;
    for (const w of s.inserts ?? []) if (!DESIGNED_CAPTIONS.includes(w.caption ?? "") && !isMapPicture(w.caption)) seen.add(w.src);
    if (!s.geoMap && !s.performers.length && !(s.extras ?? []).length && s.background.kind === "archival" && !/(harita|fotograf)-zemin\.png$/.test(s.background.src)) seen.add(s.background.src);
  }
  return seen.size;
}

/** When real pictures stand on screen, in absolute seconds (designed pictures and map pictures left out, as realPictureCount). */
export function realPictureWindows(plan: V3RenderPlan): { start: number; end: number }[] {
  return plan.shots.flatMap((s) =>
    s.id === "kapak" ? [] : (s.inserts ?? []).filter((w) => !DESIGNED_CAPTIONS.includes(w.caption ?? "") && !isMapPicture(w.caption)).map((w) => ({ start: (s.start + w.start) / plan.fps, end: (s.start + w.end) / plan.fps })),
  );
}

/** How the narration names a side: the first five letters of its first real word ("Ottomans" → "ottom", "Serbian Coalition" → "serbi"). */
export function sideStem(taraf: string): string | undefined {
  const w = taraf.toLocaleLowerCase("en-US").split(/[^\p{L}]+/u).find((x) => x.length >= 4 && !/^(army|forces?|troops|coalition|league|the)$/.test(x));
  return w ? w.slice(0, 5) : undefined;
}

/**
 * On a close map the side the narrator names is framed while the line is told (the Kosovo 1389 trial: "Murad leads the
 * Ottoman center… Lazar commands the Serbian center" over 18 s of a still battlefield). For sides the writer gave no
 * "vurgu": every line naming exactly one side (by its stem) highlights that side's units. A scene without a close map, or
 * whose units already have highlights, is returned as it is.
 */
export function withNamedHighlights(scene: EpisodeScene): EpisodeScene {
  const h = scene.harita;
  if (!h?.birlikler?.length || h.genislik_km === undefined || h.genislik_km > CLOSE_MAP_MAX_KM || h.birlikler.some((u) => u.vurgu?.length)) return scene;
  const stems = [...new Set(h.birlikler.map((u) => sideStem(u.taraf)).filter((s): s is string => !!s))];
  if (stems.length < 2) return scene;
  const names = (text: string) => stems.filter((s) => new RegExp(`(^|[^\\p{L}])${s}`, "iu").test(text));
  const lines = scene.satirlar.map((l) => names(l.metin));
  const birlikler = h.birlikler.map((u) => {
    const stem = sideStem(u.taraf);
    const vurgu = lines.flatMap((n, i) => (n.length === 1 && n[0] === stem ? [i] : []));
    return vurgu.length ? { ...u, vurgu } : u;
  });
  return { ...scene, harita: { ...h, birlikler } };
}

/** A further picture the writer placed on a character scene's line stays at most this long (seconds). */
export const PICTURE_INSERT_S = 6;

type LineAt = (index: number) => { readonly start: number; readonly end: number } | undefined;

/** Alternating slow push-in and pull-out, so pictures in a row never move alike. */
const drift = (i: number): V3Insert["kenBurns"] => (i % 2 === 0 ? { fromZoom: 1.03, toZoom: 1.16, fromX: 0.02, toX: -0.02 } : { fromZoom: 1.17, toZoom: 1.04, fromX: -0.02, toX: 0.02 });

/**
 * A scene's cutaways with its further pictures (`gorseller`) added, each over its line (owner, 23 Oct 2026, after DFT
 * Tarih): from just after the line starts until just after it ends, at most `maxS`. Cutaways never overlap — an earlier
 * one gives way when the next begins — and each holds OPENING_HOLD_S (holdPictures). Two closer than PICTURE_ABUT_S meet: the map or
 * set between them showed for 3–7 frames, a flash (as insertWindows keeps back-to-back narrator lines on one picture).
 */
export function withPictures(own: readonly V3Insert[], pictures: readonly SceneShotPicture[], lineAt: LineAt, local: (sec: number) => number, duration: number, fps: number, maxS: number, notBefore = 0): V3Insert[] {
  const extra = pictures.flatMap((p, i): V3Insert[] => {
    const l = lineAt(p.satir);
    if (!l) return [];
    const ls = local(l.start);
    // On a map, `notBefore` (mapPictureFrom): the map is seen first; a picture on its opening line waits inside that line.
    const start = Math.max(notBefore, ls <= Math.round(0.5 * fps) ? 0 : ls + Math.round(0.2 * fps));
    const end = Math.min(duration - Math.round(0.3 * fps), local(l.end) + Math.round(0.25 * fps), start + Math.round(maxS * fps));
    return [{ src: p.src, start, end, kenBurns: drift(i + own.length), ...(p.caption ? { caption: p.caption } : {}), ...(p.video ? { video: true } : {}) }];
  });
  const all = [...own, ...extra].sort((a, b) => a.start - b.start).map((w) => ({ ...w }));
  for (let i = 0; i + 1 < all.length; i++) if (all[i + 1]!.start < all[i]!.end + Math.round(PICTURE_ABUT_S * fps)) all[i]!.end = all[i + 1]!.start;
  return holdPictures(all, duration, fps);
}

/**
 * Every cutaway holds at least OPENING_HOLD_S (the tulip Short, 4 Dec 2026: a 1.20 s picture at 51.9 s in s5-sonra —
 * withPictures kept cutaways down to 1.2 s while the shot rule is 1.5 s): a shorter one grows over the set after it,
 * up to the next picture (meeting it when less than PICTURE_ABUT_S would be left between them) or the scene's end.
 * One with no room to grow is dropped; when it met the next picture, that picture starts in its place instead, so no
 * shorter stretch of the set opens between the two.
 */
export function holdPictures(inserts: readonly V3Insert[], duration: number, fps: number): V3Insert[] {
  const hold = Math.round(OPENING_HOLD_S * fps);
  const out = inserts.map((w) => ({ ...w }));
  for (let i = 0; i < out.length; i++) {
    const w = out[i]!;
    if (w.end - w.start >= hold) continue;
    const next = out[i + 1];
    const limit = Math.min(duration, next?.start ?? duration);
    if (next && w.end === next.start && limit - w.start < hold) {
      next.start = w.start;
      w.end = w.start;
      continue;
    }
    w.end = limit - (w.start + hold) < Math.round(PICTURE_ABUT_S * fps) ? limit : w.start + hold;
  }
  return out.filter((w) => w.end - w.start >= hold);
}

/** Two cutaways closer than this (seconds) meet: what lies between them would only flash. */
export const PICTURE_ABUT_S = 0.5;

/**
 * A scene's last cutaway that ends less than OPENING_HOLD_S before the scene does runs to its end (the set or map left
 * between it and the next scene showed for 6–9 frames: insertWindows ends a picture 0.25 s after its line, withPictures
 * 0.3 s before the scene's end) — unless a line starts in that gap, which is seen.
 */
export function closeInsertTail(inserts: readonly V3Insert[], duration: number, fps: number, lineStarts: readonly number[]): V3Insert[] {
  const last = inserts[inserts.length - 1];
  if (!last || last.end >= duration || duration - last.end >= Math.round(OPENING_HOLD_S * fps) || lineStarts.some((s) => s >= last.end && s < duration)) return [...inserts];
  return [...inserts.slice(0, -1), { ...last, end: duration }];
}

/**
 * A photo-documentary scene (DFT Tarih's Saddam): its own picture from the start, then each further picture from its
 * line, every one holding until the next — the scene is pictures from end to end, each drifting slowly.
 */
export function photoSequence(own: SceneInsert | undefined, pictures: readonly SceneShotPicture[], lineAt: LineAt, local: (sec: number) => number, duration: number, fps: number): V3Insert[] {
  const list = [...(own ? [{ satir: 0, src: own.src, ...(own.caption ? { caption: own.caption } : {}), ...(own.video ? { video: true } : {}) }] : []), ...pictures].flatMap((p) => {
    const l = lineAt(p.satir);
    return l ? [{ p, at: p.satir === 0 ? 0 : Math.max(0, local(l.start) - Math.round(0.1 * fps)) }] : [];
  });
  const sorted = list.sort((a, b) => a.at - b.at).filter((x, i, arr) => i === 0 || x.at > arr[i - 1]!.at);
  if (sorted[0]) sorted[0].at = 0;
  return sorted.map(({ p, at }, i) => ({ src: p.src, start: at, end: sorted[i + 1]?.at ?? duration, kenBurns: drift(i), ...(p.caption ? { caption: p.caption } : {}), ...(p.video ? { video: true } : {}) }));
}

/** The lines' headline strips (`serit`), each while its line is told, never two at once. */
export function stripsOf(scene: Pick<EpisodeScene, "satirlar">, lines: readonly LineTiming[], local: (sec: number) => number, duration: number, fps: number): V3Strip[] {
  const out = lines.flatMap((lt) => {
    const text = scene.satirlar[lt.lineIndex]?.serit?.trim();
    return text ? [{ text, start: local(lt.start), end: Math.min(duration, local(lt.end) + Math.round(0.3 * fps)) }] : [];
  });
  for (let i = 0; i + 1 < out.length; i++) out[i]!.end = Math.min(out[i]!.end, out[i + 1]!.start);
  return out.filter((s) => s.end - s.start >= fps);
}

/** An info card stays at least this long (seconds), and this long after the last line it names. */
export const INFO_CARD_MIN_S = 4;
const INFO_CARD_HOLD_S = 0.8;

/** A scale card's items as render items: each size in one comparable base unit (the validator proved they are) and as written. */
function scaleCardOf(items: readonly { readonly label: string; readonly size: number; readonly unit: string }[]): Pick<V3InfoCard, "scaleItems"> {
  const bases = scaleBases(items);
  if ("problem" in bases) throw new Error(`scale card: ${bases.problem}`);
  return { scaleItems: items.map((m, i) => ({ label: m.label, base: bases.bases[i]!, text: `${m.size.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${m.unit}` })) };
}

/**
 * A scene's info cards in shot frames (DFT Tarih): each from its line; its nodes and items at their own lines (else one
 * after another, 1.2 s apart); it holds until `bitis_satir`, or a beat after the last line it names.
 * On a map (`mapSeenFrom`, mapPictureFrom) a card waits until the map has been seen, as a picture does (the Baghdad
 * Short: a card on a map's first line covered 72–90% of it 0.3 s in); on a stage a card on the opening line opens with
 * the scene, as a title card does (no flash of the set before it).
 */
export function infoCardsOf(scene: Pick<EpisodeScene, "bilgi_kartlari">, lines: readonly { readonly lineIndex: number; readonly start: number; readonly end: number }[], fps: number, duration: number, mapSeenFrom?: number): V3InfoCard[] {
  const at = (i: number) => lines.find((l) => l.lineIndex === i);
  return (scene.bilgi_kartlari ?? []).flatMap((c) => {
    const line = at(c.satir);
    if (!line) return [];
    const start = mapSeenFrom !== undefined ? Math.max(mapSeenFrom, line.start) : line.start <= Math.round(0.6 * fps) ? 0 : line.start;
    const timed = <T extends { readonly satir?: number }>(list: readonly T[] | undefined) => (list ?? []).map((x, i) => ({ x, start: x.satir !== undefined && at(x.satir) ? Math.max(start, at(x.satir)!.start) : start + Math.round((0.6 + i * 1.2) * fps) }));
    const nodes = timed(c.dugumler);
    const items = timed(c.maddeler);
    const named = [c.satir, ...(c.dugumler ?? []).map((d) => d.satir), ...(c.maddeler ?? []).map((m) => m.satir)].flatMap((i) => (i !== undefined && at(i) ? [at(i)!.end] : []));
    const last = Math.max(...named, ...nodes.map((n) => n.start), ...items.map((n) => n.start));
    const ends = c.bitis_satir !== undefined && at(c.bitis_satir) ? at(c.bitis_satir)!.start : last + Math.round(INFO_CARD_HOLD_S * fps);
    const end = Math.min(duration - 1, Math.max(start + Math.round(INFO_CARD_MIN_S * fps), ends));
    if (end - start < fps) return [];
    return [{
      kind: c.tur,
      start,
      end,
      ...(c.baslik ? { title: c.baslik } : {}),
      ...(c.tur === "sema" ? { nodes: nodes.map(({ x, start: s }) => ({ label: x.ad, ...(x.ust !== undefined ? { parent: x.ust } : {}), ...(x.renk ? { color: x.renk } : {}), ...(x.karakterler?.length ? { castIds: x.karakterler } : {}), start: s })) } : {}),
      ...(c.tur === "liste" ? { items: items.map(({ x, start: s }) => ({ text: x.metin, start: s })) } : {}),
      ...(c.tur === "sayac" ? { value: c.deger ?? 0, ...(c.baslangic !== undefined ? { from: c.baslangic } : {}), ...(c.etiket ? { label: c.etiket } : {}) } : {}),
      ...(c.tur === "chart" && c.points ? { points: c.points.map((q) => ({ label: q.label, value: q.value })), chartStyle: c.style ?? "line", ...(c.unit ? { unit: c.unit } : {}), ...(c.source ? { source: c.source } : {}) } : {}),
      ...(c.tur === "scale" && c.items ? scaleCardOf(c.items) : {}),
      ...(c.tur === "orbit" && c.center && c.bodies && c.path ? { orbit: { center: c.center.label, bodies: c.bodies.map((b) => ({ label: b.label, radius: b.radius })), path: c.path, ...(c.eccentricity !== undefined ? { eccentricity: c.eccentricity } : {}), ...(c.craft ? { craft: c.craft } : {}) } } : {}),
      ...(c.tur === "guc" && c.taraflar ? { sides: c.taraflar.map((t) => ({ label: t.ad, color: t.renk, count: t.sayi, value: strengthValue(t.sayi) })) as unknown as readonly [V3StrengthSide, V3StrengthSide] } : {}),
    }];
  });
}

/**
 * Whether a period picture of the topic (an archive photograph, painting or film cut in or standing as the whole scene) or
 * the drawn map is what lies behind a card for the card's whole time. The plain dark and blue grounds the studio lays
 * under photo and map scenes are no picture of the topic, as realPictureCount counts them.
 */
export function topicPictureBehind(shot: Pick<V3Shot, "background" | "geoMap" | "inserts">, card: Pick<V3InfoCard, "start" | "end">): boolean {
  if (shot.geoMap) return true;
  if (shot.background.kind === "archival" && !/(harita|fotograf)-zemin\.png$/.test(shot.background.src)) return true;
  return (shot.inserts ?? []).some((w) => w.start < card.end && w.end > card.start);
}

/** Card kinds that show numbers (chart, scale, orbit): they always take the category's own ground when it has one. */
export const DATA_CARD_KINDS: ReadonlySet<V3InfoCard["kind"]> = new Set(["chart", "scale", "orbit"]);

/**
 * The ground a card is drawn on (owner, 3 Dec 2026, a wheat-price chart over an Ottoman sultan's camp: "arkadaki resim de
 * konuya uygun olması lazım"): a category recipe's `cardBackdrop` when the card would sit on a drawn set or a stage with
 * no bearing on its topic, the scene dimmed ("scene") when a picture of the topic is behind it. War and no recipe pass no
 * `wanted` and always get "scene", so their plans are unchanged. The quality gate's "Kart zemini konuya uygun" asks the
 * same function.
 */
export function cardBackdropFor(shot: Pick<V3Shot, "background" | "geoMap" | "inserts">, card: Pick<V3InfoCard, "start" | "end" | "kind">, wanted: V3CardBackdrop | undefined): V3CardBackdrop {
  if (!wanted || wanted === "scene") return "scene";
  // A data card (price chart, scale, orbit) is never drawn over a picture: the owner's wheat chart sat on a period picture of
  // a sultan's camp, which is "of the period" but not of the chart's topic.
  if (DATA_CARD_KINDS.has(card.kind)) return wanted;
  return topicPictureBehind(shot, card) ? "scene" : wanted;
}

/**
 * The quality gate's "Kart zemini konuya uygun" for a category that is not war (owner, 3 Dec 2026): a card fails when it is
 * drawn over the scene itself (backdrop "scene") while that scene is a drawn set or a stage with no picture of the topic
 * behind the card (the same predicate that chooses the backdrop). A plan with no cards passes.
 */
export function cardBackdropCheck(plan: Pick<V3RenderPlan, "shots" | "fps">): { readonly ok: boolean; readonly text: string } {
  const cards = plan.shots.flatMap((s) => (s.infoCards ?? []).map((c) => ({ s, c })));
  const bad = cards.filter(({ s, c }) => (c.backdrop ?? "scene") === "scene" && (DATA_CARD_KINDS.has(c.kind) || !topicPictureBehind(s, c)));
  const grounds = [...new Set(cards.map(({ c }) => c.backdrop ?? "scene"))].join(", ");
  const where = bad.slice(0, 3).map(({ s, c }) => `${s.id} ${((s.start + c.start) / plan.fps).toFixed(1)}. sn (${c.kind})`).join("; ");
  return {
    ok: !bad.length,
    text: `Kart zemini konuya uygun: ${cards.length ? `${cards.length} kart, zeminler: ${grounds}${bad.length ? ` — ${bad.length} kart konuyla ilgisiz sahne zemininin üstünde: ${where}` : ""}` : "kart yok"} (çizili set ya da sahne üstündeki kart kategorinin kendi zeminini ister; konunun dönem resmi ya da haritası üstündeki kart sahneyi korur)`,
  };
}

/**
 * When (seconds, on the episode's clock) a scene's line says a word matching `word`: the first such word of line
 * `index`; when that line has none, of the scene's other lines, nearest to it first (the Zanzibar writer put the fleet's
 * fire on the line after the one that says "open fire"). Undefined when no line says it. Words are compared without
 * their punctuation ("Sunk" in "Sunk before…", "fire." at a sentence's end).
 */
export function toldWordAt(lines: readonly Pick<LineTiming, "start" | "words">[], index: number | undefined, word: RegExp): number | undefined {
  if (index === undefined || !lines.length) return undefined;
  const order = lines.map((_, i) => i).sort((a, b) => Math.abs(a - index) - Math.abs(b - index) || a - b);
  const bare = (s: string | undefined) => (s ?? "").replace(/[^\p{L}\p{N}'’-]+/gu, "");
  for (const i of order) {
    const lt = lines[i]!;
    // A word alone, or with the one before it ("caught fire", "set ablaze"): the pair lands on its second word.
    const hit = lt.words.find((w, j) => word.test(bare(w.text)) || (j > 0 && word.test(`${bare(lt.words[j - 1]!.text)} ${bare(w.text)}`)));
    if (hit) return lt.start + hit.start;
  }
  return undefined;
}

/** A place name compared the way Turkish text is folded (ı/İ, marks, case, spaces). */
const placeKey = (mekan: string) => mekan.replace(/ı/g, "i").replace(/İ/g, "I").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The transition into a scene whose script gave none: a cut into the first; an ink iris when the mood changes; a soft
 * dissolve while the story stays in one place and mood (the same place, or map to map) — the heavy slide there read as
 * a jump (owner, 12 Nov 2026: "daha akıcı geçişler"); a slide over the last picture when it moves on to another place.
 */
export function autoTransition(prev: Pick<EpisodeScene, "duygu" | "mekan" | "harita"> | undefined, scene: Pick<EpisodeScene, "duygu" | "mekan" | "harita">, allowed?: readonly V3Transition[]): V3Transition {
  if (!prev) return "kes";
  if (prev.duygu !== scene.duygu) return allowedTransition("murekkep", allowed);
  const maps = Boolean(prev.harita?.merkez) && Boolean(scene.harita?.merkez);
  return allowedTransition(maps || placeKey(prev.mekan) === placeKey(scene.mekan) ? "cozul" : "kaydir", allowed);
}

/** What stands in for a transition the category does not allow, nearest in feel first (a soft one for a soft one, a hard one last). */
const TRANSITION_SUBSTITUTES: Readonly<Record<V3Transition, readonly V3Transition[]>> = {
  murekkep: ["murekkep", "beyaz", "cozul", "kaydir", "kes"],
  // The dissolve is for staying in one place: a plain cut says that better than a slide, which reads as a jump.
  cozul: ["cozul", "kes", "kaydir", "beyaz", "murekkep"],
  kaydir: ["kaydir", "cozul", "kes", "beyaz", "murekkep"],
  beyaz: ["beyaz", "murekkep", "cozul", "kaydir", "kes"],
  kes: ["kes"],
};

/**
 * The transition a category's recipe (`gecisler`) allows in place of the wanted one (owner plan 13, 30 Nov 2026: a space
 * video dissolves, a money video cuts and slides, a politics video flashes white). No list: the wanted one, as before.
 */
export function allowedTransition(wanted: V3Transition, allowed: readonly V3Transition[] | undefined): V3Transition {
  if (!allowed?.length || allowed.includes(wanted)) return wanted;
  return TRANSITION_SUBSTITUTES[wanted].find((t) => allowed.includes(t)) ?? allowed[0]!;
}

export function buildRenderPlan(input: DirectorInput): V3RenderPlan {
  const { episode, timeline, fps } = input;
  const f = (sec: number) => Math.round(sec * fps);
  const visibleIds = new Set(input.cast.map((c) => c.id));
  const shots: V3Shot[] = [];
  const captions: V3CaptionPage[] = [];
  // Characters already introduced with a name tag (the first time they speak in the episode).
  const introduced = new Set<string>();
  const lead = episodeLead(episode);
  // A Short: the stage is seen through a vertical window (ShotView) — not in a native vertical Short (mapStage), whose
  // shots are shown whole.
  const vertical = !!input.output && input.output.height > input.output.width && !input.mapStage;
  // Where the last stage scene's characters ended, for the next cut into the same place (keepScreenSides).
  let lastStage: { place: string; sides: ScreenSides } | undefined;

  episode.sahneler.forEach((scene, si) => {
    const st = timeline.scenes[si]!;
    const start = f(st.start);
    const end = si === episode.sahneler.length - 1 ? f(timeline.duration) : f(timeline.scenes[si + 1]!.start);
    const duration = Math.max(1, end - start);
    const local = (sec: number) => f(sec) - start;
    const lines = timeline.lines.filter((l) => l.sceneIndex === si);
    // A photo-documentary scene has no stage: its pictures are the scene.
    const photo = scene.kip === "fotograf";
    const slots = photo ? new Map<string, Slot>() : placeScene(scene, visibleIds);
    // A rider's face is higher than a walker's: close shots frame it there.
    const faceOf = (id: string) => (slots.get(id)?.mount ? FACE_Y - MOUNT_FACE_LIFT : FACE_Y);
    const mapped = Boolean(scene.harita?.merkez && scene.harita.genislik_km && input.mapData);
    // Cut to the same place: the shared characters keep the sides they ended on (keepScreenSides).
    const stagePlace = photo || mapped ? undefined : placeKey(scene.mekan);
    if (stagePlace !== undefined && lastStage?.place === stagePlace && keepScreenSides(lastStage.sides, slots, scene)) input.log?.(`  kurgu: ${scene.id}: aynı mekânda karakterler önceki sahnedeki taraflarında tutuldu (sahne aynalandı)`);
    // The stage this scene's map is laid out on: a native vertical Short's tall one, else the 16:9 stage.
    const MW = mapped && input.mapStage ? input.mapStage.width : input.width;
    const MH = mapped && input.mapStage ? input.mapStage.height : input.height;
    // On a map, who has a badge there speaks through it and is not drawn on the stage (MapSpeakers).
    const onMap = mapped ? mapSpeakers(scene, episode.oyuncu_kadrosu.filter((c) => visibleIds.has(c.id))) : undefined;
    for (const id of onMap?.badged ?? []) slots.delete(id);
    // A Short: whom the narration acts out comes on, and the cast stands side by side for the window.
    if (vertical && !mapped && !photo) {
      toldOnStage(scene, slots, episode.oyuncu_kadrosu.filter((c) => visibleIds.has(c.id)));
      squeezeForWindow(slots);
    }
    // A geographic map scene: things appear with the line that names them (satir), else one after another.
    // A map is framed on what acts in each line, its ships where they are drawn (UnitFraming): a vertical Short's window
    // is a third of the stage, any other video's frame is the whole stage (a long video, a Short laid out on the whole
    // frame — 12 Nov 2026, "every scene fully visible").
    const shortWin = vertical ? shortWindow({ width: input.width, height: input.height }, input.output!) : undefined;
    const sceneMap = mapped ? withNamedHighlights(scene).harita! : undefined;
    const mapData = mapped ? withCoast(input.mapData!, input.coasts?.get(scene.id)) : undefined;
    const kamera = sceneMap ? frameLineAction(withShipsAfloat(sceneMap, mapData!, MW, MH), shortWin ?? fullStage(MW, MH)).map.kamera : undefined;
    const geo = mapped
      ? buildGeoMap(kamera ? { ...sceneMap!, kamera } : sceneMap!, mapData!, MW, MH, (index, order) => (index !== undefined && lines[index] ? local(lines[index]!.start) : f(0.4 + order * 1.2)), {
          ...(input.reliefs?.get(scene.id) ? { relief: input.reliefs.get(scene.id)! } : {}),
          ...(input.reliefDetails?.get(scene.id)?.length ? { reliefDetails: input.reliefDetails.get(scene.id)! } : {}),
          castName: (id) => episode.oyuncu_kadrosu.find((c) => c.id === id)?.ad,
          ...(input.language ? { language: input.language } : {}),
          era: eraOf(episode.donem),
          ...(periodEndYear(episode.donem) !== undefined ? { year: periodEndYear(episode.donem)! } : {}),
          ...(onMap?.sideBadges.length ? { sideBadges: onMap.sideBadges } : {}),
          ...(onMap?.lines.size ? { badgeLines: onMap.lines } : {}),
          lineEnd: (index) => (lines[index] ? local(lines[index]!.end) : undefined),
          sceneFrames: duration,
          // The world its ground was cut for and its tilt, from the writer's map (MapGround.mapGroundFor asks the same).
          ...((g) => (g ? { ground: g } : {}))(groundOf(scene.harita!, MW, MH)),
          toldAt: (index, word) => {
            const sec = toldWordAt(lines, index, word);
            return sec === undefined ? undefined : local(sec);
          },
          fps,
          ...(input.log ? { note: (n: string) => input.log!(`  harita: ${scene.id}: ${n}`) } : {}),
        })
      : undefined;
    // What each badge says: its mouth with the voice, its face with the line's mood.
    const talks = new Map<string, { speaking: { start: number; end: number }[]; visemes: V3VisemeKey[]; faces: V3FaceEvent[] }>();
    const talkOf = (id: string) => talks.get(id) ?? talks.set(id, { speaking: [], visemes: [], faces: [{ start: 0, emotion: "notr" }] }).get(id)!;
    // A lone character on a map stands where they hide the fewest names, unless the script placed them.
    // On a moving map it is judged where the marks stand on the screen when that character first speaks, and again at
    // every camera stop of the shot (clearAtEveryStop).
    const lone = geo && slots.size === 1 ? [...slots.entries()][0]! : undefined;
    if (lone && !(scene.sahne_duzeni ?? []).some((b) => b.karakter === lone[0])) {
      const speaks = lines.find((l) => l.speaker === lone[0]);
      const at = speaks ? local(speaks.start) : 0;
      const free = mapStageX(mapOnScreen(geo!, at, MW, MH), MW, MH);
      // In a Short the window holds the character: they stand beside what acts on the map then, not away from it.
      const marks = shortWin ? recentAction(geo!, at, fps, MW, MH) : [];
      const beside = shortWin ? besideAction(marks, free, MW, MH, shortWin) : undefined;
      // A placement judged at that one moment must hold at every camera stop while they stand there (MapFramingCheck):
      // in a vertical Short's window, else over the whole 16:9 frame.
      const x = clearAtEveryStop(geo!, beside ?? free, duration, MW, MH, shortWin);
      // Beside the action they face it.
      const toward = beside !== undefined ? marks.reduce((a, m) => a + m.x, 0) / marks.length / MW : 0.5;
      slots.set(lone[0], { ...lone[1], x, facing: x < toward ? "right" : "left" });
    }

    // Per-performer tracks.
    type Track = { x: number; initialX: number; moves: V3MoveEvent[]; gestures: V3GestureEvent[]; faces: V3FaceEvent[]; visemes: V3VisemeKey[]; effects: V3EffectEvent[]; speaking: { start: number; end: number }[]; turns: { frame: number; facing: "left" | "right" }[]; facing: "left" | "right"; lastFace?: V3Emotion };
    const tracks = new Map<string, Track>();
    for (const [id, s] of slots) tracks.set(id, { x: s.x, initialX: s.x, moves: [], gestures: [], faces: [{ start: 0, emotion: "notr" }], visemes: [], effects: [], speaking: [], turns: [], facing: s.facing });
    const firstMoveIsEntry = new Set<string>();

    const camera: V3CameraKey[] = [];
    // Cuts no short-shot merge may drop (noShortShots): the wide shot over a march, the writer's own cut cue.
    const keptCuts = new Set<number>();
    const shakes: V3Shake[] = [];
    const key = (frame: number, zoom: number, cx: number, cy: number, ease: V3CameraKey["ease"]) => camera.push({ frame: Math.max(0, Math.min(duration - 1, frame)), ...clampCam(zoom, cx, cy), ease });
    /** A key that keeps `keepIds` in frame and cuts nobody in half at the frame edge. */
    const framed = (frame: number, zoom: number, cx: number, cy: number, ease: V3CameraKey["ease"], keepIds: readonly string[]) => {
      const others = [...tracks.entries()].filter(([id]) => !keepIds.includes(id)).map(([, t]) => t.x);
      const c = cleanFrame(zoom, cx, keepIds.map((id) => tracks.get(id)!.x), others);
      key(frame, c.zoom, c.cx, cy, ease);
    };
    const hasPerformers = tracks.size > 0;
    key(0, hasPerformers ? 1.0 : 1.0, 0.5, 0.5, "smooth");
    const bubbles: V3Bubble[] = [];
    const nameTags: V3NameTag[] = [];

    let prevSpeaker: string | undefined;
    let speakerChanges = 0;
    // A narrated scene with someone on stage but no one speaking: the cast acts the narration out (faces follow its
    // mood, a gesture on each longer line, a wave goodbye on the episode's last line) instead of standing still.
    const silentScene = tracks.size > 0 && !lines.some((l) => tracks.has(l.speaker));
    const actorEntries = [...tracks.entries()];
    const actors = actorEntries.map(([, tr]) => tr);
    const castArchetypes = new Map(episode.oyuncu_kadrosu.map((c) => [c.id, archetypeOf(c)] as const));
    let acted = 0;
    // Narrator lines acted out on the stage (told acts, a chase): in a Short no period picture covers them, and its
    // window turns to whom each sentence acts out.
    const actedLines = new Set<number>();
    const focus: { castId: string; start: number; end: number }[] = [];
    // The crowd's places and marches, known before the camera is planned: while any of it moves, the shot stays wide.
    // It cheers at a leader's rallying cry (owner, 22 Oct 2026: a crowd that lives, not identical stiff copies).
    const rallies = lines.filter((lt) => visibleIds.has(lt.speaker) && rallyingCry(scene.satirlar[lt.lineIndex]!)).map((lt) => ({ start: local(lt.start) + Math.round(fps * 0.35), end: local(lt.start) + Math.round(fps * 2.2) }));
    const extras = placeCrowd(scene.kalabalik ?? [], scene.id, (i) => {
      const lt = lines.find((l) => l.lineIndex === i);
      return lt ? local(lt.start) : 0;
    }, fps).map((e) => (rallies.length && e.mood !== "korkmus" ? { ...e, cheers: rallies } : e));
    const crowdMoving = (from: number, to: number) => extras.some((e) => e.move && e.move.start < to && e.move.end > from);
    // Someone a line tells killed, in another's words, is struck down on the stage at that word and stays down (Kosovo
    // 1389: Murad stood on after "Murad I is assassinated", Miloš's blade already through).
    const falls = new Map<string, number>();
    if (!geo)
      for (const lt of lines) {
        const line = scene.satirlar[lt.lineIndex]!;
        for (const id of tracks.keys()) {
          const c = episode.oyuncu_kadrosu.find((x) => x.id === id);
          const told = c && !falls.has(id) && line.karakter !== id ? toldKilled(line.metin, c.ad) : undefined;
          if (!told) continue;
          const stem = told.word.toLocaleLowerCase("en-US").slice(0, 6);
          const word = lt.words.find((w) => w.text.toLocaleLowerCase("en-US").includes(stem));
          falls.set(id, local(lt.start) + (word ? f(word.start) : Math.round((local(lt.end) - local(lt.start)) * told.at)));
        }
      }

    lines.forEach((lt, idx) => {
      const line: SceneLine = scene.satirlar[lt.lineIndex]!;
      const ls = local(lt.start), le = local(lt.end);
      const speaker = tracks.get(line.karakter);
      const targetId = typeof line.hedef === "string" ? line.hedef : undefined;
      const target = targetId ? tracks.get(targetId) : undefined;

      // Movement.
      if (speaker && line.hareket && line.hareket !== "dur") {
        let toX: number | undefined;
        let fromX = speaker.x;
        if (line.hareket === "gir") {
          const slotX = slots.get(line.karakter)!.x;
          fromX = slotX < 0.5 ? OFFSTAGE_LEFT : OFFSTAGE_RIGHT;
          toX = typeof line.hedef === "number" ? line.hedef : slotX;
          if (speaker.moves.length === 0) {
            speaker.initialX = fromX;
            firstMoveIsEntry.add(line.karakter);
          }
        } else if (line.hareket === "cik") {
          toX = speaker.x < 0.5 ? OFFSTAGE_LEFT : OFFSTAGE_RIGHT;
        } else if (typeof line.hedef === "number") {
          toX = line.hedef;
        } else if (target) {
          toX = target.x + (speaker.x < target.x ? -0.17 : 0.17);
        }
        if (toX !== undefined && Math.abs(toX - fromX) > 0.01) {
          const run = line.hareket === "kos";
          const secs = Math.max(0.6, Math.abs(toX - fromX) / (run ? RUN_SPEED : WALK_SPEED));
          speaker.moves.push({ start: ls, end: ls + f(secs), fromX, toX, ...(run ? { run: true } : {}) });
          speaker.x = toX;
        }
      }

      // Speaking, mouth, face, gesture, effect.
      if (speaker) {
        speaker.speaking.push({ start: ls, end: le });
        for (const v of lt.visemes) speaker.visemes.push({ frame: visemeFrame(ls, v.t, fps), viseme: v.v });
        speaker.visemes.push({ frame: le, viseme: "X" });
        speaker.faces.push({ start: ls, emotion: line.duygu });
        speaker.lastFace = line.duygu;
        const towardX = target?.x ?? nearestOther(tracks, line.karakter)?.x;
        const toward = towardX !== undefined ? sideOf(speaker.x, towardX) : undefined;
        const arch = castArchetypes.get(line.karakter);
        const gesture = line.jest ?? (le - ls >= f(1.0) ? (arch ? ARCHETYPE_GESTURES[arch].speak : "konus") : undefined);
        if (gesture) speaker.gestures.push({ gesture, start: ls + 2, end: Math.max(ls + 6, le - 3), ...(toward ? { toward } : {}) });
        const effect = line.efekt ?? (line.jest === "sasir" ? "unlem" : undefined);
        if (effect) speaker.effects.push({ effect, start: ls, end: ls + Math.min(f(1.6), le - ls + f(0.5)) });
        // A rider never turns his horse round to face someone: the horse keeps the way it goes.
        if (toward && toward !== speaker.facing && !line.hareket && !slots.get(line.karakter)?.mount) {
          speaker.turns.push({ frame: ls, facing: toward });
          speaker.facing = toward;
        }
        if (line.balon?.trim()) bubbles.push({ castId: line.karakter, text: faithfulBubble(line.balon.trim(), line.metin), start: ls + f(0.08), end: Math.max(le + f(0.35), ls + f(1.6)) });
        if (!introduced.has(line.karakter)) {
          introduced.add(line.karakter);
          const entry = episode.oyuncu_kadrosu.find((c) => c.id === line.karakter);
          const member = input.cast.find((c) => c.id === line.karakter);
          nameTags.push({ castId: line.karakter, name: entry?.ad ?? member?.name ?? line.karakter, ...(entry?.rol ? { role: entry.rol } : {}), start: ls, end: Math.min(duration, ls + f(2.8)) });
        }
      } else if (onMap?.badged.has(line.karakter)) {
        // Speaking from the badge: the map stays wide (the narrator's camera below) and the badge carries the name.
        const talk = talkOf(line.karakter);
        talk.speaking.push({ start: ls, end: le });
        for (const v of lt.visemes) talk.visemes.push({ frame: visemeFrame(ls, v.t, fps), viseme: v.v });
        talk.visemes.push({ frame: le, viseme: "X" });
        talk.faces.push({ start: ls, emotion: line.duygu });
        if (line.balon?.trim()) bubbles.push({ castId: line.karakter, text: faithfulBubble(line.balon.trim(), line.metin), start: ls + f(0.08), end: Math.max(le + f(0.35), ls + f(1.6)) });
      }

      // The told acted out (the Caesar remake: "the pirates laughed, Caesar laughed louder" over a still stage): the
      // writer's "oyun", else the narration's own verbs on the characters it names, each from where its sentence starts.
      const told = !speaker && !geo && !onMap?.badged.has(line.karakter);
      const chases = told ? toldChases(line.metin, episode.oyuncu_kadrosu.filter((x) => tracks.has(x.id))) : [];
      const inChase = (id: string, at: number) => chases.some((c) => c.at === at && (c.chaser === id || c.chased.includes(id)));
      // A chase sentence's runners act the chase below, not the sentence's one shared gesture.
      const acts = line.oyun?.length ? line.oyun.map((a) => ({ ...a, at: 0 })) : told ? toldActs(line.metin, episode.oyuncu_kadrosu.filter((c) => tracks.has(c.id))).filter((a) => !inChase(a.karakter, a.at)) : [];
      let chasing = false;
      for (const a of acts) {
        const tr = tracks.get(a.karakter);
        if (!tr || a.karakter === line.karakter) continue;
        const from = ls + Math.round((le - ls) * a.at) + f(0.2);
        if (from >= le) continue;
        const towardX = nearestOther(tracks, a.karakter)?.x;
        if (a.jest) tr.gestures.push({ gesture: a.jest, start: from, end: Math.max(from + f(1.1), le - f(0.15)), ...(towardX !== undefined ? { toward: sideOf(tr.x, towardX) } : {}) });
        if (a.duygu) {
          tr.faces.push({ start: from, emotion: a.duygu });
          tr.lastFace = a.duygu;
        }
        if (a.efekt) tr.effects.push({ effect: a.efekt, start: from, end: from + Math.min(f(1.6), le - from + f(0.4)) });
        if (a.jest || a.duygu || a.efekt) actedLines.add(lt.lineIndex);
      }
      // A told chase is run on the stage: the chased flee scared, the chaser runs after them and stops a step behind,
      // fist raised; the fled turn round, caught.
      for (const c of chases) {
        const chaser = tracks.get(c.chaser)!;
        const from = ls + Math.round((le - ls) * c.at) + f(0.2);
        if (from >= le - f(0.6)) continue;
        let caught: number | undefined;
        for (const id of c.chased) {
          const tr = tracks.get(id)!;
          const away = tr.x >= chaser.x ? 1 : -1;
          const toX = Math.max(0.1, Math.min(0.9, tr.x + away * CHASE_FLEE));
          const end = from + f(Math.max(0.5, Math.abs(toX - tr.x) / RUN_SPEED));
          tr.moves.push({ start: from, end, fromX: tr.x, toX, run: true });
          tr.x = toX;
          tr.turns.push({ frame: end, facing: away > 0 ? "left" : "right" });
          tr.facing = away > 0 ? "left" : "right";
          tr.faces.push({ start: from, emotion: "korkmus" });
          tr.lastFace = "korkmus";
          tr.effects.push({ effect: "ter", start: from, end: end + f(1) });
          if (caught === undefined || Math.abs(toX - chaser.x) < Math.abs(caught - chaser.x)) caught = toX;
        }
        if (caught === undefined) continue;
        const dir = caught >= chaser.x ? 1 : -1;
        const stop = caught - dir * (vertical ? VERTICAL_SPACING : 0.17);
        const start = from + f(0.25);
        const end = start + f(Math.max(0.5, Math.abs(stop - chaser.x) / RUN_SPEED));
        if (Math.abs(stop - chaser.x) > 0.01) {
          chaser.moves.push({ start, end, fromX: chaser.x, toX: stop, run: true });
          chaser.x = stop;
        }
        chaser.turns.push({ frame: end, facing: dir > 0 ? "right" : "left" });
        chaser.facing = dir > 0 ? "right" : "left";
        chaser.faces.push({ start: from, emotion: "kizgin" });
        chaser.lastFace = "kizgin";
        chaser.gestures.push({ gesture: "yumruk_kaldir", start: end, end: Math.max(end + f(1.1), le - f(0.15)), toward: dir > 0 ? "right" : "left" });
        chasing = true;
        actedLines.add(lt.lineIndex);
      }
      if (vertical) {
        // Each sentence's first actor (a chase's runner after), from where the sentence starts to where the next does.
        const marks = [...acts.filter((a) => tracks.has(a.karakter) && a.karakter !== line.karakter).map((a) => ({ id: a.karakter, at: a.at })), ...chases.map((c) => ({ id: c.chaser, at: c.at }))]
          .sort((a, b) => a.at - b.at)
          .filter((m, i, all) => i === 0 || m.at !== all[i - 1]!.at);
        marks.forEach((m, i) => {
          const s = ls + Math.round((le - ls) * m.at);
          const e = i + 1 < marks.length ? ls + Math.round((le - ls) * marks[i + 1]!.at) : le;
          if (e - s >= f(0.4)) focus.push({ castId: m.id, start: s, end: e });
        });
      }

      // Listeners turn to the speaker and react a beat later.
      for (const [id, tr] of tracks) {
        if (id === line.karakter) continue;
        if (speaker) {
          const face = sideOf(tr.x, speaker.x);
          if (face !== tr.facing && !slots.get(id)?.mount) {
            tr.turns.push({ frame: ls + f(0.15), facing: face });
            tr.facing = face;
          }
          const reaction = LISTENER_REACTION[line.duygu];
          if (reaction && reaction !== tr.lastFace) {
            tr.faces.push({ start: ls + f(0.3), emotion: reaction });
            tr.lastFace = reaction;
          }
        }
      }

      // Camera language.
      const punch = /!\s*$/.test(line.metin) && (line.duygu === "kizgin" || line.duygu === "saskin" || line.efekt === "unlem" || line.jest === "sasir");
      // A line where the crowd or an actor moves across the stage is seen whole: a wide shot, so the march reads and
      // the actors keep their size against the set and the crowd (owner, 22 Oct 2026, the Rubicon crossing: close-ups
      // of the two in the river made them giants next to the legion).
      const action = chasing || crowdMoving(ls, le) || (!!speaker && !!line.hareket && line.hareket !== "dur");
      if (action) {
        const last = camera[camera.length - 1]!;
        key(ls - 1, last.zoom, last.cx, last.cy, "smooth");
        framed(ls, 1.02, 0.5, 0.5, "cut", []);
        keptCuts.add(Math.max(0, Math.min(duration - 1, ls)));
        framed(le, 1.08, 0.52, 0.5, "smooth", []);
        prevSpeaker = undefined;
      } else if (speaker) {
        // A speaker struck down lies on the floor where they stood: the camera takes the floor in, a little wider,
        // instead of the air where their face was (Kosovo 1389: Murad's last words framed his empty place).
        const down = falls.has(line.karakter) && ls >= falls.get(line.karakter)!;
        const faceY = down ? LYING_CAM_Y : faceOf(line.karakter);
        const near = (zoom: number) => (down ? Math.min(zoom, LYING_CAM_ZOOM) : zoom);
        const changed = prevSpeaker !== line.karakter;
        if (changed) speakerChanges++;
        if (changed && speakerChanges % 3 === 0 && tracks.size > 1) {
          // Every third reply: back to a two-shot so the geography stays readable.
          const otherId = targetId && tracks.has(targetId) ? targetId : nearestOtherId(tracks, line.karakter);
          const other = otherId ? tracks.get(otherId) : undefined;
          const mid = other ? (speaker.x + other.x) / 2 : speaker.x;
          const pair = otherId ? [line.karakter, otherId] : [line.karakter];
          key(ls - 1, camera[camera.length - 1]!.zoom, camera[camera.length - 1]!.cx, camera[camera.length - 1]!.cy, "smooth");
          framed(ls, 1.26, mid, TWO_SHOT_Y, "cut", pair);
          framed(le, 1.32, mid, TWO_SHOT_Y, "smooth", pair);
        } else if (changed) {
          const last = camera[camera.length - 1]!;
          key(ls - 1, last.zoom, last.cx, last.cy, "smooth");
          framed(ls, near(tracks.size > 1 ? 1.62 : 1.42), speaker.x, faceY, "cut", [line.karakter]);
          framed(le, near(tracks.size > 1 ? 1.7 : 1.5), speaker.x, faceY, "smooth", [line.karakter]);
        } else {
          framed(le, near((camera[camera.length - 1]!.zoom ?? 1.4) + 0.08), speaker.x, faceY, "smooth", [line.karakter]);
        }
        if (punch) {
          const last = camera[camera.length - 1]!;
          framed(ls + 3, near(last.zoom + 0.24), speaker.x, faceY - 0.02, "snap", [line.karakter]);
          shakes.push({ start: ls + 3, end: ls + f(0.3), amplitude: 9 });
        }
        prevSpeaker = line.karakter;
      } else {
        // Narrator: a wide medium shot (the cast large, cut at the legs, as on the reference channel) that keeps
        // drifting so the picture never freezes; an empty stage stays wide.
        const drift = idx % 2 === 0 ? 0.46 : 0.54;
        const last = camera[camera.length - 1]!;
        const wide = hasPerformers ? { from: 1.18, to: 1.26, y: TWO_SHOT_Y } : { from: 1.06, to: 1.14, y: 0.5 };
        if (last.zoom > 1.4) {
          key(ls - 1, last.zoom, last.cx, last.cy, "smooth");
          framed(ls, wide.from, 0.5, wide.y, "cut", []);
        }
        const react = hasPerformers && le - ls >= f(1.8) ? reactionHighlightAct(acts, line.karakter) : undefined;
        const reactor = react ? tracks.get(react.karakter) : undefined;
        if (reactor) {
          const midFrame = Math.min(le - f(0.4), ls + Math.max(f(0.6), Math.round((le - ls) * (react!.at ?? 0.5))));
          if (midFrame > ls + 2) framed(midFrame, wide.to, drift, wide.y, "smooth", []);
          framed(le, 1.38, reactor.x, faceOf(react!.karakter), "smooth", [react!.karakter]);
        } else {
          framed(le, wide.to, drift, wide.y, "smooth", []);
        }
        prevSpeaker = undefined;
        // A line acted out above keeps its acts; the rest of a silent scene follows its mood.
        if (silentScene) {
          const acting = new Set(acts.flatMap((a) => tracks.get(a.karakter) ?? []));
          for (const tr of actors) {
            if (acting.has(tr)) continue;
            if (line.duygu !== tr.lastFace) {
              tr.faces.push({ start: ls + f(0.2), emotion: line.duygu });
              tr.lastFace = line.duygu;
            }
          }
          const finale = si === episode.sahneler.length - 1 && idx === lines.length - 1;
          if (finale || (le - ls >= f(1.6) && !acting.size)) {
            const [actorId, actor] = actorEntries[acted % actorEntries.length]!;
            const arch = castArchetypes.get(actorId);
            const pool = arch ? ARCHETYPE_GESTURES[arch].silent : SILENT_ACTS;
            actor.gestures.push({ gesture: finale ? "el_salla" : pool[acted % pool.length]!, start: ls + f(0.3), end: Math.max(ls + f(1.2), le - f(0.2)) });
            acted++;
          }
        }
      }
      if (line.sfx === "top_atisi") shakes.push({ start: ls, end: ls + f(0.7), amplitude: 26 });

      captions.push(...captionPages(lt, fps, line.vurgu ?? [], line.metin));
    });

    // Who a Short's window holds while no one speaks (owner, 2 Nov 2026: it centred between two characters and cut
    // both): the episode's lead when on stage, else the scene's first speaker on stage, else whoever stands there.
    const shotLead = lead && tracks.has(lead) ? lead : (lines.find((l) => tracks.has(l.speaker))?.speaker ?? [...tracks.keys()][0]);
    // A Short opens on a character within HOOK_S (owner, 2 Nov 2026: the Caesar Short began with six seconds of the
    // narrator over a pirate standing still): when no one speaks or moves by then, the lead acts the first line out.
    if (vertical && si === 0 && shotLead) {
      const hook = f(HOOK_S);
      const t = tracks.get(shotLead)!;
      const early = (xs: readonly { start: number }[]) => xs.some((x) => x.start <= hook);
      const busy = [...tracks.values()].some((x) => early(x.speaking)) || [...talks.values()].some((x) => early(x.speaking)) || early(t.gestures) || early(t.moves);
      if (!busy) {
        const mood = lines[0] ? scene.satirlar[lines[0].lineIndex]!.duygu : "notr";
        const towardX = nearestOther(tracks, shotLead)?.x;
        t.gestures.push({ gesture: HOOK_GESTURE[mood] ?? "isaret_et", start: f(0.15), end: f(1.9), ...(towardX !== undefined ? { toward: sideOf(slots.get(shotLead)!.x, towardX) } : {}) });
        t.effects.push({ effect: "unlem", start: f(0.15), end: f(1.4) });
        t.faces.push({ start: f(0.15), emotion: mood === "notr" ? "saskin" : mood });
      }
    }

    // A lone character over a map looks and points at each loss and each shot as it happens, not ahead at nothing:
    // they turn to it, point, and a loss startles them (the map's own events, as actionAt reads them).
    if (geo && tracks.size === 1) {
      const [loneId, lt] = [...tracks.entries()][0]!;
      if (!slots.get(loneId)?.mount) {
        const events = (geo.vehicles ?? []).flatMap((v) => [v.lossStart !== undefined ? { at: v.lossStart, loss: true } : undefined, v.fireStart !== undefined ? { at: v.fireStart, loss: false } : undefined, ...(v.legs ?? []).map((l) => (l.fireStart !== undefined ? { at: l.fireStart, loss: false } : undefined))]).filter((e): e is { at: number; loss: boolean } => !!e).sort((a, b) => a.at - b.at);
        for (const e of events) {
          const marks = actionAt(geo, e.at, MW, MH);
          if (!marks.length || e.at >= duration - 2) continue;
          const toward = sideOf(lt.x, marks.reduce((a, m) => a + m.x, 0) / marks.length / MW);
          const end = Math.min(duration - 1, e.at + f(1.4));
          // The event takes the hands from whatever gesture is running: that one stops where this one starts.
          lt.gestures = lt.gestures.filter((g) => !(g.start >= e.at && g.start < end)).map((g) => (g.start < e.at && g.end > e.at ? { ...g, end: e.at } : g));
          lt.turns.push({ frame: e.at, facing: toward });
          lt.facing = toward;
          lt.gestures.push({ gesture: "isaret_et", start: e.at, end, toward });
          if (e.loss) lt.faces.push({ start: e.at, emotion: "saskin" });
        }
        lt.turns.sort((a, b) => a.frame - b.frame);
        lt.faces.sort((a, b) => a.start - b.start);
      }
    }

    // Scene camera cues from the script (seconds from the scene start).
    for (const cue of scene.kamera ?? []) {
      const at = f(cue.t);
      const tgt = cue.hedef ? tracks.get(cue.hedef) : undefined;
      if (cue.tip === "shake") shakes.push({ start: at, end: at + f(0.6), amplitude: 18 });
      else if (cue.tip === "zoom" && tgt) key(at, 1.7, tgt.x, faceOf(cue.hedef!), "snap");
      else if (cue.tip === "pan" && tgt) key(at, 1.2, tgt.x, 0.5, "smooth");
      else if (cue.tip === "cut") {
        key(at, 1.0, 0.5, 0.5, "cut");
        keptCuts.add(Math.max(0, Math.min(duration - 1, at)));
      }
    }

    // A Short has no full-screen word or chapter card: a second and a half of black in a 40-second feed video is a
    // swipe away (owner review, 3 Nov 2026, the Caesar Short's "PAYBACK").
    const titleCards: V3TitleCard[] = (scene.yazi_karti ?? []).filter((c) => !vertical || (c.stil !== "kelime" && c.stil !== "bolum")).map((c) => {
      const anchor = lines[Math.min(c.satir ?? 0, lines.length - 1)];
      const at = anchor ? Math.max(0, local(anchor.start) - (c.stil === "bolum" ? f(0.2) : 0)) : 0;
      // A card on the scene's opening line opens with the scene: the set no longer flashes for a few frames before it.
      const s = at <= f(0.6) ? 0 : at;
      // The parchment chapter card unrolls and rolls up again: it needs a little longer than a plain card.
      const len = c.stil === "kelime" ? f(1.3) : c.stil === "bolum" ? f(3) : f(2.8);
      return { text: c.metin, ...(c.alt_metin ? { subtext: c.alt_metin } : {}), start: s, end: Math.min(duration - 1, s + len), style: c.stil };
    });

    const mapArrows = (geo ? [] : (scene.harita?.oklar ?? [])).map((o, i) => ({
      points: o.noktalar.map(([x, y]) => ({ x, y })),
      start: f(0.5 + i * 1.3),
      end: f(1.7 + i * 1.3),
      color: o.renk ?? "#e0283c",
      ...(o.etiket ? { label: o.etiket } : {}),
    }));

    const infoCards = infoCardsOf(scene, lines.map((lt) => ({ lineIndex: lt.lineIndex, start: local(lt.start), end: local(lt.end) })), fps, duration, geo ? mapPictureFrom(geo.camera, fps) : undefined);

    const props: V3Prop[] = (scene.dekor ?? []).map((d) => ({ kind: d.tur, x: d.x, depth: d.derinlik ?? 0.3, ...(d.olcek ? { scale: d.olcek } : {}), ...(d.ters ? { flip: true } : {}) }));
    for (const s of slots.values()) if (s.seated && !props.some((p) => p.kind === "taht" && Math.abs(p.x - s.x) < 0.08)) props.push({ kind: "taht", x: s.x, depth: s.depth + 0.02, scale: 1.3 });

    const performers: V3Performer[] = [...tracks.entries()].map(([id, t]) => {
      const s = slots.get(id)!;
      const faces = dedupeByStart(t.faces);
      return {
        castId: id,
        x: firstMoveIsEntry.has(id) ? t.initialX : s.x,
        depth: s.depth,
        facing: s.facing,
        ...(s.seated ? { seated: true } : {}),
        ...(s.mount ? { mount: s.mount } : {}),
        moves: t.moves,
        gestures: t.gestures,
        faces,
        visemes: t.visemes.sort((a, b) => a.frame - b.frame),
        effects: t.effects,
        speaking: t.speaking,
        turns: t.turns,
        ...(falls.has(id) ? { falls: falls.get(id)! } : {}),
      };
    });

    // A Short's first picture is there from its first frame (owner, 23 Nov 2026: Knowledgia's weakest Shorts opened on
    // black): its first scene always comes in on a cut.
    const transitionIn: V3Transition = input.short && si === 0 ? "kes" : (scene.gecis ?? autoTransition(si > 0 ? episode.sahneler[si - 1] : undefined, scene, input.transitions));
    const period = input.inserts?.[si];
    // On a living set the moment itself is on screen (owner, 22 Oct 2026; the quality brain's story score on the
    // benchmark): no cutaway while anyone moves on stage — the legion wading the Rubicon was hidden behind an
    // engraving — nor over the scene's first line, which shows where and when we are.
    const living = input.backgrounds[si]?.kind === "drawn";
    const moving = (from: number, to: number) => extras.some((e) => e.move && e.move.start < to && e.move.end > from) || performers.some((p) => p.moves.some((m) => m.start < to && m.end > from));
    const firstLine = lines[0];
    // On a map the picture comes once, over its marked line (owner, 23 Oct 2026: pictures of the moment between the map
    // narration); the map stays the scene.
    // A marked line a character says from their badge stays theirs (the Waterloo Short, 6 Nov 2026: Blücher's
    // "fashionably late" quip played over Wellington's portrait): the picture goes over the nearest narrator line.
    const markedLine = geo && scene.ara_goruntu_satir !== undefined ? lines.find((l) => l.lineIndex === scene.ara_goruntu_satir) : undefined;
    const marked = markedLine && visibleIds.has(markedLine.speaker) ? ([...lines].filter((l) => !visibleIds.has(l.speaker)).sort((a, b) => Math.abs(a.lineIndex - markedLine.lineIndex) - Math.abs(b.lineIndex - markedLine.lineIndex) || a.lineIndex - b.lineIndex)[0] ?? markedLine) : markedLine;
    // The picture waits until the map has been seen (mapPictureFrom; the Baghdad Short, 13 Nov 2026: each map showed for
    // half a second) and stays inside its line; a line too short for both keeps the map. A picture that is itself a map
    // never covers one (isMapPicture).
    const seenFrom = geo ? mapPictureFrom(geo.camera, fps) : 0;
    const mapWindow = marked ? [{ start: Math.max(seenFrom, local(marked.start) + f(0.2)), end: Math.min(duration - f(0.3), local(marked.end) + f(0.25), Math.max(seenFrom, local(marked.start)) + f(MAP_INSERT_S)) }].filter((w) => w.end - w.start >= f(1.5)) : [];
    const ownQuery = scene.arka_plan_sorgusu;
    const ownIsMap = Boolean(geo && period && isMapPicture(period.caption, period.designed ? (ownQuery?.an?.trim() || ownQuery?.en) : undefined));
    const own: V3Insert[] = period && geo && ownIsMap
      ? []
      : period && geo
      ? mapWindow.map((w) => ({ src: period.src, ...w, kenBurns: { fromZoom: 1.03, toZoom: 1.15, fromX: 0.02, toX: -0.02 }, ...(period.caption ? { caption: period.caption } : {}), ...(period.video ? { video: true } : {}) }))
      : period
      ? insertWindows(lines.map((lt) => ({ start: local(lt.start), end: local(lt.end), onScreen: visibleIds.has(lt.speaker) || (vertical && !period.designed && actedLines.has(lt.lineIndex)) || (living && (lt === firstLine || moving(local(lt.start), local(lt.end)))) })), duration, fps, tracks.size > 0).map((w, i) => ({
          src: period.src,
          ...w,
          // Alternate push-in and pull-out so two cutaways to the same picture do not look like a repeat.
          kenBurns: i % 2 === 0 ? { fromZoom: 1.03, toZoom: 1.17, fromX: 0.02, toX: -0.02 } : { fromZoom: 1.18, toZoom: 1.04, fromX: -0.02, toX: 0.02 },
          ...(period.caption ? { caption: period.caption } : {}),
          ...(period.video ? { video: true } : {}),
        }))
      : [];
    const inserts = photo
      ? photoSequence(period, input.pictures?.[si] ?? [], (i) => lines.find((l) => l.lineIndex === i), local, duration, fps)
      : closeInsertTail(withPictures(
          own,
          (input.pictures?.[si] ?? []).filter((p) => !geo || !isMapPicture(p.caption, DESIGNED_CAPTIONS.includes(p.caption ?? "") ? (scene.gorseller?.find((g) => g.satir === p.satir)?.an?.trim() || scene.gorseller?.find((g) => g.satir === p.satir)?.en) : undefined)),
          (i) => lines.find((l) => l.lineIndex === i),
          local,
          duration,
          fps,
          geo ? MAP_INSERT_S : PICTURE_INSERT_S,
          seenFrom,
        ), duration, fps, lines.map((l) => local(l.start)));
    const strips = stripsOf(scene, lines, local, duration, fps);
    // A card on a drawn set gets its category's own ground; one over a picture of the topic keeps that picture (cardBackdropFor).
    const cards = infoCards.map((c) => {
      const backdrop = cardBackdropFor({ background: input.backgrounds[si]!, inserts, ...(geo ? { geoMap: geo } : {}) }, c, input.cardBackdrop);
      return backdrop === "scene" ? c : { ...c, backdrop };
    });
    lastStage = stagePlace !== undefined && tracks.size ? { place: stagePlace, sides: new Map([...tracks].map(([id, t]) => [id, { x: t.x, facing: t.facing }])) } : undefined;
    const sceneBeat = input.musicBeats?.get(si) ?? sceneBeatGrid(scene);
    shots.push({
      id: scene.id,
      sceneId: scene.id,
      start,
      duration,
      background: input.backgrounds[si]!,
      performers,
      props,
      camera: geo
        ? ((c) => (input.short ? mapPulse(c, duration, fps) : c))(mapShotCamera(fillTempo(mapGlides(normalizeCamera(camera), fps), shotEventFrames(performers, titleCards, []), duration, fps)))
        : ((cam) => (input.short && !photo && si === episode.sahneler.length - 1 ? withOpeningBeats(cam, performers, inserts, duration, duration, fps, shotLead, Math.max(0, duration - f(CLOSING_TEMPO_S)), sceneBeat) : cam))(((cam) => (input.short && !photo && start < f(OPENING_TEMPO_S) ? withOpeningBeats(cam, performers, inserts, duration, f(OPENING_TEMPO_S) - start, fps, shotLead, 0, sceneBeat) : cam))(
            fillTempo(noShortShots(noOpeningFlash(normalizeCamera(camera), fps), duration, fps, keptCuts, inserts), shotEventFrames(performers, titleCards, []), duration, fps, 5, sceneBeat),
          )).map((k) => (vertical && k.zoom > VERTICAL_MAX_ZOOM ? { ...k, ...clampCam(VERTICAL_MAX_ZOOM, k.cx, k.cy) } : k)),
      shakes,
      titleCards,
      mapArrows,
      transitionIn,
      dramatized: lines.some((l) => visibleIds.has(l.speaker)),
      ...(shotLead ? { lead: shotLead } : {}),
      ...(focus.length ? { focus } : {}),
      bubbles: settleBubbles(bubbles, duration),
      nameTags,
      inserts,
      extras,
      ...(cards.length ? { infoCards: cards } : {}),
      ...(strips.length ? { strips } : {}),
      ...(geo ? { geoMap: talks.size ? { ...geo, badges: (geo.badges ?? []).map((b) => withTalk(b, talks.get(b.castId))) } : geo } : {}),
      // A native vertical Short's map is laid out on its own tall stage (ShotView fits it to the frame).
      ...(geo && input.mapStage ? { stage: { width: MW, height: MH } } : {}),
    });
  });

  // The opening cover (owner, 20 Oct 2026): the episode title over the first scene's period picture (or its set or
  // map) before anyone speaks; and a subscribe end card over the closing seconds, under the narrator's invitation.
  const intro = timeline.intro ?? 0;
  const first = shots[0];
  if (intro > 0 && first && first.start > 0) {
    const period = input.inserts?.[0];
    shots.unshift({
      id: "kapak",
      sceneId: "kapak",
      start: 0,
      duration: first.start,
      background: period ? { src: period.src, kind: "archival", kenBurns: { fromZoom: 1.02, toZoom: 1.12, fromX: 0.01, toX: -0.01 } } : { ...first.background, kenBurns: { fromZoom: 1, toZoom: 1.08, fromX: 0, toX: 0 } },
      performers: [],
      props: [],
      camera: [{ frame: 0, zoom: 1, cx: 0.5, cy: 0.5 }],
      shakes: [],
      // A series episode carries its series and number on the cover ("Fatih 06 · 1453").
      titleCards: [{ text: episode.baslik, subtext: episode.dizi ? `${episode.dizi.ad} ${String(episode.dizi.no).padStart(2, "0")} · ${episode.donem}` : episode.donem, start: 0, end: first.start, style: "kapak" }],
      mapArrows: [],
      transitionIn: "kes",
      dramatized: false,
      ...(first.geoMap && !period ? { geoMap: { ...first.geoMap, territories: [], armies: [], arrows: [], strength: undefined, flags: undefined, fires: undefined, glows: undefined, dates: undefined, ...(first.geoMap.badges ? { badges: first.geoMap.badges.map((b) => ({ ...b, talk: undefined, crossed: undefined })) } : {}) } } : {}),
    });
  }
  const last = shots[shots.length - 1];
  if (last && input.endCard !== false) {
    const len = Math.min(last.duration, f(5));
    const en = input.language === "en";
    shots[shots.length - 1] = { ...last, titleCards: [...last.titleCards, { text: en ? "SUBSCRIBE" : "ABONE OL", subtext: en ? "Thanks for watching!" : "İzlediğin için teşekkürler!", start: last.duration - len, end: last.duration, style: "abone" }] };
  }

  return {
    version: 1,
    episodeId: episode.id,
    title: episode.baslik,
    fps,
    width: input.output?.width ?? input.width,
    height: input.output?.height ?? input.height,
    ...(input.output ? { stage: { width: input.width, height: input.height } } : {}),
    ...(input.output && input.mapStage ? { shortsView: "butun" as const, ...(input.question?.trim() ? { question: input.question.trim() } : {}) } : {}),
    durationInFrames: f(timeline.duration),
    cast: input.cast,
    accessories: input.accessories,
    shots,
    captions,
    showCaptions: input.showCaptions,
    ...(input.language ? { language: input.language } : {}),
    ...(input.audio ? { audio: input.audio } : {}),
    layoutProbe: layoutProbeFor(episode.id, fps),
  };
}

/** Every episode render measures its boxes every half second into `out/Episode/yerlesim-<episode>` (LayoutProbe). */
export function layoutProbeFor(episodeId: string, fps: number): NonNullable<V3RenderPlan["layoutProbe"]> {
  return { every: Math.max(1, Math.round(fps / 2)), dir: `yerlesim-${episodeId.replace(/[^0-9a-zA-Z_-]+/g, "-").slice(0, 60)}` };
}

/**
 * The video's hook as the plan shows it: the first character line ("replik") or move ("hareket") of the opening shot
 * (after the cover, if any), in seconds from the video's start; undefined when the opening shot has no character at all.
 * A Short needs it within HOOK_S (owner, 2 Nov 2026).
 */
/**
 * Why a Short's first frames would be empty or black, or undefined when its picture is there from frame 0 (owner, 23 Nov
 * 2026, after Knowledgia's Shorts: the two least watched of its 52 opened on black, mid-story — "siyah açılış hata
 * sayılır"): an opening cover, a transition into the first shot (it comes in over nothing), or a full-screen card over
 * its first frame.
 */
export function blankOpening(plan: Pick<V3RenderPlan, "shots">): string | undefined {
  const first = plan.shots[0];
  if (!first) return "çekim yok";
  if (first.id === "kapak") return "kapakla açılıyor";
  if (first.transitionIn !== "kes") return `ilk çekim geçişle (${first.transitionIn}) giriyor — ilk kareler boş`;
  const card = first.titleCards.find((c) => c.start <= 0 && (c.style === "kelime" || c.style === "bolum"));
  return card ? `ilk karede tam ekran kart ("${card.text.slice(0, 40)}")` : undefined;
}

export function openingHook(plan: Pick<V3RenderPlan, "fps" | "shots">): { at: number; kind: "replik" | "hareket"; castId: string } | undefined {
  const shot = plan.shots.find((s) => s.id !== "kapak");
  if (!shot) return undefined;
  const marks: { frame: number; kind: "replik" | "hareket"; castId: string }[] = [];
  for (const p of shot.performers) {
    for (const s of p.speaking) marks.push({ frame: s.start, kind: "replik", castId: p.castId });
    for (const g of [...p.gestures, ...p.moves]) marks.push({ frame: g.start, kind: "hareket", castId: p.castId });
  }
  for (const b of shot.geoMap?.badges ?? []) for (const s of b.talk?.speaking ?? []) marks.push({ frame: s.start, kind: "replik", castId: b.castId });
  const first = marks.sort((a, b) => a.frame - b.frame || (a.kind === "replik" ? -1 : 1))[0];
  return first ? { at: (shot.start + first.frame) / plan.fps, kind: first.kind, castId: first.castId } : undefined;
}

function nearestOther<T extends { x: number }>(tracks: ReadonlyMap<string, T>, id: string): T | undefined {
  const me = tracks.get(id);
  if (!me) return undefined;
  let best: T | undefined;
  for (const [other, t] of tracks) {
    if (other === id) continue;
    if (!best || Math.abs(t.x - me.x) < Math.abs(best.x - me.x)) best = t;
  }
  return best;
}

function nearestOtherId<T extends { x: number }>(tracks: ReadonlyMap<string, T>, id: string): string | undefined {
  const me = tracks.get(id);
  if (!me) return undefined;
  let best: string | undefined;
  for (const [other, t] of tracks) {
    if (other !== id && (best === undefined || Math.abs(t.x - me.x) < Math.abs(tracks.get(best)!.x - me.x))) best = other;
  }
  return best;
}

/** A badge with what its character says on the map, in frame order. */
function withTalk(b: V3MapBadge, talk: NonNullable<V3MapBadge["talk"]> | undefined): V3MapBadge {
  return talk ? { ...b, talk: { speaking: talk.speaking, visemes: [...talk.visemes].sort((x, y) => x.frame - y.frame), faces: dedupeByStart(talk.faces) } } : b;
}

/** One bubble on screen at a time: each one ends before the next begins. */
export function settleBubbles(bubbles: readonly V3Bubble[], duration: number): V3Bubble[] {
  const sorted = [...bubbles].sort((a, b) => a.start - b.start);
  return sorted
    .map((b, i) => ({ ...b, end: Math.min(b.end, duration, sorted[i + 1] ? sorted[i + 1]!.start - 1 : Infinity) }))
    .filter((b) => b.end - b.start >= 8);
}

function dedupeByStart<T extends { start: number }>(items: readonly T[]): T[] {
  const sorted = [...items].sort((a, b) => a.start - b.start);
  const out: T[] = [];
  for (const item of sorted) {
    if (out.length && out[out.length - 1]!.start === item.start) out[out.length - 1] = item;
    else out.push(item);
  }
  return out;
}

/** Frames inside a shot where the picture visibly changes: its start, cards, gestures, expressions, walks, effects, camera keys. */
export function shotEventFrames(
  performers: readonly Pick<V3Performer, "gestures" | "faces" | "moves" | "effects">[],
  titleCards: readonly { readonly start: number }[],
  camera: readonly V3CameraKey[],
): number[] {
  const t = [0, ...titleCards.map((c) => c.start), ...camera.map((k) => k.frame)];
  for (const p of performers) t.push(...p.gestures.map((g) => g.start), ...p.faces.map((x) => x.start), ...p.moves.map((m) => m.start), ...p.effects.map((e) => e.start));
  return [...new Set(t)].sort((a, b) => a - b);
}

/** Events closer than this count as one: a gesture and the expression it starts with are one beat. */
export const EVENT_CLUSTER_S = 0.4;

/** Event times collapsed into beats (see EVENT_CLUSTER_S), in frames. */
export function beats(frames: readonly number[], fps: number): number[] {
  const out: number[] = [];
  for (const f of [...frames].sort((a, b) => a - b)) if (!out.length || f - out[out.length - 1]! > EVENT_CLUSTER_S * fps) out.push(f);
  return out;
}

function cameraAtFrame(keys: readonly V3CameraKey[], frame: number): { zoom: number; cx: number; cy: number } {
  const next = keys.findIndex((k) => k.frame > frame);
  const a = keys[next < 0 ? keys.length - 1 : Math.max(0, next - 1)];
  const b = next < 0 ? undefined : keys[next];
  if (!a) return { zoom: 1, cx: 0.5, cy: 0.5 };
  if (!b || b.frame <= a.frame || b.frame <= frame) return { zoom: a.zoom, cx: a.cx, cy: a.cy };
  const u = (frame - a.frame) / (b.frame - a.frame);
  return { zoom: a.zoom + (b.zoom - a.zoom) * u, cx: a.cx + (b.cx - a.cx) * u, cy: a.cy + (b.cy - a.cy) * u };
}

/**
 * A map shot keeps a quarter of the scene camera's push and drift: the map's own camera moves between regions, and a
 * 14–20% push on every narrator line cut the states at the edge and their names off the picture (map still, 21 Oct
 * 2026: "Kingdom of Hungary" ran off the top, "Mamluk Sultanate" off the bottom). At most ~5% stays, the picture
 * still breathes.
 */
export function mapShotCamera(camera: readonly V3CameraKey[]): V3CameraKey[] {
  return camera.map((c) => ({ ...c, zoom: Math.round((1 + (c.zoom - 1) * 0.25) * 1000) / 1000, cx: 0.5 + (c.cx - 0.5) * 0.25, cy: 0.5 + (c.cy - 0.5) * 0.25 }));
}

/**
 * A Short's map never stands still (owner, 23 Nov 2026, "bütün planları uygula", after Knowledgia's Shorts: one map for
 * the whole minute with almost no cut — 0 to 7 in 60 s — yet the picture moves every 1–3 s, pushing in and pulling back):
 * every MAP_PULSE_S the shot's camera over the map glides MAP_PULSE_MOVE_S in by MAP_PULSE_ZOOM, or back out, and holds
 * in between; on top of the camera it had (its own keys keep their place and ease). Never a shot camera above 2.2.
 */
export const MAP_PULSE_S = 3;
export const MAP_PULSE_MOVE_S = 0.8;
export const MAP_PULSE_ZOOM = 1.2;
export function mapPulse(camera: readonly V3CameraKey[], duration: number, fps: number): V3CameraKey[] {
  const step = Math.round(MAP_PULSE_S * fps);
  const move = Math.round(MAP_PULSE_MOVE_S * fps);
  // The pulse's own factor at a frame: 1 or MAP_PULSE_ZOOM, gliding over `move` frames before each pulse frame.
  const factor = (frame: number) => {
    const k = Math.floor((frame + move) / step);
    const into = frame - (k * step - move);
    const now = k % 2 === 1 ? MAP_PULSE_ZOOM : 1;
    const before = k % 2 === 1 ? 1 : MAP_PULSE_ZOOM;
    if (k < 1) return 1;
    if (into >= move) return now;
    const t = into / Math.max(1, move);
    return before + (now - before) * (t * t * (3 - 2 * t));
  };
  const frames = new Set<number>([0, ...camera.map((k) => k.frame)]);
  for (let f = step; f < duration - 1; f += step) {
    if (f - move > 0) frames.add(f - move);
    frames.add(Math.min(duration - 1, f));
  }
  const own = new Map(camera.map((k) => [k.frame, k] as const));
  return [...frames].sort((a, b) => a - b).map((frame) => {
    const at = cameraAtFrame(camera, frame);
    const ease = own.get(frame)?.ease ?? "smooth";
    return { frame, ...clampCam(Math.min(2.2, Math.round(at.zoom * factor(frame) * 1000) / 1000), at.cx, at.cy), ease };
  });
}

/**
 * Tempo: no stretch longer than `maxGapS` without a visible beat. Long stretches (one long narration over a set)
 * get gentle 5% camera pushes at even spacing, so the picture keeps moving like a filmed shot.
 */
export function fillTempo(camera: readonly V3CameraKey[], events: readonly number[], duration: number, fps: number, maxGapS = 5, musicBeat?: BeatGrid): V3CameraKey[] {
  const all = beats([...events, ...camera.map((k) => k.frame), duration], fps);
  const maxGap = Math.round(maxGapS * fps);
  const hold = Math.round(OPENING_HOLD_S * fps);
  const added: V3CameraKey[] = [];
  for (let i = 1; i < all.length; i++) {
    const startF = all[i - 1]!;
    const endF = all[i]!;
    const gap = endF - startF;
    const n = Math.ceil(gap / maxGap) - 1;
    let prev = startF;
    for (let k = 1; k <= n; k++) {
      const ideal = Math.round(startF + (gap * k) / (n + 1));
      const rem = n - k + 1;
      const frame = musicBeat
        ? snapFrameToBeat(ideal, fps, musicBeat, {
            min: Math.max(prev + hold, endF - maxGap * rem),
            max: Math.min(prev + maxGap, endF - hold * rem),
          })
        : ideal;
      const at = cameraAtFrame(camera, frame);
      added.push({ frame, zoom: Math.min(2.2, at.zoom * 1.05), cx: at.cx, cy: at.cy, ease: "smooth" });
      prev = frame;
    }
  }
  return added.length ? normalizeCamera([...camera, ...added]) : [...camera];
}

/** A shot's opening frame that a cut replaces this soon is never seen as its own shot (seconds). */
export const OPENING_HOLD_S = 1.5;

/**
 * No flash of the opening frame (owner, 13 Nov 2026, Siege of Baghdad Short: "1:34–1:36'da yine yakın çekimi yarım
 * saniye gözüküp geçiyor"): every stage scene opened on the whole set for 9 frames, then cut to its first speaker as
 * the line began. A cut sooner than OPENING_HOLD_S after the start becomes the shot's opening: the camera starts
 * there and the keys before it are dropped (the transition in still shows the new set).
 */
export function noOpeningFlash(keys: readonly V3CameraKey[], fps: number): V3CameraKey[] {
  const cut = keys.find((k) => k.ease === "cut" && k.frame > 0);
  if (!cut || cut.frame >= OPENING_HOLD_S * fps) return [...keys];
  return [{ ...cut, frame: 0, ease: "smooth" }, ...keys.filter((k) => k.frame > cut.frame)];
}

/**
 * No shot shorter than OPENING_HOLD_S inside a stage scene either (owner, 13 Nov 2026, Siege of Baghdad Short: "1.5
 * saniyeden kısa çekim olmasın"; a one-word reply cut to its speaker and back within a second): a cut whose shot the next
 * cut (or the scene's end) replaces that soon is dropped with the keys of its shot, so the shot before it holds on —
 * a listener's reaction instead of a flash. Cuts in `keep` (the wide shot over a march, the writer's own cut cue) stay;
 * an opening shot cut that soon becomes the opening (noOpeningFlash).
 *
 * A cut within OPENING_HOLD_S of a cutaway's edge is hidden under the picture (owner, 23 Nov 2026, the Stalingrad
 * 19-minute's s5-payoff: the picture ended, one frame of the old view, then the cut — 0.03 s): the cut moves to the
 * edge, so the new view is there when the picture goes and nothing flashes between them.
 */
export function noShortShots(keys: readonly V3CameraKey[], duration: number, fps: number, keep: ReadonlySet<number> = new Set(), inserts: readonly Pick<V3Insert, "start" | "end">[] = []): V3CameraKey[] {
  const hold = Math.round(OPENING_HOLD_S * fps);
  const edges = inserts.flatMap((w) => [w.start, w.end]).filter((e) => e > 0 && e < duration);
  const cutAt = new Map<number, V3CameraKey>();
  const snapped = keys.map((k) => {
    if (k.ease !== "cut" || k.frame <= 0 || keep.has(k.frame)) return k;
    const edge = edges.filter((e) => Math.abs(e - k.frame) < hold).sort((a, b) => Math.abs(a - k.frame) - Math.abs(b - k.frame))[0];
    if (edge === undefined || edge === k.frame) return k;
    const moved = { ...k, frame: edge };
    cutAt.set(edge, moved);
    return moved;
  });
  // A cut wins over another key at the edge it moved to (normalizeCamera keeps the later instruction, which may be a
  // smooth key written after it): the view must change exactly when the picture goes.
  let out = normalizeCamera(snapped).map((k) => (k.ease !== "cut" && cutAt.has(k.frame) ? cutAt.get(k.frame)! : k));
  for (let guard = 0; guard <= keys.length; guard++) {
    const cuts = out.flatMap((k, i) => (k.ease === "cut" && k.frame > 0 ? [i] : []));
    const first = cuts[0] !== undefined ? out[cuts[0]]! : undefined;
    if (first && first.frame < hold && !keep.has(first.frame)) {
      out = noOpeningFlash(out, fps);
      continue;
    }
    const endOf = (j: number) => (j + 1 < cuts.length ? out[cuts[j + 1]!]!.frame : duration);
    const j = cuts.findIndex((i, n) => endOf(n) - out[i]!.frame < hold && !keep.has(out[i]!.frame));
    if (j < 0) break;
    const [from, to] = [cuts[j]!, endOf(j)];
    out = out.filter((k, i) => i < from || k.frame >= to);
  }
  return out;
}

/** A map shot's camera move instead of a cut takes at least this long (seconds). */
export const MAP_GLIDE_S = 1;

/**
 * A map shot never cuts (the Baghdad Short, 13 Nov 2026: a lone character over a map got the stage's speaker cuts, a 7–10%
 * zoom and pan jump 0.3 s in and at every switch between the character and the narrator; mapShotCamera only softened
 * them): an opening cut becomes the opening (noOpeningFlash), every later cut a glide of MAP_GLIDE_S into the same view —
 * the keys of the glide's stretch before it are dropped, so it starts from where the camera was.
 */
export function mapGlides(keys: readonly V3CameraKey[], fps: number): V3CameraKey[] {
  const glide = Math.round(MAP_GLIDE_S * fps);
  const out: V3CameraKey[] = [];
  for (const k of noOpeningFlash(keys, fps)) {
    if (k.ease !== "cut" || k.frame <= 0) {
      out.push(k);
      continue;
    }
    while (out.length > 1 && out[out.length - 1]!.frame > k.frame - glide) out.pop();
    out.push({ ...k, ease: "smooth" });
  }
  return out;
}

/**
 * The plan's shots shorter than OPENING_HOLD_S (owner, 13 Nov 2026: "scan the whole video for < 1.5 s shots"): within each
 * shot the picture changes at a camera cut, where a cutaway begins or ends, and at the shot's own start and end; a camera
 * cut under a cutaway is not seen. Each stretch between two such changes shorter than `minS` is listed: where it starts
 * (seconds, on the video's clock), how long it is, and what bounds it.
 */
export function shortShots(plan: Pick<V3RenderPlan, "fps" | "shots">, minS = OPENING_HOLD_S): { shot: string; at: number; lengthS: number; what: string }[] {
  const min = Math.round(minS * plan.fps);
  const out: { shot: string; at: number; lengthS: number; what: string }[] = [];
  for (const s of plan.shots) {
    const inserts = s.inserts ?? [];
    const marks = new Map<number, string>([[0, "sahne başı"], [s.duration, "sahne sonu"]]);
    const mark = (f: number, what: string) => {
      if (f > 0 && f < s.duration && !marks.has(f)) marks.set(f, what);
    };
    for (const w of inserts) {
      mark(w.start, "ara görüntü girişi");
      mark(w.end, "ara görüntü çıkışı");
    }
    for (const k of s.camera) if (k.ease === "cut" && !inserts.some((w) => k.frame > w.start && k.frame < w.end)) mark(k.frame, "kamera kesmesi");
    const at = [...marks.keys()].sort((a, b) => a - b);
    for (let i = 1; i < at.length; i++) {
      const len = at[i]! - at[i - 1]!;
      if (len > 0 && len < min) out.push({ shot: s.id, at: Math.round(((s.start + at[i - 1]!) / plan.fps) * 10) / 10, lengthS: Math.round((len / plan.fps) * 100) / 100, what: `${marks.get(at[i - 1]!)} → ${marks.get(at[i]!)}` });
    }
  }
  return out;
}

/**
 * A Short's opening tempo (owner, 23 Nov 2026, "diğer önerileri de kabul ediyorum"; the Lake Trasimene Short measured
 * one picture cut every 29 s against the 39 studied reference videos' one about every 7 s, and its viewers left in the
 * first seconds): in the first OPENING_TEMPO_S of a Short the picture changes at least every OPENING_CHANGE_S.
 */
export const OPENING_TEMPO_S = 15;
/**
 * A Short's closing tempo (owner, 27 Nov 2026, the quality standard: "Finali güçlü ve akılda kalıcı yap"; the Iran war
 * Short's last scene held one framing ~12 s under its closing question): the last CLOSING_TEMPO_S of a Short's last stage
 * scene keep the opening's rule, a picture change at least every OPENING_CHANGE_S (withOpeningBeats with `from`).
 */
export const CLOSING_TEMPO_S = 10;
/** 7 s until 23 Nov 2026; 3 s since (owner, "bütün planları uygula": Knowledgia's Shorts change the picture every 1–3 s). */
export const OPENING_CHANGE_S = 3;
/** Where a missing change is put: this long after the last one (a little under OPENING_CHANGE_S). */
export const OPENING_BEAT_S = 2.5;
/** A shot camera's glide over a map is a new picture from this zoom ratio (a Short's mapPulse moves by MAP_PULSE_ZOOM). */
const MAP_PULSE_SEEN = 1.15;
/** A map's camera key moves the picture visibly from this zoom ratio, or from this share of the frame's width. */
const MAP_MOVE_ZOOM = 1.2;
const MAP_MOVE_PAN = 0.12;
/** A beat's framing differs visibly from the camera it cuts from: this much zoom, or this much of the stage sideways. */
const BEAT_ZOOM_STEP = 0.12;
const BEAT_PAN_STEP = 0.08;

/** What the picture-change marks read of a shot. */
type ChangeShot = Pick<V3Shot, "duration" | "camera"> & { readonly inserts?: readonly Pick<V3Insert, "start" | "end">[]; readonly geoMap?: Pick<NonNullable<V3Shot["geoMap"]>, "camera"> };

/**
 * Where a shot's camera visibly changes, in its own frames, the same marks the plan-time "picture cut" counts use
 * (shortShots; ffmpeg's scene filter counts the finished video's): a stage camera cut or snap (a punch-in) not hidden under
 * a cutaway, and on a map each camera key that takes the map to a visibly different view (it glides there from its frame,
 * mapCamera.cameraAt). A smooth drift or a 5% push (fillTempo) is not a change: a viewer does not see a new picture.
 */
export function cameraChangeFrames(shot: ChangeShot, width: number = STAGE_SIZE.width): number[] {
  const inserts = shot.inserts ?? [];
  const seen = (f: number) => f > 0 && f < shot.duration && !inserts.some((w) => f > w.start && f < w.end);
  const out = new Set<number>();
  for (const k of shot.camera) if ((k.ease === "cut" || k.ease === "snap") && seen(k.frame)) out.add(k.frame);
  // On a map the shot camera's push in or pull back (a Short's mapPulse) is a new picture once it has moved this far
  // from where the last change left it — measured across keys, since the map's own keys split a glide into short steps
  // (the Stalingrad Short: no single step reached the ratio and QC said "no camera" on two pulsing maps).
  if (shot.geoMap) {
    let ref = shot.camera[0]?.zoom ?? 1;
    for (const k of shot.camera.slice(1)) {
      if (k.ease === "cut" || k.ease === "snap") {
        ref = k.zoom;
        continue;
      }
      if (Math.max(ref, k.zoom) / Math.max(1e-6, Math.min(ref, k.zoom)) >= MAP_PULSE_SEEN) {
        if (seen(k.frame)) out.add(k.frame);
        ref = k.zoom;
      }
    }
  }
  const keys = shot.geoMap?.camera ?? [];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!, b = keys[i]!;
    const zoomed = Math.max(a.zoom, b.zoom) / Math.max(1e-6, Math.min(a.zoom, b.zoom)) >= MAP_MOVE_ZOOM;
    const panned = Math.hypot(b.x - a.x, b.y - a.y) * Math.min(a.zoom, b.zoom) >= MAP_MOVE_PAN * width;
    if ((zoomed || panned) && seen(b.frame)) out.add(b.frame);
  }
  return [...out].sort((a, b) => a - b);
}

/** Every visible picture change of a shot, in its own frames: its start, its camera changes, each cutaway's start and end. */
export function pictureChangeFrames(shot: ChangeShot, width: number = STAGE_SIZE.width): number[] {
  const marks = new Set<number>([0, ...cameraChangeFrames(shot, width)]);
  for (const w of shot.inserts ?? []) for (const f of [w.start, w.end]) if (f > 0 && f < shot.duration) marks.add(f);
  return [...marks].sort((a, b) => a - b);
}

/**
 * The stretches of a Short's last CLOSING_TEMPO_S without a picture change longer than OPENING_CHANGE_S (seconds on the
 * video's clock): what the closing tempo rule leaves open (a map shot is never cut, so a still map there is reported).
 * The quality gate's ending measure — freezedetect saw no freeze on the Iran war Short while one framing held ~12 s.
 */
export function closingTempoGaps(plan: Pick<V3RenderPlan, "fps" | "shots" | "width" | "stage">): { readonly from: number; readonly to: number; readonly shot: string }[] {
  const total = plan.shots.reduce((m, s) => Math.max(m, s.start + s.duration), 0);
  const from = Math.max(0, total - CLOSING_TEMPO_S * plan.fps);
  const width = plan.stage?.width ?? plan.width;
  const changes = plan.shots.filter((s) => s.start + s.duration > from).flatMap((s) => [s.start, ...pictureChangeFrames(s, s.stage?.width ?? width).map((f) => s.start + f)].map((at) => ({ at, end: s.start + s.duration, shot: s.id })));
  const out: { from: number; to: number; shot: string }[] = [];
  changes.sort((x, y) => x.at - y.at).forEach((c, i) => {
    const start = Math.max(c.at, from);
    const to = Math.min(changes[i + 1]?.at ?? Infinity, c.end, total);
    if (to - start > OPENING_CHANGE_S * plan.fps) out.push({ from: Math.round((start / plan.fps) * 10) / 10, to: Math.round((to / plan.fps) * 10) / 10, shot: c.shot });
  });
  return out;
}

/**
 * The stretches of a plan's first OPENING_TEMPO_S without a picture change longer than OPENING_CHANGE_S (seconds on the
 * video's clock; the last stretch is measured up to OPENING_TEMPO_S): what the opening tempo rule leaves open — a map
 * shot is never cut (mapGlides), so a still map there is reported, not fixed.
 */
export function openingTempoGaps(plan: Pick<V3RenderPlan, "fps" | "shots" | "width" | "stage">): { readonly from: number; readonly to: number; readonly shot: string }[] {
  const horizon = OPENING_TEMPO_S * plan.fps;
  const width = plan.stage?.width ?? plan.width;
  // A native vertical Short's map is measured on its own tall stage (its pans are a share of that width).
  const changes = plan.shots.filter((s) => s.start < horizon).flatMap((s) => pictureChangeFrames(s, s.stage?.width ?? width).map((f) => ({ at: s.start + f, end: s.start + s.duration, shot: s.id })));
  const out: { from: number; to: number; shot: string }[] = [];
  changes.forEach((c, i) => {
    const to = Math.min(changes[i + 1]?.at ?? Infinity, c.end, horizon);
    if (to - c.at > OPENING_CHANGE_S * plan.fps) out.push({ from: Math.round((c.at / plan.fps) * 10) / 10, to: Math.round((to / plan.fps) * 10) / 10, shot: c.shot });
  });
  return out;
}

/**
 * The frames inside one shot where a beat goes so that, up to `horizon` (the shot's own frame where the video's
 * OPENING_TEMPO_S ends), no stretch between two changes is longer than OPENING_CHANGE_S. A beat goes OPENING_BEAT_S after
 * the last change, or halfway when that would leave the next shot shorter than OPENING_HOLD_S; never a shot under it.
 */
export function openingBeats(changes: readonly number[], duration: number, horizon: number, fps: number, from = 0, musicBeat?: BeatGrid): number[] {
  const max = OPENING_CHANGE_S * fps, step = Math.round(OPENING_BEAT_S * fps), hold = Math.round(OPENING_HOLD_S * fps);
  const marks = [...new Set([...changes, duration])].sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const b = marks[i + 1]!;
    // `from`: only the shot's frames from there on are held to the tempo (a Short's closing, CLOSING_TEMPO_S).
    if (b <= from) continue;
    let t = Math.max(marks[i]!, from - step);
    while (Math.min(b, horizon) - t > max) {
      let beat = t + step;
      if (b - beat < hold) beat = Math.round((t + b) / 2);
      if (beat - t < hold || b - beat < hold) break;
      if (musicBeat) {
        beat = snapFrameToBeat(beat, fps, musicBeat, { min: Math.max(t + hold, from), max: Math.min(Math.round(t + max), b - hold) });
      }
      out.push(beat);
      t = beat;
    }
  }
  return out;
}

/** Where a performer stands at a frame (its walks, from the plan's own move events); undefined while off the stage. */
function standsAt(p: Pick<V3Performer, "x" | "moves">, frame: number): number | undefined {
  let x = p.x;
  for (const m of [...p.moves].sort((a, b) => a.start - b.start)) {
    if (frame >= m.end) x = m.toX;
    else if (frame >= m.start) x = m.fromX + ((m.toX - m.fromX) * (frame - m.start)) / Math.max(1, m.end - m.start);
  }
  return x > 0 && x < 1 ? x : undefined;
}

/**
 * A stage shot's camera with the opening's beats (openingBeats) cut in: the picture holds up to the beat, then cuts to a
 * visibly different framing — a close shot of who speaks then (else the shot's lead) when the camera is wide, the whole
 * cast when it is close, a push in or out on an empty set — framed so nobody is cut at the edge (cleanFrame). Nobody is
 * framed close while someone walks (the walk reads only wide, like the Director's action lines). The new framing holds
 * (a slight push) until the next change, or for OPENING_BEAT_S and then cuts back to the camera as it was — wide, close,
 * wide, like an editor's insert — so the shot's own moves never pull it back in a rush. A beat with no visibly different
 * framing, or under a cutaway, is left out. Only keys are set: the renderer's camera stays a function of the frame alone.
 */
export function withOpeningBeats(camera: readonly V3CameraKey[], performers: readonly V3Performer[], inserts: readonly Pick<V3Insert, "start" | "end">[], duration: number, horizon: number, fps: number, lead?: string, from = 0, musicBeat?: BeatGrid): V3CameraKey[] {
  const hold = Math.round(OPENING_HOLD_S * fps), step = Math.round(OPENING_BEAT_S * fps);
  const skipped = new Set<number>();
  let out = [...camera];
  for (let guard = 0; guard < 8; guard++) {
    const marks = pictureChangeFrames({ duration, camera: out, inserts });
    const beat = openingBeats(marks, duration, horizon, fps, from, musicBeat).find((b) => !skipped.has(b));
    if (beat === undefined) break;
    skipped.add(beat);
    if (inserts.some((w) => beat >= w.start && beat <= w.end)) continue;
    const now = cameraAtFrame(out, beat);
    const on = performers.flatMap((p) => {
      const x = standsAt(p, beat);
      return x === undefined || (p.falls !== undefined && p.falls <= beat) ? [] : [{ p, x }];
    });
    const walking = performers.some((p) => p.moves.some((m) => m.start < beat + hold && m.end > beat - 1));
    const options: { zoom: number; cx: number; cy: number }[] = [];
    if (on.length) {
      const xs = on.map((o) => o.x);
      const wide = cleanFrame(1.18, (Math.min(...xs) + Math.max(...xs)) / 2, xs, []);
      const who = on.find((o) => o.p.speaking.some((s) => s.start <= beat && s.end > beat)) ?? on.find((o) => o.p.castId === lead) ?? on[0]!;
      const close = cleanFrame(on.length > 1 ? 1.62 : 1.42, who.x, [who.x], xs.filter((x) => x !== who.x));
      const closeKey = { ...close, cy: who.p.mount ? FACE_Y - MOUNT_FACE_LIFT : FACE_Y };
      const wideKey = { ...wide, cy: TWO_SHOT_Y };
      options.push(...(now.zoom >= 1.3 || walking ? [wideKey] : [closeKey, wideKey]));
    } else options.push({ zoom: now.zoom >= 1.25 ? 1 : now.zoom + 0.2, cx: 0.5, cy: 0.5 });
    const pick = options.map((o) => ({ ...o, ...clampCam(o.zoom, o.cx, o.cy) })).find((o) => Math.abs(o.zoom - now.zoom) >= BEAT_ZOOM_STEP || Math.abs(o.cx - now.cx) >= BEAT_PAN_STEP);
    if (!pick) continue;
    // The beat's shot: up to the next change, or OPENING_BEAT_S and back to the camera as it was.
    const next = marks.find((m) => m > beat) ?? duration;
    const push = clampCam(pick.zoom * 1.03, pick.cx, pick.cy);
    const away = (v: { zoom: number; cx: number }) => Math.abs(v.zoom - push.zoom) >= BEAT_ZOOM_STEP || Math.abs(v.cx - push.cx) >= BEAT_PAN_STEP;
    // A cut back only to a framing that differs as visibly: else the beat's framing holds to the next change.
    const end = next - beat >= step + hold && away(cameraAtFrame(out, beat + step)) ? beat + step : next;
    const before = cameraAtFrame(out, beat - 1);
    const back = cameraAtFrame(out, end);
    out = normalizeCamera([
      ...out.filter((k) => k.frame < beat - 1 || k.frame >= end),
      { frame: beat - 1, ...before, ease: "smooth" },
      { frame: beat, zoom: pick.zoom, cx: pick.cx, cy: pick.cy, ease: "cut" },
      ...(end - 1 > beat ? [{ frame: end - 1, ...push, ease: "smooth" as const }] : []),
      ...(end < next ? [{ frame: end, ...back, ease: "cut" as const }] : []),
    ]);
  }
  return out;
}

/** Camera keys strictly increasing in time; at equal frames the later instruction wins. */
export function normalizeCamera(keys: readonly V3CameraKey[]): V3CameraKey[] {
  const sorted = keys.map((k, i) => ({ k, i })).sort((a, b) => a.k.frame - b.k.frame || a.i - b.i).map((x) => x.k);
  const out: V3CameraKey[] = [];
  for (const k of sorted) {
    if (out.length && out[out.length - 1]!.frame === k.frame) out[out.length - 1] = k;
    else out.push(k);
  }
  return out;
}
