import { seededRandom } from "../character/rig";

/**
 * Layout of the channel art (owner, 3 Dec 2026: "kapak fotosu ile banner resim tasarla... ana konumuz ama çöp adam, bize
 * özgü tasarım"): everything here is pure numbers so the smoke can prove the rules without a renderer.
 *
 * YouTube shows the 2560x1440 banner cropped by device: a phone sees only the centre 1546x423 (the "safe area"), a desktop
 * 2560x423, a TV the whole picture. So the title, the tagline, the schedule line and every character stand inside SAFE;
 * the rest of the picture is decoration that may be cropped.
 */
export const BANNER_W = 2560;
export const BANNER_H = 1440;
export const ICON_SIZE = 800;

/** Composition ids registered in Root.tsx; the CLI script (scripts/v3/kanal-gorselleri.ts) renders each as one still. */
export const CHANNEL_ART_COMPOSITIONS = { banner: "ChannelBanner", icon: "ChannelIcon" } as const;

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The centre area every device shows (YouTube's channel art guideline: 1546x423 centred on the 2560x1440 canvas). */
export const SAFE: Box = { x: 507, y: 508, w: 1546, h: 423 };

export const CHANNEL_CATEGORIES = ["war", "events", "economy", "politics", "science", "space"] as const;
export type ChannelCategory = (typeof CHANNEL_CATEGORIES)[number];

/** On-image text (owner's four criteria, 3 Dec 2026: the promise at a glance and the posting schedule). */
export const TITLE_LINES = ["Crowns", "& Doodles"] as const;
export const TAGLINE_LINES = ["History, money, science & space —", "drawn by hand, told with a grin"] as const;
export const SCHEDULE_LINE = "New Shorts every Tue · Thu · Sat";

/**
 * How far a character's drawing reaches around its feet centre, in character units (head radius 100, feet at 0, facing
 * +x): `left` behind it, `right` in front of it (props and gestures included), `top` the highest point (hat or crown).
 * Measured off the stills; the smoke keeps the placed boxes inside SAFE.
 */
export interface CharacterExtent {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

export const CHARACTER_EXTENT: Readonly<Record<ChannelCategory, CharacterExtent>> = {
  war: { left: 150, right: 140, top: 640 },
  events: { left: 130, right: 190, top: 690 },
  economy: { left: 110, right: 250, top: 560 },
  politics: { left: 110, right: 175, top: 570 },
  science: { left: 120, right: 250, top: 600 },
  space: { left: 120, right: 205, top: 560 },
};

/** One uniform scale for the cast, so no category looks bigger than another. */
export const CHARACTER_SCALE = 0.52;
/** Where the cast's feet stand. */
export const FEET_Y = 912;

export interface CharacterSlot {
  readonly category: ChannelCategory;
  /** Feet centre on the canvas. */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  /** The cast stands in two groups looking at the title between them. */
  readonly facing: "left" | "right";
  /** Everything of the character on the canvas (extent x scale; a left-facing one is mirrored). */
  readonly box: Box;
}

/** The title column in the middle of the safe area; characters keep out of it. */
export const TITLE_COLUMN: Box = { x: 1000, y: 508, w: 560, h: 423 };

/** Feet centres of the six, left to right: three looking right, then three looking left. */
const SLOT_X: Readonly<Record<ChannelCategory, number>> = { war: 585, events: 738, economy: 868, politics: 1664, science: 1834, space: 1982 };

export function boxOf(category: ChannelCategory, x: number, facing: "left" | "right"): Box {
  const e = CHARACTER_EXTENT[category];
  const k = CHARACTER_SCALE;
  const reachLeft = (facing === "right" ? e.left : e.right) * k;
  const reachRight = (facing === "right" ? e.right : e.left) * k;
  return { x: x - reachLeft, y: FEET_Y - e.top * k, w: reachLeft + reachRight, h: e.top * k };
}

export interface BannerLayout {
  readonly title: Box;
  readonly tagline: Box;
  readonly schedule: Box;
  readonly slots: readonly CharacterSlot[];
}

/** Where the lettering and the six characters go (all inside SAFE; the characters outside TITLE_COLUMN). */
export function bannerLayout(): BannerLayout {
  const cx = TITLE_COLUMN.x + TITLE_COLUMN.w / 2;
  const slots = CHANNEL_CATEGORIES.map((category, i): CharacterSlot => {
    const facing = i < 3 ? "right" : "left";
    const x = SLOT_X[category];
    return { category, x, y: FEET_Y, scale: CHARACTER_SCALE, facing, box: boxOf(category, x, facing) };
  });
  return {
    title: { x: cx - 280, y: 522, w: 560, h: 204 },
    tagline: { x: cx - 250, y: 734, w: 500, h: 76 },
    schedule: { x: cx - 250, y: 838, w: 500, h: 72 },
    slots,
  };
}

/** True when `inner` lies wholly inside `outer`. */
export function boxInside(inner: Box, outer: Box = SAFE): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The little drawings of our videos (a map, a crown, a chart card, a rocket, a flask, a coin...) scattered behind the art. */
export const DOODLE_KINDS = ["crown", "map", "chart", "rocket", "flask", "coin", "arrow", "tophat", "planet", "star", "castle", "scroll"] as const;
export type DoodleKind = (typeof DOODLE_KINDS)[number];

export interface Doodle {
  readonly kind: DoodleKind;
  readonly x: number;
  readonly y: number;
  readonly rotate: number;
  readonly scale: number;
  /** On the parchment band (sepia ink) or on the navy night around it (parchment ink). */
  readonly ground: "parchment" | "night";
}

/** The parchment band that carries the cast: a little taller than the safe area, the navy night above and below it. */
export const BAND: { readonly top: number; readonly bottom: number } = { top: 468, bottom: 972 };

/**
 * A jittered grid of doodles, the same on every render (seeded; Remotion may render in any order). The kinds cycle
 * with an offset per row so neighbours differ, and every kind of a video category shows up.
 */
export function doodlePlan(seed = "crowns-and-doodles"): Doodle[] {
  const rand = seededRandom(seed);
  const cellW = 236;
  const cellH = 196;
  const out: Doodle[] = [];
  let n = 0;
  for (let row = 0; row * cellH < BANNER_H; row++) {
    for (let col = 0; col * cellW < BANNER_W + cellW; col++) {
      const x = col * cellW + cellW / 2 + (row % 2 ? cellW / 2 : 0) - cellW / 2 + (rand() - 0.5) * 70;
      const y = row * cellH + cellH / 2 + (rand() - 0.5) * 50;
      const kind = DOODLE_KINDS[(n * 5 + row * 3) % DOODLE_KINDS.length]!;
      n++;
      if (x < -20 || x > BANNER_W + 20 || y < 20 || y > BANNER_H - 20) continue;
      const onBand = y > BAND.top + 34 && y < BAND.bottom - 34;
      const inNight = y < BAND.top - 40 || y > BAND.bottom + 40;
      if (!onBand && !inNight) continue;
      out.push({ kind, x, y, rotate: (rand() - 0.5) * 44, scale: 0.8 + rand() * 0.5, ground: onBand ? "parchment" : "night" });
    }
  }
  return out;
}
