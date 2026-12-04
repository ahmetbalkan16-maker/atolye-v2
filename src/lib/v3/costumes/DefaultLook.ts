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

/** Natural skin tones, light to deep. */
export const SKIN_TONES = ["#f6d5b8", "#f0c8a2", "#e8b88f", "#dca77d", "#cf966b", "#b97d55", "#94613f", "#7a4e33", "#5e3b27"] as const;

/**
 * The peoples a character comes from (the script's `koken`, 4 Dec 2026: "her dönem için farklı kıyafet ve karakter
 * olduğu için sonraki videolarda bunu hatalı yapmasını önle") and the skin tones drawn for each (indices into
 * SKIN_TONES). One video can bring peoples together — Pizarro and Atahualpa, Hannibal and Rome — so it is per character.
 */
export const ORIGIN_TONES = {
  "kuzey-avrupa": [0, 1, 2],
  "akdeniz": [1, 2, 3, 4],
  "orta-dogu": [2, 3, 4, 5],
  "kuzey-afrika": [3, 4, 5, 6],
  "sahra-alti-afrika": [6, 7, 8],
  "guney-asya": [4, 5, 6, 7],
  "dogu-asya": [1, 2, 3],
  "guneydogu-asya": [3, 4, 5],
  "orta-asya": [2, 3, 4],
  "amerika-yerli": [4, 5, 6],
  "okyanusya": [5, 6, 7],
} as const satisfies Record<string, readonly number[]>;
export type Origin = keyof typeof ORIGIN_TONES;
export const ORIGINS = Object.keys(ORIGIN_TONES) as Origin[];
/** Unknown people: the middle of the range, never the lightest or the deepest by chance. */
const UNKNOWN_TONES = [2, 3, 4] as const;

/**
 * A people read from the role, name and topic when the script gave none (first match wins; the specific before the broad).
 * Whole words only: "han" must not match Hannibal, "roman" not romantic, "mali" not animal. The Turkish words use a
 * start/space boundary because \b does not see ı, ş, ç, ğ as letters.
 */
// A stem under five letters must end there or take a Turkish suffix (Romalı, Hunlar), so roma is not romantic, hun not hunter.
const tr = (words: string) =>
  new RegExp(`(?:^|[\s(,/-])(?:${words.split("|").map((w) => (w.length >= 5 ? w : `${w}(?=$|[^a-zçğıöşü]|l[ıiuü]|ler|lar)`)).join("|")})`, "i");
const ORIGIN_WORDS: readonly (readonly [Origin, RegExp, RegExp])[] = [
  ["amerika-yerli", /\b(inca|inka|aztec|maya|mexica|cherokee|sioux|apache|comanche|lakota|iroquois|native american|tlaxcal\w*|quechua|mapuche)\b/i, tr("inka|yerli|aztek")],
  ["sahra-alti-afrika", /\b(zulu|mali|malian|songhai|ashanti|asante|ethiopian|abyssinian|nubian|kushite|bantu|yoruba|igbo|beninese|kongo|swahili|mansa)\b/i, tr("zulu|habeş|malili")],
  ["kuzey-afrika", /\b(carthag\w*|punic|numidian|berber|moor|moorish|egyptian|mamluk|libyan|tunisian|algerian|moroccan)\b/i, tr("kartaca|mısır|memlük|berberi")],
  ["dogu-asya", /\b(japanese|samurai|shogun|ronin|ninja|chinese|ming|qing|korean|joseon|goryeo)\b/i, tr("japon|samuray|çin|kore")],
  ["guneydogu-asya", /\b(khmer|siamese|thai|vietnamese|burmese|malay|javanese|filipino)\b/i, tr("vietnam|siyam")],
  ["guney-asya", /\b(indian|mughal|maratha|rajput|sikh|bengali|tamil|maurya)\b/i, tr("hint|babür")],
  ["orta-asya", /\b(mongol\w*|khan|tatar|kazakh|uzbek|timurid|huns?|scythian|turkmen|g[oö]kt[uü]rk)\b/i, tr("moğol|hun|tatar|göktürk")],
  ["orta-dogu", /\b(ottoman|turk\w*|janissar\w*|sultan|persian|sasanian|achaemenid|arab\w*|caliph|abbasid|umayyad|seljuk|assyrian|babylonian|hebrew|israelite|iranian|iraqi|syrian)\b/i, tr("osmanlı|yeniçeri|türk|fars|arap|selçuklu")],
  ["akdeniz", /\b(roman|romans|legion\w*|centurion|greek|spartan|athenian|macedonian|byzantine|venetian|genoese|italian|spanish|spaniard|conquistador|portuguese|sicilian|etruscan)\b/i, tr("romalı|roma|lejyon|yunan|bizans|venedik|ispanyol")],
  ["kuzey-avrupa", /\b(dutch|english|british|german|prussian|viking|norse|saxon|frank|frankish|scottish|irish|swedish|danish|norwegian|polish|russian|french|flemish)\b/i, tr("hollandalı|hollanda|ingiliz|alman|viking|rus|fransız")],
];

export function originOf(c: { readonly koken?: string; readonly rol?: string; readonly ad?: string }): Origin | undefined {
  const given = c.koken?.trim().toLowerCase();
  if (given && given in ORIGIN_TONES) return given as Origin;
  const text = `${c.rol ?? ""} ${c.ad ?? ""}`;
  return ORIGIN_WORDS.find(([, en, turkish]) => en.test(text) || turkish?.test(text))?.[0];
}

/**
 * Social classes a script may name (Kostüm brain proposal, 4 Dec 2026: "medieval attire was strictly divided by social
 * classes"): "halk" labourers, peasants and common soldiers; "esnaf" merchants, craftsmen and townsfolk; "asil" nobles,
 * rulers and high clergy. The dress itself comes from the catalog's rank notes; here the class only leans the skin inside
 * the character's people's range — outdoor work weathers it, indoor wealth keeps it pale.
 */
export const SOCIAL_CLASSES = ["halk", "esnaf", "asil"] as const;
export type SocialClass = (typeof SOCIAL_CLASSES)[number];

export function socialClassOf(c: { readonly sinif?: string }): SocialClass | undefined {
  const given = c.sinif?.trim().toLowerCase();
  return SOCIAL_CLASSES.find((k) => k === given);
}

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
  readonly ad?: string;
  /** The script's people (ORIGINS); none: read from the role and name. */
  readonly koken?: string;
  /** The script's social class (SOCIAL_CLASSES); none or unknown: the whole range. */
  readonly sinif?: string;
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

/**
 * The skin tone in the character's people's range (by id within it), the middle range for an unknown people. A "halk"
 * character takes the darker half of it, an "asil" the paler half (ranges run light to deep); "esnaf" and none: all of it.
 */
function skinOf(c: LookCues, h: number): string {
  const origin = originOf(c);
  const whole: readonly number[] = origin ? ORIGIN_TONES[origin] : UNKNOWN_TONES;
  const social = socialClassOf(c);
  const range = social === "halk" ? whole.slice(whole.length >> 1) : social === "asil" ? whole.slice(0, Math.ceil(whole.length / 2)) : whole;
  return SKIN_TONES[range[(h >>> 9) % range.length]!]!;
}

/** The character's face (CastFace, the script's own field names) when the script gave none. */
export function defaultFace(c: LookCues): CastFace {
  const h = idHash(c.id);
  const female = isFemale(c);
  const age = ageOf(c);
  return {
    sekil: pick(female ? FEMALE_SHAPES : MALE_SHAPES, h, 3),
    ten: skinOf(c, h),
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

/**
 * The year a period string starts in ("331 BC" → -331, "1634–1637" → 1634, "11 November 1940" → 1940, "MÖ 44" → -44);
 * undefined when none. A day of the month is not a year: a number marked BC/MÖ wins, then with a month named the first
 * number above 31, else the first number.
 */
const MONTH = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|oca|şub|nis|haz|tem|ağu|eyl|eki|kas|ara)/i;
export function periodYear(donem: string): number | undefined {
  const bc = /(\d{1,4})\s*(BC|BCE|MÖ|M\.Ö\.)/i.exec(donem) ?? /(MÖ|M\.Ö\.)\s*(\d{1,4})/i.exec(donem);
  if (bc) return -Number(/\d+/.exec(bc[0])![0]);
  const nums = [...donem.matchAll(/\d{1,4}/g)].map((m) => Number(m[0]));
  // With a month named, the numbers up to 31 are days when a year stands beside them.
  const dated = donem.split(/[^\p{L}]+/u).some((w) => MONTH.test(w)) && nums.some((n) => n > 31);
  return dated ? nums.find((n) => n > 31) : nums[0];
}

/** Ancient and early-medieval tunics went over bare legs (legionaries, hoplites, Carthaginians): legs in the skin. */
export const BARE_LEGS_UNTIL = 600;
export function bareLegs(garment: string, donem: string): boolean {
  const y = periodYear(donem);
  return garment === "tunik" && y !== undefined && y <= BARE_LEGS_UNTIL;
}
