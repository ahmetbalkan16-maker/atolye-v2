import type { V3RenderPlan } from "../render/RenderPlanTypes";
import { HOOK_S } from "./LayoutCheck";

/**
 * The Short's opening subject: is the thing the title asks about on screen while the question is being asked?
 *
 * Owner, 7 Dec 2026, after the tulip Short `Z0oFADeqBvI` ("How Did One Tulip Cost More Than a House?"): YouTube Studio
 * showed 58.9 % of viewers swiped away (chose-to-view 41.1 %, the goal 58–60 %), and retention fell from 100 % to 70 %
 * between 0:03 and 0:06. Frames 0–6 s held the question title, two small stick figures on a code-drawn street set — and
 * no tulip and no house anywhere — while the lower ~34 % of the 1080×1920 frame was a flat empty brown ground. Every
 * opening row in QC.md had passed. The writer had asked for a tulip picture on line 0, but its search found nothing and
 * the designed one failed the judge, while the SAME episode had a real "Semper Augustus tulip" picture (10/10) found for
 * other scenes (s3, s6). Owner: "evet açılış kontrolü kur".
 *
 * So this check reads the render plan, not the script: the title's content words against whatever the viewer actually
 * sees in the first HOOK_S seconds (pictures, cards, map names, a non-drawn background). Pure: no file, no model, no
 * network, so it can run at plan time and be proven in a smoke script.
 */

/** Words that ask or frame a question, never name its subject. */
export const SUBJECT_STOP: ReadonlySet<string> = new Set([
  "how", "did", "does", "do", "why", "what", "when", "where", "who", "whom", "which", "whose",
  "could", "couldn", "would", "should", "will", "were", "was", "have", "has", "had", "been", "being",
  "that", "this", "these", "those", "with", "from", "into", "onto", "over", "under", "than", "then",
  "more", "most", "less", "much", "many", "cost", "costs", "make", "made", "really", "happened",
  "happen", "after", "before", "just", "only", "about", "their", "there", "they", "them", "your",
  "ever", "very", "still", "even", "become", "became", "start", "started", "sell", "sold", "beat",
  "the", "and", "for", "one", "two", "three",
]);

/** The words of a text as they are compared: lower case, split on anything that is not a letter. */
const wordsOf = (text: string): string[] => text.toLocaleLowerCase("en-US").split(/[^\p{L}]+/u).filter(Boolean);

/**
 * The question title's content words, in title order: hashtags dropped, stop words and short words dropped, each once.
 * "How Did One Tulip Cost More Than a House? #shorts" → ["tulip", "house"];
 * "Why Couldn't 290,000 Axis Troops Escape Stalingrad?" → ["axis", "troops", "escape", "stalingrad"].
 */
export function titleSubjectWords(title: string): string[] {
  const words = title
    .replace(/#\w+/g, " ")
    .toLocaleLowerCase("en-US")
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 4 && !SUBJECT_STOP.has(w));
  return [...new Set(words)];
}

/**
 * Short and long names of one object, mapped to one form: a question title says "fridge" while the archive's file and
 * caption say "refrigerator" (7 Dec 2026, preparing "Why Were Early Fridges Deadly?"). Only exact everyday pairs.
 */
const SAME_THING: ReadonlyMap<string, string> = new Map([
  ["refrigerator", "fridge"],
  ["telephone", "phone"],
  ["airplane", "plane"], ["aeroplane", "plane"],
  ["automobile", "car"],
  ["lightbulb", "bulb"],
  ["television", "tv"],
]);

/**
 * Whether two words name the same thing despite a plural or a short name (SAME_THING): a trailing "es" or "s" is dropped from either word when it is
 * longer than 4 letters ("houses" = "house", "spaniards" = "spaniard", "tulips" = "tulip"). Both readings are tried, so
 * "houses" (whose "es" is the word's own ending) still meets "house"; "axes" does not meet "axis".
 */
export function sameWord(a: string, b: string): boolean {
  const plain = (w: string) => (w.length > 4 ? [w, ...(w.endsWith("s") ? [w.slice(0, -1)] : []), ...(w.endsWith("es") ? [w.slice(0, -2)] : [])] : [w]);
  const forms = (w: string) => plain(w).map((x) => SAME_THING.get(x) ?? x);
  const other = new Set(forms(b));
  return forms(a).some((w) => other.has(w));
}

export interface OpeningSubjectResult {
  readonly ok: boolean;
  readonly words: readonly string[];
  readonly shown: readonly { readonly word: string; readonly where: string; readonly atS: number }[];
  readonly text: string;
}

/** Where a shown word was seen, as the QC row says it. */
const WHERE_TR: Readonly<Record<string, string>> = { resim: "resimde", "arka plan": "arka planda", kart: "kartta", harita: "haritada" };
const MAP_TEXT_KEYS: ReadonlySet<string> = new Set(["name", "label", "ad", "text", "title"]);

const fmtS = (s: number) => s.toFixed(1);
const hookLabel = (s: number) => (Number.isInteger(s) ? String(s) : fmtS(s));

/** Every string written on the map under a name-bearing key, with the frame its nearest enclosing entry starts at. */
function mapTexts(node: unknown, start: number, out: { text: string; start: number }[]): { text: string; start: number }[] {
  if (Array.isArray(node)) {
    for (const x of node) mapTexts(x, start, out);
    return out;
  }
  if (!node || typeof node !== "object") return out;
  const obj = node as Record<string, unknown>;
  const local = typeof obj.start === "number" ? obj.start : start;
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === "string" && MAP_TEXT_KEYS.has(key)) out.push({ text: value, start: local });
    else if (value && typeof value === "object") mapTexts(value, local, out);
  }
  return out;
}

/**
 * What the viewer sees in frames [0, hookS × fps) against the question's content words. `describe(src)` says what a
 * picture shows (the caller's own candidate text); a code-drawn set never counts, because it draws the scene, not the
 * object the title names. The title itself (`plan.question`) is not counted: that is the question, not its answer.
 *
 * `ok` is false when no title word is on screen, and true when the title has no content word to look for.
 */
export function openingSubjectCheck(input: {
  readonly title: string;
  readonly plan: Pick<V3RenderPlan, "fps" | "shots">;
  readonly describe: (src: string) => string;
  readonly hookS?: number;
}): OpeningSubjectResult {
  const hookS = input.hookS ?? HOOK_S;
  const fps = input.plan.fps;
  const hookFrames = hookS * fps;
  const words = titleSubjectWords(input.title);
  const texts: { text: string; where: string; atFrames: number }[] = [];
  for (const shot of input.plan.shots) {
    if (shot.start >= hookFrames) continue;
    const abs = (local: number) => shot.start + local;
    for (const insert of shot.inserts ?? []) {
      if (abs(insert.start) >= hookFrames) continue;
      texts.push({ text: `${input.describe(insert.src)} ${insert.caption ?? ""}`, where: "resim", atFrames: Math.max(0, abs(insert.start)) });
    }
    // A code-drawn set is composed from the scene's time of day, place and period, never from the object the title names.
    if (shot.background.kind !== "drawn" && shot.background.src) texts.push({ text: input.describe(shot.background.src), where: "arka plan", atFrames: Math.max(0, shot.start) });
    for (const card of shot.titleCards ?? []) {
      if (abs(card.start) >= hookFrames || card.style === "kapak" || card.style === "abone" || card.style === "kucukresim") continue;
      texts.push({ text: `${card.text} ${card.subtext ?? ""}`, where: "kart", atFrames: Math.max(0, abs(card.start)) });
    }
    for (const card of shot.infoCards ?? []) {
      if (abs(card.start) >= hookFrames) continue;
      const text = [card.title ?? "", ...(card.items ?? []).map((i) => i.text), ...(card.nodes ?? []).map((n) => n.label)].join(" ");
      texts.push({ text, where: "kart", atFrames: Math.max(0, abs(card.start)) });
    }
    if (shot.geoMap) {
      for (const item of mapTexts(shot.geoMap, 0, [])) {
        // A name written later is not on screen in the hook (map times are shot-local, like a card's).
        if (abs(item.start) >= hookFrames) continue;
        texts.push({ text: item.text, where: "harita", atFrames: Math.max(0, abs(item.start)) });
      }
    }
  }
  const shown: { word: string; where: string; atS: number }[] = [];
  for (const word of words) {
    const hit = texts.find((t) => wordsOf(t.text).some((w) => sameWord(w, word)));
    if (hit) shown.push({ word, where: hit.where, atS: hit.atFrames / fps });
  }
  const ok = shown.length > 0 || words.length === 0;
  const text =
    words.length === 0
      ? "Açılış konusu: başlıkta aranacak ad yok"
      : shown.length
        ? `Açılış konusu: ${shown.map((s) => `"${s.word}" ${fmtS(s.atS)} sn'de ${WHERE_TR[s.where] ?? s.where} görünüyor`).join(", ")} (ilk ${hookLabel(hookS)} sn)`
        : `Açılış konusu: başlıktaki ${words.map((w) => `"${w}"`).join(", ")} ilk ${hookLabel(hookS)} sn'de ekranda YOK (resim, kart, harita adı ya da arka plan olarak görünmeli; izleyici neyi sorduğumuzu görmeden kaydırıyor)`;
  return { ok, words, shown, text };
}

/** A picture the episode already has, offered as the opening picture. */
export interface PictureCandidate {
  readonly src: string;
  readonly text: string;
  readonly caption?: string;
  readonly designed: boolean;
  readonly video?: boolean;
}

/**
 * The first picture that shows one of the title's words: real pictures before designed ones (the tulip Short's designed
 * tulip was rejected while a real assignment picture of it passed 10/10), input order within each kind, archive film
 * skipped (it cannot be trusted to open on the object).
 */
export function openingSubjectPicture(words: readonly string[], candidates: readonly PictureCandidate[]): PictureCandidate | undefined {
  const hit = (c: PictureCandidate) => !c.video && words.length > 0 && wordsOf(c.text).some((w) => words.some((t) => sameWord(w, t)));
  const usable = candidates.filter(hit);
  return usable.find((c) => !c.designed) ?? usable[0];
}
