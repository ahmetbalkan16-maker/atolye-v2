/**
 * V3 smoke: every brain studies its own field on the web, one brain an hour, and raises proposals (owner, 3 Dec 2026).
 * Fake search and fake extraction, a temp work root, no network, no model, no GPU. Run: npx tsx scripts/smoke-v3-brain-web-study.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TASK_BRAIN } from "../src/lib/v3/council/BrainCouncilFeed";
import {
  BRAIN_STUDY_EVERY_MS,
  BRAIN_STUDY_TOPICS,
  brainStudyDue,
  EMPTY_STUDY_STATE,
  modelExtract,
  nextStudyBrain,
  parseStudyIdeas,
  readStudyState,
  runBrainWebStudy,
  sourceDomain,
  STUDY_BRAIN_ORDER,
  studyAllowed,
  type StudyIdea,
  type StudyRecord,
  usableIdea,
} from "../src/lib/v3/council/BrainWebStudy";
import { MEMBER_NAMES } from "../src/lib/v3/council/Council";
import { CYCLE_TASKS, cycleDue, improvementDir, listProposals, TASK_EVERY_H, TASK_NAMES, type CycleRecord } from "../src/lib/v3/council/SelfImprovement";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  scenarios++;
  console.log(`  ✓ ${name}`);
}

const T0 = new Date("2026-12-03T10:00:00.000Z");
const hoursLater = (h: number) => new Date(T0.getTime() + h * 3_600_000);
const newRoot = () => mkdtempSync(path.join(os.tmpdir(), "v3-brain-web-"));

/** A fake search: two pages on two different sites per query. */
const research = (calls: string[] = []) => async (query: string): Promise<{ records: StudyRecord[] }> => {
  calls.push(query);
  const slug = query.replace(/[^a-z0-9]+/gi, "-").slice(0, 20);
  return { records: [{ title: `Guide ${slug}`, url: `https://alpha.example.com/${slug}`, text: "A long guide about the technique." }, { title: `Notes ${slug}`, url: `https://www.beta.example.org/${slug}`, text: "Another page about it." }] };
};

/** A fake extraction: one idea backed by both sites of the first two pages, one by a single site. */
const twoIdeas = (seen: { brain?: string; count?: number } = {}) => async (brain: string, records: readonly StudyRecord[]): Promise<StudyIdea[]> => {
  seen.brain = brain;
  seen.count = (seen.count ?? 0) + 1;
  return [
    { title: "Open every Short with the payoff question first", reason: "Both pages say a payoff-first hook keeps more viewers past the first three seconds.", sources: [records[0]!.url, records[1]!.url] },
    { title: "Show a progress bar under long explainer scenes", reason: "One page claims a progress bar lowers drop-off in long scenes.", sources: [records[0]!.url] },
  ];
};

async function main(): Promise<void> {
  await scenario("every study brain is a council member and has 4 to 6 short English keyword queries", () => {
    assert.deepEqual([...STUDY_BRAIN_ORDER].sort(), Object.keys(BRAIN_STUDY_TOPICS).sort());
    assert.equal(STUDY_BRAIN_ORDER.length, 8, "seven production brains and the developer brain");
    assert.equal(STUDY_BRAIN_ORDER.at(-1), "gelistirici");
    for (const id of STUDY_BRAIN_ORDER) {
      assert.ok(id in MEMBER_NAMES, `${id} is a council member`);
      const n = BRAIN_STUDY_TOPICS[id].length;
      assert.ok(n >= 4 && n <= 6, `${id} has ${n} queries`);
      for (const q of BRAIN_STUDY_TOPICS[id]) {
        assert.ok(q.length >= 5 && !/[^\x20-\x7e]/.test(q), `query is plain English: ${q}`);
        // The key-free search APIs match every word: sentence-style queries found 0 pages on every run (4 Dec 2026).
        assert.ok(q.split(" ").length <= 4, `query is a short keyword phrase, not a sentence: ${q}`);
      }
    }
  });

  await scenario("CYCLE_TASKS contains brainStudy before gelistir, with a name, no per-task wait and a feed owner", () => {
    const at = (CYCLE_TASKS as readonly string[]).indexOf("brainStudy");
    assert.ok(at >= 0 && at === (CYCLE_TASKS as readonly string[]).indexOf("gelistir") - 1);
    assert.match(TASK_NAMES.brainStudy, /internetten/);
    assert.equal(TASK_EVERY_H.brainStudy, 0);
    assert.equal(TASK_BRAIN.brainStudy, "sef");
  });

  await scenario("rotation: one brain per run in order, the next two queries each time, and a second run inside the hour waits", async () => {
    const root = newRoot();
    const calls: string[] = [];
    const first = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: T0 });
    assert.equal(first.ran, true);
    assert.equal(first.brain, STUDY_BRAIN_ORDER[0]);
    assert.deepEqual(calls, BRAIN_STUDY_TOPICS[STUDY_BRAIN_ORDER[0]].slice(0, 2));
    const early = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: new Date(T0.getTime() + 30 * 60_000) });
    assert.equal(early.ran, false);
    assert.match(early.summary, /saatlik aralık dolmadı/);
    assert.equal(calls.length, 2, "no search inside the hour");
    const second = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: hoursLater(1) });
    assert.equal(second.brain, STUDY_BRAIN_ORDER[1]);
    assert.deepEqual(calls.slice(2), BRAIN_STUDY_TOPICS[STUDY_BRAIN_ORDER[1]].slice(0, 2));
    // After a full round the first brain takes its next two queries.
    for (let h = 2; h < STUDY_BRAIN_ORDER.length; h++) await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: hoursLater(h) });
    const round = STUDY_BRAIN_ORDER.length;
    const again = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: hoursLater(round) });
    assert.equal(again.brain, STUDY_BRAIN_ORDER[0]);
    assert.deepEqual(calls.slice(-2), BRAIN_STUDY_TOPICS[STUDY_BRAIN_ORDER[0]].slice(2, 4));
    assert.equal(nextStudyBrain(await readStudyState(root), hoursLater(round)).due, false);
  });

  await scenario("skip while a V3 order runs or waits: no search, no state change, no hour used", async () => {
    const root = newRoot();
    const calls: string[] = [];
    const r = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), ordersRunning: true, gpuTempC: 50, now: T0 });
    assert.equal(r.ran, false);
    assert.match(r.summary, /sipariş/);
    assert.equal(calls.length, 0);
    assert.deepEqual(await readStudyState(root), EMPTY_STUDY_STATE);
    assert.equal(studyAllowed({ ordersRunning: true, gpuTempC: 40 }).run, false);
  });

  await scenario("skip at 78 C or when the card cannot be read: nothing runs, the hour is used, the same brain stays", async () => {
    for (const temp of [78, 85, undefined]) {
      const root = newRoot();
      const calls: string[] = [];
      const r = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), ...(temp === undefined ? {} : { gpuTempC: temp }), now: T0 });
      assert.equal(r.ran, false, `temp ${temp}`);
      assert.equal(calls.length, 0);
      const state = await readStudyState(root);
      assert.equal(state.nextIndex, 0, "the same brain comes again");
      assert.equal(state.lastRunAt, T0.toISOString());
      assert.equal(nextStudyBrain(state, new Date(T0.getTime() + 60_000)).due, false, "the watcher is not asked again every 30 s");
    }
    assert.equal(studyAllowed({ ordersRunning: false, gpuTempC: 77 }).run, true);
  });

  await scenario("above 70 C the model is not asked: extract is never called and the same brain comes again", async () => {
    const root = newRoot();
    const seen: { count?: number } = {};
    const calls: string[] = [];
    const r = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(seen), gpuTempC: 71, now: T0 });
    assert.equal(r.ran, false);
    assert.match(r.summary, /70/);
    assert.equal(seen.count, undefined);
    assert.equal((await readStudyState(root)).nextIndex, 0);
    assert.equal((await listProposals(root)).length, 0);
    assert.deepEqual(studyAllowed({ ordersRunning: false, gpuTempC: 70 }), { run: true, extract: true, reason: "" });
    assert.equal(studyAllowed({ ordersRunning: false, gpuTempC: 70.5 }).extract, false);
  });

  await scenario("an idea two sites back becomes a proposal that carries ayasOneriyor; a one-site idea makes none", async () => {
    const root = newRoot();
    const seen: { brain?: string } = {};
    const r = await runBrainWebStudy({ workRoot: root, research: research(), extract: twoIdeas(seen), gpuTempC: 55, now: T0 });
    assert.equal(r.ran, true);
    assert.equal(seen.brain, "kurgu");
    assert.equal(r.proposals, 1);
    assert.equal(r.lessonOnly, 1);
    const all = (await listProposals(root)).map((x) => x.proposal);
    assert.equal(all.length, 1, "only the two-site idea is a proposal");
    const p = all[0]!;
    assert.equal(p.beyin, "kurgu");
    assert.equal(p.baslik, "Open every Short with the payoff question first");
    assert.equal(p.kaynakTuru, "fikir");
    assert.equal(p.sayi, 2);
    assert.deepEqual([...p.kaynaklar].sort(), ["web-alpha.example.com-2026-12-03", "web-beta.example.org-2026-12-03"]);
    assert.ok(p.ayasOneriyor, "the evidence gate labels it AYAS ÖNERİYOR");
    assert.equal(p.ayasOneriyor!.otomatikOnay, "kapalı");
    assert.match(r.summary, /1 öneri/);
  });

  await scenario("the developer brain's turn raises a V3 proposal backed by two sites", async () => {
    const root = newRoot();
    let last: Awaited<ReturnType<typeof runBrainWebStudy>> | undefined;
    for (let h = 0; h < STUDY_BRAIN_ORDER.length; h++) {
      last = await runBrainWebStudy({ workRoot: root, research: research(), extract: twoIdeas(), gpuTempC: 55, now: hoursLater(h) });
      assert.equal(last.ran, true, `hour ${h} ran`);
    }
    assert.equal(last!.brain, "gelistirici", "the eighth brain in the round is the developer brain");
    const all = (await listProposals(root)).map((x) => x.proposal);
    const p = all.find((x) => x.beyin === "gelistirici");
    assert.ok(p, "the developer brain raised a proposal");
    assert.equal(p!.kapsam, "v3", "its ideas are about the V3 studio's code");
    assert.equal(p!.kaynakTuru, "fikir");
    assert.equal(p!.sayi, 2, "one count per backing site");
    assert.ok(p!.ayasOneriyor, "the evidence gate labels it AYAS ÖNERİYOR");
    assert.match(p!.ayasOneriyor!.kaynak, /Geliştirici beyni/);
    assert.equal(all.find((x) => x.beyin === "kurgu")!.kapsam, undefined, "the production brains keep the default scope");
  });

  await scenario("two pages of one site are one source: no proposal; a made-up URL does not count as a source", async () => {
    const root = newRoot();
    const one = async (_b: string, records: readonly StudyRecord[]): Promise<StudyIdea[]> => [
      { title: "Cut every scene at the speaker's last word", reason: "Two pages of the same site recommend cutting on the last word.", sources: [records[0]!.url, `${records[0]!.url}?page=2`] },
      { title: "Add subtitles in a safe zone above the buttons", reason: "A page the search never returned is cited, the other one is real.", sources: [records[1]!.url, "https://invented.example.net/never-seen"] },
    ];
    const r = await runBrainWebStudy({ workRoot: root, research: research(), extract: one, gpuTempC: 40, now: T0 });
    assert.equal(r.proposals, 0);
    assert.equal(r.lessonOnly, 2);
    assert.equal((await listProposals(root)).length, 0);
  });

  await scenario("a failing query does not stop the run; a failing extraction is told, and the state still moves on", async () => {
    const root = newRoot();
    let n = 0;
    const flaky = async (query: string) => {
      if (n++ === 0) throw new Error("search provider unreachable");
      return research()(query);
    };
    const r = await runBrainWebStudy({ workRoot: root, research: flaky, extract: twoIdeas(), gpuTempC: 40, now: T0 });
    assert.equal(r.ran, true);
    assert.equal(r.failedQueries, 1);
    assert.equal(r.proposals, 1, "the second query's pages were enough");
    assert.match(r.summary, /1 arama başarısız/);
    const root2 = newRoot();
    const broken = async (): Promise<StudyIdea[]> => {
      throw new Error("ollama down");
    };
    const r2 = await runBrainWebStudy({ workRoot: root2, research: research(), extract: broken, gpuTempC: 40, now: T0 });
    assert.equal(r2.ran, true);
    assert.match(r2.summary, /fikir çıkarma başarısız: ollama down/);
    assert.equal((await readStudyState(root2)).nextIndex, 1);
    // Every query failing still ends cleanly and does not call the model.
    const root3 = newRoot();
    let asked = 0;
    const r3 = await runBrainWebStudy({ workRoot: root3, research: async () => { throw new Error("offline"); }, extract: async () => { asked++; return []; }, gpuTempC: 40, now: T0 });
    assert.equal(r3.failedQueries, 2);
    assert.equal(asked, 0);
  });

  await scenario("short or query-repeating ideas are dropped; the model's JSON is read strictly", () => {
    const queries = ["YouTube Shorts retention hook techniques 2026"];
    const ok = { title: "Open with the payoff question", reason: "The page shows it keeps viewers longer.", sources: [] };
    assert.equal(usableIdea(ok, queries), true);
    assert.equal(usableIdea({ ...ok, title: "Short hook" }, queries), false, "title under 12 characters");
    assert.equal(usableIdea({ ...ok, reason: "too short" }, queries), false, "reason under 20 characters");
    assert.equal(usableIdea({ ...ok, title: "YouTube Shorts retention hook techniques" }, queries), false, "only restates the query");
    const ideas = parseStudyIdeas({ ideas: [{ title: "A  spaced   title here", reason: "r".repeat(30), sources: ["https://a.example.com/x", 5] }, { title: 3 }, null, "x"] });
    assert.equal(ideas.length, 1);
    assert.deepEqual(ideas[0]!.sources, ["https://a.example.com/x"]);
    assert.deepEqual(parseStudyIdeas(undefined), []);
    assert.equal(sourceDomain("https://www.Example.COM/path"), "example.com");
    assert.equal(sourceDomain("not a url"), undefined);
  });

  await scenario("modelExtract builds an English JSON prompt naming the brain and the pages, and reads the answer", async () => {
    let prompt = "";
    const extract = modelExtract(async (p) => {
      prompt = p;
      return '{"ideas":[{"title":"Use a payoff-first hook line","reason":"The guide measured a lift in retention.","sources":["https://alpha.example.com/a"]}]}';
    }, (text) => JSON.parse(text) as unknown);
    const ideas = await extract("mizah", [{ title: "Guide", url: "https://alpha.example.com/a", text: "text ".repeat(900) }]);
    assert.match(prompt, /"mizah" brain/);
    assert.match(prompt, /https:\/\/alpha\.example\.com\/a/);
    assert.match(prompt, /JSON only/);
    assert.ok(prompt.length < 3_000, "page text is cut");
    assert.equal(ideas.length, 1);
  });

  await scenario("the watcher's hourly decision: due after an hour, never while an order runs, off switch, failure back-off", () => {
    const state = { ...EMPTY_STUDY_STATE, lastRunAt: T0.toISOString() };
    const at = (min: number) => new Date(T0.getTime() + min * 60_000);
    assert.equal(brainStudyDue({ state: EMPTY_STUDY_STATE, ordersRunning: false, now: T0, env: {} }), true, "never run: due");
    assert.equal(brainStudyDue({ state, ordersRunning: false, now: at(59), env: {} }), false);
    assert.equal(brainStudyDue({ state, ordersRunning: false, now: at(60), env: {} }), true);
    assert.equal(BRAIN_STUDY_EVERY_MS, 3_600_000);
    assert.equal(brainStudyDue({ state, ordersRunning: true, now: at(90), env: {} }), false);
    assert.equal(brainStudyDue({ state, ordersRunning: false, now: at(90), env: { ATOLYE_V3_BEYIN_WEB: "0" } }), false);
    assert.equal(brainStudyDue({ state, ordersRunning: false, now: at(90), env: {}, lastFailureAt: at(88).getTime() }), false, "five-minute back-off after a failure");
    assert.equal(brainStudyDue({ state, ordersRunning: false, now: at(90), env: {}, lastFailureAt: at(80).getTime() }), true);
  });

  await scenario("the hourly brainStudy-only cycles do not push back the full cycle's pause", () => {
    const rec = (bitis: string, gorev: string): CycleRecord => ({ basla: bitis, bitis, gorevler: [{ gorev: gorev as never, sonuc: "tamam", ayrinti: "x", bitis }], maliyetUsd: 0 });
    const full = rec(T0.toISOString(), "istekler");
    const hourly = [full, rec(hoursLater(1).toISOString(), "brainStudy"), rec(hoursLater(2).toISOString(), "brainStudy"), rec(hoursLater(3).toISOString(), "brainStudy")];
    assert.equal(cycleDue(hourly, { everyH: 4, now: hoursLater(3.5).getTime() }), false, "4 h not over since the full cycle");
    assert.equal(cycleDue(hourly, { everyH: 4, now: hoursLater(4.1).getTime() }), true, "4 h over since the full cycle, hourly records or not");
    assert.equal(cycleDue([full], { everyH: 4, now: hoursLater(3).getTime() }), false);
  });

  await scenario("state is a plain file under the improvement dir and a damaged one is an error, never a silent restart", async () => {
    const root = newRoot();
    await runBrainWebStudy({ workRoot: root, research: research(), extract: twoIdeas(), gpuTempC: 40, now: T0 });
    const file = path.join(improvementDir(root), "brain-web-study.json");
    const saved = JSON.parse(readFileSync(file, "utf8")) as { nextIndex: number; lastBrain: string };
    assert.equal(saved.nextIndex, 1);
    assert.equal(saved.lastBrain, "kurgu");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(file, "{not json");
    await assert.rejects(() => readStudyState(root), /V3_BRAIN_STUDY_STATE_UNREADABLE/);
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
