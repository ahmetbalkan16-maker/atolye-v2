/**
 * V3 smoke: the five render faults seen in the tulip Short of 4 Dec 2026 (1080x1920, "How Did One Tulip Cost More Than a
 * House?") and the checks that now catch them. Offline, no render, no model. Run: npx tsx scripts/smoke-v3-render-faults.ts
 *  1. the opening question was printed twice (ShotView's band and Episode's OpeningQuestion) in the first 2.6 s;
 *  2. a strength card's name and number printed over each other ("SEMPER AUGUSTUS, 110,000 guilders");
 *  3. the scene's dim under an info card let the Short's question, the characters and a name tag show through;
 *  4. clouds and the sun cut flat by the frame's top edge once the camera pushed in;
 *  5. two characters blocked at the same x (Maria's red skirt under Adriaan's green coat), read as a costume flip.
 */
import assert from "node:assert/strict";
import { placeScene } from "../src/lib/v3/director/Director";
import type { EpisodeScene } from "../src/lib/v3/episode/EpisodeTypes";
import { blockingLayoutFaults, cutSides, layoutFaults } from "../src/lib/v3/council/LayoutCheck";
import type { V3LayoutBox, V3RenderPlan } from "../src/lib/v3/render/RenderPlanTypes";
import { freeStageX } from "../src/lib/v3/script/ClosingLine";
import { CARD_DIM_MIN_ALPHA, sceneDimGround } from "../remotion-v3/src/scene/CardBackdrop";
import { strengthRow } from "../remotion-v3/src/scene/chartLayout";
import { skyEdgeFade } from "../remotion-v3/src/scene/DrawnSet";
import { openingQuestionSpans, questionBandShown } from "../remotion-v3/src/scene/questionLayout";

let scenarios = 0;
function scenario(name: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
  console.log(`PASS: ${name}`);
}

const box = (tur: V3LayoutBox["tur"], ad: string, x: number, y: number, w: number, h: number): V3LayoutBox => ({ tur, ad, x, y, w, h });

scenario("1 a question band and the opening question never own the same frame", () => {
  // The tulip Short: a 16:9 stage lying across 1080x1920 leaves a 656 px band above it, where ShotView writes the question.
  assert.equal(questionBandShown(1920, 1080, 1080, 1920), true, "assert.equal(questionBandShown(1920, 1080, 1080, 1920), true)");
  // A tall map fills the frame: no band, the opening question is the only writer.
  assert.equal(questionBandShown(1080, 1920, 1080, 1920), false, "assert.equal(questionBandShown(1080, 1920, 1080, 1920), false)");
  const shot = (id: string, start: number, duration: number, stage?: { width: number; height: number }) => ({ id, start, duration, ...(stage ? { stage } : {}) });
  const plan = (shots: ReturnType<typeof shot>[]) => ({ width: 1080, height: 1920, stage: { width: 1920, height: 1080 }, shots }) as unknown as Pick<V3RenderPlan, "shots" | "width" | "height" | "stage">;
  const END = 108;
  assert.deepEqual(openingQuestionSpans(plan([shot("s1", 0, 300), shot("s2", 300, 300)]), END), [], "every shot has the band: no second title layer");
  assert.deepEqual(
    openingQuestionSpans(plan([shot("map", 0, 60, { width: 1080, height: 1920 }), shot("s2", 60, 300), shot("map2", 360, 90, { width: 1080, height: 1920 })]), END),
    [{ from: 0, to: 60 }],
    "only the bandless shot inside the first 3.6 s is covered, cut at its own end; one past the 3.6 s is not",
  );
  assert.deepEqual(openingQuestionSpans(plan([shot("map", 0, 300, { width: 1080, height: 1920 })]), END), [{ from: 0, to: END }], "a bandless shot is covered until the question fades");
});

scenario("2 a strength row's name and number never meet (tulip Short: 86 px over each other)", () => {
  // Measured in that render at 54 / 64 px: the name 527 px, the number 379 px, in a 1080 * 0.76 row.
  const full = 1080 * 0.76;
  const row = strengthRow("SEMPER AUGUSTUS, 1637", "10,000 guilders", full, 1);
  assert.equal(row.stacked, false, "assert.equal(row.stacked, false)");
  assert.ok(row.labelSize < 54 && row.countSize < 64, "both shrunk to fit side by side");
  const labelPx = 527 * (row.labelSize / 54);
  const countPx = 379 * (row.countSize / 64);
  assert.ok(labelPx + countPx + 20 < full, `name ${labelPx} + number ${countPx} fit in ${full}`);
  // A row that fits keeps its sizes (the Cannae Short's rows look as they did).
  assert.deepEqual(strengthRow("Rome", "86,000", 1920 * 0.76, 1), { labelSize: 54, countSize: 64, stacked: false }, "assert.deepEqual(strengthRow(\"Rome\", \"86,000\", 1920 * 0.76, 1), { labelSize: 54, countSize: 64, stacked: false })");
  // A row too long even shrunk puts the number on its own line, each text inside the row.
  const long = strengthRow("THE ARMY OF THE GRAND ALLIANCE OF EUROPE", "1,250,000 soldiers under arms", full, 1);
  assert.equal(long.stacked, true, "assert.equal(long.stacked, true)");
  assert.ok("THE ARMY OF THE GRAND ALLIANCE OF EUROPE".length * long.labelSize * 0.5 <= full + 1 && "1,250,000 soldiers under arms".length * long.countSize * 0.5 <= full + 1, "assert.ok(\"THE ARMY OF THE GRAND ALLIANCE OF EUROPE\".length * long.labelSize * 0.5 <= full + 1 && \"1,250,000 soldiers under arms\".length * long.countSize * 0.5 <= full + 1)");
});

scenario("2b the layout check judges a card's boxes against each other (the check skipped the frame while a card was up)", () => {
  const file = (kareler: { kare: number; ogeler: V3LayoutBox[] }[]) => ({ fps: 30, width: 1080, height: 1920, every: 15, kareler });
  const frame = (kare: number) => ({
    kare,
    ogeler: [box("kart", "SEMPER AUGUSTUS, 1637", 130, 1033, 527, 54), box("kart", "10,000 guilders", 571, 1025, 379, 65), box("baslik", "soru", 65, 201, 950, 280)],
  });
  const faults = layoutFaults(file([frame(0), frame(15), frame(30)]));
  assert.equal(faults.length, 1, "assert.equal(faults.length, 1)");
  assert.equal(faults[0]!.tur, "ustuste", "assert.equal(faults[0]!.tur, \"ustuste\")");
  assert.ok(faults[0]!.ayrinti.includes("SEMPER AUGUSTUS, 1637") && faults[0]!.ayrinti.includes("10,000 guilders"), faults[0]!.ayrinti);
  // The same two texts side by side are clean; the title under the card is still not judged.
  const clean = (kare: number) => ({ kare, ogeler: [box("kart", "SEMPER AUGUSTUS, 1637", 130, 1033, 390, 40), box("kart", "10,000 guilders", 600, 1030, 280, 48), box("baslik", "soru", 65, 1030, 950, 280)] });
  assert.deepEqual(layoutFaults(file([clean(0), clean(15), clean(30)])), [], "assert.deepEqual(layoutFaults(file([clean(0), clean(15), clean(30)])), [])");
  assert.deepEqual(cutSides(box("kart", "x", 0, 0, 10, 10), 1080, 1920), {}, "assert.deepEqual(cutSides(box(\"kart\", \"x\", 0, 0, 10, 10), 1080, 1920), {})");
});

scenario("2c two title layers on one frame stay a measured fault", () => {
  const two = (kare: number) => ({ kare, ogeler: [box("baslik", "soru", 65, 201, 950, 280), box("baslik", "acilis-soru", 54, 239, 972, 289)] });
  const faults = layoutFaults({ fps: 30, width: 1080, height: 1920, every: 15, kareler: [two(0), two(15), two(30)] });
  assert.equal(faults.length, 1, "assert.equal(faults.length, 1)");
  assert.ok(faults[0]!.ayrinti.includes("soru") && faults[0]!.ayrinti.includes("acilis-soru"), "assert.ok(faults[0]!.ayrinti.includes(\"soru\") && faults[0]!.ayrinti.includes(\"acilis-soru\"))");
});

scenario("3 the scene's dim under an info card hides what is behind it", () => {
  const alphas = [...sceneDimGround().matchAll(/rgba\([^)]*,\s*([0-9.]+)\)/g)].map((m) => Number(m[1]));
  assert.equal(alphas.length, 2, sceneDimGround());
  for (const a of alphas) assert.ok(a >= CARD_DIM_MIN_ALPHA, `dim stop ${a} is under ${CARD_DIM_MIN_ALPHA} (the tulip Short had 0.72 at the middle)`);
});

scenario("4 a cloud or the sun is never cut flat by the camera's top edge", () => {
  assert.equal(skyEdgeFade(120, 0), 1, "a cloud wholly in view is drawn whole");
  assert.equal(skyEdgeFade(-30, 0), 0, "a cloud cut by the stage's own top edge is not drawn");
  // The closing garden: zoom 1.62 on cy 0.58 shows the set from y = 0.58 * 1080 - 540 / 1.49 = 264 down.
  const skyTop = 0.58 * 1080 - 540 / 1.49;
  assert.equal(skyEdgeFade(0.08 * 1080 - 0.33 * 380, skyTop), 0, "the cloud at 8 % of the height, 380 wide, would show as a flat half ellipse");
  assert.equal(skyEdgeFade(skyTop + 200, skyTop), 1, "assert.equal(skyEdgeFade(skyTop + 200, skyTop), 1)");
  // Continuous: a moving camera never pops a cloud in or out.
  let last = skyEdgeFade(skyTop, skyTop);
  for (let top = skyTop; top < skyTop + 80; top += 2) {
    const v = skyEdgeFade(top, skyTop);
    assert.ok(v >= last && v - last <= 0.05, "monotone, small steps");
    last = v;
  }
});

scenario("5 two characters never share a spot: the closing speaker's place and the Director's blocking", () => {
  assert.equal(freeStageX([]), 0.5, "an empty stage keeps the centre (unchanged behaviour)");
  assert.equal(freeStageX([0.5]), 0.73, "Maria at 0.5 is not stood on");
  assert.equal(freeStageX([0.5, 0.73]), 0.27, "assert.equal(freeStageX([0.5, 0.73]), 0.27)");
  const scene = { id: "s7-kapanis", sahne_duzeni: [{ karakter: "madam", x: 0.5, yon: "sag" }, { karakter: "hortulanus", x: 0.5 }], satirlar: [{ karakter: "hortulanus", metin: "Will tulips make a comeback?", duygu: "mutlu" }] } as unknown as EpisodeScene;
  const slots = placeScene(scene, new Set(["madam", "hortulanus"]));
  const m = slots.get("madam")!;
  const a = slots.get("hortulanus")!;
  assert.equal(m.x, 0.5, "the earlier one keeps its place");
  assert.ok(Math.abs(m.x - a.x) > 0.12, `Adriaan at ${a.x} is clear of Maria at ${m.x}`);
  assert.equal(m.facing, "right", "an explicit facing is kept");
  assert.equal(a.facing, a.x < 0.5 ? "right" : "left", "a derived facing follows the new place");
  // A mount's rider and a seated figure legitimately share a spot with another: left alone.
  const ride = { id: "r", sahne_duzeni: [{ karakter: "madam", x: 0.5 }, { karakter: "hortulanus", x: 0.5, oturuyor: true }], satirlar: [] } as unknown as EpisodeScene;
  assert.equal(placeScene(ride, new Set(["madam", "hortulanus"])).get("hortulanus")!.x, 0.5, "assert.equal(placeScene(ride, new Set([\"madam\", \"hortulanus\"])).get(\"hortulanus\")!.x, 0.5)");
});

scenario("6 text over text in the hook, or lasting, keeps the video off YouTube; a cut edge or a blink does not", () => {
  // The tulip Short (4 Dec 2026): the question title drawn twice from 0 to 2.6 s was a measured fault, but delivered.
  const hook = { tur: "ustuste" as const, from: 0.5, to: 2.6, ayrinti: "soru / acilis-soru" };
  const lasting = { tur: "ustuste" as const, from: 20, to: 22, ayrinti: "card name / number" };
  const blink = { tur: "ustuste" as const, from: 30, to: 30.8, ayrinti: "blink" };
  const edge = { tur: "kenar" as const, from: 0, to: 5, ayrinti: "cut box" };
  assert.deepEqual(blockingLayoutFaults([hook, lasting, blink, edge]), [hook, lasting], "assert.deepEqual(blockingLayoutFaults([hook, lasting, blink, edge]), [hook, lasting])");
  assert.deepEqual(blockingLayoutFaults([blink, edge]), [], "assert.deepEqual(blockingLayoutFaults([blink, edge]), [])");
});

console.log(`PASS (${scenarios} scenarios)`);
