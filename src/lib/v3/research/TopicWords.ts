/**
 * Whole-word matching of keyword hints against a topic, shared by the category selector (CategorySelector) and the
 * monetization gate (AdRisk). Both read their hints from content/v3 data, so the rules of a hint live here once.
 *
 * Why not `text.includes(key)` (what the selector did until 3 Dec 2026): the 2-letter hint "an" and words like "olay",
 * "para" and "sahne" matched inside random topics, and English topics matched nothing at all.
 *
 * A hint is one or more words ("battle", "stock market"). A word of the text matches a hint word when it is equal to it
 * (or its English plural), or - for a hint word of 5+ letters, or one written with a trailing `*` - when it starts with
 * it, so Turkish endings ("kuşatması", "savaşında") and English ones ("battles") still match while "an" never matches
 * inside "Anzio". A multi-word hint needs its words next to each other, in order.
 */

/** The house way of folding Turkish text for comparison (text only; never lower-case a path). */
export function foldTurkish(s: string): string {
  return s
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .toLowerCase()
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** The folded words of a text: letters and digits only, everything else separates. */
export function wordsOf(s: string): readonly string[] {
  return foldTurkish(s).split(/[^a-z0-9]+/).filter(Boolean);
}

/** Where a hint stood in the text: word positions `[start, end)`. */
export interface HintMatch {
  readonly hint: string;
  readonly start: number;
  readonly end: number;
}

interface HintWord {
  readonly stem: string;
  readonly prefix: boolean;
}

function hintWords(hint: string): readonly HintWord[] {
  return foldTurkish(hint)
    .split(/[^a-z0-9*]+/)
    .filter(Boolean)
    .map((w) => {
      const star = w.endsWith("*");
      const stem = w.replace(/\*+$/, "");
      return { stem, prefix: star || stem.length >= 5 };
    })
    .filter((w) => w.stem.length > 0);
}

function wordMatches(text: string, k: HintWord): boolean {
  if (text === k.stem || text === `${k.stem}s` || text === `${k.stem}es`) return true;
  return k.prefix && text.startsWith(k.stem);
}

/** Every place a hint stands in `words` (the output of `wordsOf`). */
export function findHint(words: readonly string[], hint: string): readonly HintMatch[] {
  const parts = hintWords(hint);
  if (!parts.length) return [];
  const out: HintMatch[] = [];
  for (let i = 0; i + parts.length <= words.length; i++) {
    if (parts.every((p, j) => wordMatches(words[i + j]!, p))) out.push({ hint, start: i, end: i + parts.length });
  }
  return out;
}

/** Whether every one of the hints stands somewhere in `words`. */
export function allPresent(words: readonly string[], hints: readonly string[]): boolean {
  return hints.length > 0 && hints.every((h) => findHint(words, h).length > 0);
}
