import { type MusicMood, normalizeMusicMood } from "../../audio/music/MusicLibrary";
import { SCENE_MOODS, type SceneMood } from "../episode/EpisodeTypes";

/**
 * Beat-synchronised shot planning helpers (Ses brain proposal, 20261208T113440-ses-213: "Integrate beat sync into shot
 * planning — align visual cuts with the rhythm of the music").
 *
 * Pure and dependency-free (no fs/child_process), so both the Director (before audio mix) and audio analysis tests can
 * use the same beat grid. Dialogue timing remains the authority; only flexible visual tempo beats and opening/closing
 * camera cuts snap to the nearest musical beat inside their safe hold/gap window.
 */
export interface BeatGrid {
  readonly bpm: number;
  /** Offset of the first downbeat in seconds (default 0). */
  readonly phaseS?: number;
}

/** Natural underscore tempo per music bucket, matching MusicComposer's mood styles. */
export const MOOD_BPM: Readonly<Record<MusicMood, number>> = {
  epic: 120,
  comedic: 116,
  tense: 100,
  dramatic: 92,
  historical: 84,
  calm: 72,
};

const SCENE_TO_MUSIC: Readonly<Record<SceneMood, MusicMood>> = {
  gerilim: "tense",
  komik: "comedic",
  huzun: "calm",
  zafer: "epic",
  gizem: "tense",
  merak: "historical",
};

const foldMood = (text: string): string => text.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Resolves a scene's music mood and returns its nominal beat grid. */
export function sceneBeatGrid(scene: { readonly duygu?: SceneMood; readonly muzik_ruh_hali?: string }): BeatGrid {
  const free = foldMood(scene.muzik_ruh_hali ?? "").trim();
  if (free) {
    const hit = SCENE_MOODS.find((m) => free.includes(m));
    if (hit) return { bpm: MOOD_BPM[SCENE_TO_MUSIC[hit]], phaseS: 0 };
    const mood = normalizeMusicMood(free);
    if (mood !== "dramatic" || /dramat|emotional|duygusal|cinematic|sinematik|orchestr|orkestra/.test(free)) {
      return { bpm: MOOD_BPM[mood], phaseS: 0 };
    }
  }
  const mood = scene.duygu ? SCENE_TO_MUSIC[scene.duygu] : normalizeMusicMood(scene.muzik_ruh_hali);
  return { bpm: MOOD_BPM[mood], phaseS: 0 };
}

/**
 * Snaps `idealFrame` to the nearest musical beat inside `[bounds.min, bounds.max]`. When the safe window is too narrow
 * to contain any beat (or `min > max`), `idealFrame` is returned unchanged so minimum shot holds and maximum tempo gaps
 * are never violated.
 */
export function snapFrameToBeat(idealFrame: number, fps: number, grid: BeatGrid, bounds: { readonly min: number; readonly max: number }): number {
  if (bounds.min > bounds.max || fps <= 0) return idealFrame;
  const bpm = Math.max(40, Math.min(200, grid.bpm));
  const step = (60 / bpm) * fps;
  const phase = (grid.phaseS ?? 0) * fps;
  const kMin = Math.ceil((bounds.min - phase) / step);
  const kMax = Math.floor((bounds.max - phase) / step);
  if (kMin > kMax) return idealFrame;
  let best = idealFrame;
  let bestDist = Infinity;
  for (let k = kMin; k <= kMax; k++) {
    const candidate = Math.round(phase + k * step);
    if (candidate < bounds.min || candidate > bounds.max) continue;
    const dist = Math.abs(candidate - idealFrame);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return bestDist < Infinity ? best : idealFrame;
}

/**
 * Estimates a music track's BPM (68..148 BPM) and first-beat phase from mono PCM samples via positive onset-energy
 * autocorrelation. Falls back to `{ bpm: 96, phaseS: 0 }` on silence or clips under 2 seconds.
 */
export function detectBeatGrid(samples: Float32Array, sampleRate: number): BeatGrid {
  if (sampleRate <= 0 || samples.length < sampleRate * 2) return { bpm: 96, phaseS: 0 };
  const hop = Math.max(1, Math.round(sampleRate / 100)); // ~10 ms frames
  const envRate = sampleRate / hop;
  const n = Math.min(3_000, Math.floor(samples.length / hop)); // analyse up to 30 s
  const env = new Float32Array(n);
  let prevE = 0;
  let maxOnset = 0;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const base = i * hop;
    for (let j = 0; j < hop; j++) {
      const s = samples[base + j]!;
      sum += s * s;
    }
    const e = Math.sqrt(sum / hop);
    const onset = Math.max(0, e - prevE);
    env[i] = onset;
    if (onset > maxOnset) maxOnset = onset;
    prevE = e;
  }
  if (maxOnset < 1e-4) return { bpm: 96, phaseS: 0 };
  const minLag = Math.max(2, Math.round((60 / 148) * envRate));
  const maxLag = Math.min(Math.floor(n / 2), Math.round((60 / 68) * envRate));
  let bestLag = Math.round((60 / 96) * envRate);
  let bestScore = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let acc = 0;
    const count = n - lag;
    for (let i = 0; i < count; i++) acc += env[i]! * env[i + lag]!;
    const score = acc / Math.max(1, count);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  const bpm = Math.round((60 * envRate) / bestLag);
  let bestPhase = 0;
  let bestPhaseSum = -1;
  for (let p = 0; p < bestLag; p++) {
    let sum = 0;
    for (let i = p; i < n; i += bestLag) sum += env[i]!;
    if (sum > bestPhaseSum) {
      bestPhaseSum = sum;
      bestPhase = p;
    }
  }
  return { bpm, phaseS: Math.round((bestPhase / envRate) * 1000) / 1000 };
}
