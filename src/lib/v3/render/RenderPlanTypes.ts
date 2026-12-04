/**
 * Atölye V3 — the render plan contract between the director (root, `src/lib/v3`) and the Remotion
 * renderer (`remotion-v3/`). Types, and the one timing rule both sides must agree on (how long a transition
 * lasts): the Remotion package imports this file by relative path, so it must not import anything.
 *
 * Every time is an integer frame at `fps`. Every position is in stage units: x in 0..1 across the frame,
 * depth 0 (front) .. 1 (back).
 */

export type V3Emotion = "notr" | "mutlu" | "kizgin" | "saskin" | "korkmus" | "uzgun" | "kararli" | "sinsi";

/** Rhubarb Lip Sync mouth shapes; X is the rest shape. */
export type V3Viseme = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "X";

export type V3Gesture =
  | "konus" // beat gesture while speaking
  | "isaret_et"
  | "el_salla"
  | "sasir"
  | "egil"
  | "kollari_kavustur"
  | "dusun"
  | "omuz_silk"
  | "yumruk_kaldir"
  | "elleri_belde"
  | "yuz_avucla"
  | "kutla";

export type V3Effect = "ter" | "unlem" | "soru" | "ofke" | "parilti" | "kalp";

export type V3CharacterStyle = "kukla" | "cop";

export type V3Garment = "kaftan" | "cubbe" | "zirh" | "onluk" | "bizans" | "yeniceri" | "sade" | "tunik" | "toga" | "ceket" | "uniforma" | "takim" | "elbise";

export type V3HairStyle = "kisa" | "dalgali" | "yan_ayrik" | "uzun" | "topuz" | "orgu" | "kel" | "kivircik" | "kakul" | "geriye" | "seyrek";

export interface V3Hair {
  readonly style: V3HairStyle;
  readonly color: string;
}

export type V3FaceShape = "yuvarlak" | "oval" | "uzun" | "genis" | "kare";
export type V3Nose = "yok" | "kucuk" | "duz" | "iri" | "kemerli" | "kalkik";
export type V3EyeStyle = "nokta" | "detayli";
export type V3Age = "genc" | "orta" | "yasli";

/**
 * A drawn likeness (the reference channel's main characters): the puppet head keeps the house style, but its shape,
 * skin, nose, eyes, brows and age lines follow the real person's portrait. Absent fields keep the plain puppet head.
 */
export interface V3Look {
  readonly faceShape?: V3FaceShape;
  readonly skin?: string;
  readonly nose?: V3Nose;
  readonly eyes?: V3EyeStyle;
  readonly browColor?: string;
  readonly age?: V3Age;
}

export interface V3Costume {
  /** Accessory pack folder under `public/costumes/`. */
  readonly pack: string;
  readonly garment: V3Garment;
  readonly colors: { readonly main: string; readonly second: string; readonly inner: string; readonly trim: string };
  /** Accessory ids inside the pack (`<id>.svg`), by slot. */
  readonly head?: string;
  readonly beard?: string;
  readonly mustache?: string;
  readonly handFront?: string;
  readonly handBack?: string;
  readonly back?: string;
  readonly collar?: "kurk" | "yok";
  /** Colour of a cloak hanging from the shoulders behind the body, pinned on one shoulder (none: no cloak). */
  readonly cape?: string;
  readonly shoes: string;
  /** Hair under (or without) headwear; none draws the bare puppet head. */
  readonly hair?: V3Hair;
  /** A drawn hair part (slot "hair") instead of the parametric hair: a person's own haircut. */
  readonly hairPart?: string;
  /** Worn on the chest over the garment (slot "chest"): a chain of office, a sash, medals. */
  readonly chest?: string;
  readonly look?: V3Look;
  /** Legs drawn in this colour instead of the garment's hose (bare legs under an ancient tunic: the skin; 4 Dec 2026). */
  readonly legColor?: string;
}

export interface V3Accessory {
  readonly id: string;
  readonly slot: "head" | "beard" | "mustache" | "hand" | "back" | "hair" | "chest";
  /** Inner SVG markup (no outer <svg>), coordinates relative to the slot anchor, head radius = 100. */
  readonly markup: string;
  /** Draw behind the head (hair, turban tail) instead of in front. */
  readonly behind?: boolean;
  /** A hand item the fist closes around (sword, staff): the holding hand stays a fist through every gesture. */
  readonly grip?: boolean;
}

export interface V3CastMember {
  readonly id: string;
  readonly name: string;
  readonly costume: V3Costume;
  /** Body scale relative to the default (1). Children/figurants can be smaller. */
  readonly scale: number;
  readonly style: V3CharacterStyle;
}

export interface V3GestureEvent {
  readonly gesture: V3Gesture;
  readonly start: number;
  readonly end: number;
  /** Which side the gesture is aimed at (pointing, waving). */
  readonly toward?: "left" | "right";
}

export interface V3MoveEvent {
  readonly start: number;
  readonly end: number;
  readonly fromX: number;
  readonly toX: number;
  readonly run?: boolean;
}

export interface V3FaceEvent {
  readonly start: number;
  readonly emotion: V3Emotion;
}

export interface V3VisemeKey {
  readonly frame: number;
  readonly viseme: V3Viseme;
}

export interface V3EffectEvent {
  readonly effect: V3Effect;
  readonly start: number;
  readonly end: number;
}

/** One character's performance inside one shot. Frames are relative to the shot start. */
export interface V3Performer {
  readonly castId: string;
  readonly x: number;
  readonly depth: number;
  readonly facing: "left" | "right";
  readonly seated?: boolean;
  /** Rides a horse: the horse walks when the rider moves, the rider sits in the saddle. */
  readonly mount?: "at";
  readonly visible?: { readonly from: number; readonly to: number };
  readonly moves: readonly V3MoveEvent[];
  readonly gestures: readonly V3GestureEvent[];
  readonly faces: readonly V3FaceEvent[];
  readonly visemes: readonly V3VisemeKey[];
  readonly effects: readonly V3EffectEvent[];
  /** Frames where the character speaks; drives head bob. */
  readonly speaking: readonly { readonly start: number; readonly end: number }[];
  /** Head turns towards whoever is talking. */
  readonly turns?: readonly { readonly frame: number; readonly facing: "left" | "right" }[];
  /** The frame a line tells them killed: they topple over backwards there and stay down to the shot's end. */
  readonly falls?: number;
}

export interface V3CameraKey {
  readonly frame: number;
  /** 1 = full stage. */
  readonly zoom: number;
  /** Stage point kept at the frame centre, 0..1. */
  readonly cx: number;
  readonly cy: number;
  /**
   * smooth: glides through consecutive smooth keys, easing only where the camera starts or comes to rest;
   * snap: fast move at the end; cut: instant reframe (a hard cut).
   */
  readonly ease?: "smooth" | "snap" | "cut";
}

export interface V3Shake {
  readonly start: number;
  readonly end: number;
  readonly amplitude: number;
}

export interface V3Background {
  /** Path relative to the render public dir (unused for a drawn set). */
  readonly src: string;
  /**
   * Archival images (maps, paintings) drift slowly; sets stay still and are graded to sit behind characters; a drawn
   * set is composed and animated in the renderer from `drawn`.
   */
  readonly kind: "set" | "archival" | "drawn";
  readonly kenBurns?: { readonly fromZoom: number; readonly toZoom: number; readonly fromX: number; readonly toX: number };
  readonly drawn?: V3DrawnSet;
  /**
   * An archival picture's displacement map (DepthMaps, cut to the stage like the picture): with it the Ken Burns drift
   * becomes a 2.5D move — near things travel further than far ones (owner, 6 Nov 2026, instead of a video model).
   */
  readonly depth?: string;
}

export type V3TimeOfDay = "gun" | "aksam" | "gece" | "safak";
export type V3Landscape = "nehir_kiyisi" | "nehir_gecidi" | "ova" | "tepeler" | "orman" | "sahil" | "sokak" | "meydan" | "saray_ici" | "meclis" | "ordugah" | "sur_onu" | "cadir_ici" | "gemi_guvertesi" | "gemi_kamarasi";
export type V3ArchStyle = "roma" | "yunan" | "misir" | "pers" | "bizans" | "osmanli" | "ortacag" | "cin" | "japon" | "erken_modern" | "modern";
export type V3Weather = "acik" | "bulutlu" | "sis" | "yagmur" | "kar";
export type V3SetLight = "yok" | "mesale" | "kamp_atesi";

/**
 * A drawn living set (owner, 22 Oct 2026: "izleyen o anı yaşamalı"): flat, outlined layers composed from the scene's
 * time of day, landscape, period style and weather, with what lives in it — flowing water, flickering torches, drifting
 * fog, stars. Always about the scene, always in one style, drawn in the renderer (no GPU, no judge).
 */
export interface V3DrawnSet {
  readonly zaman: V3TimeOfDay;
  readonly manzara: V3Landscape;
  readonly uslup: V3ArchStyle;
  readonly hava?: V3Weather;
  readonly isik?: V3SetLight;
  /** nehir_gecidi: where the river runs across the stage (x 0..1, left and right bank). */
  readonly nehir?: readonly [number, number];
  /** Varies hills, trees and buildings between scenes of the same kind. */
  readonly tohum: number;
}

export interface V3TitleCard {
  readonly text: string;
  readonly subtext?: string;
  readonly start: number;
  readonly end: number;
  /**
   * kapak: the opening title cover; abone: the closing subscribe end card (both placed by the director); kucukresim:
   * the YouTube thumbnail's headline (ThumbnailDesigner).
   */
  readonly style: "yer_tarih" | "bolum" | "bilgi" | "kelime" | "kapak" | "abone" | "kucukresim";
}

/**
 * What is drawn full-frame behind an info card (owner, 3 Dec 2026: a wheat-price chart over an Ottoman sultan's camp —
 * "arkadaki resim konuya uygun olması lazım"): `scene` is the scene itself dimmed (war, no recipe, a period picture);
 * the others are code-drawn grounds that a category recipe's `cardBackdrop` picks for a card that would otherwise sit on
 * a drawn set with no bearing on its topic.
 */
export const CARD_BACKDROPS = ["scene", "paper", "stars", "notebook", "newsprint"] as const;
export type V3CardBackdrop = (typeof CARD_BACKDROPS)[number];

/**
 * An info card over the darkened picture (DFT Tarih): a chart of boxes hanging from their parent (`parent`: index of an
 * earlier node) with portraits under them, a list whose items come in one by one, or a number counting from `from` to
 * `value`. Each node and item comes in at its own frame.
 */
export interface V3InfoCard {
  readonly kind: "sema" | "liste" | "sayac" | "guc" | "chart" | "scale" | "orbit";
  /** The ground behind the card; absent means "scene" (the picture dimmed, as before), so a war plan is unchanged. */
  readonly backdrop?: V3CardBackdrop;
  /** `guc`: the two sides, as on the map's strength bar. */
  readonly sides?: readonly [V3StrengthSide, V3StrengthSide];
  readonly start: number;
  readonly end: number;
  readonly title?: string;
  readonly nodes?: readonly { readonly label: string; readonly parent?: number; readonly color?: string; readonly castIds?: readonly string[]; readonly start: number }[];
  readonly items?: readonly { readonly text: string; readonly start: number }[];
  readonly value?: number;
  readonly from?: number;
  readonly label?: string;
  /** chart: the series (2..12 points), drawn as a line or bars, with a unit and a source note. */
  readonly points?: readonly { readonly label: string; readonly value: number }[];
  readonly chartStyle?: "line" | "bar";
  readonly unit?: string;
  readonly source?: string;
  /** scale: 2..4 items; `base` is the size in one comparable unit (metres for lengths), `text` the size as written ("384,400 km"). */
  readonly scaleItems?: readonly { readonly label: string; readonly base: number; readonly text: string }[];
  /** orbit: the centre, 1..3 orbits (relative radii) and the drawn path with its traveller. */
  readonly orbit?: {
    readonly center: string;
    readonly bodies: readonly { readonly label: string; readonly radius: number }[];
    readonly path: "ellipse" | "transfer";
    readonly eccentricity?: number;
    readonly craft?: string;
  };
}

export interface V3MapArrow {
  /** Points in background-image space, 0..1. */
  readonly points: readonly { readonly x: number; readonly y: number }[];
  readonly start: number;
  readonly end: number;
  readonly color: string;
  readonly label?: string;
}

export interface V3Prop {
  readonly kind: "taht" | "top" | "kule_iskelesi" | "gemi" | "masa" | "sancak";
  readonly x: number;
  readonly depth: number;
  readonly scale?: number;
  readonly flip?: boolean;
}

/**
 * How a shot comes in over the one before it: a hard cut, a slide over it, an ink iris, a white flash, or a soft
 * dissolve ("cozul", owner 12 Nov 2026: "daha akıcı geçişler").
 */
export type V3Transition = "kes" | "kaydir" | "murekkep" | "beyaz" | "cozul";

/**
 * Seconds each transition takes (the incoming shot's first frames; the outgoing shot stays drawn under them). A
 * dissolve is the slowest; a slide the quickest that still reads as motion, not a jump.
 */
export const TRANSITION_S: Readonly<Record<V3Transition, number>> = { kes: 0, kaydir: 0.4, murekkep: 0.45, beyaz: 0.4, cozul: 0.5 };

/** Frames of a shot's transition in (never more than the shot): the renderer draws it, the quality brain skips it. */
export function transitionFrames(shot: { readonly transitionIn: V3Transition; readonly duration: number }, fps: number): number {
  return Math.max(0, Math.min(shot.duration, Math.round(fps * TRANSITION_S[shot.transitionIn])));
}

/**
 * Whether a wall's line stands round a place (a ring) rather than across it (a land wall from sea to sea). One answer for
 * the script's siege order (Tactics.siegeOrder) and the renderer's garrison (unitCrowd.garrisonSteps): the Baghdad Short's
 * walls were a ring to the first, which set the besiegers outside them, and open to the second (first and last point
 * 1 px apart was asked), which never packed the garrison inside — it spilled over the walls. A ring: three corners or
 * more, its ends no further apart than WALL_RING_GAP of its own length — closed, a writer's outline that does not repeat
 * its first corner (a square: 1/3), an OpenStreetMap wall with a gate or a river side missing (a half circle on a river
 * bank: 0.64) — while a wall across a neck of land runs nearly straight from end to end (an L of two equal sides: 0.71).
 * An open ring also bulges away from the line between its ends by WALL_RING_BULGE of that gap or more (a half circle:
 * 0.5; any clean arc short enough for WALL_RING_GAP: 0.41): the Theodosian land wall of Constantinople, traced by
 * OpenStreetMap with every tower's jog (gap 0.56 of its length, bulge 0.135), counted as a ring, and the city's defenders
 * were packed in a disc in the sliver between the wall and that line, across the wall (Short of 20 Nov 2026).
 */
export const WALL_RING_GAP = 0.7;
export const WALL_RING_BULGE = 0.3;
/** How a vehicle group is arranged on the map (SceneMap araclar[].dizilis). */
export type V3VehicleFormation = "hat" | "kol" | "kademe" | "v";

type VehicleShape = { readonly path: readonly { readonly x: number; readonly y: number }[]; readonly moveStart?: number; readonly legs?: readonly { readonly start: number; readonly path: readonly { readonly x: number; readonly y: number }[] }[] };

/** Every point of a vehicle group's way, first route and later steps (framing and label avoidance read this, not `path`). */
export function vehiclePoints(v: VehicleShape): { x: number; y: number }[] {
  return [...v.path, ...(v.legs ?? []).flatMap((l) => l.path)].map((p) => ({ x: p.x, y: p.y }));
}

/** The frames a vehicle group sets off or changes its step. */
export function vehicleMoveFrames(v: VehicleShape): number[] {
  return [...(v.moveStart !== undefined ? [v.moveStart] : []), ...(v.legs ?? []).map((l) => l.start)];
}

export function wallIsRing(points: readonly { readonly x: number; readonly y: number }[]): boolean {
  if (points.length < 3) return false;
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  const [a, b] = [points[0]!, points[points.length - 1]!];
  const gap = Math.hypot(a.x - b.x, a.y - b.y);
  const corners = gap <= 1e-9 ? points.length - 1 : points.length;
  if (corners < 3 || length <= 0 || gap > length * WALL_RING_GAP) return false;
  if (gap <= 1e-9) return true;
  const bulge = Math.max(...points.map((p) => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / gap));
  return bulge >= gap * WALL_RING_BULGE;
}

/** A ring's points with its first point repeated at the end when its ends do not meet (wallIsRing), else as they are. */
export function closedWall<T extends { readonly x: number; readonly y: number }>(points: readonly T[]): readonly T[] {
  if (!wallIsRing(points)) return points;
  const [a, b] = [points[0]!, points[points.length - 1]!];
  return Math.hypot(a.x - b.x, a.y - b.y) <= 1e-9 ? points : [...points, a];
}

/** A crowd member: a costume copy standing still with a little life (sway, blinks, a cheer). Never speaks. */
export interface V3Extra {
  readonly castId: string;
  readonly x: number;
  readonly depth: number;
  readonly facing: "left" | "right";
  readonly scale: number;
  readonly mood: "notr" | "coskulu" | "korkmus";
  /** Idle phase seed so copies do not move in step. */
  readonly seed: number;
  /** A march or run (frames of the shot): from `start` to `end` the extra goes from `x` to `toX`, then stays there. */
  readonly move?: { readonly start: number; readonly end: number; readonly toX: number; readonly run: boolean };
  /** Soldiers hold their hands closed (an army block); others keep them open. */
  readonly grip?: boolean;
  /** Moments the crowd cheers (frames of the shot): a leader's rallying cry (owner, 22 Oct 2026: a crowd that lives). */
  readonly cheers?: readonly { readonly start: number; readonly end: number }[];
}

/** A short line (joke, punchline, key phrase) in a comic speech bubble above the speaking character. */
export interface V3Bubble {
  readonly castId: string;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Name and role under a character the first time they speak in the episode. */
export interface V3NameTag {
  readonly castId: string;
  readonly name: string;
  readonly role?: string;
  readonly start: number;
  readonly end: number;
}

/**
 * A period image (painting, engraving, map, period photo) shown full frame over the set while the narrator
 * speaks, with a small source plate — the documentary cutaway. Characters keep acting underneath.
 */
export interface V3Insert {
  readonly src: string;
  readonly start: number;
  readonly end: number;
  readonly kenBurns: { readonly fromZoom: number; readonly toZoom: number; readonly fromX: number; readonly toX: number };
  /** Source plate, e.g. "Rumelihisarı, engraving by W. H. Bartlett (1838)". */
  readonly caption?: string;
  /** An archive film clip (mp4 in the public dir, played muted from the window's start) instead of a still. */
  readonly video?: boolean;
  /** The still's displacement map (DepthMaps, the whole picture like `contain`): the drift becomes a 2.5D move. */
  readonly depth?: string;
}

/** A headline strip at the bottom of the screen (the photo documentaries' red band) while its line is told. */
export interface V3Strip {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/**
 * Where a map name is written: an anchor on the map (world pixels) and the name's centre offset from it in 1080p screen
 * pixels, so the name stays beside its mark at every zoom (MapView keeps names at one screen size).
 */
export interface V3LabelSpot {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
}

export interface V3MapBadge {
  readonly castId: string;
  readonly label: string;
  readonly start: number;
  readonly end?: number;
  readonly moveStart?: number;
  readonly path: readonly { readonly x: number; readonly y: number }[];
  readonly talk?: { readonly speaking: readonly { readonly start: number; readonly end: number }[]; readonly visemes: readonly V3VisemeKey[]; readonly faces: readonly V3FaceEvent[] };
  /** From this frame a red X is struck over the portrait and it greys (the ruler beaten, captured or dead). */
  readonly crossed?: number;
}

/** One side of the strength bar: `value` is what the bar's share is measured by (the middle of a range). */
export interface V3StrengthSide {
  readonly label: string;
  readonly color: string;
  readonly count: string;
  readonly value: number;
}

/** A drawn map (Natural Earth), already projected into frame pixels; things appear at `start` (shot frame). */
export interface V3ReliefDetail {
  /** High-resolution terrain crop for a camera stop, positioned in the map world's pixels. */
  readonly src: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface V3GeoMap {
  readonly land: string;
  readonly lakes: string;
  readonly rivers: string;
  /**
   * `end`: the frame it fades out from (a border change). `labelSize`: the name's height on a 1080p screen, by the
   * state's size (absent: 46). The period's other states colour the map without a name (`label` empty, no anchor).
   */
  /** `border`: the state's own outline when it is built from provinces (the fill `d` then has their inner edges). */
  /** `coast`: its provinces' edges on the sea, which `coastPad` widens to the coastline (the grid steps short of it). */
  /**
   * `spread`: a conquest — the state's land in bands by distance from where the army came; each band comes in after
   * `delay` (0..1, a share of the sweep's time) from `start`, so the colour sweeps across like a front.
   */
  readonly territories: readonly { readonly d: string; readonly border?: string; readonly coast?: string; readonly color: string; readonly label: string; readonly labelX?: number; readonly labelY?: number; readonly labelSize?: number; readonly start: number; readonly end?: number; readonly spread?: readonly { readonly d: string; readonly delay: number }[]; readonly sweepScale?: number; readonly covered?: { readonly start: number; readonly delay: number } }[];
  readonly cities: readonly { readonly x: number; readonly y: number; readonly label: string }[];
  /** `path`: an army that marches (first point = where it stands) from `moveStart`, leaving a dotted trail. */
  readonly armies: readonly { readonly x: number; readonly y: number; readonly label: string; readonly color: string; readonly start: number; readonly path?: readonly { readonly x: number; readonly y: number }[]; readonly moveStart?: number }[];
  /** Lines the story is about (a border river, a wall): drawn glowing, growing from one end, with their name. */
  readonly lines?: readonly { readonly points: readonly { readonly x: number; readonly y: number }[]; readonly label: string; readonly color: string; readonly start: number; readonly chain?: boolean; readonly labelSpot?: V3LabelSpot }[];
  /** `labelX`/`labelY`: where the name stands (off the cities); absent, above the middle point. `plan`: a battle plan's dashed arrow, gone at `end`. */
  readonly arrows: readonly { readonly points: readonly { readonly x: number; readonly y: number }[]; readonly color: string; readonly label?: string; readonly labelX?: number; readonly labelY?: number; readonly start: number; readonly end?: number; readonly plan?: boolean }[];
  /** Siege lines growing along their route over `durationS` from `start` (palisade and ditch), with their length. */
  readonly siegeLines?: readonly { readonly points: readonly { readonly x: number; readonly y: number }[]; readonly start: number; readonly durationS: number; readonly color: string; readonly label: string }[];
  /**
   * Map narration (owner, 21 Oct 2026): the map is a `world` larger than the frame, the camera moves over it. Every
   * coordinate above is then in world pixels; absent, the world is the frame.
   */
  readonly world?: { readonly width: number; readonly height: number };
  /** Camera keys in world pixels: the point at the frame centre and the zoom (1 = the closest view fills the frame). */
  readonly camera?: readonly { readonly frame: number; readonly x: number; readonly y: number; readonly zoom: number }[];
  /** Terrain relief image (public dir) covering the world exactly (Natural Earth, public domain). */
  readonly relief?: string;
  /** Optional high-resolution elevation crops, softly blended over the relief at closer camera stops. */
  readonly reliefDetails?: readonly V3ReliefDetail[];
  /** Sea names (relief map): spaced italic capitals at the sea's centre, like an atlas. */
  readonly seas?: readonly { readonly x: number; readonly y: number; readonly label: string; readonly size: number }[];
  /** Kilometres per world pixel (the relief map's scale bar). */
  readonly kmPerPx?: number;
  /** How far (world pixels) a state's colour is carried past its provinces' coast, to reach the coastline. */
  readonly coastPad?: number;
  /** Index in `territories` of the story's main state (the script's first): a stronger border. */
  readonly mainTerritory?: number;
  /**
   * Rulers' portrait badges (a cast member's head); with more than one point they travel the path from `moveStart`
   * (default `start`). `talk`: a character speaking on the map speaks through the badge (owner, 23 Oct 2026: the
   * full-size figures hid the battle) — the portrait's mouth and face follow the voice, the badge swells while it speaks
   * and the line's speech bubble rises from it.
   */
  readonly badges?: readonly V3MapBadge[];
  readonly battles?: readonly { readonly x: number; readonly y: number; readonly label: string; readonly start: number; readonly labelSpot?: V3LabelSpot }[];
  /**
   * A side's unit tokens: each formation's token positions (world pixels) from its frame on; between formations they
   * slide. `alive`: how many tokens are left from that formation on (losses fade out).
   */
  readonly units?: readonly {
    readonly side: string;
    readonly color: string;
    readonly emblem: string;
    readonly letters?: string;
    /** Blocks of this kind (infantry, cavalry, archers, guns) instead of round emblem tokens. */
    readonly kind?: "piyade" | "kilicli" | "mizrakci" | "okcu" | "tufekci" | "suvari" | "topcu";
    /** The unit's own name, shown at it while `callouts` are on (it is spoken of, or it moves). */
    readonly name?: string;
    readonly callouts?: readonly { readonly start: number; readonly end: number }[];
    /** The side's strength written beside its formation; a step's own `label` replaces it from that step. */
    readonly label?: string;
    /** While these are on, the side's tokens are framed in light (the narrator speaks of them). */
    readonly highlights?: readonly { readonly start: number; readonly end: number }[];
    /**
     * `losses`: seconds after `start` at which each token lost in this formation falls, one by one. `via`: a breach the
     * tokens listed in `through` (they cross the walls to reach this formation) pass through, one after another.
     * `rout`: the side breaks — its tokens turn their backs and scatter to these points. `heap`: the formation is the
     * writer's cluster (`kume`), not a front — on a dotted map each block's circles stand in a disc, not in ranks.
     */
    readonly steps: readonly { readonly start: number; readonly points: readonly { readonly x: number; readonly y: number }[]; readonly alive: number; readonly losses?: readonly number[]; readonly via?: { readonly x: number; readonly y: number }; readonly through?: readonly number[]; readonly rout?: boolean; readonly label?: string; readonly heap?: boolean }[];
  }[];
  /** Fights between the tokens: from `start` for `durationS` the sides close in and strike where they meet. */
  readonly fights?: readonly { readonly start: number; readonly durationS: number }[];
  /**
   * Vehicles: `kind` is the look (a script's `gemi` already resolved to its period's ship), `count` of them travel
   * together along `path` (world pixels; first point = where they appear at `start`) from `moveStart`; with `target`
   * they fire at it from `fireStart`; with `end` they go.
   */
  readonly vehicles?: readonly {
    readonly kind: "kadirga" | "yelkenli" | "gemi" | "denizalti" | "suvari" | "fil" | "top" | "tank" | "ucak";
    readonly color: string;
    readonly count: number;
    readonly start: number;
    readonly end?: number;
    readonly path: readonly { readonly x: number; readonly y: number }[];
    readonly moveStart?: number;
    readonly target?: { readonly x: number; readonly y: number };
    readonly fireStart?: number;
    /**
     * Where a ship's route runs over land (fractions of the path's length): it is hauled there — on log rollers over a
     * laid track, a team pulling it (Mehmed's fleet dragged over the hill behind Galata, 1453).
     */
    readonly overland?: readonly { readonly from: number; readonly to: number }[];
    /** Seconds after `lossStart` at which each lost one goes down, the group's last first (the leader holds out longest). */
    readonly lossStart?: number;
    readonly losses?: readonly number[];
    /**
     * Owner, 27 Nov 2026 ("gemilerin sıralanması anlatıldığı şekilde gitmesi ve hareket etmesi"): how the group is
     * arranged (hat: a line abreast, kol: a column on the leader's path, kademe: an echelon, v: a V). A group with a
     * `formation` or `legs` is drawn by remotion-v3 scene/mapFleet; without either, exactly as it always was.
     */
    readonly formation?: V3VehicleFormation;
    /**
     * The group's later steps, in order (a turn, a new route, a new arrangement, fire at another target): from `start`
     * (the word that tells it) it goes along `path` — whose first point is where the group is expected to be, the
     * renderer starts from where it really is — takes `formation` and fires at `target` from `fireStart`.
     */
    readonly legs?: readonly {
      readonly start: number;
      readonly path: readonly { readonly x: number; readonly y: number }[];
      readonly formation?: V3VehicleFormation;
      readonly target?: { readonly x: number; readonly y: number };
      readonly fireStart?: number;
    }[];
  }[];
  /**
   * Owner, 12 Nov 2026 ("Kings and Generals"-like; on by default since 13 Nov 2026): the close battle map's ground and
   * armies seen from a camera tilted this many degrees from straight down, the far side smaller, the camera framing the
   * action so the armies look at least as large as flat; names, badges and flags stay upright at their places
   * (remotion-v3 scene/tilt.ts). Since 13 Nov 2026 ("videolarda daha fazla 2.5D") also a medium map with action, more
   * gently (MapBuilder.mapTilt: 30° close, 24°→18° up to 2,000 km), unless `ATOLYE_V3_EGIK_HARITA=0` at plan time;
   * absent, the map is drawn flat exactly as before.
   */
  readonly tilt?: number;
  /**
   * When the tilted map is seen tilted (owner, 13 Nov 2026: "bu iki görünüşü de kullansın"): from each `frame` the camera
   * glides (remotion-v3 tilt.TILT_GLIDE_S) to the tilt (`on`) or straight down — a map opening straight down over its
   * borders and tilting as the armies move, back straight down when the narration reads the whole region again. Absent:
   * tilted all through. A frame seen straight down is drawn exactly as a flat map.
   */
  readonly tiltViews?: readonly { readonly frame: number; readonly on: boolean }[];
  /**
   * How the close battle map draws its unit blocks (owner, 13 Nov 2026, of the Siege of Baghdad Short: "askerleri küçük
   * yuvarlak halinde yapılsa … her yuvarlak birlik 1000 askere denk gelsin", after DFT Tarih): "nokta" — each block as
   * small round tokens in the side's colour, one per MEN_PER_DOT men (remotion-v3 scene/unitCrowd.armyDots), a garrison
   * packed inside its walls, with a legend; "blok" or absent — the regiment blocks of figures as before. Set at plan time
   * (MapBuilder.closeUnitStyle: "nokta" on every close map with unit kinds unless `ATOLYE_V3_BIRLIK_STILI=blok`).
   */
  readonly unitStyle?: "blok" | "nokta";
  /**
   * The close battle map (genislik_km ≤ 120): the ground is the place's real elevation (`relief`) on its own coast, and
   * on it the story's walls (towers every few hundred metres, gates, a breach from a frame), roads, settlements (houses
   * or tents, burning from a frame), single buildings and the ground's woods, fields and hills. World pixels; `unit` is
   * a house's size, from which the rest is drawn. States are only tinted here, the ground shows through.
   */
  readonly close?: {
    readonly unit: number;
    /** The walls' own size (towers, gates, the stone's width), when smaller than a house (`unit`) on a narrow map. */
    readonly wallUnit?: number;
    readonly ground: readonly { readonly kind: "tepe" | "orman" | "tarla"; readonly x: number; readonly y: number; readonly size: number; readonly seed: number }[];
    readonly roads: readonly (readonly { readonly x: number; readonly y: number }[])[];
    /** Rivers and canals as wide as they are (`width` in world px), drawn as water. */
    readonly rivers?: readonly { readonly d: string; readonly width: number }[];
    /** Road names written along their road (`angle` in degrees, always readable), placed by placeCloseLabels. */
    readonly roadNames?: readonly { readonly road: number; readonly label: string; readonly angle: number; readonly labelSpot?: V3LabelSpot }[];
    readonly walls: readonly {
      readonly label?: string;
      readonly labelSpot?: V3LabelSpot;
      readonly points: readonly { readonly x: number; readonly y: number }[];
      readonly towers: readonly { readonly x: number; readonly y: number }[];
      readonly gates: readonly { readonly x: number; readonly y: number; readonly angle: number }[];
      readonly breach?: { readonly x: number; readonly y: number; readonly start: number };
    }[];
    /** `burnFrom`: where the fire starts (a breach in the walls), spreading through the houses from `burn`. */
    readonly settlements: readonly {
      readonly kind: "sehir" | "koy" | "ordugah";
      readonly label?: string;
      readonly labelSpot?: V3LabelSpot;
      readonly x: number;
      readonly y: number;
      readonly start: number;
      readonly burn?: number;
      readonly burnFrom?: { readonly x: number; readonly y: number };
      readonly items: readonly { readonly x: number; readonly y: number; readonly angle: number; readonly seed: number }[];
    }[];
    readonly buildings: readonly { readonly kind: "kale" | "saray" | "kilise" | "cami" | "kule" | "otag"; readonly x: number; readonly y: number; readonly label?: string; readonly labelSpot?: V3LabelSpot; readonly start: number }[];
  };
  /** The episode's era, for era-dependent battle effects (antik/orta: dust and clash; erken-modern/modern: fire and smoke). */
  readonly era?: "antik" | "orta" | "erken-modern" | "modern";
  /** The map's time of day (the script's `harita.zaman`): `gece` is drawn dark with searchlights; absent, day. */
  readonly zaman?: V3TimeOfDay;
  /**
   * Marks over the map (owner, 23 Oct 2026, after DFT Tarih): the strength bar at the top of the screen (each entry from
   * its frame, the next one updating it), white flags of surrender, flames over burning places (`size`: world px across),
   * glows — a territory's border (`territory`, an index in `territories`) or a ring round a place (`x`, `y`, `r` world px)
   * — and the date stamp in the corner (each text from its frame).
   */
  readonly strength?: readonly { readonly start: number; readonly end?: number; readonly sides: readonly [V3StrengthSide, V3StrengthSide] }[];
  readonly flags?: readonly { readonly x: number; readonly y: number; readonly start: number; readonly label?: string }[];
  readonly fires?: readonly { readonly x: number; readonly y: number; readonly start: number; readonly end?: number; readonly size: number }[];
  readonly glows?: readonly { readonly start: number; readonly end: number; readonly territory?: number; readonly x?: number; readonly y?: number; readonly r?: number }[];
  readonly dates?: readonly { readonly start: number; readonly text: string }[];
  /**
   * Fog over the close map (SceneMap.sis; owner, 20 Nov 2026, the Lake Trasimene Short): soft banks (world px, long low
   * ellipses, `seed` 0..1 for each one's drift) coming in from `start` and thinning out bank by bank from `end`; drawn on
   * the ground under the armies, the badges and the names (remotion-v3 scene/MapFog).
   */
  readonly fog?: { readonly start: number; readonly end?: number; readonly banks: readonly { readonly x: number; readonly y: number; readonly rx: number; readonly ry: number; readonly seed: number }[] };
}

export interface V3Shot {
  readonly id: string;
  readonly sceneId: string;
  readonly start: number;
  readonly duration: number;
  readonly background: V3Background;
  readonly performers: readonly V3Performer[];
  readonly props: readonly V3Prop[];
  readonly camera: readonly V3CameraKey[];
  readonly shakes: readonly V3Shake[];
  readonly titleCards: readonly V3TitleCard[];
  readonly mapArrows: readonly V3MapArrow[];
  readonly transitionIn: V3Transition;
  /** The shot has dramatised dialogue (a character speaks). No label is drawn on screen (owner, 23 Oct 2026). */
  readonly dramatized: boolean;
  /** Who a Short's vertical window holds while no one speaks: the episode's lead on stage, else the scene's first speaker. */
  readonly lead?: string;
  /**
   * Who a Short's window turns to while the narrator tells what they do (owner review, 3 Nov 2026: "the pirates
   * laughed" must show the pirates), in shot frames — like a speaker's words, without words.
   */
  readonly focus?: readonly { readonly castId: string; readonly start: number; readonly end: number }[];
  readonly bubbles?: readonly V3Bubble[];
  readonly nameTags?: readonly V3NameTag[];
  readonly inserts?: readonly V3Insert[];
  readonly extras?: readonly V3Extra[];
  readonly infoCards?: readonly V3InfoCard[];
  readonly strips?: readonly V3Strip[];
  /** A drawn geographic map instead of the background image. */
  readonly geoMap?: V3GeoMap;
  /**
   * The stage this shot is laid out on when it is not the plan's: a native vertical Short's map scene on its tall stage
   * (Format.MAP_STAGE_TALL; owner, 23 Nov 2026). ShotView shows it whole, fitted to the frame.
   */
  readonly stage?: { readonly width: number; readonly height: number };
}

export interface V3CaptionWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly emphasis?: boolean;
}

export interface V3CaptionPage {
  readonly start: number;
  readonly end: number;
  readonly speaker?: string;
  readonly words: readonly V3CaptionWord[];
}

export interface V3RenderPlan {
  readonly version: 1;
  readonly episodeId: string;
  readonly title: string;
  readonly fps: number;
  /** The video's frame. */
  readonly width: number;
  readonly height: number;
  /**
   * The stage the shots are laid out on, when it is not the frame: a Short (1080×1920) shows a vertical window over the
   * 1920×1080 stage that follows who speaks; titles, cards and speech are laid out on the frame (Format, ShotView).
   */
  readonly stage?: { readonly width: number; readonly height: number };
  /**
   * "butun" — a native vertical Short (Format.shortsLayout "dogal", owner 23 Nov 2026): every shot is shown whole, fitted
   * to the frame and centred (a map on its own tall stage fills it; a 16:9 stage lies across it), never a sliding window.
   */
  readonly shortsView?: "butun";
  /** A native vertical Short's question (its title, spoken first), written in the empty band over a whole 16:9 shot. */
  readonly question?: string;
  readonly durationInFrames: number;
  readonly cast: readonly V3CastMember[];
  readonly accessories: readonly V3Accessory[];
  readonly shots: readonly V3Shot[];
  readonly captions: readonly V3CaptionPage[];
  /** Burned-in captions; off for finished episodes (speech bubbles + a separate .srt instead). */
  readonly showCaptions: boolean;
  /** On-screen label language (dramatization badge). Default "tr". */
  readonly language?: "tr" | "en";
  /** Mixed soundtrack (voice + music + sfx) relative to the public dir; rendered video carries it for preview. */
  readonly audio?: string;
  /**
   * The render writes the on-screen boxes of badges, names, speech and cards every `every` frames into Remotion's
   * `out/Episode/<dir>/` (LayoutProbe); the quality brain's layout check reads them (LayoutCheck).
   */
  readonly layoutProbe?: { readonly every: number; readonly dir: string };
}

/**
 * What the layout probe marks (`data-yer`): `rozet` badge, `yazi` map name, `etiket` unit label, `balon` speech, `ad`
 * name tag, `serit` headline strip, `hud` strength bar/date stamp, `kart` info card title, `baslik` place stamp or info
 * box, `kapak` a title over the whole dimmed picture (cover, chapter scroll, one word).
 */
export type V3LayoutKind = "rozet" | "yazi" | "etiket" | "balon" | "ad" | "serit" | "hud" | "kart" | "baslik" | "kapak";

/** One measured box on one frame, in output pixels. */
export interface V3LayoutBox {
  readonly tur: V3LayoutKind;
  readonly ad: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** One probed frame as the render writes it. */
export interface V3LayoutFrame {
  readonly kare: number;
  readonly ogeler: readonly V3LayoutBox[];
}
