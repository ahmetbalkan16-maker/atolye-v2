import type { V3Accessory, V3CastMember, V3Emotion } from "../../../src/lib/v3/render/RenderPlanTypes";
import { type Pose, REST_POSE } from "../character/rig";
import type { ChannelCategory } from "./channelArtLayout";

/**
 * The six characters of the channel art, one per video category (owner, 3 Dec 2026): built from our own puppet
 * (`character/Character.tsx`), garments and costume packs exactly as the videos draw them. Hats and props that no pack
 * has are doodled here in code (no image files) in the packs' own style: ink outline, flat fills. Nothing here is a real
 * person's likeness, a logo or an insignia, and the king's sword stays in its scabbard (owner's criteria: nothing that
 * could cost the channel its monetization).
 */
const INK = "#1d1b26";
const GOLD = "#e1ad3e";
const GOLD_DARK = "#b9842a";
const stroke = (w: number) => `stroke:${INK};stroke-width:${w};stroke-linejoin:round;stroke-linecap:round`;

/** The pack id of the accessories drawn in code (never a folder on disk; the loader is asked only for the others). */
export const CODE_PACK = "kanal";

/** Held items sit in hand space, which turns with the forearm; this turns them back upright for a forearm at `a` degrees. */
const upright = (a: number, body: string) => `<g transform="rotate(${a})">${body}</g>`;

/** A king's crown: gold band, five round-tipped points, jewels; tipped a little like a doodle. */
export const CROWN_MARKUP = `<g transform="rotate(-7 0 -92)">
<path d="M-72 -90 L-80 -196 L-40 -150 L0 -214 L40 -150 L80 -196 L72 -90 Q0 -72 -72 -90 Z" style="fill:${GOLD};${stroke(6)}"/>
<path d="M-73 -112 Q0 -94 73 -112 L72 -90 Q0 -72 -72 -90 Z" style="fill:${GOLD_DARK};${stroke(5)}"/>
<circle cx="-80" cy="-202" r="11" style="fill:#fff6dc;${stroke(4.5)}"/>
<circle cx="0" cy="-220" r="12" style="fill:#fff6dc;${stroke(4.5)}"/>
<circle cx="80" cy="-202" r="11" style="fill:#fff6dc;${stroke(4.5)}"/>
<circle cx="-36" cy="-94" r="9" style="fill:#b8283a;${stroke(3.5)}"/>
<circle cx="0" cy="-90" r="10" style="fill:#3f6fb5;${stroke(3.5)}"/>
<circle cx="36" cy="-94" r="9" style="fill:#b8283a;${stroke(3.5)}"/>
<path d="M-52 -140 L-46 -176" style="fill:none;stroke:#fff6dc;stroke-width:6;stroke-linecap:round;opacity:0.7"/>
</g>`;

/** A Victorian top hat with a red band, tipped forward. */
export const TOP_HAT_MARKUP = `<g transform="rotate(-13 0 -92)">
<path d="M-66 -96 L-58 -256 Q0 -272 58 -256 L66 -96 Z" style="fill:#2a2630;${stroke(6)}"/>
<ellipse cx="0" cy="-256" rx="58" ry="13" style="fill:#3b3644;${stroke(5)}"/>
<path d="M-65 -118 L-62 -150 Q0 -138 62 -150 L65 -118 Q0 -106 -65 -118 Z" style="fill:#b8283a;${stroke(4)}"/>
<rect x="-14" y="-146" width="28" height="30" rx="4" style="fill:none;stroke:${GOLD};stroke-width:6"/>
<ellipse cx="0" cy="-94" rx="124" ry="19" style="fill:#2a2630;${stroke(6)}"/>
<path d="M-40 -180 L-36 -232" style="fill:none;stroke:#ffffff;stroke-width:6;stroke-linecap:round;opacity:0.35"/>
</g>`;

/** Round spectacles over the eyes (head space: the eyes sit at x = -21 and 41, y = -4). */
export const GLASSES_MARKUP = `<g>
<circle cx="-21" cy="-4" r="29" style="fill:#bfe3f2;fill-opacity:0.4;${stroke(6)}"/>
<circle cx="41" cy="-4" r="29" style="fill:#bfe3f2;fill-opacity:0.4;${stroke(6)}"/>
<path d="M8 -6 Q10 -14 12 -6" style="fill:none;${stroke(5)}"/>
<path d="M-50 -6 L-98 -16" style="fill:none;${stroke(5)}"/>
<path d="M-34 -16 Q-22 -26 -8 -18" style="fill:none;stroke:#ffffff;stroke-width:5;stroke-linecap:round;opacity:0.8"/>
</g>`;

/** A sword resting in its scabbard, held like a cane: round pommel, rounded tip, never drawn. Grip at the palm. */
export const SCABBARD_MARKUP = `<g>
<path d="M-12 12 L-12 156 Q-12 172 0 172 Q12 172 12 156 L12 12 Z" style="fill:#5a3a26;${stroke(5)}"/>
<path d="M-12 52 L12 52 M-12 118 L12 118" style="fill:none;stroke:${GOLD};stroke-width:7"/>
<path d="M-12 150 Q-12 172 0 172 Q12 172 12 150 Z" style="fill:${GOLD};${stroke(4)}"/>
<path d="M-5 24 L-5 140" style="fill:none;stroke:#8a5f3e;stroke-width:4;stroke-linecap:round"/>
<rect x="-36" y="-2" width="72" height="16" rx="8" style="fill:${GOLD};${stroke(5)}"/>
<rect x="-9" y="-46" width="18" height="46" rx="6" style="fill:#4a2e1c;${stroke(4.5)}"/>
<circle cx="0" cy="-58" r="13" style="fill:${GOLD};${stroke(4.5)}"/>
</g>`;

/** A price chart on a card, the red line falling; held a little above the palm. `a` is the forearm angle. */
export const CHART_CARD_MARKUP = (a: number) =>
  upright(
    a,
    `<g transform="translate(-6 -112) scale(0.9)">
<rect x="-84" y="-64" width="168" height="128" rx="10" style="fill:#fff6dc;${stroke(5.5)}"/>
<path d="M-62 -42 L-62 40 L64 40" style="fill:none;${stroke(4.5)}"/>
<path d="M-56 -34 L-30 -14 L-12 -28 L16 8 L34 0 L56 26" style="fill:none;stroke:#b8283a;stroke-width:7;stroke-linecap:round;stroke-linejoin:round"/>
<path d="M58 28 L38 28 L56 8 Z" style="fill:#b8283a;stroke:#b8283a;stroke-width:3;stroke-linejoin:round"/>
<circle cx="-34" cy="-40" r="9" style="fill:${GOLD};${stroke(3.5)}"/>
<circle cx="-8" cy="-44" r="9" style="fill:${GOLD};${stroke(3.5)}"/>
</g>`,
  );

/** A round flask with green liquid and bubbles. */
export const FLASK_MARKUP = (a: number) =>
  upright(
    a,
    `<g transform="translate(0 -22)">
<path d="M-15 -128 L-15 -84 L-60 0 Q-66 22 -44 22 L44 22 Q66 22 60 0 L15 -84 L15 -128 Z" style="fill:#e4f4fa;fill-opacity:0.9;${stroke(5.5)}"/>
<path d="M-38 -26 L38 -26 L58 0 Q64 20 44 20 L-44 20 Q-64 20 -58 0 Z" style="fill:#4ec58a;${stroke(3.5)}"/>
<rect x="-22" y="-138" width="44" height="14" rx="6" style="fill:#fff6dc;${stroke(5)}"/>
<circle cx="-12" cy="-44" r="9" style="fill:#c9f5dc;${stroke(3.5)}"/>
<circle cx="14" cy="-62" r="7" style="fill:#c9f5dc;${stroke(3.5)}"/>
<circle cx="4" cy="-96" r="5" style="fill:#c9f5dc;${stroke(3)}"/>
<path d="M-26 -10 L-14 -4" style="fill:none;stroke:#ffffff;stroke-width:5;stroke-linecap:round;opacity:0.8"/>
</g>`,
  );

/** A space helmet carried under the arm: white shell, dark visor with a gold sheen. */
export const HELMET_MARKUP = (a: number) =>
  upright(
    a,
    `<g transform="translate(0 -30)">
<circle cx="0" cy="0" r="66" style="fill:#f4f1e8;${stroke(6)}"/>
<ellipse cx="18" cy="-4" rx="44" ry="38" style="fill:#1c2b4d;${stroke(5)}"/>
<path d="M-4 -22 Q16 -34 38 -22" style="fill:none;stroke:#8fd0ea;stroke-width:6;stroke-linecap:round"/>
<path d="M10 4 Q24 12 38 2" style="fill:none;stroke:${GOLD};stroke-width:5;stroke-linecap:round;opacity:0.9"/>
<rect x="-42" y="52" width="84" height="22" rx="9" style="fill:#cfd6e0;${stroke(5)}"/>
</g>`,
  );

/** The forearm angle of a cast member's front arm: a held prop is turned back upright by it. */
const forearmOf = (category: ChannelCategory): number => {
  const p = CHANNEL_CAST.find((c) => c.category === category)!.pose;
  return p.armFront[0] + p.armFront[1];
};

/** Every accessory drawn in code, keyed like a pack's (`kanal/<id>`); the held ones are built for their pose. */
export function codeAccessories(): V3Accessory[] {
  const angles = { banker: forearmOf("economy"), scientist: forearmOf("science"), astronaut: forearmOf("space") };
  return [
    { id: `${CODE_PACK}/crown`, slot: "head", markup: CROWN_MARKUP },
    { id: `${CODE_PACK}/top-hat`, slot: "head", markup: TOP_HAT_MARKUP },
    { id: `${CODE_PACK}/glasses`, slot: "head", markup: GLASSES_MARKUP },
    { id: `${CODE_PACK}/scabbard`, slot: "hand", markup: SCABBARD_MARKUP, grip: true },
    { id: `${CODE_PACK}/chart-card`, slot: "hand", markup: CHART_CARD_MARKUP(angles.banker) },
    { id: `${CODE_PACK}/flask`, slot: "hand", markup: FLASK_MARKUP(angles.scientist) },
    { id: `${CODE_PACK}/helmet`, slot: "hand", markup: HELMET_MARKUP(angles.astronaut) },
  ];
}

export interface ChannelPerformer {
  readonly category: ChannelCategory;
  readonly member: V3CastMember;
  readonly pose: Pose;
  readonly emotion: V3Emotion;
  readonly viseme: "X" | "B" | "C" | "D";
}

const member = (id: string, name: string, costume: V3CastMember["costume"]): V3CastMember => ({ id, name, scale: 1, style: "kukla", costume });
const pose = (p: Partial<Pose>): Pose => ({ ...REST_POSE, ...p });

/** The cast, in category order. Facing and place come from `bannerLayout`. */
export const CHANNEL_CAST: readonly ChannelPerformer[] = [
  {
    category: "war",
    emotion: "mutlu",
    viseme: "X",
    member: member("king", "The King", {
      pack: "ottoman-1453",
      garment: "zirh",
      colors: { main: "#b8283a", second: "#7a1f2b", inner: "#2a1f14", trim: GOLD },
      head: `${CODE_PACK}/crown`,
      beard: "sakal-kahve",
      handFront: `${CODE_PACK}/scabbard`,
      chest: "ortak/altin-zincir",
      cape: "#7a1f2b",
      shoes: "kahve-cizme",
      hair: { style: "kisa", color: "#6b4428" },
    }),
    pose: pose({ headTilt: 4, armFront: [20, -20], handFront: "yumruk", armBack: [34, -70], handBack: "yumruk" }),
  },
  {
    category: "events",
    emotion: "mutlu",
    viseme: "X",
    member: member("conman", "The Gentleman", {
      pack: "ottoman-1453",
      garment: "ceket",
      colors: { main: "#5a2a3a", second: "#2a2630", inner: "#fff6dc", trim: GOLD },
      head: `${CODE_PACK}/top-hat`,
      mustache: "biyik-ince",
      shoes: "siyah",
      hair: { style: "yan_ayrik", color: "#2a1f14" },
    }),
    pose: pose({ lean: 3, headTilt: -8, armBack: [150, 14], handBack: "acik", armFront: [20, 24] }),
  },
  {
    category: "economy",
    emotion: "saskin",
    viseme: "X",
    member: member("banker", "The Banker", {
      pack: "ottoman-1453",
      garment: "takim",
      colors: { main: "#1f4a3a", second: "#1f4a3a", inner: "#ffffff", trim: GOLD },
      handFront: `${CODE_PACK}/chart-card`,
      mustache: "biyik-beyaz",
      chest: "ortak/altin-zincir",
      shoes: "siyah",
      hair: { style: "seyrek", color: "#8a8a96" },
    }),
    pose: pose({ headTilt: 6, armFront: [50, 45], handFront: "acik", armBack: [12, 16] }),
  },
  {
    category: "politics",
    emotion: "mutlu",
    viseme: "C",
    member: member("politician", "The Politician", {
      pack: "ottoman-1453",
      garment: "takim",
      colors: { main: "#1f3a63", second: "#1f3a63", inner: "#ffffff", trim: "#b8283a" },
      shoes: "siyah",
      hair: { style: "geriye", color: "#3b2a22" },
    }),
    pose: pose({ lean: 3, headTilt: -3, armFront: [34, 70], handFront: "acik", armBack: [14, 18] }),
  },
  {
    category: "science",
    emotion: "mutlu",
    viseme: "X",
    member: member("scientist", "The Scientist", {
      pack: "ottoman-1453",
      garment: "ceket",
      colors: { main: "#f4f1e8", second: "#3a4a63", inner: "#4f86c6", trim: "#9fb4c8" },
      head: `${CODE_PACK}/glasses`,
      handFront: `${CODE_PACK}/flask`,
      shoes: "kahve",
      hair: { style: "kivircik", color: "#7a3b1e" },
    }),
    pose: pose({ lean: 2, headTilt: 5, armFront: [100, 14], handFront: "yumruk", armBack: [14, 12] }),
  },
  {
    category: "space",
    emotion: "mutlu",
    viseme: "B",
    member: member("astronaut", "The Astronaut", {
      pack: "ottoman-1453",
      garment: "uniforma",
      colors: { main: "#eef0f4", second: "#cfd6e0", inner: "#cfd6e0", trim: "#e8872e" },
      handFront: `${CODE_PACK}/helmet`,
      shoes: "kahve",
      hair: { style: "kisa", color: "#3b2a22" },
    }),
    pose: pose({ headTilt: -4, armFront: [38, -20], handFront: "yumruk", armBack: [150, 14], handBack: "acik" }),
  },
];

/**
 * The cast without the code-drawn parts, for `loadAccessories` (which reads packs from disk and would refuse the
 * `kanal` pack): the script loads the pack accessories every member wears and hands them to the composition.
 */
export function packCast(): V3CastMember[] {
  const fromPack = (ref: string | undefined) => (ref && !ref.startsWith(`${CODE_PACK}/`) ? ref : undefined);
  return CHANNEL_CAST.map(({ member: m }) => {
    const { head, handFront, ...rest } = m.costume;
    const h = fromPack(head);
    const f = fromPack(handFront);
    return { ...m, costume: { ...rest, ...(h ? { head: h } : {}), ...(f ? { handFront: f } : {}) } };
  });
}
