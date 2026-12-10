import type { PackCatalogEntry } from "../costumes/CostumePackLoader";
import type { Episode } from "../episode/EpisodeTypes";
import type { LandTest } from "../maps/LandUnits";
import { countWords, type EpisodeValidation, validateEpisode } from "../episode/EpisodeValidator";
import { isShorts } from "../render/Format";
import { normalizeForMatch } from "../research/SourceResearch";
import { splitDirections } from "../tts/StageDirections";
import { addToldCrowds, crowdProblems } from "./CrowdRules";
import { hookFollowProblems, splitHookFollow } from "./HookFollow";
import { questionFirst, questionProblems } from "./QuestionTitle";
import { backstoryProblems } from "./ShortOpening";
import { longOpeningProblems } from "./LongOpening";
import { slopProblems } from "./SlopCheck";
import { satireProblems } from "./SatireCheck";
import { misconceptionProblems } from "./MisconceptionCheck";
import { storyRuleProblems } from "./StoryRules";
import { addToldStrengths } from "./ToldNumbers";
import { fixFieldLimits, normalizeDraft } from "./DraftNormalizer";
import { directBattleMaps, keepOpeningOnMap, livenStillMaps, mapProblems, markMapPictures, shareProblems, SHORT_SHARES_FROM_S } from "./MapRules";
import { isLongForm, writeLongScript } from "./LongForm";
import { factCheckPrompt, isShortBrief, lengthPrompt, orderFidelityPrompt, repairPrompt, type ScriptBrief, type ScriptLanguage, type SourceBank, supportCheckPrompt, wordBudget, writingPrompt } from "./ScriptPrompts";
import { briefMapMode, openingRecipeOf } from "./CategoryPrompts";
import { firstTurnScriptProblems } from "../council/FirstTurn";
import { type V3Budget, V3BudgetError, type V3ModelChoice } from "./V3Budget";

/**
 * V3 script writer: write → extract JSON → validate (up to two repair rounds) → a separate fact-check pass whose
 * corrections are applied to the lines. Every model call goes through the episode budget.
 */
export class ScriptError extends Error {
  constructor(
    readonly code: "V3_SCRIPT_NO_JSON" | "V3_SCRIPT_JSON_CUT" | "V3_SCRIPT_JSON_SYNTAX" | "V3_SCRIPT_REFUSED" | "V3_SCRIPT_INVALID" | "V3_SCRIPT_HISTORY",
    message: string,
    /** The last draft that failed, kept for diagnosis. */
    readonly draft?: string,
    /** V3_SCRIPT_HISTORY: what the history gate found wrong, for the next draft's writer (atolye-v3 tarih-hatalari.json). */
    readonly reasons?: readonly string[],
  ) {
    super(`${code}: ${message}`);
  }
}

export type FactVerdict = "dogru" | "tartismali" | "yanlis" | "kaynaksiz";

export interface FactClaim {
  readonly sahne: string;
  readonly satir: number;
  readonly karar: FactVerdict;
  readonly gerekce?: string;
  readonly yeni_metin?: string;
  readonly kaynak_onerisi?: string;
  /**
   * The cast id who should say the corrected line, when history gives it to another character (Cannae Short, 9 Nov
   * 2026: Maharbal, not Hannibal, urged the march on Rome — the text alone could not put that right).
   */
  readonly karakter?: string;
  /** Which check found it: the editor's fact check (default) or the order-fidelity check (`siparis`). */
  readonly denetim?: "siparis";
  /**
   * The verified fact or the order's sentence a "yanlis" line contradicts, as the checker copied it — what makes a
   * correction more than the checker's memory (see `correctionSupported`).
   */
  readonly dayanak?: string;
  /** How the `dayanak` relates to the written line, as `confirmSupport` asked it; only `celisir` lets a rewrite in. */
  readonly dayanak_iliskisi?: "celisir" | "sessiz" | "ekler" | "uyumlu" | "okunamadi";
  /**
   * What happened to the claim: the line was rewritten, or why it was not (`bozuyor`: the episode would not validate;
   * `sahne`: a character's line — the scene must be written again, see `applyFactCheck`; `dayanaksiz`: no verified
   * fact or order sentence backs the correction, so the written line stays and the claim is reported).
   */
  readonly sonuc?: "duzeltildi" | "rivayet_eklendi" | "rapor" | "bulunamadi" | "gecersiz_metin" | "bozuyor" | "sahne" | "dayanaksiz";
}

export interface FactCheckReport {
  /** `okunamadi`: the checker's answer was not usable — QC must treat the episode as unchecked. */
  readonly durum: "tamam" | "okunamadi";
  readonly iddialar: readonly FactClaim[];
  readonly genel_not?: string;
  readonly uygulanan: number;
}

export interface ScriptOutcome {
  readonly episode: Episode;
  readonly validation: EpisodeValidation;
  readonly factCheck: FactCheckReport;
  readonly repairs: number;
  /** Rounds spent fixing the length (0 or 1). */
  readonly lengthRounds: number;
  readonly spokenWords: number;
  readonly targetWords: number;
  /** The writer actually used (the free fallback when the budget refused the paid one). */
  readonly writerUsed: V3ModelChoice;
}

export function spokenWords(episode: Episode): number {
  return episode.sahneler.reduce((sum, s) => sum + s.satirlar.reduce((n, l) => n + countWords(l.metin), 0), 0);
}

/** Sources outside the bank, as repair problems. Lines can only cite listed sources, so the list is what to check. */
export function bankProblems(episode: unknown, bank: SourceBank | undefined): string[] {
  if (!bank || typeof episode !== "object" || episode === null) return [];
  const allowed = new Set(bank.kaynaklar.map((k) => k.id));
  const listed = Array.isArray((episode as { kaynaklar?: unknown }).kaynaklar) ? ((episode as { kaynaklar: { id?: unknown }[] }).kaynaklar) : [];
  return listed
    .filter((k) => typeof k.id !== "string" || !allowed.has(k.id))
    .map((k) => `$.kaynaklar: "${String(k.id)}" is not in the source bank; use only: ${[...allowed].join(", ")}`);
}

/** Words in a row a line may share with a source quote before it counts as copied rather than told. */
export const COPY_RUN_WORDS = 12;

const wordsOf = (s: string) => normalizeForMatch(s).replace(/"/g, "'").split(/[^\p{L}\p{N}']+/u).filter(Boolean);

/**
 * Lines that copy a source's sentence word for word (`COPY_RUN_WORDS` or more in a row of a research quote), as
 * repair asks. The writer sees each fact's evidence quote since 12 Nov 2026 (owner: "telif haklarına dikkat edilsin"):
 * a fact is free to tell, the article's wording is its authors'.
 */
export function copiedFromSources(episode: unknown, bank: SourceBank | undefined, run = COPY_RUN_WORDS): string[] {
  if (!bank?.alintilar?.length || typeof episode !== "object" || episode === null) return [];
  const grams = new Set<string>();
  for (const a of bank.alintilar) {
    const w = wordsOf(a.alinti);
    for (let i = 0; i + run <= w.length; i++) grams.add(w.slice(i, i + run).join(" "));
  }
  if (!grams.size) return [];
  const scenes = Array.isArray((episode as { sahneler?: unknown }).sahneler) ? ((episode as { sahneler: { id?: unknown; satirlar?: { metin?: unknown }[] }[] }).sahneler) : [];
  const out: string[] = [];
  for (const s of scenes) {
    (Array.isArray(s.satirlar) ? s.satirlar : []).forEach((l, i) => {
      if (typeof l.metin !== "string") return;
      const w = wordsOf(l.metin);
      for (let j = 0; j + run <= w.length; j++) {
        if (grams.has(w.slice(j, j + run).join(" "))) {
          out.push(`scene "${String(s.id)}" line ${i} copies a source sentence word for word ("${w.slice(j, j + run).join(" ")}…"): tell the fact in your own words — keep the names, dates and numbers, change the wording`);
          return;
        }
      }
    });
  }
  return out;
}

/** Bank sources replace the written ones, so the citation text is exactly the verified one. */
function withBankSources(episode: Episode, bank: SourceBank | undefined): Episode {
  if (!bank) return episode;
  const byId = new Map(bank.kaynaklar.map((k) => [k.id, k]));
  return { ...episode, kaynaklar: episode.kaynaklar.map((k) => byId.get(k.id) ?? k) };
}

/**
 * Outside this band of the spoken-word budget the episode would not fill, or would overrun, its target: the same
 * ±10% the QC checks on the finished video.
 */
const LENGTH_BAND = [0.9, 1.1] as const;
/**
 * A Short's script is fine within this share of its budget (ScriptPrompts.SHORTS_FILL). Was [0.65, 1.1] (the third
 * Caesar Short's 98 words for 60 s were sent to expansion rounds that overshot the ceiling): it let the 3-minute
 * Taranto and Guadalcanal Shorts through at 70% (~254 words, 107–112 s). Since 13 Nov 2026 (owner: at most 3 minutes,
 * not much under 2:30) 350–405 words for 180 s: ~139–155 s at the bottom, ≤ 179 s at the slowest measured pace on top.
 */
const SHORTS_LENGTH_BAND = [0.9, 1.04] as const;
const lengthBand = (brief: ScriptBrief): readonly [number, number] => (isShorts(brief.hedefSureSn) ? SHORTS_LENGTH_BAND : LENGTH_BAND);
/** Share of scenes that must carry an exchange (two or more lines by visible characters). */
export const MIN_DIALOGUE_SCENES = 0.3;
/** Visible characters an episode needs (the narrator is not drawn). */
export const MIN_VISIBLE_CAST = 3;
/** Revision attempts; one that does not get closer is dropped and the best version is tried again. */
const MAX_REVISIONS = 3;
/**
 * Below this share of the band's floor a script is "far short": a longer revision is taken even when it adds map issues
 * (the map rules are soft and later steps repair them; a Short at half its length fails the length check outright).
 */
const FAR_SHORT_SHARE = 0.75;

const visibleCast = (episode: Episode) => episode.oyuncu_kadrosu.filter((c) => c.gorunur).length;

/** Scenes with at least two lines spoken by visible characters, as a share of all scenes. */
/**
 * Share of scenes with dialogue: two or more lines by visible characters. In a Short a map scene counts with one: the
 * owner's ~70% map Shorts (3 Nov 2026, after DFT Tarih's) tell the moment on the map with a speaking badge's quip, and
 * the Zanzibar Short scored 20% (a fail) with a badge line in every map scene — the writer was sent to add stage talk
 * (159 words for a 120-word Short). Since 7 Dec 2026 a Short's stage scene counts with one too: the fridge Short (an
 * inventions Short, all stage scenes, one character quip after the narrator in four of six) measured 0 % here while the
 * validator said 67 % — a Short's scene is a narrator line and one quip, never a two-way talk.
 */
export function dialogueSceneRatio(episode: Episode, opts: { readonly short?: boolean } = {}): number {
  const visible = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => c.id));
  if (!episode.sahneler.length) return 0;
  const needs = (): number => (opts.short ? 1 : 2);
  return episode.sahneler.filter((s) => s.satirlar.filter((l) => visible.has(l.karakter)).length >= needs()).length / episode.sahneler.length;
}

/** Scenes furthest below their share of the word target (by sure_hedef), as concrete "add N words here" asks. */
export function sceneShortfalls(episode: Episode, targetWords: number): string[] {
  const total = episode.sahneler.reduce((n, s) => n + s.sure_hedef, 0) || 1;
  return episode.sahneler
    .map((s) => {
      const has = s.satirlar.reduce((n, l) => n + countWords(l.metin), 0);
      return { id: s.id, has, want: Math.round((targetWords * s.sure_hedef) / total) };
    })
    .filter((s) => s.want - s.has >= 6)
    .sort((a, b) => b.want - b.has - (a.want - a.has))
    .slice(0, 5)
    .map((s) => `scene "${s.id}" has ${s.has} spoken words and needs about ${s.want}: add ${s.want - s.has} words there (new lines — a reply, ${episode.ton === "mizahi" ? "a joke" : "a plain observation"}, a narrator detail from the facts)`);
}

/** A narrator line over this many words breaks the writer's own rule (ScriptPrompts: "never more than 22"). */
export const MAX_NARRATOR_LINE_WORDS = 22;
/** A narrator line of this many sentences tells several events over one picture. */
export const DENSE_LINE_SENTENCES = 3;

/**
 * Narrator lines too long or too dense for one picture, as "split it" asks for the revision rounds. The Constantinople
 * Short (20 Nov 2026) told "Ottomans pour through the breach. Constantine XI dies fighting. The city is lost." in one
 * line while the screen stood still, and went out at 86 of 144–180 s: one event per line gives each its own move on
 * screen, and a short script grows by a detail for each part. `grow` asks for that detail.
 */
export function denseNarratorLines(episode: Episode, opts: { readonly grow?: boolean } = {}): string[] {
  const narrators = new Set(episode.oyuncu_kadrosu.filter((c) => c.gorunur === false).map((c) => c.id));
  const out: string[] = [];
  for (const s of episode.sahneler) {
    for (const [i, l] of s.satirlar.entries()) {
      if (!narrators.has(l.karakter)) continue;
      const speech = splitDirections(l.metin).speech;
      const words = countWords(speech);
      const sentences = speech.split(/(?<=[.!?…])\s+/).filter((x) => /\p{L}/u.test(x)).length;
      if (words <= MAX_NARRATOR_LINE_WORDS && sentences < DENSE_LINE_SENTENCES) continue;
      const what = words > MAX_NARRATOR_LINE_WORDS ? `${words} words (at most ${MAX_NARRATOR_LINE_WORDS})` : `${sentences} sentences in ${words} words`;
      out.push(`scene "${s.id}" satirlar[${i}], the narrator's "${speech.slice(0, 90)}", has ${what}: split it into one narrator line per event, each said while that event happens on screen (a unit's "hareket", a character's act)${opts.grow ? " with one more detail from the facts" : ""}; then renumber this scene's map "satir" indexes — ONE EVENT PER LINE`);
    }
  }
  return out.slice(0, 4);
}

/** How far a script is from its targets: 0 is on target; length and dialogue both count. */
function revisionGap(episode: Episode, target: number, band: readonly [number, number] = LENGTH_BAND, short = false): number {
  const words = spokenWords(episode);
  const lengthGap = words < target * band[0] ? target * band[0] - words : words > target * band[1] ? words - target * band[1] : 0;
  return lengthGap / Math.max(1, target) + Math.max(0, MIN_DIALOGUE_SCENES - dialogueSceneRatio(episode, { short })) + 0.2 * Math.max(0, MIN_VISIBLE_CAST - visibleCast(episode));
}

/** First top-level JSON object in a model answer; code fences and chatter around it are ignored. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  if (start < 0) throw new ScriptError("V3_SCRIPT_NO_JSON", "yanıtta JSON nesnesi yok");
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch (e) {
        throw new ScriptError("V3_SCRIPT_JSON_SYNTAX", (e as Error).message);
      }
    }
  }
  throw new ScriptError("V3_SCRIPT_JSON_CUT", "JSON yarıda kesilmiş");
}

/** Output budget for the writer: the JSON around each spoken word costs several tokens. */
export function writerMaxTokens(brief: ScriptBrief): number {
  // Maps (outlines, routes), crowds and costumes add a large fixed share: the Rubicon script was cut at 4,884 tokens.
  // The repair brain may raise it for this run (ATOLYE_V3_WRITER_MAX_TOKENS) after a cut answer.
  const override = Number(process.env.ATOLYE_V3_WRITER_MAX_TOKENS);
  if (Number.isFinite(override) && override >= 3_000) return Math.min(16_000, override);
  return Math.min(16_000, Math.max(5_000, 4_000 + wordBudget(brief) * 20));
}

/**
 * Output room for a round that writes a whole existing script again (repair, length): at least the first draft's, and
 * the script it rewrites with room to grow. Measured on the Lake Trasimene Short (21 Nov 2026): a map-heavy 180 s script
 * was ~21,000 characters of JSON and ~10,500 output tokens (~2 characters a token); its length rounds had to grow it from
 * 176 to 389 words inside the first draft's fixed 11,780 tokens, so two of three came back cut mid-JSON and their $0.22
 * bought nothing.
 */
export function rewriteMaxTokens(brief: ScriptBrief, scriptJson: string): number {
  return Math.min(16_000, Math.max(writerMaxTokens(brief), Math.ceil((scriptJson.length / REWRITE_CHARS_PER_TOKEN) * REWRITE_GROWTH)));
}
const REWRITE_CHARS_PER_TOKEN = 2;
const REWRITE_GROWTH = 1.35;
/** Dropped length rounds after which no more are paid (writeScript). */
export const MAX_LENGTH_DROPS = 2;
/**
 * A draft's faults for comparing two rounds: an error that makes it unusable outweighs any number of map asks, and an
 * opening ask (OPENING_ASK) weighs as much as OPENING_WEIGHT map asks (owner, 23 Nov 2026: the opening is where the
 * channel's Shorts lose half their viewers; a round that fixes the hook but adds one map ask is progress).
 */
function scriptFaults(s: { readonly problems: readonly string[]; readonly quality: readonly string[] }): number {
  return s.problems.length * 1000 + s.quality.length + (OPENING_WEIGHT - 1) * s.quality.filter((q) => OPENING_ASK.test(q)).length;
}
const OPENING_WEIGHT = 10;
/** Opening repair tags (Short-specific asks and the long-video category hook). */
const OPENING_ASK = /— (QUESTION TITLE|HOOK ANCHOR|HOOK FOLLOW-UP|BACKSTORY FIRST|LONG OPENING|FIRST TURN)$/;

/**
 * A Short's opening asks (owner, 23 Nov 2026): its question title said first, the line after it, no backstory before
 * the first action. Asked first in every repair round — even beside errors that make the draft unusable, since they read
 * only the lines — and carried into the length rounds, which must not undo them. Until then the Lake Trasimene Short's
 * "HOOK FOLLOW-UP" ask stood among six map asks, was not asked in a round spent on errors, and the length rounds did not
 * carry it: it went out at 15 words. A category that is not war is also asked its own first turn (`recipe`, 4 Dec 2026:
 * council/FirstTurn.firstTurnScriptProblems, the gate's row asked of the writer).
 */
export function openingProblems(episode: Episode, recipe?: ScriptBrief["kategoriTarifi"]): string[] {
  // Since 23 Nov 2026 a Short opens on its question (QuestionTitle; owner, after Knowledgia's Shorts): the question's own
  // anchor replaces the character hook's (HookFollow.hookAnchorProblems, kept for reading older scripts).
  return [...questionProblems(episode), ...hookFollowProblems(episode), ...backstoryProblems(episode), ...firstTurnScriptProblems(episode, recipe)];
}

/** openingProblems of a draft that may not be a valid episode yet: a shape the checks cannot read asks nothing. */
function draftOpeningProblems(value: unknown, recipe: ScriptBrief["kategoriTarifi"]): string[] {
  try {
    return openingProblems(value as Episode, recipe);
  } catch {
    return [];
  }
}

/** Long-video opening asks run on the first chapter only (later chapters deliberately have no category recipe). */
function draftLongOpeningProblems(value: unknown, recipe: ScriptBrief["kategoriTarifi"]): string[] {
  if (!recipe) return [];
  try {
    return longOpeningProblems(value as Episode, recipe);
  } catch {
    return [];
  }
}

const FACT_CHECK_MAX_TOKENS = 3_000;
/**
 * The second look at an unreadable fact check (13 Nov 2026 audit: 3,000 tokens cut a long script's claims mid-JSON and
 * the episode went on unchecked); one more chance with room, then the episode is reported unchecked.
 */
export const FACT_CHECK_RETRY_MAX_TOKENS = 8_000;
const MAX_LINE_CHARS = 240;

type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

function parse(text: string): Parsed {
  try {
    return { ok: true, value: extractJson(text) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const VERDICTS: readonly FactVerdict[] = ["dogru", "tartismali", "yanlis", "kaynaksiz"];

function readFactCheck(text: string): { iddialar: FactClaim[]; genel_not?: string } | undefined {
  const parsed = parse(text);
  if (!parsed.ok || typeof parsed.value !== "object" || parsed.value === null) return undefined;
  const v = parsed.value as { iddialar?: unknown; genel_not?: unknown };
  if (!Array.isArray(v.iddialar)) return undefined;
  const iddialar = v.iddialar.flatMap((c): FactClaim[] => {
    if (typeof c !== "object" || c === null) return [];
    const o = c as Record<string, unknown>;
    if (typeof o.sahne !== "string" || typeof o.satir !== "number" || !VERDICTS.includes(o.karar as FactVerdict)) return [];
    return [{
      sahne: o.sahne,
      satir: o.satir,
      karar: o.karar as FactVerdict,
      ...(typeof o.gerekce === "string" ? { gerekce: o.gerekce } : {}),
      ...(typeof o.yeni_metin === "string" ? { yeni_metin: o.yeni_metin.trim() } : {}),
      ...(typeof o.kaynak_onerisi === "string" && o.kaynak_onerisi.trim() ? { kaynak_onerisi: o.kaynak_onerisi.trim() } : {}),
      ...(typeof o.karakter === "string" && o.karakter.trim() ? { karakter: o.karakter.trim() } : {}),
      ...(typeof o.dayanak === "string" && o.dayanak.trim() ? { dayanak: o.dayanak.trim() } : {}),
    }];
  });
  return { iddialar, ...(typeof v.genel_not === "string" && v.genel_not.trim() ? { genel_not: v.genel_not.trim() } : {}) };
}

/** What a correction may rest on: the verified facts (and their quotes) and the owner's order. */
export interface CorrectionSupport {
  readonly bank?: SourceBank & { readonly alintilar?: readonly { readonly alinti: string }[] };
  readonly order?: string;
}

/** Shortest copied text that counts as a support (a few words would match anything). */
const SUPPORT_MIN_CHARS = 20;

/**
 * Whether a "yanlis" claim's `dayanak` really is a verified fact or a sentence of the order: the copied text is found
 * in one of them, or one whole fact is found in it (the checker often adds the "[source-id]" it was shown). Measured on
 * 11 Nov 2026 over the 14 kept fact checks: of the 4 corrections applied, the 2 a bank fact backed were right (Rubicon,
 * pirates' throats cut) and the 2 none backed turned a right line wrong (Gallipoli "I order you to die" moved from 25
 * April to August; Zanzibar's royal yacht "did not return fire") — owner, 11 Nov 2026: "ölçerek düzelt".
 */
export function correctionSupported(dayanak: string | undefined, support: CorrectionSupport): boolean {
  // The prompt shows a quote as `evidence: "…"` with its own double quotes made single (ScriptPrompts.bankFactLines).
  const clean = (s: string) => normalizeForMatch(s).replace(/"/g, "'").replace(/^[-•*\s]*(\[[^\]]*\]\s*)?(evidence:\s*)?/u, "").replace(/^['\s]+|['\s.…]+$/gu, "");
  const quote = dayanak ? clean(dayanak) : "";
  if (quote.length < SUPPORT_MIN_CHARS) return false;
  const texts = [...(support.bank?.olgular ?? []).map((o) => o.metin), ...(support.bank?.alintilar ?? []).map((a) => a.alinti), ...(support.order ? [support.order] : [])].map(clean).filter((t) => t.length >= SUPPORT_MIN_CHARS);
  return texts.some((t) => t.includes(quote) || quote.includes(t));
}

/** Name words of a text: capitalised words not opening a sentence ("Hasdrubal's" → "Hasdrubal"). */
function nameWords(text: string, known: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(^|[.!?]\s+|\s|["'(—–-])(\p{Lu}[\p{L}]{2,})(?:['’]s)?/gu)) {
    const w = m[2]!;
    if (known.has(w) || !/^$|[.!?]\s+$/.test(m[1]!)) out.add(w);
  }
  return out;
}

/**
 * Whether a correction changes WHO a line names (a person's deed given back to its owner) — the only kind of the
 * order-fidelity check's answers applied without a person reading them: asked about every fact, it also "corrects"
 * jokes the order never mentions ("Now that's what I call a group hug" → "The trap's shut"), which keep their words.
 */
export function changesPerson(oldText: string, newText: string, known: ReadonlySet<string>): boolean {
  const before = nameWords(oldText, known);
  const after = nameWords(newText, known);
  const gained = [...after].some((w) => !before.has(w) && known.has(w));
  const lost = [...before].some((w) => !after.has(w) && known.has(w));
  return gained && lost;
}

/** The people the order and the cast name: capitalised words of the order, the cast's names. */
export function knownNames(order: string, cast: readonly { readonly ad: string }[]): Set<string> {
  const out = new Set<string>();
  for (const m of order.matchAll(/(\p{Lu}[\p{L}]{2,})/gu)) if (!NOT_NAMES.has(m[1]!)) out.add(m[1]!);
  for (const c of cast) for (const m of c.ad.matchAll(/(\p{Lu}[\p{L}]{2,})/gu)) if (!NOT_NAMES.has(m[1]!)) out.add(m[1]!);
  return out;
}

/** Capitalised words that open sentences, not names. */
const NOT_NAMES = new Set(["The", "And", "But", "His", "Her", "Their", "This", "That", "These", "Those", "When", "Then", "After", "Before", "About", "Only", "With", "From", "Narrator"]);

/** An order with facts to compare (the owner's or AYAS's detailed brief), not a bare topic ("Cannae hakkında video yap"). */
export const ORDER_FACTS_MIN_WORDS = 20;

/**
 * The order-fidelity check's answer (ScriptPrompts.orderFidelityPrompt) as claims: only a "celisir" whose correction
 * changes who the line names, and lines that exist in the episode.
 */
export function readOrderFidelity(text: string, episode: Pick<Episode, "sahneler" | "oyuncu_kadrosu">, order: string): FactClaim[] | undefined {
  const parsed = parse(text);
  if (!parsed.ok || typeof parsed.value !== "object" || parsed.value === null) return undefined;
  const v = parsed.value as { olgular?: unknown };
  if (!Array.isArray(v.olgular)) return undefined;
  const known = knownNames(order, episode.oyuncu_kadrosu);
  return v.olgular.flatMap((c): FactClaim[] => {
    if (typeof c !== "object" || c === null) return [];
    const o = c as Record<string, unknown>;
    if (o.karar !== "celisir" || typeof o.sahne !== "string" || typeof o.satir !== "number" || typeof o.yeni_metin !== "string") return [];
    const line = episode.sahneler.find((s) => s.id === o.sahne)?.satirlar[o.satir];
    if (!line || !changesPerson(line.metin, o.yeni_metin, known)) return [];
    const why = [typeof o.olgu === "string" ? `sipariş: ${o.olgu}` : "", typeof o.gerekce === "string" ? o.gerekce : ""].filter(Boolean).join(" — ");
    return [{ sahne: o.sahne, satir: o.satir, karar: "yanlis", ...(why ? { gerekce: why } : {}), yeni_metin: o.yeni_metin.trim(), ...(typeof o.karakter === "string" && o.karakter.trim() ? { karakter: o.karakter.trim() } : {}), denetim: "siparis" }];
  });
}

/** Titles in a cast name that call no one by name. */
const TITLES = new Set(["Paşa", "Pasha", "Sultan", "Sultanı", "King", "Queen", "Emperor", "Consul", "General", "Lord", "Lady", "Sir", "Bey", "Han", "Khan"]);

/** The words a person is called by ("Gaius Terentius Varro" → Gaius, Terentius, Varro; "Zağanos Paşa" → Zağanos). */
function nameWordsOf(ad: string): string[] {
  return [...ad.matchAll(/(\p{Lu}[\p{L}]{2,})/gu)].map((m) => m[1]!).filter((w) => !NOT_NAMES.has(w) && !TITLES.has(w));
}

const anyName = (ad: string) => nameWordsOf(ad).join("|");

/** Whether a line addresses someone by their name ("Hannibal, let's go", "So, Hannibal, …", "…, Hannibal!"). */
export function callsByName(text: string, ad: string): boolean {
  const n = anyName(ad);
  if (!n) return false;
  return new RegExp(`(^|[,.!?—–]\\s*)(?:${n})\\s*[,!?—–]|,\\s*(?:${n})\\s*[.!?,]|,\\s*(?:${n})$`, "u").test(text.trim());
}

/** The speech bubble for a corrected line: its shortest sentence when it fits a bubble (≤ 8 words, 70 chars). */
function bubbleOf(text: string): string | undefined {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  return sentences.filter((s) => countWords(s) <= 8 && s.length <= 70).sort((a, b) => a.length - b.length)[0];
}

/**
 * The editor's fact check of an episode against the source bank, as the script step runs it — the claims, or undefined
 * when its answer could not be read. (The director council checks its rewritten lines with it.)
 */
export async function checkFacts(episode: Episode, dil: ScriptLanguage, bank: SourceBank | undefined, budget: V3Budget, checker: V3ModelChoice): Promise<FactClaim[] | undefined> {
  const out = await budget.generate("dogrulama-rotus", checker, factCheckPrompt(JSON.stringify(episode), dil, bank), { maxTokens: FACT_CHECK_MAX_TOKENS });
  return readFactCheck(out.result.content)?.iddialar;
}

/**
 * Applies the editor's verdicts: a wrong line is replaced by its correction, a disputed one gets its hedged text
 * and `rivayet`; an unsupported one is only reported (a suggested source cannot be verified here). A correction may
 * give the line to another cast member (`karakter`, or a "Maharbal: …" the checker wrote into the text); a line with a
 * speech bubble gets the new words in it (the old bubble would have floated the wrong history). Each correction is kept
 * only if a valid episode stays valid — until 9 Nov 2026 one bad correction threw all of them away. With `support`
 * (the production's bank and order) the editor's "yanlis" rewrite is applied only when its `dayanak` is one of them
 * (`correctionSupported`); the order-fidelity check's claims rest on the order itself.
 */
export function applyFactCheck(episode: Episode, claims: readonly FactClaim[], opts: { readonly support?: CorrectionSupport } = {}): { episode: Episode; claims: FactClaim[]; applied: number } {
  type Line = Record<string, unknown> & { karakter?: string; metin?: string; balon?: string };
  let copy = JSON.parse(JSON.stringify(episode)) as { oyuncu_kadrosu?: { id: string; ad: string; gorunur?: boolean }[]; sahneler: { id: string; satirlar: Line[] }[] };
  const cast = copy.oyuncu_kadrosu ?? [];
  const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
  const castBy = (who: string) => cast.find((c) => c.id === who.trim() || fold(c.ad) === fold(who));
  const checkValid = validateEpisode(episode).ok;
  let applied = 0;
  const out = claims.map((claim): FactClaim => {
    if (claim.karar === "dogru") return claim;
    if (!copy.sahneler.find((s) => s.id === claim.sahne)?.satirlar[claim.satir]) return { ...claim, sonuc: "bulunamadi" };
    if (claim.karar === "kaynaksiz") return { ...claim, sonuc: "rapor" };
    // A character's invented line told wrong is part of an exchange: measured on the Cannae script (9 Nov 2026, six
    // runs) one-line corrections put Maharbal's urging into Hannibal's mouth, or wrote over Maharbal's true retort. Such
    // a line is not patched; the history gate has the script written again (V3_SCRIPT_HISTORY).
    const told = copy.sahneler.find((s) => s.id === claim.sahne)!.satirlar[claim.satir]!;
    if (claim.karar === "yanlis" && told.kurgu === true && told.karakter !== "anlatici") return { ...claim, sonuc: "sahne" };
    if (opts.support && claim.karar === "yanlis" && claim.denetim !== "siparis" && (!correctionSupported(claim.dayanak, opts.support) || (claim.dayanak_iliskisi !== undefined && claim.dayanak_iliskisi !== "celisir"))) return { ...claim, sonuc: "dayanaksiz" };
    let text = (claim.yeni_metin ?? "").trim().replace(/^["“]([\s\S]*)["”]$/u, "$1").trim();
    let speaker = claim.karakter ? castBy(claim.karakter) : undefined;
    const prefixed = /^([^:"“]{2,40}):\s*([\s\S]+)$/u.exec(text);
    const named = prefixed ? castBy(prefixed[1]!) : undefined;
    if (prefixed && named) {
      speaker = named;
      text = prefixed[2]!.trim().replace(/^["“]([\s\S]*)["”]$/u, "$1").trim();
    }
    if (!text || text.length > MAX_LINE_CHARS) return { ...claim, sonuc: "gecersiz_metin" };
    const before = JSON.stringify(copy);
    const scene = copy.sahneler.find((s) => s.id === claim.sahne)!;
    const line = scene.satirlar[claim.satir]!;
    // A correction that calls its own speaker by name belongs to someone else (Cannae, 9 Nov 2026: "Hannibal, let's
    // march on Rome now!" written for Hannibal's line): the one the reason names who speaks in the scene, else anyone it names.
    const current = cast.find((c) => c.id === line.karakter);
    if (!speaker && current && current.id !== "anlatici" && callsByName(text, current.ad)) {
      const named = cast.filter((c) => c.id !== current.id && c.id !== "anlatici" && c.gorunur !== false && anyName(c.ad) !== "" && new RegExp(`(?<!\\p{L})(?:${anyName(c.ad)})(?!\\p{L})`, "u").test(`${claim.gerekce ?? ""} ${claim.yeni_metin ?? ""}`));
      speaker = named.find((c) => scene.satirlar.some((l) => l.karakter === c.id)) ?? named[0];
    }
    line.metin = text;
    if (speaker && speaker.id !== line.karakter) line.karakter = speaker.id;
    if (line.balon !== undefined || (speaker && speaker.id !== "anlatici")) {
      const visible = cast.find((c) => c.id === line.karakter)?.gorunur !== false && line.karakter !== "anlatici";
      const bubble = visible ? bubbleOf(text) : undefined;
      if (bubble) line.balon = bubble;
      else delete line.balon;
    }
    if (claim.karar === "tartismali") line.rivayet = true;
    if (checkValid && !validateEpisode(copy as unknown as Episode).ok) {
      copy = JSON.parse(before) as typeof copy;
      return { ...claim, sonuc: "bozuyor" };
    }
    applied++;
    return { ...claim, ...(speaker && claim.karakter !== speaker.id ? { karakter: speaker.id } : {}), sonuc: claim.karar === "yanlis" ? "duzeltildi" : "rivayet_eklendi" };
  });
  return { episode: copy as unknown as Episode, claims: out, applied };
}

/**
 * A wrong line the corrections could not put right — the production must not go on with it. A claim about a line the
 * episode does not have (`bulunamadi`: the checker's own slip of scene or index) is reported, never a reason to stop;
 * so is one no fact backs (`dayanaksiz`: measured, those were the checker's memory turning right lines wrong).
 */
export function unresolvedErrors(claims: readonly FactClaim[]): FactClaim[] {
  return claims.filter((c) => c.karar === "yanlis" && (c.sonuc === "gecersiz_metin" || c.sonuc === "bozuyor" || c.sonuc === "rapor" || c.sonuc === "sahne"));
}

const RELATIONS = ["celisir", "sessiz", "ekler", "uyumlu"] as const;

/**
 * Asks, for each rewrite `applyFactCheck` would apply on a real bank fact, whether that fact rules the written line
 * out (ScriptPrompts.supportCheckPrompt) and records the answer in `dayanak_iliskisi`. Measured on 11 Nov 2026 with
 * gpt-4.1, three runs each: 27/27 right over nine cases (four held out of the prompt), where the editor alone gave a
 * true fact that says nothing on the line ("the Glasgow was sunk") to erase "it fires back", two runs of two. An answer
 * that cannot be read counts as no contradiction: an unsupported rewrite was the measured harm, a reported line is not.
 */
export async function confirmSupport(episode: Episode, claims: readonly FactClaim[], support: CorrectionSupport, input: Pick<ScriptEngineInput, "budget" | "checker">): Promise<FactClaim[]> {
  const out: FactClaim[] = [];
  for (const claim of claims) {
    const line = episode.sahneler.find((s) => s.id === claim.sahne)?.satirlar[claim.satir];
    const asks = claim.karar === "yanlis" && claim.denetim !== "siparis" && line && !(line.kurgu === true && line.karakter !== "anlatici") && claim.yeni_metin && correctionSupported(claim.dayanak, support);
    if (!asks) {
      out.push(claim);
      continue;
    }
    const answer = await input.budget.generate("dogrulama-dayanak", input.checker, supportCheckPrompt(line.metin, claim.yeni_metin!, claim.dayanak!), { maxTokens: 200 }).catch(() => undefined);
    const parsed = answer ? parse(answer.result.content) : undefined;
    const iliski = parsed?.ok && typeof parsed.value === "object" && parsed.value !== null ? (parsed.value as { iliski?: unknown }).iliski : undefined;
    out.push({ ...claim, dayanak_iliskisi: RELATIONS.includes(iliski as (typeof RELATIONS)[number]) ? (iliski as (typeof RELATIONS)[number]) : "okunamadi" });
  }
  return out;
}

/** What the production's corrections may rest on: its source bank (with the research quotes) and the order. */
function supportOf(brief: ScriptBrief): CorrectionSupport {
  return { ...(brief.kaynakBankasi ? { bank: brief.kaynakBankasi as CorrectionSupport["bank"] } : {}), order: brief.konu };
}

/** The gate's stop: the wrong lines with their reasons, for the log, AYAS and the next draft. */
function historyStop(left: readonly FactClaim[], episode: Episode): ScriptError {
  const reasons = left.map((c) => {
    const line = episode.sahneler.find((s) => s.id === c.sahne)?.satirlar[c.satir];
    const who = line ? episode.oyuncu_kadrosu.find((p) => p.id === line.karakter)?.ad ?? line.karakter : "";
    return `${c.sahne} #${c.satir}${who ? ` (${who}: "${line!.metin.slice(0, 80)}")` : ""}: ${(c.gerekce ?? "yanlış").slice(0, 200)}`;
  });
  return new ScriptError("V3_SCRIPT_HISTORY", `tarih hatası düzeltilemedi, üretim gardıroptan önce durdu — ${reasons.join(" | ")}`, JSON.stringify(episode), reasons);
}

export interface ScriptEngineInput {
  readonly brief: ScriptBrief;
  readonly catalog: readonly PackCatalogEntry[];
  readonly writer: V3ModelChoice;
  readonly checker: V3ModelChoice;
  readonly budget: V3Budget;
  /** Episode JSON Schema; constrains decoding on providers that support it (Ollama). */
  readonly jsonSchema?: Record<string, unknown>;
  readonly maxRepairs?: number;
  /** Progress lines (a long episode reports its plan and every chapter). */
  readonly log?: (s: string) => void;
  /**
   * The map's land test on [lon, lat] (owner, 20 Nov 2026, for the Lake Trasimene Short: nothing stopped a unit from
   * standing in a lake or the sea): Natural Earth's land and lakes (MapBuilder.naturalLand); with it a close map's land
   * units standing in the water are asked off it in the repair rounds (MapRules). Absent: not asked.
   */
  readonly onLand?: LandTest;
}

/**
 * A long episode (over five minutes): written chapter by chapter (LongForm), then sources from the bank, and every
 * chapter's fact check applied to the joined episode — a correction that would break it is reported instead.
 */
async function writeLongEpisode(input: ScriptEngineInput): Promise<ScriptOutcome> {
  // A chapter is asked what a single video's script is: no source sentence copied (12 Nov 2026), and where its words
  // are missing scene by scene.
  const draft = await writeLongScript({ brief: input.brief, catalog: input.catalog, writer: input.writer, checker: input.checker, budget: input.budget, readableCheck: (text) => readFactCheck(text) !== undefined, ...(input.onLand ? { onLand: input.onLand } : {}), chapterAsks: (chapter) => [...copiedFromSources(chapter, input.brief.kaynakBankasi), ...misconceptionProblems(chapter, input.brief.kaynakBankasi)], shortfalls: sceneShortfalls, ...(input.maxRepairs !== undefined ? { maxRepairs: input.maxRepairs } : {}), ...(input.log ? { log: input.log } : {}) });
  const written = withBankSources(draft.episode, input.brief.kaynakBankasi);
  const validation = validateEpisode(written);
  if (!validation.ok) throw new ScriptError("V3_SCRIPT_INVALID", `birleşen bölümler: ${validation.errors.slice(0, 5).map((e) => `${e.path} ${e.code}`).join("; ")}`);
  const reports = draft.factChecks.map((text) => readFactCheck(text));
  const claims = await confirmSupport(written, reports.flatMap((r) => r?.iddialar ?? []), supportOf(input.brief), input);
  const notes = reports.map((r) => r?.genel_not).filter((n): n is string => Boolean(n));
  const fixed = applyFactCheck(written, claims, { support: supportOf(input.brief) });
  const fixedValidation = validateEpisode(fixed.episode);
  const keep = fixedValidation.ok;
  // The same history gate as a Short's (order compared fact by fact; a wrong line still standing stops here).
  const checked = await historyGate({ episode: keep ? fixed.episode : written, claims: keep ? fixed.claims : claims.map((c) => ({ ...c, sonuc: "rapor" as const })), applied: keep ? fixed.applied : 0 }, input.brief, input);
  const episode = checked.episode;
  return {
    episode,
    validation: validateEpisode(episode),
    factCheck: {
      // Every chapter checked, or the episode is unchecked (until 13 Nov 2026 one readable chapter of fifteen passed it).
      durum: reports.length && reports.every((r) => r) ? "tamam" : "okunamadi",
      iddialar: checked.claims,
      ...(notes.length ? { genel_not: notes.join(" ") } : {}),
      uygulanan: checked.applied,
    },
    repairs: draft.repairs,
    lengthRounds: draft.lengthRounds,
    spokenWords: spokenWords(episode),
    targetWords: wordBudget(input.brief),
    writerUsed: draft.writerUsed,
  };
}

export async function writeScript(input: ScriptEngineInput): Promise<ScriptOutcome> {
  if (isLongForm(input.brief)) return writeLongEpisode(input);
  const { brief, budget } = input;
  // The writer never falls back to the free local model at the cap (V3Budget.generate noFallback): it stops there.
  const opts = { maxTokens: writerMaxTokens(brief), noFallback: true, ...(input.jsonSchema ? { jsonSchema: input.jsonSchema } : {}) };
  const rewriteOpts = (json: string) => ({ ...opts, maxTokens: rewriteMaxTokens(brief, json) });
  const prompt = writingPrompt(brief, input.catalog);
  // A pass that cannot end in a script is not begun (owner, 21 Nov 2026): the draft and one whole rewrite must fit.
  const need = budget.ceilingUsd(input.writer, prompt, opts.maxTokens) + budget.ceilingUsd(input.writer, prompt, Math.min(16_000, Math.ceil(opts.maxTokens * REWRITE_GROWTH)));
  if (budget.spentUsd + need > budget.capUsd) throw new V3BudgetError("V3_BUDGET_EXCEEDED", `senaryo: bir senaryo geçişi (taslak + bir yeniden yazım ≈ $${need.toFixed(3)}) kalan bütçeye ($${(budget.capUsd - budget.spentUsd).toFixed(3)}) sığmıyor; çağrı yapılmadı`);
  const first = await budget.generate("senaryo", input.writer, prompt, opts);
  if (first.result.refused) throw new ScriptError("V3_SCRIPT_REFUSED", "model senaryoyu yazmayı reddetti");
  const writerUsed = first.used;
  // A Short of half a minute or more is asked its own shares (map ~70%); a shorter one is not asked any.
  const shortShares = isShorts(brief.hedefSureSn) && brief.hedefSureSn >= SHORT_SHARES_FROM_S;
  // The recipe whose first turn a Short's opening is asked for (none: war or no category, the asks as before).
  const openingRecipe = openingRecipeOf(brief);
  // The category's map mode (recipe `harita.kullan`): only war asks for the map share, the first-lines map and every route drawn.
  const mapMode = briefMapMode(brief);
  const rules = { ...(input.onLand ? { onLand: input.onLand } : {}), mode: mapMode };
  // `problems` make a script unusable; `quality` (the map rules) is asked for in the same repair rounds, but a script
  // that is valid is never lost over it.
  const check = (text: string): { value?: unknown; validation?: EpisodeValidation; problems: string[]; quality: string[] } => {
    const parsed = parse(text);
    if (!parsed.ok) return { problems: [parsed.error], quality: [] };
    // Mechanical slips (visible narrator, English garment names, made-up items) are fixed here, not by a model round.
    const value = normalizeDraft(parsed.value, input.catalog).value;
    let validation = validateEpisode(value);
    // Field-room slips are fixed by rule, never by a paid round (owner, 21 Nov 2026: "boşu boşuna harcanan birşey istemiyorum").
    const limited = validation.errors.length ? fixFieldLimits(value, validation.errors) : [];
    if (limited.length) {
      input.log?.(`  senaryo: alan sınırı kuralla düzeltildi (${limited.length}): ${limited.slice(0, 4).join(" · ").slice(0, 240)}`);
      validation = validateEpisode(value);
    }
    const problems = [...validation.errors.slice(0, 40).map((e) => `${e.path} ${e.code}: ${e.message}`), ...bankProblems(value, brief.kaynakBankasi)];
    // The owner's shares (map ~75–80%, stick figures ~15%) are asked of a short video too (the first AYAS trial of 23 Oct
    // 2026 told 3 minutes in six character scenes and three still maps); a Short is asked its own (~70% map).
    // A Short's opening (the hook, the line after it, the first action) is asked first, beside errors too (openingProblems).
    const longRecipe = !isShortBrief(brief) ? brief.kategoriTarifi : undefined;
    const opening = shortShares ? draftOpeningProblems(value, openingRecipe) : longRecipe ? draftLongOpeningProblems(value, longRecipe) : [];
    return { value, validation, problems, quality: problems.length ? opening : [...opening, ...mapProblems(value, rules), ...shareProblems(value as Episode, shortShares, mapMode), ...crowdProblems(value, isShorts(brief.hedefSureSn)), ...storyRuleProblems(value), ...slopProblems(value), ...satireProblems(value), ...misconceptionProblems(value, brief.kaynakBankasi), ...copiedFromSources(value, brief.kaynakBankasi)] };
  };
  let raw = first.result.content;
  let state = check(raw);
  let repairs = 0;
  while ((state.problems.length || state.quality.length) && repairs < (input.maxRepairs ?? 3)) {
    repairs++;
    const current = state.value !== undefined ? JSON.stringify(state.value) : raw;
    const next = await budget.generate(`onarim-${repairs}`, writerUsed, repairPrompt(current, [...state.problems, ...state.quality]), rewriteOpts(current));
    const checked = check(next.result.content);
    // A round for the map that broke a valid script: the valid one stays (said in the log: the Lake Trasimene Short's
    // second round ended the rounds this way without a word, its asks unanswered).
    if (!state.problems.length && checked.problems.length) {
      input.log?.(`  senaryo: onarım turu ${repairs} geçerli senaryoyu bozdu (${checked.problems.length} hata: ${checked.problems.slice(0, 2).join("; ").slice(0, 160)}) — önceki senaryo kaldı`);
      break;
    }
    // A round that fixed nothing is not paid for again (owner, 21 Nov 2026): the Lake Trasimene drafts got the same
    // single slip back three rounds running. The better (or the earlier) script stays.
    if (scriptFaults(checked) >= scriptFaults(state)) {
      input.log?.(`  senaryo: onarım turu ${repairs} ilerlemedi (${state.problems.length}+${state.quality.length} → ${checked.problems.length}+${checked.quality.length} sorun) — başka onarım turu ödenmedi`);
      break;
    }
    raw = next.result.content;
    state = checked;
  }
  if (state.problems.length) throw new ScriptError("V3_SCRIPT_INVALID", `${repairs} onarımdan sonra: ${state.problems.slice(0, 5).join("; ")}`, raw);
  if (state.quality.length) input.log?.(`  senaryo: harita isteği karşılanamadı (${state.quality.length}): ${state.quality.join(" | ").slice(0, 300)}`);
  // A map left still after the repair rounds gets the camera's move as a last resort.
  const livened = livenStillMaps(state.value as Episode);
  for (const fix of livened.fixes) input.log?.(`  senaryo: ${fix}`);

  // The episode is validated once at the end (the history check's result); until 13 Nov 2026 an unchecked one returned
  // a validation tracked here that missed the battle-map pass.
  let written = livened.episode;
  const targetWords = wordBudget(brief);
  const band = lengthBand(brief);
  const short = isShorts(brief.hedefSureSn);
  let lengthRounds = 0;
  // A dropped round is tried once more, told why it was dropped; a second drop ends the rounds (owner, 21 Nov 2026: no
  // paid round repeated blind — the first Lake Trasimene order paid three length rounds and kept none).
  let lastDrop: string | undefined;
  let drops = 0;
  const drop = (why: string): boolean => {
    lastDrop = why;
    drops++;
    if (drops >= MAX_LENGTH_DROPS) input.log?.(`  senaryo: ${drops} uzunluk turu kullanılmadı — başka uzunluk turu ödenmedi`);
    return drops >= MAX_LENGTH_DROPS;
  };
  // Revision attempts for length, dialogue and cast; one is kept only if it is valid and closer to the targets,
  // otherwise the best version so far is tried again.
  while (lengthRounds < MAX_REVISIONS && revisionGap(written, targetWords, band, short) > 0) {
    lengthRounds++;
    const extra: string[] = [];
    const ratio = dialogueSceneRatio(written, { short });
    if (ratio < MIN_DIALOGUE_SCENES)
      extra.push(
        short
          ? `only ${Math.round(ratio * 100)}% of scenes have dialogue (a visible character's line: from their badge on a map, a quip on a stage); at least ${MIN_DIALOGUE_SCENES * 100}% must`
          : `only ${Math.round(ratio * 100)}% of scenes have two or more lines by visible characters; at least ${MIN_DIALOGUE_SCENES * 100}% must`,
      );
    const cast = visibleCast(written);
    if (cast < MIN_VISIBLE_CAST) extra.push(`only ${cast} visible characters; add ${MIN_VISIBLE_CAST - cast} more fitting the period (costume from the catalog, own colour, own speaking style) and give them lines`);
    // Models stop short of a whole-script word count (the Rubicon script stayed ~20% short after three rounds); a
    // per-scene shortfall is something they do act on.
    const words = spokenWords(written);
    if (words < targetWords * band[0]) extra.push(...sceneShortfalls(written, targetWords));
    // A round that runs anyway also splits the narrator's crowded lines (no round of its own: nothing paid is added).
    extra.push(...denseNarratorLines(written, { grow: words < targetWords * band[0] }));
    // The opening asks ride along, so a longer script keeps the hook's anchor and a short line after it (23 Nov 2026).
    if (shortShares) extra.push(...openingProblems(written, openingRecipe));
    else if (!isShortBrief(brief) && brief.kategoriTarifi) extra.push(...longOpeningProblems(written, brief.kategoriTarifi));
    if (lastDrop) extra.push(`your previous revision was not used because ${lastDrop}`);
    const current = JSON.stringify(written);
    const next = await budget.generate(`uzunluk-${lengthRounds}`, writerUsed, lengthPrompt(current, spokenWords(written), targetWords, extra, brief.ton), rewriteOpts(current));
    const revised = check(next.result.content);
    // A dropped round says why in the log (the Rubicon's three were dropped silently; the cause had to be replayed).
    if (revised.problems.length) {
      input.log?.(`  senaryo: uzunluk turu ${lengthRounds} kullanılmadı — ${revised.problems.length} sorun: ${revised.problems.slice(0, 3).join("; ").slice(0, 240)}`);
      if (drop(`it had ${revised.problems.length} errors: ${revised.problems.slice(0, 3).join("; ").slice(0, 300)}`)) break;
      continue;
    }
    if (revisionGap(revised.value as Episode, targetWords, band, short) >= revisionGap(written, targetWords, band, short)) {
      input.log?.(`  senaryo: uzunluk turu ${lengthRounds} hedefe yaklaşmadı (${spokenWords(revised.value as Episode)}/${targetWords} kelime)`);
      if (drop(`it came back with ${spokenWords(revised.value as Episode)} spoken words; ${targetWords} are needed — write longer lines and more lines per scene`)) break;
      continue;
    }
    // A longer script that loses what the map rules won is no better: they are not asked again after these rounds.
    const longRecipe = !isShortBrief(brief) ? brief.kategoriTarifi : undefined;
    const opening = shortShares ? openingProblems(written, openingRecipe).length : longRecipe ? longOpeningProblems(written, longRecipe).length : 0;
    const before = mapProblems(written, rules).length + shareProblems(written, shortShares, mapMode).length + opening + crowdProblems(written, isShorts(brief.hedefSureSn)).length + storyRuleProblems(written).length + slopProblems(written).length + satireProblems(written).length + copiedFromSources(written, brief.kaynakBankasi).length;
    // A longer script that brings an opening fault back is not taken while the script is near its band (23 Nov 2026).
    const openingAfter = revised.quality.filter((q) => OPENING_ASK.test(q));
    if (openingAfter.length > opening && spokenWords(written) >= targetWords * band[0] * FAR_SHORT_SHARE) {
      input.log?.(`  senaryo: uzunluk turu ${lengthRounds} açılışı bozdu (kanca, kanca ardı, ilk hamle sorunları ${opening} → ${openingAfter.length}) — kullanılmadı`);
      if (drop(`it broke the opening: ${openingAfter.join(" | ").slice(0, 300)}`)) break;
      continue;
    }
    if (revised.quality.length > before) {
      // A script far under its band is no video yet: the Constantinople Short (20 Nov 2026) had all three expansions
      // dropped for "5 → 7" map issues and went out at 162 of 389 words, 85 s of the 144–180 s asked. Length wins there.
      if (spokenWords(written) >= targetWords * band[0] * FAR_SHORT_SHARE) {
        input.log?.(`  senaryo: uzunluk turu ${lengthRounds} harita sorunlarını artırdı (${before} → ${revised.quality.length}): ${revised.quality.join(" | ").slice(0, 200)}`);
        if (drop(`it broke the map rules: ${revised.quality.slice(0, 3).join(" | ").slice(0, 300)}`)) break;
        continue;
      }
      input.log?.(`  senaryo: uzunluk turu ${lengthRounds} alındı — senaryo bandın çok altında (${spokenWords(written)}/${targetWords} kelime); harita sorunları ${before} → ${revised.quality.length}, sonraki adımlar ele alır`);
    }
    written = revised.value as Episode;
  }
  // A good question the rounds left unsaid goes in as the narrator's first line (QuestionTitle.questionFirst); then the
  // line after the hook, still too long, is split at its sentence break, no word changed (HookFollow.splitHookFollow).
  if (shortShares) {
    const asked = questionFirst(written);
    if (asked.fix && validateEpisode(asked.episode).ok) {
      written = asked.episode;
      input.log?.(`  senaryo: ${asked.fix}`);
    }
    const split = splitHookFollow(written);
    if (split.fix && validateEpisode(split.episode).ok) {
      written = split.episode;
      input.log?.(`  senaryo: ${split.fix}`);
    }
    for (const left of openingProblems(written, openingRecipe)) input.log?.(`  senaryo: AÇILIŞ SORUNU KALDI — ${left.slice(0, 260)}`);
  }
  const dense = denseNarratorLines(written);
  if (dense.length) input.log?.(`  senaryo: ${dense.length} anlatıcı satırı tek resimde birden çok olay anlatıyor (bölünmedi): ${dense.map((d) => d.slice(0, d.indexOf(","))).join(" · ")}`);
  // A group the narrator tells that no round put on the stage gets its crowd as a last resort.
  const crowded = addToldCrowds(written, isShorts(brief.hedefSureSn));
  for (const fix of crowded.fixes) input.log?.(`  senaryo: ${fix}`);
  if (crowded.episode !== written) written = crowded.episode;
  // A Short's map scene still without its picture line gets its first narrator line (owner, 11 Nov 2026).
  const onMap = keepOpeningOnMap(written, brief.hedefSureSn, mapMode);
  for (const fix of onMap.fixes) input.log?.(`  senaryo: ${fix}`);
  if (onMap.episode !== written) written = onMap.episode;
  const pictured = markMapPictures(written, brief.hedefSureSn);
  for (const fix of pictured.fixes) input.log?.(`  senaryo: ${fix}`);
  if (pictured.episode !== written) written = pictured.episode;
  // Armies the narrator counts off the map get their card (Cannae, 9 Nov 2026: numbers over standing puppets).
  const counted = addToldStrengths(written, brief.dil);
  for (const fix of counted.fixes) input.log?.(`  senaryo: ${fix}`);
  if (counted.episode !== written) written = counted.episode;
  // The director's pass on the battle maps (badges with the line naming them, a fallen ruler's X, routs, charge arrows).
  const directed = directBattleMaps(written);
  for (const fix of directed.fixes) input.log?.(`  senaryo: ${fix}`);
  written = withBankSources(directed.episode, brief.kaynakBankasi);
  const lengthFields = { lengthRounds, spokenWords: spokenWords(written), targetWords };
  const checked = await checkScriptHistory(written, brief, input);
  return { episode: checked.episode, validation: validateEpisode(checked.episode), factCheck: checked.factCheck, repairs, ...lengthFields, writerUsed };
}

/**
 * The script's history review as the script step runs it: the editor's fact check (with the order), its corrections,
 * then the history gate. An editor's answer unreadable twice gives `durum: "okunamadi"` (the episode counts as
 * unchecked; the order's facts are still compared). Throws V3_SCRIPT_HISTORY when a wrong line stays. Also run by hand
 * on a kept script (owner checks, experiments).
 */
export async function checkScriptHistory(written: Episode, brief: ScriptBrief, input: Pick<ScriptEngineInput, "budget" | "checker" | "log">): Promise<{ episode: Episode; factCheck: FactCheckReport }> {
  const prompt = factCheckPrompt(JSON.stringify(written), brief.dil, brief.kaynakBankasi, brief.konu, brief.denetciDersleri);
  const editor = await input.budget.generate("dogrulama", input.checker, prompt, { maxTokens: FACT_CHECK_MAX_TOKENS });
  let report = readFactCheck(editor.result.content);
  // An unreadable answer (often cut at the token cap on a long script) is asked once more with room for its claims.
  if (!report) {
    input.log?.(`  senaryo: tarih doğrulamasının yanıtı okunamadı${editor.result.truncated || editor.result.finishReason === "length" ? " (yanıt kesildi)" : ""} — bir kez daha, daha geniş yanıt payıyla soruluyor`);
    const again = await input.budget.generate("dogrulama-tekrar", input.checker, prompt, { maxTokens: FACT_CHECK_RETRY_MAX_TOKENS }).catch((e: Error) => (input.log?.(`  senaryo: ikinci tarih doğrulaması yapılamadı: ${e.message.slice(0, 120)}`), undefined));
    report = again ? readFactCheck(again.result.content) : undefined;
  }
  // Still unreadable: the episode stays unchecked ("okunamadi" — the production's QC raises it as a missing piece), but
  // the order's facts are still compared (the history gate without the editor's claims).
  if (!report) {
    const gated = await historyGate({ episode: written, claims: [], applied: 0 }, brief, input);
    return { episode: gated.episode, factCheck: { durum: "okunamadi", iddialar: gated.claims, uygulanan: gated.applied } };
  }
  const claims = await confirmSupport(written, report.iddialar, supportOf(brief), input);
  const fixed = applyFactCheck(written, claims, { support: supportOf(brief) });
  // A correction must never break a valid episode; if one would, the written text stays and the claims are reported.
  const keep = validateEpisode(fixed.episode).ok;
  const checked = await historyGate({ episode: keep ? fixed.episode : written, claims: keep ? fixed.claims : claims.map((c) => ({ ...c, sonuc: "rapor" as const })), applied: keep ? fixed.applied : 0 }, brief, input);
  return {
    episode: checked.episode,
    factCheck: { durum: "tamam", iddialar: checked.claims, ...(report.genel_not ? { genel_not: report.genel_not } : {}), uygulanan: checked.applied },
  };
}

const FIDELITY_MAX_TOKENS = 3_000;

/**
 * The history gate after the editor's fact check (owner, 9 Nov 2026, after the Cannae Short was stopped for three
 * swapped deeds: "evet durdur ve bu durdurmayı sonraki videolar için sisteme ekle"). Before any costume is drawn:
 * 1) a detailed order is compared fact by fact (orderFidelityPrompt) and a correction that gives a deed back to its
 *    person is applied — the fact check alone missed Hasdrubal's cavalry given to Maharbal in two runs of two;
 * 2) when a wrong line could not be corrected, the editor looks once more at the corrected script;
 * 3) a wrong line still standing stops the production here (V3_SCRIPT_HISTORY), so no video is made with it.
 */
async function historyGate(
  state: { episode: Episode; claims: FactClaim[]; applied: number },
  brief: ScriptBrief,
  input: Pick<ScriptEngineInput, "budget" | "checker" | "log">,
): Promise<{ episode: Episode; claims: FactClaim[]; applied: number }> {
  let { episode, applied } = state;
  const claims = [...state.claims];
  if (countWords(brief.konu) >= ORDER_FACTS_MIN_WORDS) {
    const answer = await input.budget.generate("dogrulama-siparis", input.checker, orderFidelityPrompt(episode, brief.konu, brief.dil), { maxTokens: FIDELITY_MAX_TOKENS }).catch((e: Error) => (input.log?.(`  senaryo: sipariş denetimi yapılamadı: ${e.message.slice(0, 120)}`), undefined));
    const found = answer ? readOrderFidelity(answer.result.content, episode, brief.konu) : undefined;
    if (found?.length) {
      const fixed = applyFactCheck(episode, found);
      episode = fixed.episode;
      applied += fixed.applied;
      claims.push(...fixed.claims);
      for (const c of fixed.claims) input.log?.(`  senaryo: sipariş denetimi ${c.sahne} #${c.satir} ${c.sonuc === "duzeltildi" ? "düzeltildi" : c.sonuc}: ${(c.gerekce ?? "").slice(0, 140)}`);
    }
  }
  // A character's line told wrong: the scene must be written again — no second look patches it line by line.
  const scenes = claims.filter((c) => c.sonuc === "sahne");
  if (scenes.length) throw historyStop(scenes, episode);
  if (!unresolvedErrors(claims).length) return { episode, claims, applied };
  // A wrong line still standing: the editor reads the corrected script once more; what it still calls wrong must go.
  const second = await input.budget.generate("dogrulama-2", input.checker, factCheckPrompt(JSON.stringify(episode), brief.dil, brief.kaynakBankasi, brief.konu, brief.denetciDersleri), { maxTokens: FACT_CHECK_MAX_TOKENS });
  const report = readFactCheck(second.result.content);
  const fixed = report ? applyFactCheck(episode, await confirmSupport(episode, report.iddialar, supportOf(brief), input), { support: supportOf(brief) }) : undefined;
  const left = fixed ? unresolvedErrors(fixed.claims) : unresolvedErrors(claims);
  if (left.length) throw historyStop(left, fixed?.episode ?? episode);
  return { episode: fixed!.episode, claims: [...claims.map((c) => (c.karar === "yanlis" && c.sonuc !== "duzeltildi" && c.sonuc !== "dayanaksiz" ? { ...c, sonuc: "rapor" as const } : c)), ...fixed!.claims], applied: applied + fixed!.applied };
}
