import type { CastCostume, CastFace } from "../episode/EpisodeTypes";
import type { V3Age, V3FaceShape, V3Look, V3Nose } from "../render/RenderPlanTypes";

/**
 * A face for every drawn character who has none of their own (owner, 4 Dec 2026: "karakterler çok basit geliyor ... biraz
 * daha gerçekçi gözüksün"). Until then only a real person with a portrait got a likeness (LikenessDesigner → `yuz`): every
 * invented character — the tulip Short's merchant, gardener and housewife — had the same white round head with dot eyes,
 * so they looked alike and like a stick figure. The same face system now draws them too: a skin tone, a face shape, a
 * nose, the detailed eyes, brows in their hair's colour and age lines, read from what the script already says (a dress or a
 * woman's voice, a young/old voice or role, a beard) and otherwise picked by the character's id, so a character keeps
 * their face in every scene and two characters rarely share one. A likeness the script or the likeness designer gave
 * (`yuz`) always wins. Pure: no file, no model.
 */

/** Natural skin tones, light to deep; the house style's period figures are mostly from the first five. */
export const SKIN_TONES = ["#f6d5b8", "#f0c8a2", "#e8b88f", "#dca77d", "#cf966b", "#b97d55", "#94613f"] as const;
const COMMON_SKIN = 4;

// Soft shapes only: "uzun" and "genis" read as a box on an invented face (kept for likenesses, which follow a portrait).
const MALE_SHAPES: readonly V3FaceShape[] = ["oval", "yuvarlak", "kare", "oval"];
const FEMALE_SHAPES: readonly V3FaceShape[] = ["oval", "yuvarlak"];
const MALE_NOSES: readonly V3Nose[] = ["duz", "iri", "kemerli", "duz", "kucuk"];
const FEMALE_NOSES: readonly V3Nose[] = ["kucuk", "kalkik", "duz", "kucuk"];

const OLD = /\b(old|elder|elderly|aged|veteran|grand(?:father|mother|ma|pa)|widow(?:er)?)\b|yaşlı|yasli|ihtiyar|nine|dede|kocakarı|emekli/i;
const YOUNG = /\b(young|boy|girl|child|kid|youth|apprentice|page|student|prince|princess)\b|genç|genc|çocuk|cocuk|çırak|cirak|oğlan|kız|şehzade/i;
const FEMALE = /\b(woman|women|wife|lady|queen|empress|mother|daughter|girl|widow|nun|maid|housewife|princess|sister|madam|mrs)\b|kadın|kadin|hanım|hanim|sultan[ae]|kraliçe|anne|kız|rahibe/i;

/** A small stable hash of the character's id (the same character, the same face everywhere). */
export function idHash(id: string): number {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

const pick = <T>(list: readonly T[], h: number, salt: number): T => list[(((h >>> salt) ^ Math.imul(h, salt + 7)) >>> 0) % list.length]!;

/** What the script says about the character: id, role, voice and clothes. */
export interface LookCues {
  readonly id: string;
  readonly rol?: string;
  readonly ses_id?: string;
  readonly kostum?: Pick<CastCostume, "giysi" | "sakal" | "biyik" | "sac">;
}

export function isFemale(c: LookCues): boolean {
  if (c.kostum?.giysi === "elbise") return true;
  if (/kadin|woman|female/i.test(c.ses_id ?? "")) return true;
  if (c.kostum?.sakal || c.kostum?.biyik) return false;
  return FEMALE.test(c.rol ?? "");
}

export function ageOf(c: LookCues): V3Age {
  const voice = c.ses_id ?? "";
  if (/yasli|old/i.test(voice) || OLD.test(c.rol ?? "")) return "yasli";
  if (/genc|young/i.test(voice) || YOUNG.test(c.rol ?? "")) return "genc";
  // A beard makes a grown man; otherwise a woman with no other cue reads young, a man middle-aged.
  if (c.kostum?.sakal) return "orta";
  return isFemale(c) ? "genc" : "orta";
}

/** Brow colour: the hair's, else dark brown; grey for the old. */
function browOf(c: LookCues, age: V3Age): string {
  if (age === "yasli") return "#8f8a84";
  return c.kostum?.sac?.renk ?? "#4a3423";
}

/** The character's face (CastFace, the script's own field names) when the script gave none. */
export function defaultFace(c: LookCues): CastFace {
  const h = idHash(c.id);
  const female = isFemale(c);
  const age = ageOf(c);
  return {
    sekil: pick(female ? FEMALE_SHAPES : MALE_SHAPES, h, 3),
    ten: SKIN_TONES[(h >>> 9) % COMMON_SKIN]!,
    burun: pick(female ? FEMALE_NOSES : MALE_NOSES, h, 13),
    goz: "detayli",
    kas_renk: browOf(c, age),
    yas: age,
  };
}

/** The face to draw: the script's or likeness designer's own (`yuz`, a real person's portrait) as it is, else the default. */
export function faceFor(c: LookCues & { readonly yuz?: CastFace }): CastFace {
  return c.yuz ?? defaultFace(c);
}

/** Render form of a face (V3Look). */
export function lookOf(y: CastFace): V3Look {
  return {
    ...(y.sekil ? { faceShape: y.sekil } : {}),
    ...(y.ten ? { skin: y.ten } : {}),
    ...(y.burun ? { nose: y.burun } : {}),
    ...(y.goz ? { eyes: y.goz } : {}),
    ...(y.kas_renk ? { browColor: y.kas_renk } : {}),
    ...(y.yas ? { age: y.yas } : {}),
  };
}
