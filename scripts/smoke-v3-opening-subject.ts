/**
 * V3 smoke: the Short opening checks (council/OpeningSubject, PixelCheck's flat bottom band) and their QC rows — the
 * question's object on screen and a filled frame in the first 3 s (owner, 7 Dec 2026, the tulip Short `Z0oFADeqBvI`).
 * Pure: no network, no ffmpeg, no model.
 * Run: npx tsx scripts/smoke-v3-opening-subject.ts
 */
import assert from "node:assert/strict";
import { emptyBottomCheck, flatBottomShare, FLAT_BOTTOM_SHARE } from "../src/lib/v3/council/PixelCheck";
import { openingSubjectCheck, openingSubjectPicture, sameWord, titleSubjectWords, type PictureCandidate } from "../src/lib/v3/council/OpeningSubject";
import { qcRowCheck } from "../src/lib/v3/council/QualityGate";
import type { V3RenderPlan } from "../src/lib/v3/render/RenderPlanTypes";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
}

type PlanShape = Pick<V3RenderPlan, "fps" | "shots">;

/** One shot of a plan with everything the check reads; the fields it does not read stay empty. */
const shot = (extra: Record<string, unknown> = {}) => ({
  start: 0,
  duration: 300,
  background: { src: "", kind: "drawn" },
  performers: [],
  props: [],
  camera: [],
  shakes: [],
  titleCards: [],
  mapArrows: [],
  transitionIn: "kes",
  dramatized: false,
  ...extra,
});
const planOf = (shots: readonly unknown[], fps = 30): PlanShape => ({ fps, shots } as unknown as PlanShape);
const kenBurns = { fromZoom: 1, toZoom: 1.1, fromX: 0, toX: 0 };
const insert = (src: string, start = 0) => ({ src, start, end: start + 60, kenBurns });

const TITLE = "How Did One Tulip Cost More Than a House?";
const STALINGRAD = "Why Couldn't 290,000 Axis Troops Escape Stalingrad?";
const describe = (known: Readonly<Record<string, string>>) => (src: string) => known[src] ?? "";

async function main() {
  await scenario("the title's content words: stop words and hashtags dropped", () => {
    assert.deepEqual(titleSubjectWords("How Did One Tulip Cost More Than a House? #shorts"), ["tulip", "house"], "assert.deepEqual(titleSubjectWords(\"How Did One Tulip Cost More Than a House? #shorts\"), [\"tulip\", \"house\"])");
    assert.deepEqual(titleSubjectWords(STALINGRAD), ["axis", "troops", "escape", "stalingrad"], "assert.deepEqual(titleSubjectWords(STALINGRAD), [\"axis\", \"troops\", \"escape\", \"stalingrad\"])");
    assert.deepEqual(titleSubjectWords("Tulip #shorts House #history"), ["tulip", "house"], "assert.deepEqual(titleSubjectWords(\"Tulip #shorts House #history\"), [\"tulip\", \"house\"])");
  });

  await scenario("sameWord: plurals meet, unrelated words do not", () => {
    assert.equal(sameWord("houses", "house"), true, "assert.equal(sameWord(\"houses\", \"house\"), true)");
    assert.equal(sameWord("house", "houses"), true, "assert.equal(sameWord(\"house\", \"houses\"), true)");
    assert.equal(sameWord("spaniards", "spaniard"), true, "assert.equal(sameWord(\"spaniards\", \"spaniard\"), true)");
    assert.equal(sameWord("tulips", "tulip"), true, "assert.equal(sameWord(\"tulips\", \"tulip\"), true)");
    assert.equal(sameWord("axis", "axes"), false, "assert.equal(sameWord(\"axis\", \"axes\"), false)");
    assert.equal(sameWord("tulip", "house"), false, "assert.equal(sameWord(\"tulip\", \"house\"), false)");
    // A short name meets the archive's long one (7 Dec 2026: "fridges" in the title, "Refrigerator" in the Commons file).
    assert.equal(sameWord("fridges", "refrigerator"), true, "assert.equal(sameWord(\"fridges\", \"refrigerator\"), true)");
    assert.equal(sameWord("refrigerators", "fridge"), true, "assert.equal(sameWord(\"refrigerators\", \"fridge\"), true)");
    assert.equal(sameWord("telephone", "phones"), true, "assert.equal(sameWord(\"telephone\", \"phones\"), true)");
    assert.equal(sameWord("fridge", "phone"), false, "assert.equal(sameWord(\"fridge\", \"phone\"), false)");
  });

  await scenario("a drawn set and a card outside the words fail the tulip opening", () => {
    const plan = planOf([
      shot({
        start: 0,
        inserts: [insert("houses.jpg", 150)],
        titleCards: [{ text: "Amsterdam, Dutch Republic", start: 70, end: 140, style: "yer_tarih" }],
      }),
      shot({ start: 199, inserts: [insert("houses.jpg")] }),
    ]);
    const r = openingSubjectCheck({ title: TITLE, plan, describe: describe({ "houses.jpg": "canal houses in Amsterdam" }) });
    assert.equal(r.ok, false, "assert.equal(r.ok, false)");
    assert.deepEqual(r.words, ["tulip", "house"], "assert.deepEqual(r.words, [\"tulip\", \"house\"])");
    assert.deepEqual(r.shown, [], "assert.deepEqual(r.shown, [])");
    assert.ok(r.text.startsWith("Açılış konusu:"), r.text);
    assert.ok(r.text.includes("tulip") && r.text.includes("house"), r.text);
  });

  await scenario("a picture of the subject on the first line passes", () => {
    const plan = planOf([shot({ start: 0, inserts: [insert("tulip.jpg")] })]);
    const r = openingSubjectCheck({ title: TITLE, plan, describe: describe({ "tulip.jpg": "Semper Augustus tulip drawing" }) });
    assert.equal(r.ok, true, "assert.equal(r.ok, true)");
    assert.deepEqual(r.shown.map((s) => [s.word, s.where, s.atS]), [["tulip", "resim", 0]], "assert.deepEqual(r.shown.map((s) => [s.word, s.where, s.atS]), [[\"tulip\", \"resim\", 0]])");
    assert.equal(r.text, 'Açılış konusu: "tulip" 0.0 sn\'de resimde görünüyor (ilk 3 sn)', "assert.equal(r.text, 'Açılış konusu: \"tulip\" 0.0 sn\\'de resimde görünüyor (ilk 3 sn)')");
  });

  await scenario("a map name passes it, the question itself never counts", () => {
    const geoMap = { land: "l.png", lakes: "lakes.png", rivers: "rivers.png", territories: [], cities: [{ x: 1, y: 2, label: "Stalingrad" }], armies: [], arrows: [] };
    const withQuestion = { question: STALINGRAD, ...planOf([shot({ start: 0, geoMap })]) };
    const r = openingSubjectCheck({ title: STALINGRAD, plan: withQuestion, describe: () => "" });
    assert.equal(r.ok, true, "assert.equal(r.ok, true)");
    assert.deepEqual(r.shown.map((s) => [s.word, s.where]), [["stalingrad", "harita"]], "assert.deepEqual(r.shown.map((s) => [s.word, s.where]), [[\"stalingrad\", \"harita\"]])");
    // plan.question is the question, not its object: a title written there alone is not on screen.
    const questionOnly = { question: TITLE, ...planOf([shot({ start: 0 })]) };
    const q = openingSubjectCheck({ title: TITLE, plan: questionOnly, describe: () => "" });
    assert.equal(q.ok, false, "assert.equal(q.ok, false)");
  });

  await scenario("a cover card with the title does not count", () => {
    const plan = planOf([shot({ start: 0, titleCards: [{ text: TITLE, start: 0, end: 90, style: "kapak" }] })]);
    const r = openingSubjectCheck({ title: TITLE, plan, describe: () => "" });
    assert.equal(r.ok, false, "assert.equal(r.ok, false)");
    assert.deepEqual(r.shown, [], "assert.deepEqual(r.shown, [])");
  });

  await scenario("the opening picture: real before designed, video skipped, none undefined", () => {
    const candidates: PictureCandidate[] = [
      { src: "designed.jpg", text: "a painted tulip field", designed: true },
      { src: "film.mp4", text: "tulip archive film", designed: false, video: true },
      { src: "real.jpg", text: "Semper Augustus tulip", designed: false },
    ];
    assert.equal(openingSubjectPicture(["tulip"], candidates)?.src, "real.jpg", "assert.equal(openingSubjectPicture([\"tulip\"], candidates)?.src, \"real.jpg\")");
    assert.equal(openingSubjectPicture(["house"], candidates), undefined, "assert.equal(openingSubjectPicture([\"house\"], candidates), undefined)");
    assert.equal(
      openingSubjectPicture(["tulip"], [
        { src: "first.jpg", text: "tulip one", designed: true },
        { src: "second.jpg", text: "tulip two", designed: true },
      ])?.src,
      "first.jpg", "assert.equal(\n      openingSubjectPicture([\"tulip\"], [\n        { src: \"first.jpg\", text: \"tulip one\", designed: true },\n        { src: \"second.jpg\", text: \"tulip two\", designed: true },\n      ])?.src,\n      \"first.jpg\",\n    )",
    );
  });

  await scenario("flatBottomShare measures a flat bottom band, a noisy frame has none", () => {
    const w = 90;
    const h = 160;
    let seed = 7;
    const noise = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 255;
    const frame = new Uint8Array(w * h);
    for (let i = 0; i < w * (h - 55); i++) frame[i] = Math.round(noise());
    frame.fill(120, w * (h - 55));
    const share = flatBottomShare(frame, w, h);
    assert.ok(Math.abs(share - 55 / 160) < 0.02, `share ${share}`);
    const noisy = new Uint8Array(w * h);
    for (let i = 0; i < noisy.length; i++) noisy[i] = Math.round(noise());
    assert.equal(flatBottomShare(noisy, w, h), 0, "assert.equal(flatBottomShare(noisy, w, h), 0)");
    assert.equal(FLAT_BOTTOM_SHARE, 0.25, "assert.equal(FLAT_BOTTOM_SHARE, 0.25)");
  });

  await scenario("emptyBottomCheck: a flat band over half the frames, a clean opening, no frames", () => {
    const fail = emptyBottomCheck([0.34, 0.34, 0.34, 0.34, 0.34, 0.03], 3);
    assert.equal(fail.ok, false, "assert.equal(fail.ok, false)");
    assert.ok(fail.text.includes("%34") && fail.text.includes("6 karenin 5'inde"), fail.text);
    assert.equal(emptyBottomCheck([0, 0, 0, 0], 3).ok, true, "assert.equal(emptyBottomCheck([0, 0, 0, 0], 3).ok, true)");
    const unmeasured = emptyBottomCheck([], 3);
    assert.equal(unmeasured.ok, false, "assert.equal(unmeasured.ok, false)");
    assert.equal(unmeasured.text, "Açılış ekranı dolu: ölçülemedi (kare okunamadı)", "assert.equal(unmeasured.text, \"Açılış ekranı dolu: ölçülemedi (kare okunamadı)\")");
  });

  await scenario("the two QC rows are known and score the hook", () => {
    const subject = qcRowCheck("- [ ] Açılış konusu: x", true);
    assert.equal(subject?.known, true, "assert.equal(subject?.known, true)");
    assert.equal(subject?.area, "kanca", "assert.equal(subject?.area, \"kanca\")");
    assert.equal(subject?.weight, 3, "assert.equal(subject?.weight, 3)");
    const empty = qcRowCheck("- [x] Açılış ekranı dolu: x", true);
    assert.equal(empty?.known, true, "assert.equal(empty?.known, true)");
    assert.equal(empty?.area, "kanca", "assert.equal(empty?.area, \"kanca\")");
    assert.equal(empty?.weight, 2, "assert.equal(empty?.weight, 2)");
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
