import type { V3CastMember, V3Costume, V3Emotion, V3Extra, V3Garment } from "../../../src/lib/v3/render/RenderPlanTypes";
import { type PerformerState, STEP } from "./motion";
import { type Pose, REST_POSE, smootherstep, walkPose } from "./rig";

/** Garments that belong to formal military or imperial uniform formations rather than handed-down civilian clothes. */
const UNIFORM_GARMENTS: ReadonlySet<V3Garment> = new Set(["uniforma", "zirh", "yeniceri", "bizans"]);

/** Muted pre-industrial natural-dye accents used to mismatch handed-down second-hand layers on civilian extras. */
const SECOND_HAND_PATCHES: readonly string[] = ["#8b775c", "#74685a", "#8d7e66", "#6c7366", "#8c6d53", "#9b8c74", "#646d78", "#7d6352"];

function parseHex(c: string): [number, number, number] | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return undefined;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

/**
 * Weathers and fades a garment hex colour toward washed wool/linen (`wash` 0..1) and shifts brightness slightly
 * (`fade` -1..1), simulating sun-bleached, re-washed second-hand cloth.
 */
export function weatherClothHex(hex: string, wash: number, fade: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb;
  // Warm oatmeal-grey luma target so faded dyes settle toward unbleached wool/linen rather than cold digital grey.
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const targetR = luma * 0.92 + 18;
  const targetG = luma * 0.89 + 15;
  const targetB = luma * 0.82 + 12;
  const w = Math.max(0, Math.min(0.65, wash));
  const delta = Math.max(-26, Math.min(26, fade * 26));
  return toHex(r + (targetR - r) * w + delta, g + (targetG - g) * w + delta, b + (targetB - b) * w + delta);
}

/** Whether a crowd extra is a uniformed soldier/imperial guard whose kit must stay regiment-uniform. */
export function isUniformCrowdExtra(member: Pick<V3CastMember, "costume">, extra: Pick<V3Extra, "grip">): boolean {
  return Boolean(extra.grip) || UNIFORM_GARMENTS.has(member.costume.garment);
}

/**
 * Second-hand clothing variation for non-military crowd extras (Kostüm brain proposal, owner-approved 10 Dec 2026:
 * "add second-hand clothing logic to costumes — reflect historical prevalence of handed-down, worn, mismatched clothing
 * among commoners"). Army formations (`grip: true` or uniform/armour garments) stay identical; civilian crowds get
 * deterministic per-seed sun-faded washes and mismatched handed-down under-layers/belts so townsfolk and peasants do
 * not look like factory-new clones.
 */
export function secondHandColors(colors: V3Costume["colors"], seed: number): V3Costume["colors"] {
  const s = Math.abs(Math.trunc(seed));
  const wash = 0.16 + ((s % 29) / 28) * 0.32;
  const fade = (((s >> 4) % 21) - 10) / 10;
  const patch = SECOND_HAND_PATCHES[(s >> 8) % SECOND_HAND_PATCHES.length]!;
  const mismatchSecond = ((s >> 3) & 1) === 1;
  const mismatchTrim = ((s >> 5) & 1) === 1;
  return {
    main: weatherClothHex(colors.main, wash, fade),
    second: mismatchSecond ? weatherClothHex(patch, 0.15, -fade * 0.4) : weatherClothHex(colors.second, wash * 0.9, -fade * 0.5),
    inner: weatherClothHex(colors.inner, 0.25, (((s >> 7) % 11) - 5) / 10),
    trim: mismatchTrim ? weatherClothHex("#6e5842", 0.1, fade * 0.3) : weatherClothHex(colors.trim, 0.35, -0.2),
  };
}

/** Returns the extra's render cast member with handed-down second-hand garment variation applied when civilian. */
export function extraMember(member: V3CastMember, extra: Pick<V3Extra, "seed" | "grip">): V3CastMember {
  if (member.style !== "kukla" || isUniformCrowdExtra(member, extra)) return member;
  return {
    ...member,
    costume: {
      ...member.costume,
      colors: secondHandColors(member.costume.colors, extra.seed),
    },
  };
}

/**
 * Where a marching extra is at a frame, and its stride: a steady pace with short eases at both ends (the same feel as
 * an actor's walk). Off the stage it is no longer drawn.
 */
function marching(e: V3Extra, frame: number, fps: number): { x: number; walk?: { phase: number; run: boolean; amount: number } } {
  const m = e.move;
  if (!m || frame < m.start) return { x: e.x };
  if (frame >= m.end) return { x: m.toX };
  const u = (frame - m.start) / Math.max(1, m.end - m.start);
  const x = e.x + (m.toX - e.x) * u;
  const ease = fps * 0.3;
  const amount = smootherstep(Math.min(1, (frame - m.start) / ease)) * smootherstep(Math.min(1, (m.end - frame) / ease));
  return { x, walk: { phase: (Math.abs(x - e.x) / STEP) * Math.PI + (e.seed % 7), run: m.run, amount } };
}

/**
 * A crowd member's state for one frame, computed directly (no motion history: a crowd of forty must stay cheap).
 * Idle: a slow sway and breath; cheering: arms up, bouncing; scared: a cower and a tremble. Blinks are seeded per
 * extra so the crowd never blinks in step.
 */
/** Faces of a calm crowd, so copies of one costume do not look like clones (picked by each extra's seed). */
const CALM_FACES: readonly V3Emotion[] = ["notr", "notr", "kararli", "mutlu", "notr", "saskin", "kararli", "notr"];

/** How far into a cheer window a frame is (0 outside, easing up to 1 and back down at its ends). */
function cheering(e: V3Extra, frame: number, fps: number): number {
  for (const c of e.cheers ?? []) {
    if (frame < c.start || frame >= c.end) continue;
    const ease = fps * 0.25;
    return smootherstep(Math.min(1, (frame - c.start) / ease)) * smootherstep(Math.min(1, (c.end - frame) / ease));
  }
  return 0;
}

export function extraState(e: V3Extra, frame: number, fps: number): PerformerState {
  const t = frame / fps;
  const ph = ((e.seed % 1000) / 1000) * Math.PI * 2;
  const sway = Math.sin(t * 1.2 + ph);
  // Each extra stands a little differently: arms a few degrees apart, a slow weight shift at its own pace, an
  // occasional look around (owner, 22 Oct 2026: the legion stood like identical stiff copies).
  const armVar = ((e.seed >> 3) % 9) - 4;
  const hand = e.grip ? "yumruk" : "acik";
  let pose: Pose = {
    ...REST_POSE,
    lean: sway * 1.4 + Math.sin(t * 0.37 + ph * 2.3) * 1.2,
    headTilt: Math.sin(t * 0.9 + ph * 1.7) * 3.5 + (Math.sin(t * 0.21 + ph * 3.1) > 0.92 ? 6 : 0),
    bob: Math.sin(t * 2.1 + ph) * 1.5,
    armFront: [REST_POSE.armFront[0] + armVar, REST_POSE.armFront[1] + Math.abs(armVar)],
    armBack: [REST_POSE.armBack[0] - armVar / 2, REST_POSE.armBack[1]],
    handFront: hand,
    handBack: hand,
  };
  let emotion: V3Emotion = e.mood === "notr" ? CALM_FACES[e.seed % CALM_FACES.length]! : "notr";
  // A rallying cry: the crowd cheers for a moment, fists up, then settles back.
  const cheer = e.mood === "korkmus" ? 0 : cheering(e, frame, fps);
  if (cheer > 0 && e.mood !== "coskulu") {
    const wave = Math.sin(t * 7 + ph);
    const up: Pose = { ...pose, armFront: [150 + wave * 12, 14], armBack: [140 - wave * 10, 14], handFront: "yumruk", handBack: "yumruk", bob: -Math.abs(Math.sin(t * 6 + ph)) * 12 };
    pose = cheer >= 1 ? up : { ...pose, armFront: [pose.armFront[0] + (up.armFront[0] - pose.armFront[0]) * cheer, pose.armFront[1]], armBack: [pose.armBack[0] + (up.armBack[0] - pose.armBack[0]) * cheer, pose.armBack[1]], handFront: cheer > 0.5 ? "yumruk" : pose.handFront, handBack: cheer > 0.5 ? "yumruk" : pose.handBack, bob: up.bob * cheer };
    if (cheer > 0.3) emotion = "mutlu";
  }
  if (e.mood === "coskulu") {
    const wave = Math.sin(t * 7 + ph);
    pose = { ...pose, armFront: [155 + wave * 10, 12], armBack: [150 - wave * 10, 12], handFront: "yumruk", handBack: "yumruk", bob: -Math.abs(Math.sin(t * 5.5 + ph)) * 12 };
    emotion = "mutlu";
  } else if (e.mood === "korkmus") {
    pose = { ...pose, lean: -6 + Math.sin(t * 22 + ph) * 1.2, armFront: [40, 70], armBack: [40, 70], squash: 0.97 };
    emotion = "korkmus";
  }
  // On the march: legs and arms swing, the body leans into the step and faces where it goes.
  const go = marching(e, frame, fps);
  let facing = e.facing;
  if (go.walk) {
    pose = walkPose(pose, go.walk.phase, go.walk.run, go.walk.amount);
    facing = e.move!.toX >= e.x ? "right" : "left";
  }
  // A blink of four frames every 3–5 seconds.
  const period = Math.round(fps * (3 + (e.seed % 200) / 100));
  const k = (frame + (e.seed % period)) % period;
  const mirror = facing === "right" ? 1 : -1;
  return {
    visible: go.x > -0.2 && go.x < 1.2,
    x: go.x,
    facing,
    mirror,
    pose,
    emotion,
    brows: { from: emotion, to: emotion, mix: 1 },
    viseme: e.mood === "coskulu" ? "D" : "X",
    eyesClosed: k < 4 ? [0.5, 1, 1, 0.5][k]! : 0,
    effects: [],
    seated: false,
  };
}
