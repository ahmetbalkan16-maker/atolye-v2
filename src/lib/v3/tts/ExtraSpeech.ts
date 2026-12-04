import type { Word } from "../lipsync/LipSync";

/**
 * Speech a voiced line has after its script ended (owner, 4 Dec 2026: "bundan sonraki videolar benim sesimle üretilecek
 * hata olmasın"). The first English narrator line cloned from the owner's 31 s reference ("…faster than a man could run.")
 * went on for 1.5 s after "run" — Chatterbox mumbled a "What?" no script had, loud (−20 dB), and nothing caught it: the
 * trim only cuts silence and the lip-sync step maps whisper's words onto the script, so an extra word vanished there.
 * The voicing step now hears every cloned line and voices one with such a tail again with a new take. Pure: no file.
 */

/** Script words from the end looked for in what was heard (whisper may write the very last one differently). */
export const ANCHOR_WORDS = 3;
/** A tail shorter than this is breath or the trim's air, not speech. */
export const EXTRA_MIN_S = 0.25;
/** A tail quieter than this (RMS, dBFS) is whisper hearing words in near silence, a known habit of it. */
export const EXTRA_MIN_DB = -40;
/** New takes a line gets for a tail before it is reported instead. */
export const EXTRA_MAX_TAKES = 2;
/** The take numbers this check uses start here, apart from the retouch round's own (SoundRepair asks 1, 2, …). */
export const EXTRA_TAKE_BASE = 10;

export interface ExtraSpeech {
  /** The heard words after the script's end. */
  readonly words: readonly string[];
  /** Where the extra speech starts and the line ends, seconds from the line's start. */
  readonly from: number;
  readonly to: number;
}

const norm = (w: string) => w.toLocaleLowerCase("en").normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");

/**
 * The extra speech after the script's last words, or undefined when there is none or it cannot be told (whisper heard
 * nothing, or none of the script's last words). `level` gives the RMS (dBFS) of a stretch of the line, so a word whisper
 * made up in silence is not counted.
 */
export function extraSpeech(script: string, heard: readonly Word[] | undefined, duration: number, level?: (from: number, to: number) => number): ExtraSpeech | undefined {
  if (!heard?.length) return undefined;
  const tail = script.split(/\s+/).map(norm).filter(Boolean).slice(-ANCHOR_WORDS);
  if (!tail.length) return undefined;
  let anchor = -1;
  for (let i = heard.length - 1; i >= 0; i--) {
    if (tail.includes(norm(heard[i]!.text))) {
      anchor = i;
      break;
    }
  }
  if (anchor < 0) return undefined;
  const after = heard.slice(anchor + 1).filter((w) => norm(w.text));
  if (!after.length) return undefined;
  const from = heard[anchor]!.end;
  const to = Math.max(duration, after[after.length - 1]!.end);
  if (to - from < EXTRA_MIN_S) return undefined;
  if (level && level(from, to) < EXTRA_MIN_DB) return undefined;
  return { words: after.map((w) => w.text), from, to };
}

/** RMS of `samples[from..to)` in dBFS (−Infinity for silence or an empty stretch). */
export function rmsDb(samples: Float32Array, rate: number, from: number, to: number): number {
  const a = Math.max(0, Math.floor(from * rate));
  const b = Math.min(samples.length, Math.ceil(to * rate));
  if (b <= a) return -Infinity;
  let sum = 0;
  for (let i = a; i < b; i++) sum += samples[i]! * samples[i]!;
  return sum > 0 ? 10 * Math.log10(sum / (b - a)) : -Infinity;
}

/**
 * A quiet tail after the speech: the owner's clone sometimes breathes or murmurs on for 0.5–1.8 s after its last word,
 * 12–25 dB under the voice (the retake of the "What?" line: speech to 5.0 s, then a murmur to 6.8 s at −37…−62 dB that
 * whisper alone hears as "Thank you."). The trim keeps it (it is louder than its −42 dB floor) and the line runs long with
 * dead air. Windows of TAIL_WINDOW_S; the speech ends with the last window within TAIL_BELOW_MEDIAN_DB of the line's
 * median level; a tail of TAIL_MIN_S or more is cut TAIL_KEEP_S after that, so a soft last consonant stays. The voicing
 * step cuts only when whisper still hears the script's last words in the cut line (scriptEndHeard).
 */
export const TAIL_WINDOW_S = 0.05;
export const TAIL_BELOW_MEDIAN_DB = 12;
export const TAIL_MIN_S = 0.6;
export const TAIL_KEEP_S = 0.25;
/** The fade at the cut. */
export const TAIL_FADE_S = 0.08;

/** Where a line with a quiet tail is cut (seconds), or undefined when its speech runs to its end. */
export function quietTailCut(samples: Float32Array, rate: number): number | undefined {
  const win = Math.max(1, Math.round(TAIL_WINDOW_S * rate));
  const db: number[] = [];
  for (let i = 0; i + win <= samples.length; i += win) db.push(rmsDb(samples, rate, i / rate, (i + win) / rate));
  const voiced = db.filter((d) => d > -50).sort((a, b) => a - b);
  if (voiced.length < 4) return undefined;
  const floor = voiced[Math.floor(voiced.length / 2)]! - TAIL_BELOW_MEDIAN_DB;
  let last = db.length - 1;
  while (last >= 0 && db[last]! < floor) last--;
  if (last < 0) return undefined;
  const speechEnd = (last + 1) * TAIL_WINDOW_S;
  const duration = samples.length / rate;
  return duration - speechEnd >= TAIL_MIN_S ? speechEnd + TAIL_KEEP_S : undefined;
}

/** Whisper still hears one of the script's last words (the cut kept the speech). */
export function scriptEndHeard(script: string, heard: readonly Word[] | undefined): boolean {
  const tail = script.split(/\s+/).map(norm).filter(Boolean).slice(-ANCHOR_WORDS);
  return !!heard?.some((w) => tail.includes(norm(w.text)));
}
