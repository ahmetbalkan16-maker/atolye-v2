import type { Episode } from "../episode/EpisodeTypes";
import type { V3Viseme } from "../render/RenderPlanTypes";

/** Seconds, measured on the real synthesized audio: the voice track is the timing authority. */
export interface LineAudio {
  readonly file: string;
  readonly duration: number;
  /** Mouth shapes relative to the line start. */
  readonly visemes: readonly { readonly t: number; readonly v: V3Viseme }[];
  /** Word timings relative to the line start (whisper.cpp, or proportional fallback). */
  readonly words: readonly { readonly text: string; readonly start: number; readonly end: number }[];
  readonly lipSync: "rhubarb" | "rms";
}

export interface LineTiming extends LineAudio {
  readonly sceneIndex: number;
  readonly lineIndex: number;
  readonly speaker: string;
  readonly start: number;
  readonly end: number;
}

export interface SceneTiming {
  readonly sceneIndex: number;
  readonly start: number;
  readonly end: number;
}

export interface EpisodeTimeline {
  readonly lines: readonly LineTiming[];
  readonly scenes: readonly SceneTiming[];
  readonly duration: number;
  /** Seconds of title cover before the first scene (0 = none). */
  readonly intro?: number;
}

export interface TimelineOptions {
  /** Silence before the first line of a scene. */
  readonly sceneLead: number;
  /** Silence after the last line of a scene. */
  readonly sceneTail: number;
  /** Gap when the speaker changes (a reply). */
  readonly replyGap: number;
  /** Gap between two lines of the same speaker. */
  readonly sameSpeakerGap: number;
  /** Title cover before the first scene, seconds (the owner's opening cover; 0 = none). */
  readonly introS?: number;
  /** The least pause a listener hears before a punchline, measured on the words (see punchlineGap; 0/absent = off). */
  readonly punchlineBeatS?: number;
  /** Meaningful micro-edit silence after a dramatic character reaction act on the previous line (0/absent = off). */
  readonly reactionBeatS?: number;
}

export const DEFAULT_TIMELINE: TimelineOptions = { sceneLead: 0.3, sceneTail: 0.45, replyGap: 0.28, sameSpeakerGap: 0.16, punchlineBeatS: 0.55, reactionBeatS: 0.44 };

/**
 * Quiet inside a take before its first word and after its last one (whisper's word timings; none known = 0). The gap
 * between two takes is not what a listener hears: each take keeps its own breath at both ends.
 */
export function edgeSilence(a: LineAudio): { readonly lead: number; readonly tail: number } {
  const first = a.words[0];
  const last = a.words[a.words.length - 1];
  if (!first || !last) return { lead: 0, tail: 0 };
  const clamp = (s: number) => Math.min(Math.max(0, s), a.duration);
  return { lead: clamp(first.start), tail: clamp(a.duration - last.end) };
}

/**
 * The gap to leave before a punchline so the heard pause (the previous take's tail + the gap + this take's lead) is at
 * least `beatS` (Mizah brain's proposal, owner-approved 4 Dec 2026: measure the phonetic pauses for comic timing — a
 * joke landing straight on the setup's last word falls flat). Never shorter than the usual `gap`.
 */
export function punchlineGap(prev: LineAudio, next: LineAudio, gap: number, beatS: number): number {
  return Math.max(gap, beatS - edgeSilence(prev).tail - edgeSilence(next).lead);
}

/** A line the writer marked as a joke's punchline: its speech bubble in a comic scene. */
function isPunchline(scene: Episode["sahneler"][number], line: Episode["sahneler"][number]["satirlar"][number]): boolean {
  return scene.duygu === "komik" && Boolean(line.balon?.trim());
}

/**
 * Whether a line triggers a visible listener reaction on stage (`oyun` on another character with shock, fear or an
 * exclamation/question mark — Kurgu brain micro-edit timing proposal, owner-approved 9 Dec 2026): leaving a measured
 * `reactionBeatS` breath after the line lets the reaction register before the next speaker cuts in.
 */
export function hasReactionAct(line: Episode["sahneler"][number]["satirlar"][number]): boolean {
  return Boolean(
    line.oyun?.some(
      (a) =>
        a.karakter !== line.karakter &&
        (a.efekt === "unlem" || a.efekt === "soru" || a.jest === "sasir" || a.duygu === "saskin" || a.duygu === "korkmus"),
    ),
  );
}

/** Lays every line end to end with natural 150–400 ms gaps (longer before a punchline or after a character reaction). `audio[s][l]` is scene s, line l. */
export function buildTimeline(episode: Episode, audio: readonly (readonly LineAudio[])[], opts: TimelineOptions = DEFAULT_TIMELINE): EpisodeTimeline {
  const lines: LineTiming[] = [];
  const scenes: SceneTiming[] = [];
  const intro = Math.max(0, opts.introS ?? 0);
  let t = intro;
  episode.sahneler.forEach((scene, si) => {
    const sceneStart = t;
    t += opts.sceneLead;
    let prevSpeaker: string | undefined;
    scene.satirlar.forEach((line, li) => {
      const a = audio[si]?.[li];
      if (!a) throw new Error(`TIMELINE_AUDIO_MISSING: sahne ${scene.id} satır ${li}`);
      if (prevSpeaker !== undefined) {
        const gap = prevSpeaker === line.karakter ? opts.sameSpeakerGap : opts.replyGap;
        const prev = audio[si]![li - 1]!;
        const prevLine = scene.satirlar[li - 1]!;
        const punchBeat = opts.punchlineBeatS && isPunchline(scene, line) ? opts.punchlineBeatS : 0;
        const reactBeat = opts.reactionBeatS && hasReactionAct(prevLine) ? opts.reactionBeatS : 0;
        const beatS = Math.max(punchBeat, reactBeat);
        t += beatS > 0 ? punchlineGap(prev, a, gap, beatS) : gap;
      }
      lines.push({ ...a, sceneIndex: si, lineIndex: li, speaker: line.karakter, start: t, end: t + a.duration });
      t += a.duration;
      prevSpeaker = line.karakter;
    });
    t += opts.sceneTail;
    scenes.push({ sceneIndex: si, start: sceneStart, end: t });
  });
  return { lines, scenes, duration: t, ...(intro ? { intro } : {}) };
}

/** The tightest a fitted timeline's pauses get, as a share of their own length: below it the lines run together. */
export const MIN_PAUSE_SHARE = 0.4;

/**
 * buildTimeline with its pauses tightened just enough that it ends by `maxS` (a Short's ceiling: past 180 s YouTube
 * no longer shows it as a Short). The script's top length (405 words for 180 s, ScriptEngine's band) is ≤ 179 s only at
 * the slowest measured pace with pauses, 2.26 words/s; a slower voice or more, shorter lines — a reply gap each — ran
 * past it with nothing but a warning. Never tighter than MIN_PAUSE_SHARE; a timeline already in time is unchanged.
 */
export function fitTimeline(episode: Episode, audio: readonly (readonly LineAudio[])[], opts: TimelineOptions, maxS: number): EpisodeTimeline {
  const timeline = buildTimeline(episode, audio, opts);
  if (timeline.duration <= maxS) return timeline;
  const speech = timeline.lines.reduce((a, l) => a + (l.end - l.start), 0);
  const pauses = timeline.duration - (timeline.intro ?? 0) - speech;
  if (pauses <= 0) return timeline;
  const k = Math.max(MIN_PAUSE_SHARE, 1 - (timeline.duration - maxS) / pauses);
  return buildTimeline(episode, audio, {
    ...opts,
    sceneLead: opts.sceneLead * k,
    sceneTail: opts.sceneTail * k,
    replyGap: opts.replyGap * k,
    sameSpeakerGap: opts.sameSpeakerGap * k,
    ...(opts.punchlineBeatS ? { punchlineBeatS: opts.punchlineBeatS * k } : {}),
    ...(opts.reactionBeatS ? { reactionBeatS: opts.reactionBeatS * k } : {}),
  });
}
