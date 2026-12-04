import type { V3RenderPlan } from "../../../src/lib/v3/render/RenderPlanTypes";

/**
 * Which layer writes a native vertical Short's question (owner, 23 and 26 Nov 2026). Two layers can: ShotView's
 * `QuestionBand` (kept on screen for the whole shot, in the empty band a 16:9 stage leaves above itself) and Episode's
 * `OpeningQuestion` (the first 3.6 s over a shot with no such band: a tall map or a full-height stage). Drawing both
 * printed the question twice, a few px apart, over the first 2.6 s of the tulip Short (4 Dec 2026): exactly one layer may
 * own a frame, and this file is the only place that decides which. Pure, so the smoke test checks it without Remotion.
 */

/** The band above a placed stage is written in only when it is taller than this share of the frame. */
export const QUESTION_BAND_MIN_SHARE = 0.12;

/** The frame a stage of W×H is fitted into (whole, centred): its scale and the empty bands left and above/below it. */
export function wholeFit(W: number, H: number, OW: number, OH: number): { fit: number; offX: number; offY: number; placed: boolean } {
  const fit = Math.min(OW / W, OH / H);
  const offX = (OW - W * fit) / 2;
  const offY = (OH - H * fit) / 2;
  return { fit, offX, offY, placed: Math.abs(fit - 1) > 1e-6 || Math.abs(offX) > 0.5 || Math.abs(offY) > 0.5 };
}

/** Whether ShotView writes the question in the band above a whole stage of W×H placed in an OW×OH frame. */
export function questionBandShown(W: number, H: number, OW: number, OH: number): boolean {
  const f = wholeFit(W, H, OW, OH);
  return f.placed && f.offY > OH * QUESTION_BAND_MIN_SHARE;
}

/**
 * The frame spans in which OpeningQuestion draws: each shot whose stage has no question band, cut at `endFrame`.
 * A shot that has the band writes the question itself (QuestionBand), so no span covers it.
 */
export function openingQuestionSpans(plan: Pick<V3RenderPlan, "shots" | "width" | "height" | "stage">, endFrame: number): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = [];
  for (const shot of plan.shots) {
    const W = shot.stage?.width ?? plan.stage?.width ?? plan.width;
    const H = shot.stage?.height ?? plan.stage?.height ?? plan.height;
    const from = shot.start;
    const to = Math.min(shot.start + shot.duration, endFrame);
    if (to > from && !questionBandShown(W, H, plan.width, plan.height)) spans.push({ from, to });
  }
  return spans;
}
