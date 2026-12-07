import { BED_CLOSE_MAX_SHARE, VOICE_OVER_BED_MIN_LU, type VoiceOverBed } from "./QualityGate";

/**
 * The retouch round's answer to what the sound brain measures (owner, 4 Dec 2026: "müdahale etmesi gerekirken müdahale
 * etmeyen ... beyinler artık halletsinler"). Before this the mix repaired a few things on its own while it rendered (a tick
 * in a line, one cut of the music bed) and every other sound finding — a click left, a stuck line, the narrator still not
 * clear over the music, a mix off the loudness target — was only a QC row and a `tur: "kod"` finding nobody read. Four of
 * them have a deterministic fix, and the round now makes it:
 * - a tick left in a voiced line (`mix.tik.kalan`) or a stuck stretch inside a line: that line is voiced again with the
 *   next take (a new seed, `TtsLineRequest.retake`) — from the "ses" step, because a new take has a new length;
 * - the narrator not clear over the bed after the mixer's own cut: the beds are cut deeper (`MixInput.bedTrimFloorDb`, up
 *   to BED_TRIM_RETOUCH_MAX_DB, the mixer's own cap being 6) — from the "miks" step;
 * - the mix off the loudness target (−14 ±1 LUFS) or over the true-peak ceiling: it is mixed again with the target moved
 *   by the miss (`MixInput.targetLufs`, within LOUDNESS_RANGE) — from the "miks" step.
 * What has no safe automatic fix stays a finding: a whine the cleaning missed (the source is the music or effect
 * generator, mixing again gives the same file), a stuck stretch that is not inside a voiced line (an effect or a bed:
 * which file is not known here), a library effect that could not be made, and the lip-sync fallback (an environment
 * setting). Pure: no file, no model.
 */
export const SOUND_STATE_FILE = "ses-rotus.json";
/** The final mix's loudness target and how far a mix may miss it before the QC row fails. */
export const TARGET_LUFS = -14;
export const LUFS_TOLERANCE = 1;
/** The true-peak ceiling the QC row demands of the finished file. */
export const TRUE_PEAK_CEILING_DB = -1;
/** The mix target may move this far (a mix pushed beyond it is limiter-bound, not mistuned). */
export const LOUDNESS_RANGE = { min: -17, max: -11 } as const;
/** The deepest cut of the beds a retouch round may ask for (the mixer's own self-repair stops at 6). */
export const BED_TRIM_RETOUCH_MAX_DB = 10;
/**
 * The most a retouch round lifts the voices over everything else (owner, 7 Dec 2026, after the fridge Short: "ana anlatım
 * sesi çok düşük, çok net duyulmuyor"). That Short's music was cut 10 dB and the narrator rose only 5.6 → 8.0 LU over the
 * bed, with the bed within 4 LU in 32 % of the speaking moments: the ambience and the effects, which the bed cut never
 * touches, were covering the words. Lifting the voices lifts them over every bed at once; the loudness pass then brings
 * the whole mix back to its target.
 */
export const VOICE_LIFT_MAX_DB = 6;
/** Lines voiced again in one round, and takes a line may have had before it is left alone. */
export const MAX_RETAKES_PER_ROUND = 6;
export const MAX_TAKES_PER_LINE = 2;
/** A stuck stretch counts as a line's own when this share of it lies inside the line. */
export const INSIDE_LINE_SHARE = 0.6;

/** What earlier rounds already asked of the sound steps (`ses-rotus.json` in the production's folder). */
export interface SoundState {
  /** `<scene id>#<line>` → how many extra takes of that line were asked for. */
  readonly tekrar: Readonly<Record<string, number>>;
  /** The floor of the beds' cut in dB (above the mixer's own pass). */
  readonly kisDb?: number;
  /** The loudness target the mix aims at (LUFS). */
  readonly hedefLufs?: number;
  /** The voices' lift in dB over every bed (after the bed cut reached BED_TRIM_RETOUCH_MAX_DB), at most VOICE_LIFT_MAX_DB. */
  readonly anlaticiDb?: number;
}

/** This round's sound fix: lines to voice again, a deeper bed cut, a moved loudness target. */
export interface SoundFix {
  readonly tekrar: readonly { readonly sahne: string; readonly satir: number; readonly neden: string }[];
  readonly kisDb?: number;
  readonly hedefLufs?: number;
  readonly anlaticiDb?: number;
}

/** What the plan reads: the measures of the finished mix and the places of the voiced lines on its clock. */
export interface SoundMeasures {
  /** The finished file's loudness and true peak (QC row "Ses seviyesi"). */
  readonly seviye?: { readonly lufs: number; readonly truePeakDb: number };
  /** The voices against the bed (MixResult.balans) and the cut the mixer already made (MixResult.bedTrim). */
  readonly balans?: VoiceOverBed;
  readonly bedTrimDb?: number;
  /** Indices (timeline.lines order) of the voiced lines that still had ticks after the mixer's repair. */
  readonly tikKalan?: readonly number[];
  /** Stuck-signal stretches of the mix (AudioQuality.measureBroken). */
  readonly bozuk?: readonly { readonly start: number; readonly end: number }[];
  /** The voiced lines in mix order. */
  readonly satirlar: readonly { readonly sceneIndex: number; readonly lineIndex: number; readonly start: number; readonly end: number }[];
  readonly sahneIdleri: readonly string[];
  readonly durum?: SoundState;
}

export const retakeKey = (sahne: string, satir: number) => `${sahne}#${satir}`;

const round1 = (n: number) => Math.round(n * 10) / 10;
const clampTarget = (n: number) => round1(Math.min(LOUDNESS_RANGE.max, Math.max(LOUDNESS_RANGE.min, n)));

/** The beds' cut that takes the narrator the rest of the way over them, or undefined when it is already deep enough. */
export function deeperBedCut(balans: VoiceOverBed | undefined, appliedDb: number, floorDb: number): number | undefined {
  if (!balans) return undefined;
  const short = balans.farkLu < VOICE_OVER_BED_MIN_LU;
  const crowded = balans.yakinPay > BED_CLOSE_MAX_SHARE;
  if (!short && !crowded) return undefined;
  const more = short ? Math.max(1, Math.ceil(VOICE_OVER_BED_MIN_LU + 1 - balans.farkLu)) : 2;
  const to = Math.min(BED_TRIM_RETOUCH_MAX_DB, Math.max(appliedDb, floorDb) + more);
  return to > Math.max(appliedDb, floorDb) ? to : undefined;
}

/**
 * The voices' lift once the beds cannot be cut further (deeperBedCut gave nothing): the same step as the bed cut (the
 * median one LU past the target, 2 dB when only the close moments fail), on top of the lift already asked, at most
 * VOICE_LIFT_MAX_DB. Undefined when the balance passes or the lift is spent.
 */
export function voiceLift(balans: VoiceOverBed | undefined, liftedDb: number): number | undefined {
  if (!balans) return undefined;
  const short = balans.farkLu < VOICE_OVER_BED_MIN_LU;
  if (!short && balans.yakinPay <= BED_CLOSE_MAX_SHARE) return undefined;
  const more = short ? Math.max(1, Math.ceil(VOICE_OVER_BED_MIN_LU + 1 - balans.farkLu)) : 2;
  const to = Math.min(VOICE_LIFT_MAX_DB, liftedDb + more);
  return to > liftedDb ? to : undefined;
}

/** The moved loudness target, or undefined when the mix is within the bar or the target cannot move further. */
export function correctedTarget(level: SoundMeasures["seviye"], current: number): number | undefined {
  if (!level) return undefined;
  const off = level.lufs - TARGET_LUFS;
  // Over the ceiling: the target comes down by the excess and a margin; off the loudness: by the miss, both directions.
  const wanted = Math.abs(off) > LUFS_TOLERANCE ? current - off : level.truePeakDb > TRUE_PEAK_CEILING_DB ? current - (level.truePeakDb - TRUE_PEAK_CEILING_DB) - 0.5 : undefined;
  if (wanted === undefined) return undefined;
  const next = clampTarget(wanted);
  return next === round1(current) ? undefined : next;
}

/** The sound fix of one finished cut, with what could not be fixed (`acik`, Turkish, for the report). */
export function planSoundFixes(m: SoundMeasures): { readonly fix?: SoundFix; readonly acik: string[] } {
  const state = m.durum ?? { tekrar: {} };
  const acik: string[] = [];
  const tekrar: { sahne: string; satir: number; neden: string }[] = [];
  const want = (index: number, neden: string) => {
    const line = m.satirlar[index];
    const sahne = line ? m.sahneIdleri[line.sceneIndex] : undefined;
    if (!line || !sahne) return;
    if (tekrar.some((x) => x.sahne === sahne && x.satir === line.lineIndex)) return;
    if ((state.tekrar[retakeKey(sahne, line.lineIndex)] ?? 0) >= MAX_TAKES_PER_LINE) {
      acik.push(`${sahne}#${line.lineIndex + 1}: ${MAX_TAKES_PER_LINE} yeni kayıt denendi, hâlâ ${neden}`);
      return;
    }
    tekrar.push({ sahne, satir: line.lineIndex, neden });
  };
  for (const i of m.tikKalan ?? []) want(i, "tık kaldı");
  for (const w of m.bozuk ?? []) {
    const len = Math.max(0.01, w.end - w.start);
    const inside = m.satirlar.findIndex((l) => (Math.min(l.end, w.end) - Math.max(l.start, w.start)) / len >= INSIDE_LINE_SHARE);
    if (inside >= 0) want(inside, "takılı sinyal");
    else acik.push(`${w.start.toFixed(1)}–${w.end.toFixed(1)} sn takılı sinyal bir satırın içinde değil (efekt ya da fon; hangi dosya olduğu belli değil)`);
  }
  const kisDb = deeperBedCut(m.balans, m.bedTrimDb ?? 0, state.kisDb ?? 0);
  // The bed cut spent: the voices are lifted over every bed instead (the ambience and effects the cut never reaches).
  const anlaticiDb = kisDb === undefined ? voiceLift(m.balans, state.anlaticiDb ?? 0) : undefined;
  if (m.balans && (m.balans.farkLu < VOICE_OVER_BED_MIN_LU || m.balans.yakinPay > BED_CLOSE_MAX_SHARE) && kisDb === undefined && anlaticiDb === undefined) acik.push(`anlatıcı fonun üstünde değil ama fon zaten ${Math.max(m.bedTrimDb ?? 0, state.kisDb ?? 0)} dB kısıldı ve ses ${state.anlaticiDb ?? 0} dB yükseltildi (üst sınırlar ${BED_TRIM_RETOUCH_MAX_DB} ve ${VOICE_LIFT_MAX_DB} dB)`);
  const hedefLufs = correctedTarget(m.seviye, state.hedefLufs ?? TARGET_LUFS);
  if (m.seviye && (Math.abs(m.seviye.lufs - TARGET_LUFS) > LUFS_TOLERANCE || m.seviye.truePeakDb > TRUE_PEAK_CEILING_DB) && hedefLufs === undefined) acik.push(`ses seviyesi ${m.seviye.lufs.toFixed(1)} LUFS / ${m.seviye.truePeakDb.toFixed(1)} dBTP hedefte değil ama miks hedefi daha fazla oynatılamaz (${LOUDNESS_RANGE.min}..${LOUDNESS_RANGE.max} LUFS)`);
  const capped = tekrar.slice(0, MAX_RETAKES_PER_ROUND);
  if (tekrar.length > capped.length) acik.push(`${tekrar.length - capped.length} satır sonraki tura kaldı (tur başına en çok ${MAX_RETAKES_PER_ROUND} satır yeniden seslendirilir)`);
  if (!capped.length && kisDb === undefined && hedefLufs === undefined && anlaticiDb === undefined) return { acik };
  return { fix: { tekrar: capped, ...(kisDb !== undefined ? { kisDb } : {}), ...(hedefLufs !== undefined ? { hedefLufs } : {}), ...(anlaticiDb !== undefined ? { anlaticiDb } : {}) }, acik };
}

/** The earliest step a sound fix needs: a new take changes a line's length, so the voices, the timing and everything after run again; a mix setting only mixes again. */
export const soundFixStep = (fix: SoundFix): "ses" | "miks" => (fix.tekrar.length ? "ses" : "miks");

/** The state after this round's fix: takes counted per line, the bed cut and the target kept for the next run of the steps. */
export function applySoundFix(state: SoundState | undefined, fix: SoundFix): SoundState {
  const tekrar: Record<string, number> = { ...(state?.tekrar ?? {}) };
  for (const x of fix.tekrar) tekrar[retakeKey(x.sahne, x.satir)] = (tekrar[retakeKey(x.sahne, x.satir)] ?? 0) + 1;
  const kisDb = fix.kisDb ?? state?.kisDb;
  const hedefLufs = fix.hedefLufs ?? state?.hedefLufs;
  const anlaticiDb = fix.anlaticiDb ?? state?.anlaticiDb;
  return { tekrar, ...(kisDb !== undefined ? { kisDb } : {}), ...(hedefLufs !== undefined ? { hedefLufs } : {}), ...(anlaticiDb !== undefined ? { anlaticiDb } : {}) };
}

/** The state file as read from disk: anything unreadable is no state (the steps then run as before). */
export function readSoundState(raw: unknown): SoundState | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const o = raw as Record<string, unknown>;
  const tekrar = typeof o.tekrar === "object" && o.tekrar !== null ? Object.fromEntries(Object.entries(o.tekrar as Record<string, unknown>).filter(([, v]) => typeof v === "number" && Number.isInteger(v) && v > 0)) as Record<string, number> : {};
  const kisDb = typeof o.kisDb === "number" && o.kisDb > 0 && o.kisDb <= BED_TRIM_RETOUCH_MAX_DB ? o.kisDb : undefined;
  const hedefLufs = typeof o.hedefLufs === "number" && o.hedefLufs >= LOUDNESS_RANGE.min && o.hedefLufs <= LOUDNESS_RANGE.max ? o.hedefLufs : undefined;
  const anlaticiDb = typeof o.anlaticiDb === "number" && o.anlaticiDb > 0 && o.anlaticiDb <= VOICE_LIFT_MAX_DB ? o.anlaticiDb : undefined;
  return { tekrar, ...(kisDb !== undefined ? { kisDb } : {}), ...(hedefLufs !== undefined ? { hedefLufs } : {}), ...(anlaticiDb !== undefined ? { anlaticiDb } : {}) };
}

/** One sound fix in a line (Turkish, for the log and the retouch debate). */
export function soundFixLine(fix: SoundFix): string {
  return [
    fix.tekrar.length ? `${fix.tekrar.map((x) => `${x.sahne}#${x.satir + 1} (${x.neden})`).join(", ")} yeni kayıtla yeniden seslendirilecek` : "",
    fix.kisDb !== undefined ? `fon ${fix.kisDb} dB kısılacak` : "",
    fix.hedefLufs !== undefined ? `miks hedefi ${fix.hedefLufs} LUFS` : "",
    fix.anlaticiDb !== undefined ? `sesler fonun üstüne ${fix.anlaticiDb} dB kaldırılacak` : "",
  ]
    .filter(Boolean)
    .join("; ");
}
