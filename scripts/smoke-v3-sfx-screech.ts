/**
 * V3 smoke: the screech / whistle detector for generated sounds (ScreechDetector), the designer's use of it and the mixer's
 * gentle low-pass for generated effects. Owner, 4 Dec 2026: a squeaky noise at 22–26 s of the tulip-mania Short came from the
 * period effect "kagit" (library file c708d26d…), which every earlier check passed.
 * The library part reads the real takes from `<work root>/_kutuphane/efekt` (READ ONLY; ATOLYE_V3_SFX_LIBRARY overrides) and
 * is skipped with a clear message when they are not on this machine; the rest is pure.
 * Run: npx tsx scripts/smoke-v3-sfx-screech.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanupFilter, decodeMono, fft } from "../src/lib/v3/mix/AudioQuality";
import { GENERATED_EFFECT_LOWPASS_HZ } from "../src/lib/v3/mix/Mixer";
import { measureScreech, SCREECH_BRIGHT_DB, SCREECH_SPARKLE_SHARE_DB, SCREECH_TONE_S, screechOf, screechProblems, type ScreechReading } from "../src/lib/v3/mix/ScreechDetector";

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

const RATE = 48_000;
const reading = (over: Partial<ScreechReading>): ScreechReading => ({ brightDb: 0, sparkleShareDb: -40, toneS: 0, toneHz: 0, ...over });

/** Deterministic noise shaped in the frequency domain: `gainAt(hz)` per bin, 2^16 samples (1.37 s). */
function shapedNoise(gainAt: (hz: number) => number): Float32Array {
  const n = 1 << 16;
  let seed = 12345;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    re[i] = seed / 2 ** 31 - 1;
  }
  fft(re, im);
  for (let k = 0; k <= n / 2; k++) {
    const g = gainAt((k * RATE) / n);
    re[k]! *= g;
    im[k]! *= g;
    if (k > 0 && k < n / 2) {
      re[n - k]! *= g;
      im[n - k]! *= g;
    }
  }
  for (let i = 0; i < n; i++) im[i] = -im[i]!;
  fft(re, im);
  const out = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(re[i]!));
  for (let i = 0; i < n; i++) out[i] = (re[i]! / peak) * 0.5;
  return out;
}

async function main() {
  await scenario("threshold logic: only a bright sparkle with a body-less hole and a share over the floor is a screech", () => {
    assert.deepEqual(screechProblems(reading({})), [], "assert.deepEqual(screechProblems(reading({})), [])");
    // The bad take of 4 Dec 2026 (+11.2 dB, share −23).
    assert.equal(screechProblems(reading({ brightDb: 11.2, sparkleShareDb: -23 })).length, 1, "assert.equal(screechProblems(reading({ brightDb: 11.2, sparkleShareDb: -23 })).length, 1)");
    assert.match(screechProblems(reading({ brightDb: 11.2, sparkleShareDb: -23 }))[0]!, /gıcırtı/);
    // Just under the brightness line, or a hole too quiet to hear (the crowd, +9.3 at −34): clean.
    assert.deepEqual(screechProblems(reading({ brightDb: SCREECH_BRIGHT_DB - 0.1, sparkleShareDb: -10 })), [], "assert.deepEqual(screechProblems(reading({ brightDb: SCREECH_BRIGHT_DB - 0.1, sparkleShareDb: -10 })), [])");
    assert.deepEqual(screechProblems(reading({ brightDb: 9.3, sparkleShareDb: -34 })), [], "assert.deepEqual(screechProblems(reading({ brightDb: 9.3, sparkleShareDb: -34 })), [])");
    assert.deepEqual(screechProblems(reading({ brightDb: SCREECH_BRIGHT_DB, sparkleShareDb: SCREECH_SPARKLE_SHARE_DB - 0.1 })), [], "assert.deepEqual(screechProblems(reading({ brightDb: SCREECH_BRIGHT_DB, sparkleShareDb: SCREECH_SPARKLE_SHARE_DB - 0.1 })), [])");
    assert.equal(screechProblems(reading({ brightDb: SCREECH_BRIGHT_DB, sparkleShareDb: SCREECH_SPARKLE_SHARE_DB })).length, 1, "assert.equal(screechProblems(reading({ brightDb: SCREECH_BRIGHT_DB, sparkleShareDb: SCREECH_SPARKLE_SHARE_DB })).length, 1)");
  });

  await scenario("threshold logic: a held line is a whistle; a bell's 0.31 s ring is not; a bed is judged by the held line only", () => {
    assert.deepEqual(screechProblems(reading({ toneS: 0.31, toneHz: 9680 })), [], "assert.deepEqual(screechProblems(reading({ toneS: 0.31, toneHz: 9680 })), [])");
    const w = screechProblems(reading({ toneS: SCREECH_TONE_S, toneHz: 7992 }));
    assert.equal(w.length, 1, "assert.equal(w.length, 1)");
    assert.match(w[0]!, /ıslık.*7992 Hz/);
    // Hiss is what an ambience bed is made of: bright-without-body does not count for it, a held line does.
    assert.deepEqual(screechProblems(reading({ brightDb: 8.8, sparkleShareDb: -13 }), "ortam"), [], "assert.deepEqual(screechProblems(reading({ brightDb: 8.8, sparkleShareDb: -13 }), \"ortam\"), [])");
    assert.equal(screechProblems(reading({ brightDb: 8.8, sparkleShareDb: -13, toneS: 1.5, toneHz: 9000 }), "ortam").length, 1, "assert.equal(screechProblems(reading({ brightDb: 8.8, sparkleShareDb: -13, toneS: 1.5, toneHz: 9000 }), \"ortam\").length, 1)");
    // Both signs at once give both reasons.
    assert.equal(screechProblems(reading({ brightDb: 12, sparkleShareDb: -20, toneS: 1, toneHz: 8000 })).length, 2, "assert.equal(screechProblems(reading({ brightDb: 12, sparkleShareDb: -20, toneS: 1, toneHz: 8000 })).length, 2)");
  });

  await scenario("measured: sparkle hanging over an empty 3–6 kHz fails; a natural falling spectrum and silence pass", () => {
    const hollow = shapedNoise((hz) => (hz > 100 && hz < 1500 ? 1 : hz > 6500 && hz < 11_500 ? 0.35 : 0));
    const r = measureScreech(hollow);
    assert.ok(r.brightDb >= SCREECH_BRIGHT_DB && r.sparkleShareDb >= SCREECH_SPARKLE_SHARE_DB, JSON.stringify(r));
    assert.equal(screechOf(hollow).length, 1, "assert.equal(screechOf(hollow).length, 1)");
    const natural = shapedNoise((hz) => (hz < 100 || hz > 16_000 ? 0 : Math.min(1, 1000 / hz) ** 1.5));
    assert.deepEqual(screechOf(natural), [], JSON.stringify(measureScreech(natural)));
    assert.deepEqual(screechOf(new Float32Array(RATE)), [], "assert.deepEqual(screechOf(new Float32Array(RATE)), [])");
    assert.deepEqual(screechOf(new Float32Array(100)), [], "assert.deepEqual(screechOf(new Float32Array(100)), [])");
  });

  await scenario("measured: a held narrow tone between 6 and 12 kHz is a whistle, at any other level of body", () => {
    const x = shapedNoise((hz) => (hz > 100 && hz < 6000 ? Math.min(1, 800 / hz) : 0));
    const whistle = Float32Array.from(x, (v, i) => v * 0.5 + 0.12 * Math.sin((2 * Math.PI * 9000 * i) / RATE));
    const r = measureScreech(whistle);
    assert.ok(r.toneS >= SCREECH_TONE_S && Math.abs(r.toneHz - 9000) < 100, JSON.stringify(r));
    assert.match(screechOf(whistle).join(" "), /ıslık/);
    assert.deepEqual(screechOf(x), [], "assert.deepEqual(screechOf(x), [])");
    // The same line for a tenth of a second is a click's ring, not a whistle.
    const blip = Float32Array.from(x, (v, i) => v * 0.5 + (i < 4800 ? 0.12 * Math.sin((2 * Math.PI * 9000 * i) / RATE) : 0));
    assert.deepEqual(screechOf(blip), [], "assert.deepEqual(screechOf(blip), [])");
  });

  await scenario("the mixer's safety net: a generated effect gets one gentle low-pass near 9–10 kHz instead of the 16 kHz pair", () => {
    assert.ok(GENERATED_EFFECT_LOWPASS_HZ >= 9000 && GENERATED_EFFECT_LOWPASS_HZ <= 10_000, "assert.ok(GENERATED_EFFECT_LOWPASS_HZ >= 9000 && GENERATED_EFFECT_LOWPASS_HZ <= 10_000)");
    const gentle = cleanupFilter([], { lowpassHz: GENERATED_EFFECT_LOWPASS_HZ });
    assert.equal(gentle, `lowpass=f=${GENERATED_EFFECT_LOWPASS_HZ}:p=2`, "assert.equal(gentle, `lowpass=f=${GENERATED_EFFECT_LOWPASS_HZ}:p=2`)");
    assert.equal(cleanupFilter([{ hz: 13_000, db: 12 }], { lowpassHz: 9500 }).split(",").length, 2, "assert.equal(cleanupFilter([{ hz: 13_000, db: 12 }], { lowpassHz: 9500 }).split(\",\").length, 2)");
    // Recordings and beds keep the old chain bit for bit.
    assert.equal(cleanupFilter([]), "lowpass=f=16000:p=2,lowpass=f=16000:p=2", "assert.equal(cleanupFilter([]), \"lowpass=f=16000:p=2,lowpass=f=16000:p=2\")");
    assert.equal(cleanupFilter([], { lowpass: false, lowpassHz: 9500 }), "", "assert.equal(cleanupFilter([], { lowpass: false, lowpassHz: 9500 }), \"\")");
  });

  const lib = [process.env.ATOLYE_V3_SFX_LIBRARY, process.env.ATOLYE_V3_WORK_ROOT ? path.join(process.env.ATOLYE_V3_WORK_ROOT, "_kutuphane", "efekt") : undefined, "D:/ÜRETİM/Atolye/v3-runtime/_kutuphane/efekt"].find((d) => d && existsSync(d));
  const files = lib ? readdirSync(lib).filter((f) => f.endsWith(".wav")) : [];
  const find = (prefix: string) => files.find((f) => f.startsWith(prefix));
  const bad = find("c708d26d");
  // Good takes from the calibration table: steps, bell, coins, wading, sword, door.
  const good = ["009aa5a1", "c3228226", "5bcd85e3", "9adef0f2", "fdf195f3", "a9e2b39c", "822eb395", "021ec10e"].map(find).filter((f): f is string => !!f);
  if (!lib || !bad || good.length < 3) {
    console.log(`SKIP library scenario: the real takes are not on this machine (looked in ${lib ?? "no library folder"}; bad take ${bad ?? "missing"}, ${good.length} good ones)`);
  } else {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "v3-screech-"));
    try {
      const paths = { ffmpeg: "ffmpeg", asciiTemp: tmp };
      await scenario(`library: the screechy paper take ${bad.slice(0, 8)} fails, ${good.length} good effects pass`, async () => {
        const b = measureScreech(await decodeMono(paths, path.join(lib!, bad), RATE));
        assert.ok(screechProblems(b).length > 0, `the bad take reads ${JSON.stringify(b)}`);
        assert.ok(b.brightDb >= SCREECH_BRIGHT_DB + 2, `margin under the brightness line: ${b.brightDb}`);
        for (const g of good) {
          const x = await decodeMono(paths, path.join(lib!, g), RATE);
          assert.deepEqual(screechOf(x), [], `${g} reads ${JSON.stringify(measureScreech(x))}`);
        }
      });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
