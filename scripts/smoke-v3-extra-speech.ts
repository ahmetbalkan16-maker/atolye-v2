/**
 * V3 smoke: speech a voiced line has after its script ended (ExtraSpeech). The numbers are the real first line of the
 * owner's cloned English narrator (4 Dec 2026): whisper heard "…could run." and then "What?" 5.24–6.70 s at −20 dB.
 * Pure (no whisper, no TTS). Run: npx tsx scripts/smoke-v3-extra-speech.ts
 */
import assert from "node:assert/strict";
import { EXTRA_MIN_DB, EXTRA_TAKE_BASE, extraSpeech, quietTailCut, rmsDb, scriptEndHeard, TAIL_KEEP_S } from "../src/lib/v3/tts/ExtraSpeech";

let scenarios = 0;
function scenario(name: string, fn: () => void) {
  fn();
  scenarios++;
  console.log(`PASS: ${name}`);
}

const SCRIPT = "In 1919, a wave of sticky molasses rolled through Boston faster than a man could run.";
const w = (text: string, start: number, end: number) => ({ text, start, end });
const SPOKEN = [w("In", 0.1, 0.3), w("1919,", 0.3, 1.1), w("a", 1.2, 1.3), w("man", 4.3, 4.48), w("could", 4.48, 4.79), w("run", 4.79, 5.14)];

scenario("the real case: a mumbled 'What?' after the last word is extra speech", () => {
  const e = extraSpeech(SCRIPT, [...SPOKEN, w(".", 5.14, 5.24), w("What", 5.24, 6.7), w("?", 6.7, 6.7)], 6.73, () => -20);
  assert.ok(e, "assert.ok(e)");
  assert.deepEqual(e.words, ["What"], "assert.deepEqual(e.words, [\"What\"])");
  assert.equal(e.from, 5.14, "assert.equal(e.from, 5.14)");
  assert.equal(e.to, 6.73, "assert.equal(e.to, 6.73)");
});

scenario("a clean line has none", () => {
  assert.equal(extraSpeech(SCRIPT, [...SPOKEN, w(".", 5.14, 5.2)], 5.3, () => -20), undefined, "assert.equal(extraSpeech(SCRIPT, [...SPOKEN, w(\".\", 5.14, 5.2)], 5.3, () => -20), undefined)");
});

scenario("a word whisper made up in near silence is not counted", () => {
  assert.equal(extraSpeech(SCRIPT, [...SPOKEN, w("you", 5.2, 5.9)], 5.9, () => EXTRA_MIN_DB - 5), undefined, "assert.equal(extraSpeech(SCRIPT, [...SPOKEN, w(\"you\", 5.2, 5.9)], 5.9, () => EXTRA_MIN_DB - 5), undefined)");
});

scenario("a breath-short tail is not speech", () => {
  assert.equal(extraSpeech(SCRIPT, [...SPOKEN, w("uh", 5.14, 5.3)], 5.3, () => -20), undefined, "assert.equal(extraSpeech(SCRIPT, [...SPOKEN, w(\"uh\", 5.14, 5.3)], 5.3, () => -20), undefined)");
});

scenario("whisper heard none of the last words, or nothing: it cannot be told, nothing is retaken", () => {
  assert.equal(extraSpeech(SCRIPT, [w("something", 0, 1), w("else", 1, 2)], 3, () => -20), undefined, "assert.equal(extraSpeech(SCRIPT, [w(\"something\", 0, 1), w(\"else\", 1, 2)], 3, () => -20), undefined)");
  assert.equal(extraSpeech(SCRIPT, undefined, 3), undefined, "assert.equal(extraSpeech(SCRIPT, undefined, 3), undefined)");
  assert.equal(extraSpeech(SCRIPT, [], 3), undefined, "assert.equal(extraSpeech(SCRIPT, [], 3), undefined)");
});

scenario("the anchor is any of the last three script words, matched without case or punctuation", () => {
  const heard = [w("man", 4.3, 4.48), w("Could,", 4.48, 4.79), w("ran", 4.79, 5.1), w("Okay", 5.3, 6.0)];
  const e = extraSpeech(SCRIPT, heard, 6.0, () => -22);
  assert.ok(e, "'ran' misheard for 'run': 'could' still anchors, and 'ran' + 'Okay' are after it");
  assert.deepEqual(e.words, ["ran", "Okay"], "assert.deepEqual(e.words, [\"ran\", \"Okay\"])");
});

scenario("Turkish lines match too", () => {
  const tr = "1637 yılında tek bir lale soğanı bir kanal evi fiyatına satılıyordu.";
  assert.equal(extraSpeech(tr, [w("kanal", 3, 3.4), w("evi", 3.4, 3.6), w("fiyatına", 3.6, 4.2), w("satılıyordu", 4.2, 5.0)], 5.1, () => -20), undefined, "assert.equal(extraSpeech(tr, [w(\"kanal\", 3, 3.4), w(\"evi\", 3.4, 3.6), w(\"fiyatına\", 3.6, 4.2), w(\"satılıyordu\", 4.2, 5.0)], 5.1, () => -20), undefined)");
  assert.ok(extraSpeech(tr, [w("fiyatına", 3.6, 4.2), w("satılıyordu.", 4.2, 5.0), w("Evet", 5.1, 5.8)], 5.8, () => -20), "assert.ok(extraSpeech(tr, [w(\"fiyatına\", 3.6, 4.2), w(\"satılıyordu.\", 4.2, 5.0), w(\"Evet\", 5.1, 5.8)], 5.8, () => -20))");
});

scenario("RMS level of a stretch", () => {
  const s = new Float32Array(48000).fill(0.1);
  assert.ok(Math.abs(rmsDb(s, 48000, 0, 1) - -20) < 0.01, "assert.ok(Math.abs(rmsDb(s, 48000, 0, 1) - -20) < 0.01)");
  assert.equal(rmsDb(new Float32Array(48000), 48000, 0, 1), -Infinity, "assert.equal(rmsDb(new Float32Array(48000), 48000, 0, 1), -Infinity)");
  assert.equal(rmsDb(s, 48000, 2, 3), -Infinity, "outside the line");
});

scenario("this check's takes never reuse the retouch round's take numbers", () => {
  assert.ok(EXTRA_TAKE_BASE >= 10, "assert.ok(EXTRA_TAKE_BASE >= 10)");
});

/** A line of `parts` [seconds, dBFS] at 8 kHz: a noise-free sine at that RMS level. */
function line(parts: readonly [number, number][]): Float32Array {
  const rate = 8000;
  const out: number[] = [];
  for (const [s, db] of parts) for (let i = 0; i < Math.round(s * rate); i++) out.push(db <= -120 ? 0 : Math.SQRT2 * 10 ** (db / 20) * Math.sin(i * 0.3));
  return Float32Array.from(out);
}

scenario("the real retake: speech to 5.0 s, then 1.8 s of murmur 14–40 dB under it is cut 0.25 s after the speech", () => {
  const cut = quietTailCut(line([[1, -20], [0.15, -45], [3.85, -22], [0.8, -55], [1.0, -38]]), 8000);
  assert.ok(cut !== undefined && Math.abs(cut - (5.0 + TAIL_KEEP_S)) < 0.06, String(cut));
});

scenario("a clean line, a short breath and a soft last syllable are kept", () => {
  assert.equal(quietTailCut(line([[4, -20], [0.1, -45]]), 8000), undefined, "assert.equal(quietTailCut(line([[4, -20], [0.1, -45]]), 8000), undefined)");
  assert.equal(quietTailCut(line([[4, -20], [0.4, -45]]), 8000), undefined, "under TAIL_MIN_S");
  assert.equal(quietTailCut(line([[3.5, -20], [0.5, -29]]), 8000), undefined, "a last word 9 dB softer is speech");
  assert.equal(quietTailCut(line([[0.1, -20]]), 8000), undefined, "too short to judge");
});

scenario("the cut line must still end with the script's words", () => {
  assert.ok(scriptEndHeard(SCRIPT, SPOKEN), "assert.ok(scriptEndHeard(SCRIPT, SPOKEN))");
  assert.ok(!scriptEndHeard(SCRIPT, [w("In", 0, 0.2), w("1919", 0.2, 1)]), "assert.ok(!scriptEndHeard(SCRIPT, [w(\"In\", 0, 0.2), w(\"1919\", 0.2, 1)]))");
  assert.ok(!scriptEndHeard(SCRIPT, undefined), "assert.ok(!scriptEndHeard(SCRIPT, undefined))");
});

console.log(`V3 extra-speech smoke: PASS (${scenarios} scenarios)`);
