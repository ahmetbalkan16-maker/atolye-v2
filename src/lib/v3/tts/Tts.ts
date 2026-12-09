import { createHash, randomUUID } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { decodeMono } from "../mix/AudioQuality";
import type { V3Emotion } from "../render/RenderPlanTypes";
import { GPU_PAUSE_C, GPU_START_C, unloadOllama, waitForCoolGpu, waitForFreeGpuMemory } from "../util/Gpu";
import { runChecked } from "../util/Proc";
import { PythonLineServer } from "../util/PythonLineServer";
import type { V3Paths } from "../V3Paths";
import { normalizeEnglishForSpeech } from "./EnglishText";
import { type Lexicon, normalizeForSpeech } from "./TurkishText";
import { splitDirections } from "./StageDirections";
import { chooseEngine, REFERENCE_TEXT, VOXCPM_FREE_MB, VOXCPM_MODEL_ID, voxcpmDescription, voxcpmLanguages, voxcpmLoadCrash, voxcpmText } from "./Voxcpm";

export type TtsProviderId = "chatterbox" | "piper" | "kokoro" | "voxcpm";

export interface VoiceProfile {
  readonly saglayici: TtsProviderId;
  /** Reference clip id (`<voiceRefRoot>/<id>.wav`) for cloning engines. */
  readonly referans?: string;
  /** Semitones applied after synthesis. */
  readonly perde: number;
  /** Tempo factor applied after synthesis (1 = unchanged). */
  readonly hiz: number;
  readonly exaggeration: number;
  readonly cfg: number;
  readonly sicaklik: number;
  /** Light vibrato for an older voice. */
  readonly titreme?: boolean;
  /**
   * Kokoro voice: one id ("am_michael") or a weighted blend ("am_michael:0.6,am_fenrir:0.4"). American voices
   * start with "a", British with "b".
   */
  readonly kokoro_ses?: string;
  /** Narration language this voice is for; voices without it are Turkish. */
  readonly dil?: TtsLanguage;
  /**
   * Keep `saglayici` even where VoxCPM is turned on for the language: the owner's own voice narrates the English
   * Shorts through Chatterbox, the engine compared against his recording (4 Dec 2026).
   */
  readonly sabit_motor?: boolean;
  /** What the voice sounds like (the script writer picks English voices by it). */
  readonly tarif?: string;
  /** VoxCPM2 voice design description (English); default: `tarif` with the voice's accent (see voxcpmDescription). */
  readonly voxcpm_tarif?: string;
  readonly not?: string;
}

export interface VoiceMap {
  readonly varsayilan_saglayici: TtsProviderId;
  readonly yedek_saglayici: TtsProviderId;
  readonly sesler: Readonly<Record<string, VoiceProfile>>;
  readonly duygu_ayari: Readonly<Partial<Record<V3Emotion, number>>>;
}

export interface TtsLineRequest {
  readonly text: string;
  readonly voiceId: string;
  readonly emotion: V3Emotion;
  /** Extra tempo on top of the profile (e.g. 0.95 for a dramatic beat). */
  readonly speed?: number;
  /** Force an engine (e.g. Piper for a quick preview). */
  readonly provider?: TtsProviderId;
  /** Narration language; Turkish number/name normalisation applies only to `tr`. Default `tr`. */
  readonly language?: TtsLanguage;
  /**
   * The line's extra take (retouch round, SoundRepair): a line whose take kept a tick or a stuck stretch is voiced again with
   * the next seed — 0 or absent is the take every earlier run made, whose cache file and seed stay exactly as they were.
   */
  readonly retake?: number;
}

export type TtsLanguage = "tr" | "en";

export interface TtsLineResult {
  /** 48 kHz mono 16-bit WAV, trimmed and level-matched. */
  readonly file: string;
  readonly duration: number;
  readonly provider: TtsProviderId;
  readonly cached: boolean;
  readonly speechText: string;
}

const ENGINE_CREDIT: Readonly<Record<TtsProviderId, string>> = {
  voxcpm: "VoxCPM2 (OpenBMB, Apache-2.0)",
  kokoro: "Kokoro-82M (hexgrad, Apache-2.0)",
  chatterbox: "Chatterbox Multilingual 0.1.7 (Resemble AI, MIT)",
  piper: "Piper (Rhasspy, MIT)",
};

/**
 * The credits' voice line from the engines that actually voiced the episode (each line records its own): the English
 * credits said Kokoro after VoxCPM2 had taken over the English voices (21 Oct 2026).
 */
export function voiceCredit(engines: readonly TtsProviderId[], language: TtsLanguage): string {
  const used = [...new Set(engines)].sort();
  const names = used.map((e) => ENGINE_CREDIT[e]).join(", ");
  const perth = used.includes("chatterbox");
  return language === "en"
    ? `${names}, synthesized locally${perth ? ". Chatterbox output carries Resemble's inaudible Perth watermark." : ""}`
    : `${names}; karakter sesleri owner'ın kendi sesinden yerelde klonlandı.${perth ? " Çıktıda Resemble'ın duyulmayan Perth filigranı vardır." : ""}`;
}

/** Engine-level synthesis into a raw WAV; post-processing is shared. */
interface TtsEngine {
  readonly id: TtsProviderId;
  readonly model: string;
  synthesizeRaw(text: string, voice: VoiceProfile, emotionBoost: number, out: string, seed: number, language: TtsLanguage, emotion?: V3Emotion, directions?: readonly string[]): Promise<void>;
  close(): Promise<void>;
}

export class TtsError extends Error {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

class ChatterboxEngine implements TtsEngine {
  readonly id = "chatterbox" as const;
  readonly model = "chatterbox-tts-0.1.7-multilingual";
  private readonly server: PythonLineServer;

  constructor(private readonly paths: V3Paths, private readonly log: (s: string) => void) {
    this.server = new PythonLineServer({
      python: paths.ttsPython,
      script: path.join(paths.repoRoot, "scripts", "v3", "tts_server.py"),
      env: sideProcessEnv(paths),
      label: "Chatterbox",
      startTimeoutMs: 15 * 60_000,
      requestTimeoutMs: 180_000,
      log,
    });
  }

  async synthesizeRaw(text: string, voice: VoiceProfile, boost: number, out: string, seed: number, language: TtsLanguage): Promise<void> {
    await waitForCoolGpu(this.log);
    await fs.mkdir(this.paths.asciiTemp, { recursive: true });
    const ref = voice.referans ? path.join(this.paths.voiceRefRoot, `${voice.referans}.wav`) : undefined;
    if (ref && !existsSync(ref)) throw new TtsError("V3_VOICE_REF_MISSING", ref);
    const r = await this.server.request({ text, ref, out, lang: language, exaggeration: Math.min(1.5, Math.max(0.25, voice.exaggeration + boost)), cfg: voice.cfg, temperature: voice.sicaklik, seed });
    if (!r.ok) throw new TtsError("V3_TTS_LINE", r.error ?? "bilinmeyen hata");
  }

  close(): Promise<void> {
    return this.server.close();
  }
}

/**
 * Kokoro-82M (Apache-2.0): native American and British English voices, for English narration. Runs in the
 * separate generation venv (`ATOLYE_V3_GEN_PYTHON`), not in the Chatterbox one, so neither pins the other.
 */
class KokoroEngine implements TtsEngine {
  readonly id = "kokoro" as const;
  readonly model = "kokoro-82m-v1.0";
  private readonly server: PythonLineServer;

  constructor(private readonly paths: V3Paths, private readonly log: (s: string) => void) {
    this.server = new PythonLineServer({
      python: paths.genPython,
      script: path.join(paths.repoRoot, "scripts", "v3", "kokoro_server.py"),
      env: sideProcessEnv(paths),
      label: "Kokoro",
      startTimeoutMs: 10 * 60_000,
      requestTimeoutMs: 120_000,
      log,
    });
  }

  async synthesizeRaw(text: string, voice: VoiceProfile, boost: number, out: string, _seed: number, language: TtsLanguage): Promise<void> {
    if (language !== "en") throw new TtsError("V3_KOKORO_LANGUAGE", `Kokoro sesleri yalnız İngilizce: ${language}`);
    if (!voice.kokoro_ses) throw new TtsError("V3_KOKORO_VOICE", "ses profilinde kokoro_ses yok");
    await fs.mkdir(this.paths.asciiTemp, { recursive: true });
    // Kokoro has no emotion control; an excited line is read a touch faster instead.
    const r = await this.server.request({ text, voice: voice.kokoro_ses, speed: 1 + Math.max(-0.04, Math.min(0.06, boost * 0.2)), out });
    if (!r.ok) throw new TtsError("V3_TTS_LINE", r.error ?? "bilinmeyen hata");
  }

  close(): Promise<void> {
    return this.server.close();
  }
}

/**
 * VoxCPM2 (Apache-2.0): every line cloned from the voice's reference clip — the owner's recording for the Turkish
 * voices, else a clip designed once from the voice description and kept in `<workRoot>/_kutuphane/sesler/` — with the
 * line's emotion as a style instruction. Its own environment (`<voxcpmRoot>/.venv`). A failed line is tried once more
 * with the next seed; a process that cannot start fails with V3_VOXCPM_UNAVAILABLE (the voice step then voices the
 * whole episode with the voices' own engines).
 */
class VoxcpmEngine implements TtsEngine {
  readonly id = "voxcpm" as const;
  readonly model = "voxcpm2-2.0.3";
  private server?: PythonLineServer;
  private loadRetried = false;

  constructor(private readonly paths: V3Paths, private readonly log: (s: string) => void) {}

  private python(): string {
    return path.join(this.paths.voxcpmRoot, ".venv", "Scripts", "python.exe");
  }

  available(): boolean {
    return existsSync(this.python()) && existsSync(path.join(this.paths.voxcpmRoot, "checkpoints", "VoxCPM2", "atolye-manifest.json"));
  }

  private async request(body: Readonly<Record<string, unknown>>): Promise<Awaited<ReturnType<PythonLineServer["request"]>>> {
    if (!this.available()) throw new TtsError("V3_VOXCPM_UNAVAILABLE", "VoxCPM2 kurulu değil");
    if (!this.server) {
      await unloadOllama(this.log, "VoxCPM2 için RAM ve ekran kartı");
      await waitForFreeGpuMemory(VOXCPM_FREE_MB, this.log);
    }
    this.server ??= new PythonLineServer({
      python: this.python(),
      script: path.join(this.paths.repoRoot, "scripts", "v3", "voxcpm_server.py"),
      env: { ...sideProcessEnv(this.paths), ATOLYE_V3_VOXCPM_ROOT: this.paths.voxcpmRoot },
      label: "VoxCPM2",
      cwd: this.paths.voxcpmRoot,
      startTimeoutMs: 15 * 60_000,
      // A line may pause inside for the card to cool (the server rests at GPU_PAUSE_C until below GPU_START_C).
      requestTimeoutMs: 15 * 60_000,
      log: this.log,
    });
    // Lines come back to back in short bursts (the comparison reached 75 °C waiting at 73; Rome 73 °C starting at 70):
    // start only below GPU_START_C (the server rests inside a line with the same pause/start pair).
    await waitForCoolGpu(this.log);
    const send = () => this.server!.request({ ...body, max_temp: GPU_PAUSE_C, resume_below: GPU_START_C });
    const r = await send().catch(async (e: Error) => {
      // A process that died while loading (7 Dec 2026: 0xC0000005 while another process refilled the card) is started
      // once more on a freed card; a second death turns VoxCPM off for the run as before.
      if (this.loadRetried || !voxcpmLoadCrash(e.message)) throw new TtsError("V3_VOXCPM_UNAVAILABLE", e.message.slice(0, 200));
      this.loadRetried = true;
      this.log(`VoxCPM2 yüklenirken kapandı (${e.message.slice(0, 120)}) — ekran kartı boşaltılıp bir kez daha başlatılıyor`);
      await unloadOllama(this.log, "VoxCPM2 yeniden yükleniyor");
      await waitForFreeGpuMemory(VOXCPM_FREE_MB, this.log);
      return send().catch((e2: Error) => {
        throw new TtsError("V3_VOXCPM_UNAVAILABLE", e2.message.slice(0, 200));
      });
    });
    if (Number(r.cooled_seconds) > 0) this.log(`  VoxCPM2 satır içinde ${Number(r.cooled_seconds)} sn kartın soğumasını bekledi (${GPU_PAUSE_C} °C)`);
    return r;
  }

  /** The clip the voice is cloned from (designed and kept the first time a voice without a recording speaks). */
  async reference(voice: VoiceProfile, language: TtsLanguage): Promise<string> {
    if (voice.referans) {
      const ref = path.join(this.paths.voiceRefRoot, `${voice.referans}.wav`);
      if (!existsSync(ref)) throw new TtsError("V3_VOICE_REF_MISSING", ref);
      return ref;
    }
    const description = voxcpmDescription(voice);
    if (!description) throw new TtsError("V3_VOXCPM_VOICE", "ses profilinde tarif yok");
    const dir = path.join(this.paths.workRoot, "_kutuphane", "sesler");
    const key = createHash("sha256").update(JSON.stringify({ v: 1, model: this.model, description, text: REFERENCE_TEXT[language] })).digest("hex").slice(0, 20);
    const file = path.join(dir, `voxcpm-${key}.wav`);
    if (existsSync(file)) return file;
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(this.paths.asciiTemp, `voxcpm-ref-${key}.wav`);
    const r = await this.request({ mode: "design", text: `(${description})${REFERENCE_TEXT[language]}`, seed: 7, out: tmp });
    if (!r.ok) throw new TtsError("V3_VOXCPM_LINE", `ses tasarlanamadı: ${r.error ?? "bilinmeyen hata"}`);
    // Append-only: a designed voice is never replaced (its lines in earlier episodes were cloned from it).
    if (!existsSync(file)) await fs.copyFile(tmp, file);
    await fs.rm(tmp, { force: true });
    await fs.writeFile(file.replace(/\.wav$/, ".json"), `${JSON.stringify({ model: VOXCPM_MODEL_ID, description, text: REFERENCE_TEXT[language], language, created: new Date().toISOString(), license: "Apache-2.0 (VoxCPM2)" }, null, 2)}\n`);
    this.log(`  ses tasarlandı (VoxCPM2): ${description}`);
    return file;
  }

  async synthesizeRaw(text: string, voice: VoiceProfile, _boost: number, out: string, seed: number, language: TtsLanguage, emotion: V3Emotion = "notr", directions: readonly string[] = []): Promise<void> {
    await fs.mkdir(this.paths.asciiTemp, { recursive: true });
    const reference = await this.reference(voice, language);
    let error = "";
    for (const s of [seed, seed + 1]) {
      const r = await this.request({ mode: "clone", text: voxcpmText(text, emotion, directions), reference, seed: s, out });
      if (r.ok) return;
      error = r.error ?? "bilinmeyen hata";
    }
    throw new TtsError("V3_VOXCPM_LINE", error);
  }

  async close(): Promise<void> {
    await this.server?.close();
    this.server = undefined;
  }
}

/** Environment of a Python model process: models cached in the tools folder, an ASCII temp, UTF-8, no telemetry. */
export function sideProcessEnv(paths: V3Paths): NodeJS.ProcessEnv {
  return {
    ...process.env,
    HF_HOME: path.join(paths.toolsRoot, "hf-cache"),
    HF_HUB_DISABLE_TELEMETRY: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONUTF8: "1",
    // No __pycache__ next to the scripts: an untracked folder in the repo would stop the Observer.
    PYTHONDONTWRITEBYTECODE: "1",
    TEMP: paths.asciiTemp,
    TMP: paths.asciiTemp,
    ...(paths.espeakData ? { ATOLYE_V3_ESPEAK_DATA: paths.espeakData } : {}),
  };
}

class PiperEngine implements TtsEngine {
  readonly id = "piper" as const;
  readonly model = "piper-tr_TR-dfki-medium";
  constructor(private readonly paths: V3Paths) {}
  async synthesizeRaw(text: string, _voice: VoiceProfile, _boost: number, out: string, _seed: number, language: TtsLanguage): Promise<void> {
    // The only installed Piper voice is Turkish; reading English with it would be wrong, not just worse.
    if (language !== "tr") throw new TtsError("V3_PIPER_LANGUAGE", `Piper sesi yalnız Türkçe: ${language}`);
    if (!existsSync(this.paths.piperExe)) throw new TtsError("V3_PIPER_MISSING", this.paths.piperExe);
    await runChecked(this.paths.piperExe, ["--model", this.paths.piperVoice, "--output_file", out], { input: text, timeoutMs: 120_000 });
  }
  async close(): Promise<void> {}
}

export async function audioDuration(paths: V3Paths, file: string): Promise<number> {
  const r = await runChecked(paths.ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(r.stdout.trim());
}

/**
 * After the trim (trimVoice): apply the character's pitch/tempo (+vibrato), level-match to −18 LUFS and write 48 kHz
 * mono 16-bit PCM with 40 ms of air at both ends. Until 13 Nov 2026 the trim was FFmpeg's silenceremove at the head
 * of this chain (LEGACY_TRIM_FILTER), which wrote the ticks.
 */
export function postProcessFilter(voice: VoiceProfile, speed: number): string {
  return filterChain(voice, speed, false);
}

function filterChain(voice: VoiceProfile, speed: number, legacy: boolean): string {
  const ratio = Math.pow(2, voice.perde / 12);
  const tempo = voice.hiz * speed;
  const parts: string[] = [];
  if (Math.abs(voice.perde) > 0.01 || Math.abs(tempo - 1) > 0.005) parts.push(`rubberband=pitch=${ratio.toFixed(5)}:tempo=${tempo.toFixed(4)}`);
  // FFmpeg's vibrato reads its delay line before writing it (uninitialised memory): measured 13 Nov 2026, one run
  // in 8–15 of the same take opened the line with a full-scale sample (−6 dBFS after loudnorm). It gets 20 ms of zeros to read
  // first, cut off again, so the line keeps its length.
  if (voice.titreme) parts.push(...(legacy ? ["vibrato=f=5.5:d=0.06"] : [`adelay=delays=${VIBRATO_PREROLL}S`, "vibrato=f=5.5:d=0.06", `atrim=start_sample=${VIBRATO_PREROLL}`, "asetpts=PTS-STARTPTS"]));
  parts.push("loudnorm=I=-18:TP=-2:LRA=9", "aresample=48000", "adelay=40", "apad=pad_dur=0.04");
  return parts.join(",");
}

/** Samples of silence the vibrato reads before the voice (20 ms at TTS_RATE; its delay line is 5 ms). */
const VIBRATO_PREROLL = 960;

/**
 * The silence trim every line went through until 13 Nov 2026. FFmpeg's silenceremove with start_silence writes one
 * sample as 0 where the kept silence meets the sound (a plain 300 Hz sine: 0.061 0.000 0.061), and loudnorm smears it
 * into a dip: a tick about 80 ms into a line and 100 ms before its end (Guadalcanal 17, Taranto 20, Çanakkale 24).
 * Never run again; it stays only in the take key, so a line voiced again after the fix keeps its old seed.
 */
export const LEGACY_TRIM_FILTER = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.04,areverse,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.06,areverse";

/** Sample rate of the trim and of every finished line. */
export const TTS_RATE = 48_000;
/** Sound starts where a 20 ms RMS window centred on the sample reaches −42 dBFS (the level silenceremove used). */
export const TRIM_THRESHOLD_DB = -42;
export const TRIM_WINDOW_S = 0.02;
/** Natural quiet kept before the first and after the last sound (silenceremove's start_silence 0.04 / 0.06). */
export const TRIM_PAD_START_S = 0.04;
export const TRIM_PAD_END_S = 0.06;
/** Shortest raised-cosine fade at the clip's ends, used when the take itself starts or stops mid-sound. */
export const TRIM_FADE_IN_MIN_S = 0.01;
export const TRIM_FADE_OUT_MIN_S = 0.02;
/** Below this (−80 dBFS) a pad sample counts as digital silence: the fades start where the pad is live. */
export const TRIM_FLOOR = 1e-4;
/** Part of every line's cache key: a change to the trim voices the lines again instead of reusing old takes. */
export const TRIM_SPEC = `node-trim-v1:${TRIM_THRESHOLD_DB}dB:${TRIM_WINDOW_S}:${TRIM_PAD_START_S}:${TRIM_PAD_END_S}:cos${TRIM_FADE_IN_MIN_S}/${TRIM_FADE_OUT_MIN_S}:floor${TRIM_FLOOR}`;

export interface TrimmedVoice {
  readonly samples: Float32Array;
  /** First and last sample (in the input) judged to be sound; -1 when the whole take is below the threshold. */
  readonly soundStart: number;
  readonly soundEnd: number;
}

/**
 * A take without its leading and trailing silence, cut in Node so nothing is written into the sound (owner, 13 Nov
 * 2026: "ses kaynağını da düzelt"): TRIM_PAD_* of the take's own quiet is kept around the sound and faded in/out over
 * that whole pad with a raised cosine — never shorter than TRIM_FADE_*_MIN_S, so a take that starts or stops mid-sound
 * does not step out of the digital silence the filter chain adds (the second kind of tick); over digital silence inside
 * the pad (TRIM_FLOOR) the fade starts where the pad comes alive, for the same reason. A take with no sound at all is kept whole, faded at both ends.
 * Measured on 12 raw VoxCPM2 takes and the owner's two reference clips through the voices' own filters: 14 ticks with
 * the old trim, 0 with this one, lengths within 10 ms.
 */
export function trimVoice(samples: Float32Array, rate: number): TrimmedVoice {
  const n = samples.length;
  const half = Math.max(1, Math.round((TRIM_WINDOW_S * rate) / 2));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + samples[i]! * samples[i]!;
  const threshold = Math.pow(10, TRIM_THRESHOLD_DB / 20);
  const loud = (i: number) => {
    const a = Math.max(0, i - half), b = Math.min(n, i + half);
    return Math.sqrt((prefix[b]! - prefix[a]!) / Math.max(1, b - a)) >= threshold;
  };
  let soundStart = 0;
  while (soundStart < n && !loud(soundStart)) soundStart++;
  let soundEnd = n - 1;
  while (soundEnd > soundStart && !loud(soundEnd)) soundEnd--;
  const silent = soundStart >= n;
  // The centred window hears the sound up to half a window into digital silence next to it: the sound ends where the
  // samples do.
  while (!silent && soundStart < soundEnd && Math.abs(samples[soundStart]!) < TRIM_FLOOR) soundStart++;
  while (!silent && soundEnd > soundStart && Math.abs(samples[soundEnd]!) < TRIM_FLOOR) soundEnd--;
  const from = silent ? 0 : Math.max(0, soundStart - Math.round(TRIM_PAD_START_S * rate));
  const to = silent ? n - 1 : Math.min(n - 1, soundEnd + Math.round(TRIM_PAD_END_S * rate));
  const x = samples.slice(from, to + 1);
  // The fades run over the pad's live part: over digital silence (TRIM_FLOOR) they would leave the sound stepping out
  // of it. The silence itself stays, so the line keeps its length.
  let head = 0;
  while (!silent && from + head < soundStart && Math.abs(x[head]!) < TRIM_FLOOR) x[head++] = 0;
  let tail = x.length - 1;
  while (!silent && from + tail > soundEnd && Math.abs(x[tail]!) < TRIM_FLOOR) x[tail--] = 0;
  const span = tail - head + 1;
  const nIn = Math.min(Math.floor(span / 2), Math.max(silent ? 0 : soundStart - from - head, Math.round(TRIM_FADE_IN_MIN_S * rate)));
  const nOut = Math.min(Math.floor(span / 2), Math.max(silent ? 0 : from + tail - soundEnd, Math.round(TRIM_FADE_OUT_MIN_S * rate)));
  for (let k = 0; k < nIn; k++) x[head + k]! *= 0.5 - 0.5 * Math.cos((Math.PI * k) / nIn);
  for (let k = 0; k < nOut; k++) x[tail - k]! *= 0.5 - 0.5 * Math.cos((Math.PI * k) / nOut);
  return { samples: x, soundStart: silent ? -1 : soundStart, soundEnd: silent ? -1 : soundEnd };
}

/**
 * A quiet stretch this long inside a spoken line is dead air, not a breath: a cloned voice sometimes holds a 1.5–3 s hole
 * between two words (retention-based editing's "remove the dead air", proposed by the Kurgu brain and approved by the
 * owner 7 Dec 2026). The trim only cuts the ends of a take; a hole inside it played to the end.
 */
export const DEAD_AIR_MIN_S = 1.2;
/** What a dead-air stretch is shortened to: a beat longer than any comma the writer wrote, shorter than a stall. */
export const DEAD_AIR_KEEP_S = 0.5;
/** Raised-cosine crossfade where the two halves of a shortened stretch meet (both are quiet, so no tick). */
export const DEAD_AIR_FADE_S = 0.02;

export interface DeadAirCut {
  /** Seconds in the input where the cut stretch began and its length. */
  readonly at: number;
  readonly removedS: number;
}

/**
 * The take with every quiet stretch of DEAD_AIR_MIN_S or more between two sounds shortened to DEAD_AIR_KEEP_S (the
 * middle is removed, the halves crossfaded). "Quiet" is the trim's own measure (a 20 ms RMS window under
 * TRIM_THRESHOLD_DB), so a take's ends — already trimmed — and ordinary punctuation pauses (well under a second) are
 * never touched. Pure: the input is left as it is and comes back as the same array when nothing was cut.
 */
export function shortenDeadAir(samples: Float32Array, rate: number): { readonly samples: Float32Array; readonly cuts: readonly DeadAirCut[] } {
  const n = samples.length;
  const half = Math.max(1, Math.round((TRIM_WINDOW_S * rate) / 2));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + samples[i]! * samples[i]!;
  const threshold = Math.pow(10, TRIM_THRESHOLD_DB / 20);
  const loud = (i: number) => {
    const a = Math.max(0, i - half), b = Math.min(n, i + half);
    return Math.sqrt((prefix[b]! - prefix[a]!) / Math.max(1, b - a)) >= threshold;
  };
  const minRun = Math.round(DEAD_AIR_MIN_S * rate);
  const keep = Math.round(DEAD_AIR_KEEP_S * rate);
  // Regions [from, to) to remove: the quiet run's middle, keep/2 of its own quiet stays on each side.
  const regions: { from: number; to: number }[] = [];
  let i = 0;
  while (i < n && !loud(i)) i++;
  while (i < n) {
    if (loud(i)) {
      i++;
      continue;
    }
    const start = i;
    while (i < n && !loud(i)) i++;
    // A run that reaches the take's end is the trailing pad, not a hole between sounds.
    if (i < n && i - start >= minRun) regions.push({ from: start + Math.floor(keep / 2), to: i - Math.ceil(keep / 2) });
  }
  if (!regions.length) return { samples, cuts: [] };
  const fade = Math.min(Math.round(DEAD_AIR_FADE_S * rate), Math.floor(keep / 2));
  const removed = regions.reduce((a, r) => a + (r.to - r.from), 0);
  const out = new Float32Array(n - removed);
  let w = 0;
  let pos = 0;
  for (const r of regions) {
    out.set(samples.subarray(pos, r.from), w);
    w += r.from - pos;
    // The last `fade` samples written meet the same stretch just before the resume point.
    for (let k = 0; k < fade; k++) {
      const mix = 0.5 - 0.5 * Math.cos((Math.PI * (k + 1)) / (fade + 1));
      out[w - fade + k] = out[w - fade + k]! * (1 - mix) + samples[r.to - fade + k]! * mix;
    }
    pos = r.to;
  }
  out.set(samples.subarray(pos), w);
  return { samples: out, cuts: regions.map((r) => ({ at: r.from / rate, removedS: (r.to - r.from) / rate })) };
}

/**
 * One line's post-processing: the raw take decoded to TTS_RATE mono, trimmed and faded (trimVoice), its dead air
 * shortened (shortenDeadAir), then postProcessFilter into `out` (48 kHz mono 16-bit WAV).
 */
export async function postProcessLine(paths: Pick<V3Paths, "ffmpeg" | "asciiTemp">, raw: string, out: string, voice: VoiceProfile, speed: number): Promise<void> {
  const { samples } = shortenDeadAir(trimVoice(await decodeMono(paths, raw, TTS_RATE), TTS_RATE).samples, TTS_RATE);
  const f32 = path.join(paths.asciiTemp, `tts-trim-${randomUUID()}.f32`);
  try {
    await fs.writeFile(f32, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
    await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-f", "f32le", "-ar", String(TTS_RATE), "-ac", "1", "-i", f32, "-af", postProcessFilter(voice, speed), "-ac", "1", "-c:a", "pcm_s16le", out]);
  } finally {
    await fs.rm(f32, { force: true });
  }
}

/** What a line's cache file and its take seed are derived from. */
export interface LineKeyParts {
  readonly model: string;
  readonly speech: string;
  readonly voice: VoiceProfile;
  readonly provider: TtsProviderId;
  readonly boost: number;
  readonly speed: number;
  readonly refHash: string;
  readonly language: TtsLanguage;
  readonly emotion: V3Emotion;
  readonly directions: readonly string[];
  /** TtsLineRequest.retake: part of the key only above 0, so no earlier take's file name or seed changes. */
  readonly retake?: number;
}

function lineKey(p: LineKeyParts, filter: string, trim?: string): string {
  return createHash("sha256")
    .update(JSON.stringify({ v: 1, model: p.model, speech: p.speech, voice: p.voice, provider: p.provider, boost: p.boost, speed: p.speed, refHash: p.refHash, filter, ...(trim ? { trim } : {}), ...(p.retake && p.retake > 0 ? { retake: p.retake } : {}), ...(p.language !== "tr" ? { language: p.language } : {}), ...(p.provider === "voxcpm" ? { emotion: p.emotion, description: voxcpmDescription(p.voice) ?? "", directions: p.directions } : {}) }))
    .digest("hex")
    .slice(0, 32);
}

/**
 * `cache`: the line's file name — it carries the trim (TRIM_SPEC) and the filter, so no take made with the old
 * silenceremove trim is reused (those files stay where they are). `take`: the key the old code used for the same line,
 * which still gives the synthesis seed, so a line voiced again is asked for with the seed of the take the owner heard.
 */
export function lineKeys(p: LineKeyParts): { cache: string; take: string } {
  const filter = postProcessFilter(p.voice, p.speed);
  return { cache: lineKey(p, filter, TRIM_SPEC), take: lineKey(p, `${LEGACY_TRIM_FILTER},${filterChain(p.voice, p.speed, true)}`) };
}

/** Longest stuck stretch a spoken line may hold (speech never keeps one loud sample value for this long). */
export const STUCK_MAX_S = 0.05;

/**
 * The longest stretch, in seconds, where a 16-bit PCM WAV holds one loud sample value (above about −30 dBFS, moving by
 * at most 2 steps): a model output gone wrong. Guadalcanal, 12 Nov 2026: VoxCPM2 gave Abe's last line 0.25 s of
 * speech and then 3.3 s of a full-scale constant, which the mix turned into a low roar with a click at each end — the
 * line itself was never heard. Not a 16-bit PCM WAV: 0 (nothing to judge).
 */
export function stuckSeconds(wav: Buffer): number {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") return 0;
  let pos = 12;
  let channels = 1, rate = 0, bits = 0;
  while (pos + 8 <= wav.length) {
    const id = wav.toString("ascii", pos, pos + 4);
    const size = wav.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === "fmt ") {
      channels = wav.readUInt16LE(body + 2);
      rate = wav.readUInt32LE(body + 4);
      bits = wav.readUInt16LE(body + 14);
    } else if (id === "data") {
      if (bits !== 16 || !rate || !channels) return 0;
      const end = Math.min(wav.length, body + size) - 1;
      const step = 2 * channels;
      let run = 0, best = 0, prev = 0;
      for (let i = body; i < end; i += step) {
        const x = wav.readInt16LE(i);
        run = Math.abs(x) > 1000 && Math.abs(x - prev) <= 2 ? run + 1 : 0;
        if (run > best) best = run;
        prev = x;
      }
      return best / rate;
    }
    pos = body + size + (size % 2);
  }
  return 0;
}

export class TtsService {
  private engines = new Map<TtsProviderId, TtsEngine>();
  private readonly cacheDir: string;
  /** Languages the owner turned VoxCPM on for; off for the rest of the run after a VoxCPM failure. */
  private readonly prefer = voxcpmLanguages();
  private voxcpmOff = false;

  constructor(
    private readonly paths: V3Paths,
    private readonly voices: VoiceMap,
    private readonly lexicon: Lexicon,
    private readonly log: (s: string) => void = () => {},
  ) {
    this.cacheDir = path.join(paths.workRoot, "_onbellek", "tts");
  }

  static async load(paths: V3Paths, log?: (s: string) => void): Promise<TtsService> {
    const voices = JSON.parse(await fs.readFile(path.join(paths.contentRoot, "voices.json"), "utf8")) as VoiceMap;
    const lexicon = JSON.parse(await fs.readFile(path.join(paths.contentRoot, "lexicon_tr.json"), "utf8")) as Lexicon;
    return new TtsService(paths, voices, lexicon, log);
  }

  private engine(id: TtsProviderId): TtsEngine {
    let e = this.engines.get(id);
    if (!e) {
      e = id === "chatterbox" ? new ChatterboxEngine(this.paths, this.log) : id === "kokoro" ? new KokoroEngine(this.paths, this.log) : id === "voxcpm" ? new VoxcpmEngine(this.paths, this.log) : new PiperEngine(this.paths);
      this.engines.set(id, e);
    }
    return e;
  }

  /** VoxCPM will read lines of some language in this run. */
  voxcpmActive(): boolean {
    return this.prefer.size > 0 && !this.voxcpmOff;
  }

  /** After a VoxCPM failure the whole run goes back to the voices' own engines (one engine per character). */
  async disableVoxcpm(): Promise<void> {
    this.voxcpmOff = true;
    await this.engines.get("voxcpm")?.close();
  }

  voice(voiceId: string): VoiceProfile {
    const v = this.voices.sesler[voiceId];
    if (!v) throw new TtsError("V3_VOICE_UNKNOWN", voiceId);
    return v;
  }

  speechText(text: string): string {
    return normalizeForSpeech(text, this.lexicon);
  }

  async synthesize(req: TtsLineRequest): Promise<TtsLineResult> {
    const voice = this.voice(req.voiceId);
    const language = req.language ?? "tr";
    const provider = req.provider ?? chooseEngine(voice, language, this.prefer, this.voxcpmOff);
    const engine = this.engine(provider);
    // Stage directions and SSML tags are never spoken raw; VoxCPM gets acting instructions and SSML rate scales tempo.
    const { speech: spoken, directions, speed: ssmlSpeed } = splitDirections(req.text);
    const speech = language === "tr" ? this.speechText(spoken) : normalizeEnglishForSpeech(spoken);
    const boost = this.voices.duygu_ayari[req.emotion] ?? 0;
    const speed = Math.round((req.speed ?? 1) * (ssmlSpeed ?? 1) * 1000) / 1000;
    const refHash = voice.referans && (provider === "chatterbox" || provider === "voxcpm") ? await fileHash(path.join(this.paths.voiceRefRoot, `${voice.referans}.wav`)) : "";
    const { cache: key, take } = lineKeys({ model: engine.model, speech, voice, provider, boost, speed, refHash, language, emotion: req.emotion, directions, ...(req.retake && req.retake > 0 ? { retake: req.retake } : {}) });
    const file = path.join(this.cacheDir, `${key}.wav`);
    if (existsSync(file)) {
      const stuck = stuckSeconds(await fs.readFile(file));
      if (stuck <= STUCK_MAX_S) return { file, duration: await audioDuration(this.paths, file), provider, cached: true, speechText: speech };
      // A broken clip kept from an earlier run is made again, never reused (it went into every retouch round).
      this.log(`  ⚠ önbellekteki ses bozuk (${stuck.toFixed(2)} sn takılı sinyal), yeniden üretiliyor: "${speech.slice(0, 60)}"`);
      await fs.rm(file, { force: true });
    }

    await fs.mkdir(this.cacheDir, { recursive: true });
    await fs.mkdir(this.paths.asciiTemp, { recursive: true });
    const raw = path.join(this.paths.asciiTemp, `tts-${key}-raw.wav`);
    const seed = parseInt(take.slice(0, 8), 16) % 1_000_000;
    const tmp = `${file}.tmp.wav`;
    let stuck = 0;
    // A take whose signal sticks is tried once more with other seeds; a second broken take fails the line (VoxCPM's
    // failure code sends the whole episode to the voices' own engines).
    for (const s of [seed, seed + 1000]) {
      await this.engine(provider).synthesizeRaw(speech, voice, boost, raw, s, language, req.emotion, directions);
      await postProcessLine(this.paths, raw, tmp, voice, speed);
      await fs.rm(raw, { force: true });
      stuck = stuckSeconds(await fs.readFile(tmp));
      if (stuck <= STUCK_MAX_S) {
        await fs.rename(tmp, file);
        return { file, duration: await audioDuration(this.paths, file), provider, cached: false, speechText: speech };
      }
      this.log(`  ⚠ ${provider} bozuk ses verdi (${stuck.toFixed(2)} sn takılı sinyal, tohum ${s}): "${speech.slice(0, 60)}"`);
      await fs.rm(tmp, { force: true });
    }
    throw new TtsError(provider === "voxcpm" ? "V3_VOXCPM_LINE" : "V3_TTS_BROKEN", `iki denemede de bozuk ses (${stuck.toFixed(2)} sn takılı sinyal)`);
  }

  async close(): Promise<void> {
    for (const e of this.engines.values()) await e.close();
  }
}

async function fileHash(file: string): Promise<string> {
  if (!existsSync(file)) return "missing";
  return createHash("sha256").update(await fs.readFile(file)).digest("hex").slice(0, 16);
}

/**
 * Cuts the owner's recording into the reference clips the voice map uses: two short ones for the Turkish characters
 * and `owner-uzun` (31 s) for the narrator, whose English came out word-perfect where the 11 s clip slurred a word.
 */
export async function prepareOwnerReferences(paths: V3Paths, source: string): Promise<string[]> {
  await fs.mkdir(paths.voiceRefRoot, { recursive: true });
  const clips: [string, number, number][] = [
    ["owner-a", 0.9, 12.4],
    ["owner-b", 13.1, 22.1],

    ["owner-uzun", 0.9, 31.7],
  ];
  const out: string[] = [];
  for (const [id, from, to] of clips) {
    const file = path.join(paths.voiceRefRoot, `${id}.wav`);
    await runChecked(paths.ffmpeg, ["-v", "error", "-y", "-ss", String(from), "-to", String(to), "-i", source, "-ac", "1", "-ar", "24000", "-af", "highpass=f=70,loudnorm=I=-20:TP=-2", "-c:a", "pcm_s16le", file]);
    out.push(file);
  }
  return out;
}
