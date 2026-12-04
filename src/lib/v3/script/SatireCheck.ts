import type { Episode } from "../episode/EpisodeTypes";
import { splitDirections } from "../tts/StageDirections";

/**
 * Whether a comic ("mizahi") script keeps its satirical voice or slides into plain news copy (Mizah brain's proposal,
 * approved 4 Dec 2026, after satire-detection research: what separates satire from news is its register — direct,
 * conversational, exclaiming, asking, with modern colloquial asides — while news is a flat third-person report).
 *
 * The check looks for a long run of narrator lines in a row with none of those marks: no question or exclamation, no
 * contraction, no colloquial word. A visible character's line breaks a run (the cast talks like modern people). The
 * threshold is far above the humour dose (one gag every 10–30 s): a run is ~70 s of report. Asked of the writer in the
 * same repair rounds as the story rules (a valid script is never lost over it); "ciddi" and "epik" scripts are never
 * asked. Pure: the episode alone, no model, no files. English (US) is the default narration; Turkish is matched too.
 */

/** Narrator lines in a row without a satirical mark from which the run reads like news (~9 s a line). */
export const NEWS_RUN_MIN = 8;
/** Most repair asks one script gets for it (the longest runs first). */
export const SATIRE_MAX_ASKS = 2;

/** Folded like SlopCheck: ı→i, İ→I, no marks, lower case, one kind of apostrophe. */
const fold = (text: string) =>
  text
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'");

/** Conversational marks on the folded speech; any one keeps a line out of a news run. Kept broad: a miss only costs a round. */
const SATIRE_MARKS: readonly RegExp[] = [
  /[?!]/,
  /\b\w+(?:n't|'re|'ll|'ve|'m|'d)\b|\b(?:let|that|here|what|who|it|he|she|there|everyone|nobody)'s\b/,
  /\b(?:okay|ok|yeah|yep|nope|well,|oh|uh|um|wow|seriously|literally|basically|totally|spoiler|plot twist|awkward|embarrassing|oops|guys|dude|honestly|apparently|classic|anyway|genius|brilliant|turns out|good news|bad news|fun fact|of course|ironically|naturally|kind of|sort of|so much for|spoiler alert|great plan|what could go wrong)\b/,
  // Turkish (folded: no dotted or cedilla letters).
  /\b(?:tabii|yani|hani|neyse|tamam|vay|eyvah|haydi|hadi|aman|bakin|harika|ne guzel|surpriz|ironik|tahmin edin|sakin ha|bir de ne gorsun|meger)\b/,
];

/** One stretch of narration that reads like a news report. */
export interface NewsRun {
  readonly sahne: string;
  /** 0-based line index in the scene where the run starts. */
  readonly satir: number;
  /** Narrator lines in the run (it may cross into later scenes). */
  readonly lines: number;
}

/**
 * Every run of NEWS_RUN_MIN or more narrator lines in a row (across scenes) with no satirical mark, in the order told.
 * Empty for a script whose `ton` is not "mizahi". Stage directions are not read; a line with no speech is skipped.
 */
export function newsRuns(episode: unknown): NewsRun[] {
  if (!episode || typeof episode !== "object" || !Array.isArray((episode as Episode).sahneler)) return [];
  const ep = episode as Episode;
  if (ep.ton !== "mizahi") return [];
  const narrators = new Set((Array.isArray(ep.oyuncu_kadrosu) ? ep.oyuncu_kadrosu : []).filter((c) => c?.gorunur === false).map((c) => c.id));
  narrators.add("anlatici");
  const out: NewsRun[] = [];
  let run: { sahne: string; satir: number; lines: number } | undefined;
  const close = () => {
    if (run && run.lines >= NEWS_RUN_MIN) out.push(run);
    run = undefined;
  };
  for (const s of ep.sahneler) {
    const lines = Array.isArray(s?.satirlar) ? s.satirlar : [];
    lines.forEach((l, i) => {
      if (typeof l?.metin !== "string") return;
      const speech = splitDirections(l.metin).speech;
      if (!speech) return;
      const text = fold(speech);
      if (!narrators.has(l.karakter) || SATIRE_MARKS.some((re) => re.test(text))) return close();
      if (run) run.lines++;
      else run = { sahne: s?.id ?? "?", satir: i, lines: 1 };
    });
  }
  close();
  return out;
}

/**
 * The writer's repair asks for news-like stretches (at most SATIRE_MAX_ASKS, longest first): where the run starts, how
 * long it is, and the request for one dry aside or modern-voiced reply inside it — never at a real victim's expense.
 */
export function satireProblems(episode: unknown): string[] {
  return [...newsRuns(episode)]
    .sort((a, b) => b.lines - a.lines)
    .slice(0, SATIRE_MAX_ASKS)
    .map(
      (r) =>
        `from scene "${r.sahne}" line ${r.satir + 1}, ${r.lines} narrator lines in a row read like a plain news report: keep the facts, but turn one or two of them into the show's voice — a dry aside, a question to the viewer, a modern-voiced understatement or a character's reply; never joke about real victims — NEWS TONE`,
    );
}
