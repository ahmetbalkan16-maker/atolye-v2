import { spawn } from "node:child_process";

/**
 * The quality brain's pixel check: every frame of the finished video, shrunk to PIXEL_W × PIXEL_H, measured for the two
 * pixel faults of the quality exam (2 Nov 2026) — a dark band down an edge where the picture does not fill the frame
 * (a shot sliding in) and a moment of land painted as sea (a terrain picture not loaded on a render piece's first
 * frames). Both are counted, not seen: no model, no GPU.
 */
export const PIXEL_W = 160;
export const PIXEL_H = 90;

export type Side = "sol" | "sag" | "ust" | "alt";

export interface PixelStats {
  /** Share of the frame in sea blue (the maps' OCEAN/OCEAN_DEEP, rivers). */
  readonly sea: number;
  /** Share of the frame near black. */
  readonly dark: number;
  /** A flat dark band along one edge, and how wide it is in output pixels. */
  readonly band?: { readonly side: Side; readonly px: number };
}

/** A frame line this dark and this flat is empty frame, not drawing (the empty frame's #15121c is luma ~20). */
const DARK_LINE = 32;
const FLAT_LINE = 10;
/** The band ends in a step up: a vignette or a night sky darkens gradually. */
const BAND_STEP = 28;
/** At least two lines (~24 output px). */
const MIN_BAND_LINES = 2;

const lumaOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
/** The maps' sea (#22406a, #172e4f) and rivers (#4f8cc2); a day sky is lighter and greyer. */
const seaLike = (r: number, g: number, b: number) => b > r + 30 && b > g + 15 && b >= 60 && r < 110;

/** One shrunk frame (RGB24, `w` × `h`) measured; `outW`/`outH`: the video's size, for the band's width. */
export function frameStats(rgb: Uint8Array, w = PIXEL_W, h = PIXEL_H, outW = 1920, outH = 1080): PixelStats {
  const luma = new Float32Array(w * h);
  let sea = 0;
  let dark = 0;
  for (let i = 0; i < w * h; i++) {
    const [r, g, b] = [rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!];
    const l = lumaOf(r, g, b);
    luma[i] = l;
    if (l < DARK_LINE) dark++;
    if (seaLike(r, g, b)) sea++;
  }
  // Mean and spread of the n-th column/row in from a side.
  const line = (side: Side, n: number) => {
    const across = side === "sol" || side === "sag" ? h : w;
    let sum = 0;
    let sq = 0;
    for (let j = 0; j < across; j++) {
      const v = side === "sol" ? luma[j * w + n]! : side === "sag" ? luma[j * w + (w - 1 - n)]! : side === "ust" ? luma[n * w + j]! : luma[(h - 1 - n) * w + j]!;
      sum += v;
      sq += v * v;
    }
    const mean = sum / across;
    return { mean, sd: Math.sqrt(Math.max(0, sq / across - mean * mean)) };
  };
  let band: PixelStats["band"];
  for (const side of ["sol", "sag", "ust", "alt"] as const) {
    const lines = side === "sol" || side === "sag" ? w : h;
    let n = 0;
    let sum = 0;
    for (; n < lines * 0.4; n++) {
      const l = line(side, n);
      if (l.mean >= DARK_LINE || l.sd >= FLAT_LINE) break;
      sum += l.mean;
    }
    // A frame dark nearly all over is no band (a night, a fade): the flash check sees a sudden one.
    if (n < MIN_BAND_LINES || n >= lines * 0.4) continue;
    if (line(side, n).mean < sum / n + BAND_STEP) continue;
    const px = Math.round((n * (side === "sol" || side === "sag" ? outW : outH)) / lines);
    if (!band || px > band.px) band = { side, px };
  }
  return { sea: sea / (w * h), dark: dark / (w * h), ...(band ? { band } : {}) };
}

/** Mean absolute difference of two shrunk RGB frames, 0..255 (every byte counts the same): how much the picture moved between them. */
export function frameDiff(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(a[i]! - b[i]!);
  return n ? sum / n : 0;
}

/** Mean luma of one shrunk RGB frame, 0..255: how bright the whole picture is (the flicker check's one number). */
export function meanLuma(rgb: Uint8Array, w = PIXEL_W, h = PIXEL_H): number {
  const n = w * h;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += lumaOf(rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!);
  return n ? sum / n : 0;
}

const DARK_TONE_LUMA = 56;
const DARK_RED_LUMA = 92;
const DARK_STEP_MIN = 6;
const DARK_STEP_MAX = 28;
const DARK_AREA_MIN_SHARE = 0.15;

const isDarkOrDeepRed = (r: number, g: number, b: number): boolean => {
  const l = lumaOf(r, g, b);
  return l < DARK_TONE_LUMA || (l < DARK_RED_LUMA && r >= 44 && r > g * 1.7 && r > b * 1.7);
};

/**
 * Color-based compression artifact score (0..1) in dark and deep-red regions (Kalite brain proposal,
 * 20261207T115219-kalite-183: blacks and dark reds are prone to 4:2:0/quantizer banding and block steps). Solid fills
 * (step 0), smooth vignettes (steps 1..4) and drawn ink outlines (steps > 28) score 0; quantized flat patches broken by
 * repeated 6..28 steps score their step share.
 */
export function darkToneArtifact(rgb: Uint8Array, w = PIXEL_W, h = PIXEL_H): number {
  const n = w * h;
  if (!n) return 0;
  const mask = new Uint8Array(n);
  let darkCount = 0;
  for (let i = 0; i < n; i++) {
    if (isDarkOrDeepRed(rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!)) {
      mask[i] = 1;
      darkCount++;
    }
  }
  if (darkCount < n * DARK_AREA_MIN_SHARE) return 0;
  let pairs = 0;
  let flat = 0;
  let steps = 0;
  const judge = (a: number, b: number) => {
    if (!mask[a] || !mask[b]) return;
    pairs++;
    const step = Math.max(
      Math.abs(rgb[a * 3]! - rgb[b * 3]!),
      Math.abs(rgb[a * 3 + 1]! - rgb[b * 3 + 1]!),
      Math.abs(rgb[a * 3 + 2]! - rgb[b * 3 + 2]!),
    );
    if (step <= 1) flat++;
    else if (step >= DARK_STEP_MIN && step <= DARK_STEP_MAX) steps++;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (x + 1 < w) judge(idx, idx + 1);
      if (y + 1 < h) judge(idx, idx + w);
    }
  }
  if (!pairs || flat / pairs < 0.5) return 0;
  return steps / pairs;
}

/** One scanned frame: its time, its measures, `diff` (its difference from the frame before, none for the first), `luma` and `darkArtifact`. */
export interface ScannedFrame {
  readonly t: number;
  readonly s: PixelStats;
  readonly diff?: number;
  readonly luma?: number;
  readonly darkArtifact?: number;
}

/** Every frame of `video` (or of `from`–`to` seconds) at `fps`, measured, each with its difference from the frame before. */
export async function scanVideo(ffmpeg: string, video: string, opts: { readonly fps: number; readonly width?: number; readonly height?: number; readonly from?: number; readonly to?: number }): Promise<ScannedFrame[]> {
  const from = opts.from ?? 0;
  const args = ["-v", "error", ...(opts.from !== undefined ? ["-ss", from.toFixed(3)] : []), ...(opts.to !== undefined ? ["-t", (opts.to - from).toFixed(3)] : []), "-i", video, "-vf", `fps=${opts.fps},scale=${PIXEL_W}:${PIXEL_H}:flags=area,format=rgb24`, "-f", "rawvideo", "pipe:1"];
  const size = PIXEL_W * PIXEL_H * 3;
  const out: ScannedFrame[] = [];
  let prev: Uint8Array | undefined;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let pending: Buffer = Buffer.alloc(0);
    let err = "";
    child.stdout.on("data", (d: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, d]) : d;
      while (pending.length >= size) {
        const frame = pending.subarray(0, size);
        out.push({ t: from + out.length / opts.fps, s: frameStats(frame, PIXEL_W, PIXEL_H, opts.width, opts.height), luma: meanLuma(frame), darkArtifact: darkToneArtifact(frame), ...(prev ? { diff: frameDiff(prev, frame) } : {}) });
        prev = frame;
        pending = pending.subarray(size);
      }
    });
    child.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`V3_PIXEL_SCAN: ffmpeg ${code}: ${err.slice(0, 200)}`))));
  });
  return out;
}

export interface PixelFault {
  readonly tur: "serit" | "zemin" | "karanlik" | "sicrama" | "titreme" | "koyu_artefakt";
  readonly from: number;
  readonly to: number;
  readonly ayrinti: string;
}

/** A band seen on fewer frames in a row is a single bad frame of a transition's blur. */
export const BAND_MIN_FRAMES = 2;
/** A sudden change of this share of the frame (sea or near black) that is gone again is a flash, not the story. */
export const FLASH_DELTA = 0.3;
/** Longer than this it is what the picture shows. */
export const FLASH_MAX_S = 0.6;

const SIDE_TR: Readonly<Record<Side, string>> = { sol: "sol", sag: "sağ", ust: "üst", alt: "alt" };

function median(values: number[]): number | undefined {
  if (values.length < 3) return undefined;
  const v = [...values].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
}

/**
 * The pixel faults of a scanned video: a dark band along an edge (BAND_MIN_FRAMES in a row), and a flash — sea or near
 * black jumping by FLASH_DELTA of the frame against both the second before and the second after, for at most
 * FLASH_MAX_S. `skip(t)`: moments that are dark or change by design (a white or ink transition, a full-screen word).
 */
export function pixelFaults(frames: readonly { t: number; s: PixelStats }[], skip?: (t: number) => boolean): PixelFault[] {
  const faults: PixelFault[] = [];
  const judged = frames.filter((f) => !skip?.(f.t));
  const step = frames.length > 1 ? frames[1]!.t - frames[0]!.t : 1 / 30;
  // Bands: runs of frames (in a row) with a band on the same side.
  let run: { t: number; side: Side; px: number }[] = [];
  const closeBand = () => {
    if (run.length >= BAND_MIN_FRAMES) faults.push({ tur: "serit", from: run[0]!.t, to: run[run.length - 1]!.t + step, ayrinti: `${SIDE_TR[run[0]!.side]} kenarda koyu şerit (${Math.max(...run.map((r) => r.px))} px, görüntü kareyi doldurmuyor)` });
    run = [];
  };
  for (const f of judged) {
    const b = f.s.band;
    const last = run[run.length - 1];
    if (!b || (last && (b.side !== last.side || f.t - last.t > step * 1.5))) closeBand();
    if (b) run.push({ t: f.t, side: b.side, px: b.px });
  }
  closeBand();
  // Flashes: each measure against the medians of [t−1.2, t−0.6] and [t+0.6, t+1.2] seconds.
  for (const key of ["sea", "dark"] as const) {
    let flash: { t: number; v: number; was: number }[] = [];
    const closeFlash = () => {
      if (flash.length && flash[flash.length - 1]!.t - flash[0]!.t + step <= FLASH_MAX_S) {
        const peak = flash.reduce((a, b) => (Math.abs(b.v - b.was) > Math.abs(a.v - a.was) ? b : a));
        const pct = (x: number) => `%${Math.round(x * 100)}`;
        faults.push({
          tur: key === "sea" ? "zemin" : "karanlik",
          from: flash[0]!.t,
          to: flash[flash.length - 1]!.t + step,
          ayrinti: key === "sea" ? (peak.v > peak.was ? `zemin bir an deniz rengine boyandı (deniz rengi ${pct(peak.was)} → ${pct(peak.v)})` : `deniz bir an başka renge boyandı (deniz rengi ${pct(peak.was)} → ${pct(peak.v)})`) : `görüntü bir an karardı (koyu alan ${pct(peak.was)} → ${pct(peak.v)})`,
        });
      }
      flash = [];
    };
    let lo = 0;
    for (let i = 0; i < judged.length; i++) {
      const f = judged[i]!;
      while (judged[lo]!.t < f.t - 1.2) lo++;
      const before: number[] = [];
      const after: number[] = [];
      for (let j = lo; j < judged.length && judged[j]!.t <= f.t + 1.2; j++) {
        const d = judged[j]!.t - f.t;
        if (d <= -0.6) before.push(judged[j]!.s[key]);
        else if (d >= 0.6) after.push(judged[j]!.s[key]);
      }
      const [mb, ma] = [median(before), median(after)];
      const v = f.s[key];
      const sudden = mb !== undefined && ma !== undefined && Math.sign(v - mb) === Math.sign(v - ma) && Math.min(Math.abs(v - mb), Math.abs(v - ma)) > FLASH_DELTA;
      const last = flash[flash.length - 1];
      if (!sudden || (last && f.t - last.t > step * 1.5)) closeFlash();
      if (sudden) flash.push({ t: f.t, v, was: (mb! + ma!) / 2 });
    }
    closeFlash();
  }
  return faults.sort((a, b) => a.from - b.from);
}

/** A frame whose change from the one before is under this is never a pop (0..255 scale). */
export const POP_MIN_DIFF = 4;
/** A pop is this many times the typical change around it, plus one. */
export const POP_MULT = 3;
/** Frames in the rolling median of the changes (centred). */
export const POP_WINDOW = 17;

/**
 * Pops: an isolated frame whose difference from the one before is above max(POP_MIN_DIFF, POP_MULT × the rolling median
 * of POP_WINDOW differences + 1) and whose neighbours' differences are not — a picture or a puppet that appeared in one
 * frame, a render piece's seam, an asset that loaded late (claude-animated-shorts comparison, 30 Nov 2026; the dark and
 * sea checks above do not see these unless the frame is dark or sea-coloured). A run of big differences is a designed
 * move or snap, not a pop. `skip(t)`: moments that change by design; `cuts`: the plan's own cuts, transitions and
 * card starts (seconds, `from`–`to`), a frame inside one or the one after it is not judged. A WARNING only: it is not
 * part of pixelFaults, so it never enters the retouch round's fault count or the delivery gate.
 */
export function popFaults(frames: readonly ScannedFrame[], skip?: (t: number) => boolean, cuts: readonly { readonly from: number; readonly to: number }[] = []): PixelFault[] {
  const step = frames.length > 1 ? frames[1]!.t - frames[0]!.t : 1 / 30;
  const d = frames.map((f) => f.diff ?? 0);
  const planned = (t: number) => cuts.some((c) => t >= c.from - step * 0.5 && t <= c.to + step * 1.5);
  const limitAt = (i: number) => {
    const window = d.slice(Math.max(0, i - (POP_WINDOW >> 1)), i + (POP_WINDOW >> 1) + 1).sort((a, b) => a - b);
    return Math.max(POP_MIN_DIFF, POP_MULT * window[window.length >> 1]! + 1);
  };
  const faults: PixelFault[] = [];
  for (let i = 1; i < frames.length; i++) {
    if (d[i]! <= POP_MIN_DIFF) continue;
    const limit = limitAt(i);
    if (d[i]! <= limit) continue;
    // Isolated: the frame before and the one after changed no more than the limit allows.
    if ((i > 1 && d[i - 1]! > limit) || (i + 1 < frames.length && d[i + 1]! > limit)) continue;
    const t = frames[i]!.t;
    if (skip && (skip(t) || skip(frames[i - 1]!.t))) continue;
    if (planned(t) || planned(frames[i - 1]!.t)) continue;
    faults.push({ tur: "sicrama", from: t, to: t + step, ayrinti: `bir karede ani sıçrama (kare farkı ${d[i]!.toFixed(1)}, çevresinde tipik ${((limit - 1) / POP_MULT).toFixed(1)})` });
  }
  return faults;
}

/** A frame-to-frame change of the whole picture's mean luma under this (0..255) is not a flicker: a torch or old-film shimmer is ~1–3. */
export const FLICKER_MIN_STEP = 6;
/** Alternating brighter/darker changes in a row (at 30 fps ≈ 0.2 s) before it is a flicker and not a single flash. */
export const FLICKER_MIN_FLIPS = 6;

/**
 * Flicker (Remotion's classic fault: a frame rendered from a different state than its neighbours — a font, image or
 * state loaded late, a non-deterministic value, two render pieces' seam): the whole picture's mean brightness jumps
 * brighter, darker, brighter… by at least FLICKER_MIN_STEP on FLICKER_MIN_FLIPS frames in a row. The pop check sees one
 * isolated frame and the flash check a block of sea or black; neither sees a rapid alternation, whose big differences
 * follow each other. `skip(t)` and `cuts` as in popFaults (a designed transition or card is not judged and breaks the run).
 * A WARNING only, like pops: never part of pixelFaults, so never the retouch round's fault count or the delivery gate.
 */
export function flickerFaults(frames: readonly ScannedFrame[], skip?: (t: number) => boolean, cuts: readonly { readonly from: number; readonly to: number }[] = []): PixelFault[] {
  const step = frames.length > 1 ? frames[1]!.t - frames[0]!.t : 1 / 30;
  const planned = (t: number) => cuts.some((c) => t >= c.from - step * 0.5 && t <= c.to + step * 1.5);
  const faults: PixelFault[] = [];
  let run: { t: number; d: number }[] = [];
  const closeRun = () => {
    if (run.length >= FLICKER_MIN_FLIPS) {
      const mean = run.reduce((a, r) => a + Math.abs(r.d), 0) / run.length;
      faults.push({ tur: "titreme", from: run[0]!.t - step, to: run[run.length - 1]!.t + step, ayrinti: `parlaklık ${run.length} karede art arda inip çıktı (kare başına ortalama ${mean.toFixed(1)} birim)` });
    }
    run = [];
  };
  for (let i = 1; i < frames.length; i++) {
    const [a, b] = [frames[i - 1]!, frames[i]!];
    const d = a.luma !== undefined && b.luma !== undefined ? b.luma - a.luma : 0;
    const designed = !!skip && (skip(b.t) || skip(a.t));
    if (designed || planned(b.t) || planned(a.t) || Math.abs(d) < FLICKER_MIN_STEP) {
      closeRun();
      continue;
    }
    // Same direction as the change before: a fade or a move, not an alternation.
    if (run.length && Math.sign(d) === Math.sign(run[run.length - 1]!.d)) closeRun();
    run.push({ t: b.t, d });
  }
  closeRun();
  return faults;
}

/** Step-share threshold and minimum consecutive frames (~0.2 s at 30 fps) for dark/red compression banding warnings. */
export const DARK_ARTIFACT_MIN_SHARE = 0.05;
export const DARK_ARTIFACT_MIN_FRAMES = 6;

/**
 * Sustained compression banding / blockiness in dark or deep-red frames (Kalite brain, 20261207T115219-kalite-183).
 * Warning-only like `popFaults` and `flickerFaults`, so it informs quality review without blocking delivery on its own.
 */
export function darkToneFaults(frames: readonly ScannedFrame[], skip?: (t: number) => boolean, cuts: readonly { readonly from: number; readonly to: number }[] = []): PixelFault[] {
  const step = frames.length > 1 ? frames[1]!.t - frames[0]!.t : 1 / 30;
  const planned = (t: number) => cuts.some((c) => t >= c.from - step * 0.5 && t <= c.to + step * 1.5);
  const faults: PixelFault[] = [];
  let run: { t: number; score: number }[] = [];
  const closeRun = () => {
    if (run.length >= DARK_ARTIFACT_MIN_FRAMES) {
      const peak = Math.max(...run.map((r) => r.score));
      faults.push({
        tur: "koyu_artefakt",
        from: run[0]!.t,
        to: run[run.length - 1]!.t + step,
        ayrinti: `koyu/kırmızı tonlarda sıkıştırma basamaklanması (${run.length} kare, tepe %${Math.round(peak * 100)})`,
      });
    }
    run = [];
  };
  for (const f of frames) {
    const score = f.darkArtifact ?? 0;
    if ((skip && skip(f.t)) || planned(f.t) || score < DARK_ARTIFACT_MIN_SHARE) {
      closeRun();
      continue;
    }
    if (run.length && f.t - run[run.length - 1]!.t > step * 1.5) closeRun();
    run.push({ t: f.t, score });
  }
  closeRun();
  return faults;
}

/**
 * The Short's opening frame measured for an empty ground band (owner, 7 Dec 2026, the tulip Short: the lower ~34 % of
 * its 1080×1920 frame was a flat empty brown ground for the first 2.5 s while two small figures stood high in the
 * frame). Measured on the finished video, not the plan: a flat bottom band is what the viewer actually got, whatever
 * the plan intended. Pure per frame; the scan below only feeds it.
 */
const FLAT_ROW_SD = 8;
const FLAT_ROW_STEP = 6;
const EMPTY_BOTTOM_W = 90;
const EMPTY_BOTTOM_H = 160;
const FLAT_SCAN_TIMEOUT_MS = 120_000;

/**
 * Share of the frame's height that is a flat, empty band from the bottom row upward: a row counts while its luma
 * standard deviation is under FLAT_ROW_SD and its mean is within FLAT_ROW_STEP of the row just counted; the walk stops
 * at the first row that is not flat.
 */
export function flatBottomShare(gray: Uint8Array, w: number, h: number): number {
  if (!w || !h) return 0;
  let counted = 0;
  let prev: number | undefined;
  for (let n = 0; n < h; n++) {
    const row = (h - 1 - n) * w;
    let sum = 0;
    let sq = 0;
    for (let x = 0; x < w; x++) {
      const v = gray[row + x]!;
      sum += v;
      sq += v * v;
    }
    const mean = sum / w;
    const sd = Math.sqrt(Math.max(0, sq / w - mean * mean));
    if (sd >= FLAT_ROW_SD || (prev !== undefined && Math.abs(mean - prev) >= FLAT_ROW_STEP)) break;
    counted++;
    prev = mean;
  }
  return counted / h;
}

/**
 * A frame whose flat bottom band is this tall (25 % of the frame) has an empty ground under the action. Calibrated
 * 7 Dec 2026: the tulip Short read 0.34 for its first 2.5 s, six other Shorts — Cajamarca, Iran war, Gaugamela, Eiffel,
 * Stalingrad, Constantinople — read 0.00 on every probe.
 */
export const FLAT_BOTTOM_SHARE = 0.25;

/** The first `toS` seconds of `video` scanned at `fps` (default 2), each frame's flat bottom share (90 × 160 grey). */
export async function scanFlatBottom(ffmpeg: string, video: string, opts: { readonly toS: number; readonly fps?: number }): Promise<number[]> {
  const fps = opts.fps ?? 2;
  const args = ["-v", "error", "-i", video, "-t", opts.toS.toFixed(3), "-vf", `fps=${fps},scale=${EMPTY_BOTTOM_W}:${EMPTY_BOTTOM_H},format=gray`, "-f", "rawvideo", "pipe:1"];
  const size = EMPTY_BOTTOM_W * EMPTY_BOTTOM_H;
  const out: number[] = [];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let pending: Buffer = Buffer.alloc(0);
    let err = "";
    // A stuck ffmpeg must not hold the production: every child process has a timeout (house rule).
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`V3_FLAT_BOTTOM_SCAN: ffmpeg ${FLAT_SCAN_TIMEOUT_MS} ms içinde bitmedi`));
    }, FLAT_SCAN_TIMEOUT_MS);
    child.stdout.on("data", (d: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, d]) : d;
      while (pending.length >= size) {
        const frame = pending.subarray(0, size);
        out.push(flatBottomShare(frame, EMPTY_BOTTOM_W, EMPTY_BOTTOM_H));
        pending = pending.subarray(size);
      }
    });
    child.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`V3_FLAT_BOTTOM_SCAN: ffmpeg ${code}: ${err.slice(0, 200)}`));
    });
  });
  return out;
}

const hookText = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(1));

/**
 * The opening-frame row: a fault when at least half of the measured frames (and at least 2) have an empty flat bottom
 * band, and never a pass when no frame could be read.
 */
export function emptyBottomCheck(shares: readonly number[], hookS: number): { readonly ok: boolean; readonly text: string } {
  if (!shares.length) return { ok: false, text: "Açılış ekranı dolu: ölçülemedi (kare okunamadı)" };
  const flat = shares.filter((s) => s >= FLAT_BOTTOM_SHARE).length;
  if (flat >= 2 && flat * 2 >= shares.length) {
    const pct = Math.round(Math.max(...shares) * 100);
    return { ok: false, text: `Açılış ekranı dolu: ilk ${hookText(hookS)} sn'de ekranın alt %${pct}'ü boş düz zemin (${shares.length} karenin ${flat}'inde; karakterler küçük, izleyici boş ekrana bakıyor)` };
  }
  return { ok: true, text: `Açılış ekranı dolu: ilk ${hookText(hookS)} sn'de boş alt bant yok` };
}
