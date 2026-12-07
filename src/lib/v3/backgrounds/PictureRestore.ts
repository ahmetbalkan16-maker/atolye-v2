import sharp from "sharp";

/**
 * Restores the pictures a period video lives on (7 Dec 2026): of 88 real period pictures used in past videos, 26 had a
 * narrow tonal range (0.5th..99.5th grey percentile spread < 170) — faint pencil sketches on near-white paper
 * (185..237), yellowed maps (117..232), dark varnished paintings (22..148) — and on a phone they read as grey mush.
 *
 * `planRestore` is the whole decision and stays pure (numbers in, numbers out) so every rule can be checked without an
 * image; only `restorePicture` touches sharp, and it never throws: a picture that cannot be read is left as downloaded.
 */
export interface RestorePlan {
  readonly lo: number;
  readonly hi: number;
  readonly gain: number;
  readonly offset: number;
  /** The measured paper colour whose tint is neutralised, when the paper was bright enough to correct. */
  readonly paper?: readonly [number, number, number];
  /** Per-channel multiplier for the paper tint (R, G, B), each kept within [0.85, 1.15]. */
  readonly castGains?: readonly [number, number, number];
}

/** The most a narrow picture is stretched: past this, paper grain and print noise read as dirt. */
export const MAX_GAIN = 1.5;
/** A picture whose grey spread reaches this needs no stretch (the measured cut between faded and usable). */
export const WIDE_SPREAD = 170;
/** The stretched range: lo lands here on the 8-bit scale, hi there. */
const TARGET_LO = 10;
const TARGET_HI = 245;
/** Only a bright paper gets its yellow tint neutralised; in a dark painting the warm light is the painter's choice. */
const PAPER_BRIGHT = 170;

/**
 * The restore for a picture's measured tones, or undefined when it is already fine (spread >= 170) — the picture itself
 * is then left untouched. Tonal stretch fixes the narrow range; a bright paper's cast is moved half way to neutral grey,
 * because a fully neutral paper would look bleached (faint sketches on near-white paper, yellowed maps).
 */
export function planRestore(stats: { lo: number; hi: number; mean: number; paperRgb: readonly [number, number, number] }): RestorePlan | undefined {
  const { lo, hi, mean, paperRgb } = stats;
  if (![lo, hi, mean, ...paperRgb].every(Number.isFinite)) return undefined;
  if (hi - lo >= WIDE_SPREAD) return undefined;
  const rawGain = (TARGET_HI - TARGET_LO) / Math.max(1, hi - lo);
  const gain = Math.min(MAX_GAIN, rawGain);
  // An uncapped stretch maps both ends exactly; a capped one can hold only one end, so it holds the side the picture
  // lives on (light paper keeps its white, a dark painting keeps its blacks).
  const offset = rawGain > MAX_GAIN ? (mean >= 128 ? TARGET_HI - gain * hi : TARGET_LO - gain * lo) : TARGET_LO - gain * lo;
  const paperGrey = (paperRgb[0] + paperRgb[1] + paperRgb[2]) / 3;
  let paper: readonly [number, number, number] | undefined;
  let castGains: readonly [number, number, number] | undefined;
  if (paperGrey >= PAPER_BRIGHT) {
    const gains = [0, 1, 2].map((i) => Math.min(1.15, Math.max(0.85, 1 + 0.5 * (paperGrey / paperRgb[i]! - 1))));
    if (gains.every(Number.isFinite)) {
      paper = [paperRgb[0], paperRgb[1], paperRgb[2]];
      castGains = [gains[0]!, gains[1]!, gains[2]!];
    }
  }
  if (!Number.isFinite(gain) || !Number.isFinite(offset)) return undefined;
  return { lo, hi, gain, offset, ...(paper ? { paper } : {}), ...(castGains ? { castGains } : {}) };
}

/** Percentile of an ascending sample (linear between neighbours), 0..1. */
function percentile(sorted: Float64Array, p: number): number {
  const pos = (sorted.length - 1) * p;
  const lower = Math.floor(pos);
  const upper = Math.min(sorted.length - 1, lower + 1);
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (pos - lower);
}

/** The tones a restore plan is made from, read off a 400 px wide sRGB copy. */
async function readStats(buf: Buffer): Promise<{ lo: number; hi: number; mean: number; paperRgb: readonly [number, number, number] } | undefined> {
  const { data, info } = await sharp(buf).rotate().resize({ width: 400, withoutEnlargement: true }).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  if (channels !== 3 || !width || !height) return undefined;
  const n = width * height;
  const grey = new Float64Array(n);
  for (let i = 0; i < n; i++) grey[i] = 0.2126 * data[i * 3]! + 0.7152 * data[i * 3 + 1]! + 0.0722 * data[i * 3 + 2]!;
  const sorted = grey.slice().sort();
  const lo = percentile(sorted, 0.005);
  const hi = percentile(sorted, 0.995);
  let sum = 0;
  for (const v of grey) sum += v;
  // The paper is the brightest tenth of the pixels (blank margin, empty sky, the map's border), averaged per channel.
  const paperCut = percentile(sorted, 0.9);
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (grey[i]! < paperCut) continue;
    r += data[i * 3]!;
    g += data[i * 3 + 1]!;
    b += data[i * 3 + 2]!;
    count++;
  }
  if (!count) return undefined;
  return { lo, hi, mean: sum / n, paperRgb: [r / count, g / count, b / count] };
}

/**
 * Applies the plan to the full-resolution picture (EXIF orientation honoured, alpha kept, JPEG 92 or PNG as downloaded).
 * Returns the very same Buffer object when there is nothing to fix, so a caller can tell "untouched" from "rewritten".
 */
export async function restorePicture(buf: Buffer): Promise<{ buf: Buffer; plan?: RestorePlan }> {
  try {
    const stats = await readStats(buf);
    if (!stats) return { buf };
    const plan = planRestore(stats);
    if (!plan) return { buf };
    const cast = plan.castGains ?? [1, 1, 1];
    const a = [plan.gain * cast[0]!, plan.gain * cast[1]!, plan.gain * cast[2]!];
    const b = [plan.offset, plan.offset, plan.offset];
    if (![...a, ...b].every(Number.isFinite)) return { buf };
    const format = (await sharp(buf).metadata()).format;
    // sharp's linear leaves an alpha band alone (it splits it off and joins it back untouched). The sRGB conversion
    // keeps a greyscale or CMYK source at three bands, the two forms linear cannot expand.
    const out = sharp(buf).rotate().toColourspace("srgb").linear(a, b);
    const data = format === "png" ? await out.png().toBuffer() : await out.jpeg({ quality: 92 }).toBuffer();
    return { buf: data, plan };
  } catch {
    // A picture sharp cannot decode is delivered exactly as downloaded: the caller keeps its bytes and its credit, and a
    // broken image is reported by the vision judge, not hidden behind a second failure here.
    return { buf };
  }
}
