import type { Episode } from "../episode/EpisodeTypes";
import { splitDirections } from "../tts/StageDirections";

/**
 * Stock "AI-slop" phrasing in the narration (owner goal 30 Nov 2026: the writer's lines should not read like a language
 * model's filler). Our own short list of high-precision patterns, written from the general idea only: each one is a
 * phrase a model reaches for and a historian rarely says in a spoken line of 22 words. A real historical sentence must
 * not trip it ("the Battle of the Nile was not a siege but a naval battle", the Bayeux Tapestry), so the patterns hold
 * the filler's own words or three abstract nouns in a row, never a bare topic word.
 *
 * Asked of the writer in the same repair rounds as the story rules (a valid script is never lost over it) and counted
 * by the quality gate as a small deduction in the story area, never a blocker. Pure: the episode alone, no model, no
 * files. English (US) is the default narration; the few Turkish stock phrases are matched too.
 */

/** Most repair asks one script gets for it: a model told about every phrase at once rewrites the whole script. */
export const SLOP_MAX_ASKS = 3;
/** Em dashes in one spoken line from which the line counts as a pile-up. */
export const DASH_LINE_MIN = 3;
/** Em dashes across the lines of one scene from which the scene counts as a pile-up. */
export const DASH_SCENE_MIN = 5;

/** Folded like StoryRules/taskWords: ı→i, İ→I, no marks, lower case, one kind of apostrophe. */
const fold = (text: string) =>
  text
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'");

/** Abstract nouns that make a list of three a slogan ("courage, sacrifice and resilience"); English and Turkish, folded. */
const ABSTRACT_ALT = [
  "courage", "bravery", "sacrifice", "resilience", "determination", "ambition", "betrayal", "power", "glory", "honor", "honour", "loyalty",
  "hope", "faith", "fear", "greed", "pride", "destiny", "freedom", "strength", "perseverance", "wisdom", "unity", "survival", "legacy", "vision", "resolve",
  "cesaret", "fedakarlik", "direnc", "kararlilik", "umut", "ihtiras", "sadakat", "ozgurluk", "onur", "guc", "zafer", "inanc", "korku", "hirs", "gurur",
].join("|");

interface SlopPattern {
  /** Short name of the habit, said to the writer. */
  readonly label: string;
  readonly re: RegExp;
}

/** Applied to the folded line. Every regex is own work and kept narrow; the smoke scenarios list what each must not hit. */
const PATTERNS: readonly SlopPattern[] = [
  { label: '"not just X, but Y" frame', re: /\bnot (?:just|merely|simply)\b[^.!?;]{1,50}?(?:,|--|—)\s*(?:but|it|this|that)\b/ },
  { label: "\"it's not X, it's Y\" frame", re: new RegExp(`\\b(?:it|this|that)(?:'s| is| was)(?: not|n't)\\s+(?:just |merely |about )*[^.!?;,]{0,40}?\\b(?:${ABSTRACT_ALT})\\b[^.!?;,]{0,20},\\s*(?:it|this|that)(?:'s| is| was)\\b`) },
  { label: "\"it's not X, it's Y\" frame", re: new RegExp(`\\b(?:it|this|that)(?:'s| is| was)(?: not|n't)\\s+(?:just |merely |about )*[^.!?;,]{1,40},\\s*(?:it|this|that)(?:'s| is| was)\\s+(?:about |a |an |the )?(?:\\w+ ){0,2}?(?:${ABSTRACT_ALT})\\b`) },
  { label: '"serves as a testament/reminder"', re: /\b(?:serves?|served|stands?|stood|remains?|remained) as (?:a |an )?(?:\w+ )?(?:testament|reminder)\b/ },
  { label: '"a testament to"', re: /\ba (?:\w+ )?testament to\b/ },
  { label: '"delve into"', re: /\bdelv(?:e|es|ed|ing) (?:in|into|deeper)\b/ },
  { label: '"tapestry"', re: /(?<!bayeux )\b(?:rich |intricate |complex |vast |woven )?tapestry of\b(?! \d)|\b(?:rich|intricate|complex|vast) tapestry\b/ },
  { label: '"in the annals of history"', re: /\b(?:in )?the annals of (?:history|time|war)\b/ },
  { label: '"little did they know"', re: /\blittle did (?:they|he|she|we|you|i|the \w+) know\b/ },
  { label: '"the stage was set"', re: /\bthe stage (?:was|is|had been) (?:now |finally )?set\b/ },
  { label: '"a pivotal/defining moment"', re: /\ba (?:pivotal|defining|watershed|seminal) (?:moment|chapter)\b/ },
  { label: '"changed the course of history"', re: /\b(?:chang|alter|reshap)(?:e|ed|es|ing) the (?:entire |whole )?course of (?:human |world )?history\b|\bforever (?:chang|alter|reshap)(?:ed|es|ing)\b[^.!?;]{0,30}\bhistory\b/ },
  { label: '"in a world where"', re: /\bin a world where\b/ },
  { label: '"game-changer"', re: /\bgame[- ]chang(?:er|ers|ing)\b/ },
  { label: '"it is worth noting"', re: /\bit(?:'s| is) (?:worth|important to) (?:noting|mentioning|remembering|note)\b/ },
  { label: '"navigate the complexities"', re: /\bnavigat(?:e|es|ed|ing) the (?:complexit(?:y|ies)|intricacies|nuances)\b/ },
  { label: '"rich history"', re: /\ba rich (?:history|heritage|legacy)\b|\brich history\b/ },
  { label: '"echoes through history"', re: /\becho(?:es|ed|ing)? (?:through|across|down) (?:the )?(?:history|ages|centuries|annals|time)\b/ },
  { label: "three abstract nouns in a row", re: new RegExp(`\\b(?:${ABSTRACT_ALT}), (?:${ABSTRACT_ALT}),? (?:and|ve|&) (?:${ABSTRACT_ALT})\\b`) },
  { label: "\"but here's the thing\"", re: /\bbut here(?:'s| is) the thing\b|\bhere(?:'s| is) the thing:/ },
  { label: "\"let's dive in\"", re: /\blet(?:'s| us) (?:dive|jump|delve|plunge) (?:right )?(?:in|into)\b/ },
  { label: 'closing moral "and that, dear viewer"', re: /\band that,? (?:dear |my )?(?:viewers?|friends|folks|reader)\b|\band so,? dear (?:viewer|friends|folks)\b/ },
  // Turkish (folded: no dotted or cedilla letters).
  { label: 'Turkish "tarihin akisini degistirdi"', re: /\btarihin akisini (?:sonsuza dek |kalici olarak |butunuyle )?degistir/ },
  { label: 'Turkish "bilmiyorlardi ki"', re: /\bbilmiyor(?:lardi|du) ki\b/ },
  { label: 'Turkish "sahne hazirdi"', re: /\bsahne (?:artik )?hazirdi\b/ },
  { label: 'Turkish "sevgili izleyici"', re: /\bve iste,? sevgili izleyici|\bsevgili izleyici(?:ler)?,? (?:bu hikaye|iste)\b/ },
  { label: 'Turkish "bu hikaye bize ... ogretiyor"', re: /\bbu hikaye bize\b[^.!?;]{0,40}\bogret/ },
  { label: 'Turkish "zengin bir tarihe sahip"', re: /\bzengin bir (?:tarihe|mirasa) sahip\b|\btarihin tozlu sayfalar/ },
  { label: 'Turkish "bir kanitidir"', re: /\bbir kanitidir\b/ },
];

/** One stock phrase found in a spoken line. */
export interface SlopHit {
  readonly sahne: string;
  /** 0-based line index in the scene. */
  readonly satir: number;
  /** The words that matched, folded (no accents, lower case). */
  readonly phrase: string;
  /** The habit it belongs to, for the ask and the gate row. */
  readonly label: string;
}

/**
 * Every stock phrase in the episode's spoken lines (narrator and characters, stage directions dropped), in the order told,
 * one hit per line and habit. A line with DASH_LINE_MIN em dashes, or a scene stacking DASH_SCENE_MIN, counts once.
 */
export function slopHits(episode: unknown): SlopHit[] {
  if (!episode || typeof episode !== "object" || !Array.isArray((episode as Episode).sahneler)) return [];
  const out: SlopHit[] = [];
  for (const s of (episode as Episode).sahneler) {
    const id = s?.id ?? "?";
    const lines = Array.isArray(s?.satirlar) ? s.satirlar : [];
    let dashes = 0;
    let dashed = -1;
    lines.forEach((l, i) => {
      if (typeof l?.metin !== "string") return;
      const speech = splitDirections(l.metin).speech;
      if (!speech) return;
      const text = fold(speech);
      const seen = new Set<string>();
      for (const p of PATTERNS) {
        const m = p.re.exec(text);
        if (!m || seen.has(p.label)) continue;
        seen.add(p.label);
        out.push({ sahne: id, satir: i, phrase: m[0].trim(), label: p.label });
      }
      const n = (speech.match(/—/g) ?? []).length;
      if (n >= DASH_LINE_MIN) out.push({ sahne: id, satir: i, phrase: `${n} em dashes in one line`, label: "em-dash pile-up" });
      else if (n) {
        dashes += n;
        if (dashed < 0) dashed = i;
      }
    });
    if (dashes >= DASH_SCENE_MIN) out.push({ sahne: id, satir: dashed, phrase: `${dashes} em dashes in one scene`, label: "em-dash pile-up" });
  }
  return out;
}

/**
 * The writer's repair asks for stock phrases (at most SLOP_MAX_ASKS, one of each habit before a second of the same):
 * scene, line, the phrase, and the request for a plain, concrete rewrite.
 */
export function slopProblems(episode: unknown): string[] {
  const hits = slopHits(episode);
  const firsts = hits.filter((h, i) => hits.findIndex((o) => o.label === h.label) === i);
  const rest = hits.filter((h) => !firsts.includes(h));
  return [...firsts, ...rest].slice(0, SLOP_MAX_ASKS).map(
    (h) =>
      `scene "${h.sahne}" line ${h.satir + 1} uses a stock AI phrase "${h.phrase.slice(0, 60)}" (${h.label}): say it plainly and concretely instead — who did what, where, with which number or object, in the line's own voice; no filler, no slogan, no moral — AI SLOP`,
  );
}
