import { fft } from "./AudioQuality";

/**
 * The ear for a generated sound's screech ("gıcırtı"; owner, 4 Dec 2026, on the tulip-mania Short at 22–26 s: "a squeaky,
 * screechy noise"). The period effect "kagit" (a sheet of thick paper being unfolded, MOSS-SoundEffect, library file
 * c708d26d…) passed every earlier check: its mean level, peak and silence were fine, it is no held horn tone and its
 * whine lines sit under 16 kHz where the mixer's notches (from 12 kHz) and low-pass leave them. What it has is a hole
 * where the body of the sound should be: 3–6 kHz is dark while 6–12 kHz is 11 dB louder, so the sparkle hangs in the air
 * without anything under it — a digital hiss that rings and squeaks on playback. Real paper, steps, coins and crowds keep
 * their 6–12 kHz within +5 dB of their 3–6 kHz body.
 *
 * Two measured signs, both on a 48 kHz mono decode (Hann 2048-point FFT; frames under 1e-4 of the loudest are skipped):
 *   1. Bright without body: the 6–12 kHz energy over the 3–6 kHz energy (`brightDb`) AND the 6–12 kHz share of the 0.1–16 kHz
 *      energy (`sparkleShareDb`), so a near-silent hole with an odd ratio does not count.
 *   2. A whistle: a narrow line (≥ 15 dB over its ±12-bin neighbours) between 6 and 12 kHz that holds its place (±1 bin per
 *      10.7 ms hop) for `toneS` seconds. A real whistle or squeal does; a bell rings at most 0.31 s up there.
 *
 * Calibration (library `_kutuphane/efekt`, 4 Dec 2026; brightDb / sparkleShareDb / toneS):
 *   bad  c708d26d paper             +11.2 / -23 / 0.04 s   fails (1)
 *   good 473953f5 crowd              +9.3 / -34 / 0.02     (brightest good ratio; the share floor passes it)
 *        009aa5a1 sandal steps       +4.9 / -31 / 0.01     c3228226 bronze bell  +4.6 / -13 / 0.14
 *        822eb395 bronze bell        +3.9 /  -8 / 0.14     a9e2b39c door         +2.7 / -40 / 0.04
 *        5bcd85e3 coins              +2.4 / -21 / 0.02     5862244e steps        +1.6 / -23 / 0.03
 *        19c39be1 coins              -1.2 /  -9 / 0.07     fdf195f3 sword        -6.5 / -22 / 0.12
 *        cd2ece84 crowd              -8.0 / -46 / 0.07     30b7b04c wading      -12.6 / -39 / 0.05
 *        021ec10e bell               -3.6 /  -5 / 0.31     (the longest held line of any good effect)
 *   924755f7 war drums and a horn (refused by the horn check long ago)   -3.5 / -15 / 2.97 s   fails (2) as well.
 *   Every ambience bed in the library (91) passes: beds are judged by sign 2 only (they are hiss by nature).
 * Margins: brightness 8 dB sits 3.2 dB under the bad take and 3.4 dB over the brightest good effect with a share over the floor; the share floor −28 sits 5 dB
 * under the bad take and 6 dB over the crowd; 0.6 s is twice the longest bell and a fifth of the held horn.
 */
export const SCREECH_RATE = 48_000;
/** 6–12 kHz over 3–6 kHz, dB: at or over this the sparkle has no body (bad take +11.2; the brightest good ones +4.9). */
export const SCREECH_BRIGHT_DB = 8;
/** The 6–12 kHz band must carry at least this share of all the energy (dB re 0.1–16 kHz) for the ratio to count (bad take −23, brightest good one −34). */
export const SCREECH_SPARKLE_SHARE_DB = -28;
/** A held narrow line this long (seconds) in 6–12 kHz is a whistle (longest in any good effect 0.31; a held squeal 1+). */
export const SCREECH_TONE_S = 0.6;
/** Lines are looked for up to here: above it the mixer already notches every generator line (Mixer.EFFECT_LINE_MIN_HZ) and low-passes at 16 kHz. */
export const SCREECH_TONE_MAX_HZ = 12_000;
/** How far a line stands over the median of its ±12 bins to count. */
export const SCREECH_LINE_DB = 15;

const FFT_N = 2048;
const HOP = 512;

export interface ScreechReading {
  /** 6–12 kHz energy over 3–6 kHz energy, dB. */
  readonly brightDb: number;
  /** 6–12 kHz energy over the 0.1–16 kHz total, dB. */
  readonly sparkleShareDb: number;
  /** The longest a narrow line between 6 and 12 kHz holds its place, seconds. */
  readonly toneS: number;
  /** Where that line sits, Hz (0 when none). */
  readonly toneHz: number;
}

/** Measures a mono signal (any length; shorter than one frame reads as clean). */
export function measureScreech(samples: Float32Array, rate = SCREECH_RATE): ScreechReading {
  const binHz = rate / FFT_N;
  const bin = (hz: number) => Math.round(hz / binHz);
  const hann = Float64Array.from({ length: FFT_N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_N - 1)));
  const frames: { readonly p: Float64Array; readonly tot: number }[] = [];
  for (let off = 0; off + FFT_N <= samples.length; off += HOP) {
    const re = new Float64Array(FFT_N);
    const im = new Float64Array(FFT_N);
    for (let i = 0; i < FFT_N; i++) re[i] = samples[off + i]! * hann[i]!;
    fft(re, im);
    const p = new Float64Array(FFT_N / 2);
    let tot = 0;
    for (let k = 0; k < FFT_N / 2; k++) {
      p[k] = re[k]! * re[k]! + im[k]! * im[k]!;
      if (k >= bin(100) && k < bin(16_000)) tot += p[k]!;
    }
    frames.push({ p, tot });
  }
  const loudest = Math.max(0, ...frames.map((f) => f.tot));
  const live = frames.filter((f) => f.tot > loudest * 1e-4 && f.tot > 0);
  if (!live.length) return { brightDb: -120, sparkleShareDb: -120, toneS: 0, toneHz: 0 };
  const band = (f: { readonly p: Float64Array }, a: number, b: number) => {
    let s = 0;
    for (let k = bin(a); k < bin(b); k++) s += f.p[k]!;
    return s;
  };
  let body = 0;
  let sparkle = 0;
  let total = 0;
  for (const f of live) {
    body += band(f, 3000, 6000);
    sparkle += band(f, 6000, 12_000);
    total += f.tot;
  }
  const db = (v: number) => 10 * Math.log10(v + 1e-30);

  // Narrow lines that keep their place: a line counts in a frame when it is a local maximum ≥ SCREECH_LINE_DB over the
  // median of its ±12 bins; it continues a line of the previous frame within ±1 bin.
  let toneFrames = 0;
  let toneBin = 0;
  let prev = new Map<number, number>();
  for (const f of frames) {
    const cur = new Map<number, number>();
    if (f.tot > loudest * 1e-4 && f.tot > 0) {
      const lines = Array.from(f.p, (v) => 10 * Math.log10(v + 1e-30));
      for (let k = bin(6000); k <= bin(SCREECH_TONE_MAX_HZ); k++) {
        if (!(lines[k]! > lines[k - 1]! && lines[k]! >= lines[k + 1]!)) continue;
        const near = lines.slice(k - 12, k + 13).sort((a, b) => a - b);
        if (lines[k]! - near[12]! < SCREECH_LINE_DB) continue;
        const run = 1 + Math.max(prev.get(k - 1) ?? 0, prev.get(k) ?? 0, prev.get(k + 1) ?? 0);
        cur.set(k, run);
        if (run > toneFrames) [toneFrames, toneBin] = [run, k];
      }
    }
    prev = cur;
  }
  return { brightDb: db(sparkle / (body || 1e-30)), sparkleShareDb: db(sparkle / total), toneS: (toneFrames * HOP) / rate, toneHz: toneFrames ? Math.round(toneBin * binHz) : 0 };
}

/**
 * Why a reading is a screech (empty when it is not): the thresholds only, no I/O. An ambience bed is hiss by nature, so
 * the bright-without-body sign counts for effects only (a calibration bed measured +8.8 dB at −13 dB share); a held line counts for both.
 */
export function screechProblems(r: ScreechReading, kind: "efekt" | "ortam" = "efekt"): string[] {
  const num = (v: number, d = 1) => v.toFixed(d).replace(".", ",");
  const out: string[] = [];
  if (kind === "efekt" && r.brightDb >= SCREECH_BRIGHT_DB && r.sparkleShareDb >= SCREECH_SPARKLE_SHARE_DB) {
    out.push(`gıcırtı: 6–12 kHz parıltısı gövdesinden (3–6 kHz) ${num(r.brightDb)} dB yüksek, altında ses yok`);
  }
  if (r.toneS >= SCREECH_TONE_S) out.push(`ıslık gibi: ${r.toneHz} Hz'lik ince ton ${num(r.toneS)} sn tutuyor`);
  return out;
}

/** Why a sound sounds like a screech or a whistle (empty when it does not). */
export function screechOf(samples: Float32Array, kind: "efekt" | "ortam" = "efekt", rate = SCREECH_RATE): string[] {
  return screechProblems(measureScreech(samples, rate), kind);
}
