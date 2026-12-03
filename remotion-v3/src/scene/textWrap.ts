/** Lines a greedy word wrap makes of `text` in `width` at `charW` per letter (a word wider than the line keeps its own). */
export function wrappedLines(text: string, width: number, charW: number): number {
  const room = Math.max(1, Math.floor(width / charW));
  let lines = 1, used = 0;
  for (const word of text.trim().split(/\s+/)) {
    const need = used ? used + 1 + word.length : word.length;
    if (used && need > room) {
      lines++;
      used = word.length;
    } else used = need;
  }
  return lines;
}

const SPEECH_PX = 50;
const SHOUT_PX = 64;
const SPEECH_MAX_W = 760;

/** A short exclamation is lettered as a shout: capitals, bigger. */
export function isShout(text: string): boolean {
  return /!\s*$/.test(text) && text.trim().split(/\s+/).length <= 8;
}

/** The words as lettered: a shout in capitals (Turkish capitals keep their dots: ŞİMDİ, not ŞIMDI). */
export function speechText(text: string, language: "tr" | "en"): string {
  return isShout(text) ? text.toLocaleUpperCase(language === "tr" ? "tr-TR" : "en-US") : text;
}

/** Where a speaker's head is on the frame, as SpeechBubble places its words by it (Overlays' HeadAnchor). */
export interface SpeechAnchor {
  readonly x: number;
  readonly top: number;
  readonly r: number;
  readonly neighbourX?: number;
}

/**
 * SpeechBubble's layout on a W×H frame, as pure numbers: the drawing and the map's names that give way to the words
 * (MapView, Eiffel Tower Short, 30 Nov 2026: Lustig's words were printed over a place's name on the map) measure the
 * same box. `text` as lettered (speechText); `bottom` is the words' foot, `textH` their height with the plate.
 */
export function speechLayout(text: string, anchor: SpeechAnchor, W: number, H: number, size = 1, plate = false) {
  // `size`: a badge's words on the map are lettered smaller, so they do not cover the battle.
  const k = (Math.min(W, H) / 1080) * size;
  const shout = isShout(text);
  const fs = (shout ? SHOUT_PX : SPEECH_PX) * k;
  const stroke = (shout ? 13 : 11) * k;
  const charW = fs * (shout ? 0.6 : 0.52);
  const guess = Math.max(1, Math.ceil((text.length * charW) / (SPEECH_MAX_W * k)));
  const w = Math.min(SPEECH_MAX_W * k, (text.length * charW) / guess + 24 * k);
  // The lines the words really break into at that width (a long word does not split): the guess from the letter count
  // was one short for "WHY IS THAT DESTROYER DANGEROUSLY CLOSE?!" and the top line stood above the frame (12 Nov 2026).
  const lines = Math.max(guess, wrappedLines(text, w, charW));
  const tick = 30 * k;
  const lean = anchor.neighbourX === undefined ? 0 : anchor.neighbourX < anchor.x ? 0.18 : -0.18;
  const margin = 30 * k;
  const left = Math.min(W - margin - w, Math.max(margin, anchor.x - w / 2 + lean * w));
  // `plate`: words over the map stand on a dark see-through plate (owner, 11 Nov 2026: thin white words on the land and
  // sea could not be read), padded outwards so the lines break as before.
  const pad = { x: 16 * k, y: 6 * k };
  const textH = lines * fs * 1.08 + (plate ? 2 * pad.y : 0);
  // A badge near the top of the map has no room for its words above it: they go under the badge and its name ribbon
  // (pushed down to the frame's edge they covered the badge itself — Guadalcanal's "Well, there goes my ride home.",
  // 48 % of Abe's badge, 12 Nov 2026).
  const under = plate && anchor.top - tick - textH < margin;
  const badgeFoot = anchor.top + 2.9 * anchor.r;
  const bottom = under ? Math.min(H - margin, badgeFoot + tick + textH) : Math.max(margin + lines * fs * 1.1, anchor.top - tick);
  const tickX = Math.min(left + w - 30 * k, Math.max(left + 30 * k, anchor.x + lean * w * 0.3));
  return { k, shout, fs, stroke, w, lines, tick, lean, left, pad, textH, under, badgeFoot, bottom, tickX };
}

/** The words' box on the frame (plate included), as speechLayout draws them. */
export function speechBox(text: string, anchor: SpeechAnchor, W: number, H: number, size = 1, plate = false): { x0: number; y0: number; x1: number; y1: number } {
  const l = speechLayout(text, anchor, W, H, size, plate);
  const px = plate ? l.pad.x : 0;
  return { x0: l.left - px, x1: l.left + l.w + px, y0: l.bottom - l.textH, y1: l.bottom };
}
