/**
 * V3 smoke: a voiced line's post-processing (owner, 13 Nov 2026: "ses kaynağını da düzelt") — the silence trim in Node
 * (Tts.trimVoice) leaves no tick where FFmpeg's silenceremove left one, keeps the length and fades the ends; the cache
 * key changes with the new trim while the take seed stays the old one. Runs the real FFmpeg (no model, no network).
 * Run: npx tsx scripts/smoke-v3-tts.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readWavPcm16 } from "../src/lib/v3/lipsync/LipSync";
import { ticks } from "../src/lib/v3/mix/AudioQuality";
import { DEAD_AIR_KEEP_S, LEGACY_TRIM_FILTER, lineKeys, type LineKeyParts, postProcessFilter, postProcessLine, shortenDeadAir, STUCK_MAX_S, stuckSeconds, TRIM_FADE_IN_MIN_S, TRIM_PAD_END_S, TRIM_PAD_START_S, TRIM_SPEC, trimVoice, TTS_RATE, type VoiceProfile } from "../src/lib/v3/tts/Tts";
import { normalizeEnglishForSpeech } from "../src/lib/v3/tts/EnglishText";
import { voxcpmDescription } from "../src/lib/v3/tts/Voxcpm";
import { runChecked } from "../src/lib/v3/util/Proc";
import { loadV3Settings, resolveV3Paths } from "../src/lib/v3/V3Paths";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

/** Deterministic noise in [-1, 1]. */
function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

/**
 * Voice-like take: `lead` s of room noise (−60 dBFS), `speech` s of a 140 Hz voice with harmonics and 5 Hz syllables
 * that opens and closes on a soft consonant, `tail` s of room noise; `hard` starts and stops the voice at full level.
 */
function take(rate: number, lead: number, speech: number, tail: number, opts: { hard?: boolean; zeros?: boolean } = {}): Float32Array {
  const rnd = noise(7);
  const nLead = Math.round(lead * rate), nSpeech = Math.round(speech * rate), nTail = Math.round(tail * rate);
  const x = new Float32Array(nLead + nSpeech + nTail);
  for (let i = 0; i < x.length; i++) x[i] = opts.zeros ? 0 : 0.001 * rnd();
  for (let k = 0; k < nSpeech; k++) {
    const t = k / rate;
    const syllable = 0.55 + 0.45 * Math.sin(2 * Math.PI * 5 * t);
    const edge = opts.hard ? 1 : Math.min(1, t / 0.03, (speech - t) / 0.03);
    let v = 0;
    for (let h = 1; h <= 6; h++) v += Math.sin(2 * Math.PI * 140 * h * t + h) / h;
    x[nLead + k] = 0.25 * syllable * edge * v + 0.004 * rnd();
  }
  return x;
}

function wav16(samples: Float32Array, rate: number): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVEfmt ", 8, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i]! * 32767))), 44 + i * 2);
  return buf;
}

const plain: VoiceProfile = { saglayici: "voxcpm", perde: 0, hiz: 1, exaggeration: 0.5, cfg: 0.5, sicaklik: 0.8 };
const shifted: VoiceProfile = { ...plain, perde: -2.5, hiz: 0.92, titreme: true };

async function main() {
  await scenario("trimVoice keeps the pads of the take's own quiet and fades over them", () => {
    const rate = TTS_RATE;
    const x = take(rate, 0.5, 2, 0.7);
    const t = trimVoice(x, rate);
    const lead = 0.5 * rate;
    assert.ok(Math.abs(t.soundStart - lead) < 0.012 * rate, `start ${t.soundStart}`);
    assert.ok(Math.abs(t.soundEnd - (lead + 2 * rate)) < 0.012 * rate, `end ${t.soundEnd}`);
    const seconds = t.samples.length / rate;
    assert.ok(Math.abs(seconds - (2 + TRIM_PAD_START_S + TRIM_PAD_END_S)) < 0.025, `length ${seconds}`);
    assert.ok(Math.abs(t.samples[0]!) < 1e-6 && Math.abs(t.samples[t.samples.length - 1]!) < 1e-5, "ends at zero");
    // The sound itself is not touched once the fade-in is over.
    const from = t.soundStart - TRIM_PAD_START_S * rate;
    const into = TRIM_PAD_START_S * rate + 0.05 * rate;
    const offsets = [0, 1, 2, 3, 4, 5].filter((d) => t.samples[into] === x[from + d + into] && t.samples[into + 100] === x[from + d + into + 100]);
    assert.equal(offsets.length, 1, "the voice is copied unchanged");
  });

  await scenario("a take that starts and stops mid-sound gets the shortest fades, not a step", () => {
    const rate = 24_000;
    const x = take(rate, 0, 1, 0, { hard: true });
    const t = trimVoice(x, rate);
    assert.equal(t.samples.length, x.length, "assert.equal(t.samples.length, x.length)");
    assert.equal(t.samples[0], 0, "assert.equal(t.samples[0], 0)");
    const halfMs = Math.round(0.0005 * rate);
    for (let k = 0; k <= halfMs; k++) assert.ok(Math.abs(t.samples[k]!) < 0.01 && Math.abs(t.samples[t.samples.length - 1 - k]!) < 0.01, `edge sample ${k}`);
    const fadeEnd = Math.round(TRIM_FADE_IN_MIN_S * rate);
    assert.equal(t.samples[fadeEnd + 5], x[fadeEnd + 5], "assert.equal(t.samples[fadeEnd + 5], x[fadeEnd + 5])");
  });

  await scenario("over digital silence in the pad the fade starts on the sound, and the pad keeps its length", () => {
    const rate = TTS_RATE;
    const x = take(rate, 0.3, 1, 0.3, { hard: true, zeros: true });
    const t = trimVoice(x, rate);
    const expected = rate * (1 + TRIM_PAD_START_S + TRIM_PAD_END_S);
    assert.ok(Math.abs(t.samples.length - expected) <= 2, `length ${t.samples.length}`);
    assert.deepEqual(ticks(t.samples, rate), [], "assert.deepEqual(ticks(t.samples, rate), [])");
    assert.ok(ticks(x, rate).length >= 2, "the hard take itself has both edges");
  });

  await scenario("English speech text: digits, dollars, percents, ordinals, decimals, times and units are spoken as words (20 Nov 2026, the reference skill's 'digits in the spoken text')", () => {
    const say = normalizeEnglishForSpeech;
    assert.equal(say("In 216 BC, 50,000 men met in 1453."), "In two hundred sixteen BC, fifty thousand men met in fourteen fifty-three.", "assert.equal(say(\"In 216 BC, 50,000 men met in 1453.\"), \"In two hundred sixteen BC, fifty thousand men met in fourteen fifty-three.\")");
    assert.equal(say("The 3rd legion lost 20% for $50."), "The third legion lost twenty percent for fifty dollars.", "assert.equal(say(\"The 3rd legion lost 20% for $50.\"), \"The third legion lost twenty percent for fifty dollars.\")");
    assert.equal(say("He paid $1.5 million for the 21st and 100th."), "He paid one point five million dollars for the twenty-first and one hundredth.", "assert.equal(say(\"He paid $1.5 million for the 21st and 100th.\"), \"He paid one point five million dollars for the twenty-first and one hundredth.\")");
    assert.equal(say("At 1:25 a.m. and 5:30, 25km, 4kg."), "At one twenty-five a.m. and five thirty, twenty-five kilometers, four kilograms.", "assert.equal(say(\"At 1:25 a.m. and 5:30, 25km, 4kg.\"), \"At one twenty-five a.m. and five thirty, twenty-five kilometers, four kilograms.\")");
    assert.equal(say("Mehmed II took Constantinople. Version 2."), "Mehmed the Second took Constantinople. Version two.", "assert.equal(say(\"Mehmed II took Constantinople. Version 2.\"), \"Mehmed the Second took Constantinople. Version two.\")");
    assert.ok(!/\d/.test(say("The 12th, 2nd, 30th of $3,000, 1.5%, 11:05")), "no digit is left for the voice to guess");
  });

  await scenario("a take with no sound is kept whole", () => {
    const x = take(TTS_RATE, 0.4, 0, 0);
    const t = trimVoice(x, TTS_RATE);
    assert.equal(t.samples.length, x.length, "assert.equal(t.samples.length, x.length)");
    assert.equal(t.soundStart, -1, "assert.equal(t.soundStart, -1)");
    assert.equal(trimVoice(new Float32Array(0), TTS_RATE).samples.length, 0, "assert.equal(trimVoice(new Float32Array(0), TTS_RATE).samples.length, 0)");
  });

  await scenario("dead air inside a line (a 2.5 s hole between words) is shortened to a beat; short pauses and the ends are left", async () => {
    const rate = TTS_RATE;
    const join = (...parts: Float32Array[]) => {
      const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
      let at = 0;
      for (const p of parts) {
        out.set(p, at);
        at += p.length;
      }
      return out;
    };
    const room = (s: number) => take(rate, s, 0, 0);
    const words = (s: number) => take(rate, 0, s, 0);
    const holed = join(words(1), room(2.5), words(1), room(0.6), words(1));
    const t = shortenDeadAir(holed, rate);
    assert.equal(t.cuts.length, 1, "only the 2.5 s hole is cut, not the 0.6 s pause");
    const removed = t.cuts[0]!.removedS;
    assert.ok(Math.abs(removed - (2.5 - DEAD_AIR_KEEP_S)) < 0.06, `removed ${removed}`);
    assert.equal(t.samples.length, holed.length - Math.round(removed * rate), "assert.equal(t.samples.length, holed.length - Math.round(removed * rate))");
    assert.ok(Math.abs(t.cuts[0]!.at - (1 + DEAD_AIR_KEEP_S / 2)) < 0.06, `at ${t.cuts[0]!.at}`);
    // The speech before the hole and the last word are copied unchanged; the join leaves no tick.
    assert.equal(t.samples[Math.round(0.5 * rate)], holed[Math.round(0.5 * rate)], "assert.equal(t.samples[Math.round(0.5 * rate)], holed[Math.round(0.5 * rate)])");
    assert.equal(t.samples[t.samples.length - 1], holed[holed.length - 1], "assert.equal(t.samples[t.samples.length - 1], holed[holed.length - 1])");
    assert.deepEqual(ticks(t.samples, rate), [], "assert.deepEqual(ticks(t.samples, rate), [])");
    // Nothing to cut: the same array comes back, and the trimmed ends (leading/trailing quiet) are never a "hole".
    const plainTake = take(rate, 3, 1, 3);
    assert.equal(shortenDeadAir(plainTake, rate).samples, plainTake, "assert.equal(shortenDeadAir(plainTake, rate).samples, plainTake)");
    assert.deepEqual(shortenDeadAir(plainTake, rate).cuts, [], "assert.deepEqual(shortenDeadAir(plainTake, rate).cuts, [])");
    assert.equal(shortenDeadAir(new Float32Array(0), rate).samples.length, 0, "assert.equal(shortenDeadAir(new Float32Array(0), rate).samples.length, 0)");
    // The same hole is shortened by the line's real post-processing too.
    const dir0 = mkdtempSync(path.join(os.tmpdir(), "v3-deadair-"));
    try {
      loadV3Settings();
      const p0 = resolveV3Paths();
      const raw = path.join(dir0, "raw.wav");
      const done = path.join(dir0, "done.wav");
      writeFileSync(raw, wav16(holed, rate));
      await postProcessLine({ ffmpeg: p0.ffmpeg, asciiTemp: dir0 }, raw, done, plain, 1);
      const secs = readWavPcm16(readFileSync(done));
      const length = secs.samples.length / secs.sampleRate;
      const original = holed.length / rate;
      assert.ok(length < original - 1.5, `line ${length.toFixed(2)} s from ${original.toFixed(2)} s`);
    } finally {
      rmSync(dir0, { recursive: true, force: true });
    }
  });

  await scenario("the filter chain no longer trims; the old trim is kept only as text", () => {
    assert.ok(!postProcessFilter(plain, 1).includes("silenceremove"), "assert.ok(!postProcessFilter(plain, 1).includes(\"silenceremove\"))");
    assert.equal(postProcessFilter(plain, 1), "loudnorm=I=-18:TP=-2:LRA=9,aresample=48000,adelay=40,apad=pad_dur=0.04", "assert.equal(postProcessFilter(plain, 1), \"loudnorm=I=-18:TP=-2:LRA=9,aresample=48000,adelay=40,apad=pad_dur=0.04\")");
    // The vibrato reads 20 ms of zeros first (FFmpeg reads its delay line before writing it), then they are cut off.
    assert.ok(postProcessFilter(shifted, 1).startsWith("rubberband=pitch=0.86554:tempo=0.9200,adelay=delays=960S,vibrato=f=5.5:d=0.06,atrim=start_sample=960,asetpts=PTS-STARTPTS,loudnorm="), "assert.ok(postProcessFilter(shifted, 1).startsWith(\"rubberband=pitch=0.86554:tempo=0.9200,adelay=delays=960S,vibrato=f=5.5:d=0.06,atrim=start_sample=960,asetpts=PTS-STARTPTS,loudnorm=\"))");
    assert.equal(LEGACY_TRIM_FILTER.split(",").length, 4, "assert.equal(LEGACY_TRIM_FILTER.split(\",\").length, 4)");
  });

  await scenario("cache key changes with the trim; the take seed is the one the old key gave", () => {
    const parts: LineKeyParts = { model: "voxcpm2-2.0.3", speech: "Ships burn in the dark.", voice: plain, provider: "voxcpm", boost: 0.1, speed: 1, refHash: "", language: "en", emotion: "korkmus", directions: ["whispering"] };
    // The key exactly as Tts.synthesize computed it until 13 Nov 2026 (silenceremove at the head of the filter).
    const oldFilter = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.04,areverse,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.06,areverse,loudnorm=I=-18:TP=-2:LRA=9,aresample=48000,adelay=40,apad=pad_dur=0.04";
    const oldKey = createHash("sha256")
      .update(JSON.stringify({ v: 1, model: parts.model, speech: parts.speech, voice: plain, provider: "voxcpm", boost: 0.1, speed: 1, refHash: "", filter: oldFilter, language: "en", emotion: "korkmus", description: voxcpmDescription(plain) ?? "", directions: ["whispering"] }))
      .digest("hex")
      .slice(0, 32);
    const k = lineKeys(parts);
    assert.equal(k.take, oldKey, "assert.equal(k.take, oldKey)");
    assert.notEqual(k.cache, oldKey);
    assert.match(k.cache, /^[0-9a-f]{32}$/);
    assert.ok(TRIM_SPEC.startsWith("node-trim-v1:"), "assert.ok(TRIM_SPEC.startsWith(\"node-trim-v1:\"))");
    // A Turkish Chatterbox line (no language/emotion fields) keeps the same rule.
    const tr: LineKeyParts = { ...parts, provider: "chatterbox", language: "tr", refHash: "abc" };
    const oldTr = createHash("sha256").update(JSON.stringify({ v: 1, model: tr.model, speech: tr.speech, voice: plain, provider: "chatterbox", boost: 0.1, speed: 1, refHash: "abc", filter: oldFilter })).digest("hex").slice(0, 32);
    assert.equal(lineKeys(tr).take, oldTr, "assert.equal(lineKeys(tr).take, oldTr)");
    assert.notEqual(lineKeys(tr).cache, oldTr);
    assert.notEqual(lineKeys({ ...tr, speed: 0.95 }).cache, lineKeys(tr).cache);
    // A vibrato voice's take key is its old key too (the old chain had the vibrato without its pre-roll).
    const old = { ...tr, voice: shifted };
    const oldVib = createHash("sha256").update(JSON.stringify({ v: 1, model: tr.model, speech: tr.speech, voice: shifted, provider: "chatterbox", boost: 0.1, speed: 1, refHash: "abc", filter: `${LEGACY_TRIM_FILTER},rubberband=pitch=0.86554:tempo=0.9200,vibrato=f=5.5:d=0.06,loudnorm=I=-18:TP=-2:LRA=9,aresample=48000,adelay=40,apad=pad_dur=0.04` })).digest("hex").slice(0, 32);
    assert.equal(lineKeys(old).take, oldVib, "assert.equal(lineKeys(old).take, oldVib)");
    assert.notEqual(lineKeys(old).cache, oldVib);
  });

  loadV3Settings();
  const base = resolveV3Paths();
  const dir = mkdtempSync(path.join(os.tmpdir(), "v3-tts-"));
  const paths = { ffmpeg: base.ffmpeg, asciiTemp: dir };
  const legacy = async (raw: string, out: string, voice: VoiceProfile) =>
    runChecked(paths.ffmpeg, ["-v", "error", "-y", "-i", raw, "-af", `${LEGACY_TRIM_FILTER},${postProcessFilter(voice, 1)}`, "-ac", "1", "-c:a", "pcm_s16le", out]);
  try {
    let oldTicks = 0;
    for (const [name, rate, x] of [
      ["voice 24 kHz", 24_000, take(24_000, 0.4, 2.5, 0.5)],
      ["voice 48 kHz", 48_000, take(48_000, 0.25, 1.8, 0.35)],
      ["300 Hz sine", 48_000, Float32Array.from({ length: 48_000 * 2 }, (_, i) => (i > 24_000 && i < 72_000 ? 0.3 * Math.sin((2 * Math.PI * 300 * i) / 48_000) : 0))],
    ] as const) {
      for (const voice of [plain, shifted]) {
        await scenario(`FFmpeg: ${name}${voice === shifted ? " (pitch, tempo, vibrato)" : ""} — 0 ticks, length kept, ends faded`, async () => {
          const raw = path.join(dir, "raw.wav"), out = path.join(dir, "new.wav"), old = path.join(dir, "old.wav");
          writeFileSync(raw, wav16(x, rate));
          await legacy(raw, old, voice);
          await postProcessLine(paths, raw, out, voice, 1);
          const before = readWavPcm16(readFileSync(old));
          const after = readWavPcm16(readFileSync(out));
          oldTicks += ticks(before.samples, before.sampleRate).length;
          assert.equal(after.sampleRate, 48_000, "assert.equal(after.sampleRate, 48_000)");
          assert.deepEqual(ticks(after.samples, 48_000), [], "assert.deepEqual(ticks(after.samples, 48_000), [])");
          assert.ok(stuckSeconds(readFileSync(out)) <= STUCK_MAX_S, "assert.ok(stuckSeconds(readFileSync(out)) <= STUCK_MAX_S)");
          // Same length as the old processing within a few hundredths (lip sync is timed on these clips).
          const dOld = before.samples.length / 48_000, dNew = after.samples.length / 48_000;
          assert.ok(Math.abs(dNew - dOld) < 0.03, `length ${dNew} vs ${dOld}`);
          // 40 ms of digital air, then a fade: quiet for the first half millisecond, rising well below the level 10 ms on.
          let first = 0;
          while (first < after.samples.length && after.samples[first] === 0) first++;
          let last = after.samples.length - 1;
          while (last > 0 && after.samples[last] === 0) last--;
          assert.ok(first >= 0.035 * 48_000 && after.samples.length - 1 - last >= 0.035 * 48_000, `air ${first} / ${after.samples.length - 1 - last}`);
          const peak = (a: number, b: number) => after.samples.slice(a, b).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
          assert.ok(peak(first, first + 24) < 0.01 && peak(last - 23, last + 1) < 0.01, "no step at the ends");
          assert.ok(peak(first, first + 96) < 0.5 * peak(first + 480, first + 1440) && peak(last - 95, last + 1) < 0.5 * peak(last - 1920, last - 960), "ends faded");
          assert.ok(peak(first, last) > 0.1, "the voice is there, level-matched");
        });
      }
    }
    await scenario("FFmpeg: a vibrato voice opens cleanly every time (8 runs of the same take)", async () => {
      const raw = path.join(dir, "raw.wav");
      writeFileSync(raw, wav16(take(48_000, 0.25, 1.8, 0.35), 48_000));
      for (let k = 0; k < 8; k++) {
        const out = path.join(dir, `vib-${k}.wav`);
        await postProcessLine(paths, raw, out, shifted, 1);
        const { samples } = readWavPcm16(readFileSync(out));
        assert.deepEqual(ticks(samples, 48_000), [], `run ${k}`);
        assert.ok(samples.slice(0, 2400).every((v) => Math.abs(v) < 0.05), `run ${k}: burst at the start`);
      }
    });
    await scenario("the old silenceremove trim did tick on the same takes (the measurement sees it)", () => {
      // The sine (the case measured on 12 Nov) ticks at both trim junctions; the noisy takes hide the drop from the measure.
      assert.ok(oldTicks >= 2, `old ticks ${oldTicks}`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`V3 tts smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
