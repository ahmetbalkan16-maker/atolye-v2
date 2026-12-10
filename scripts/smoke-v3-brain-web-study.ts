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
  diverseRecords,
  MAX_RECORDS_FOR_MODEL,
  QUERIES_PER_RUN,
  type StudyIdea,
  type StudyRecord,
  STUDIO_PARTS,
  studyFitRefusal,
  studyPrompt,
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
    { title: "Open every Short with the payoff question first", reason: "Both pages say a payoff-first hook keeps more viewers past the first three seconds.", part: "director and shot plan", fault: "viewers leave in the first seconds", sources: [records[0]!.url, records[1]!.url] },
    { title: "Show a progress bar under long explainer scenes", reason: "One page claims a progress bar lowers drop-off in long scenes.", part: "director and shot plan", fault: "viewers leave in the first seconds", sources: [records[0]!.url] },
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

  await scenario("rotation: one brain per run in order, the next QUERIES_PER_RUN queries each time, and a second run inside the half hour waits", async () => {
    const root = newRoot();
    const calls: string[] = [];
    const first = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: T0 });
    assert.equal(first.ran, true);
    assert.equal(first.brain, STUDY_BRAIN_ORDER[0]);
    const Q = QUERIES_PER_RUN;
    const take = (b: (typeof STUDY_BRAIN_ORDER)[number], from: number) => Array.from({ length: Q }, (_, i) => BRAIN_STUDY_TOPICS[b][(from + i) % BRAIN_STUDY_TOPICS[b].length]!);
    assert.deepEqual(calls, take(STUDY_BRAIN_ORDER[0], 0));
    const early = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: new Date(T0.getTime() + 15 * 60_000) });
    assert.equal(early.ran, false);
    assert.match(early.summary, /yarım saatlik aralık dolmadı/);
    assert.equal(calls.length, Q, "no search inside the half hour");
    const second = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: hoursLater(1) });
    assert.equal(second.brain, STUDY_BRAIN_ORDER[1]);
    assert.deepEqual(calls.slice(Q), take(STUDY_BRAIN_ORDER[1], 0));
    // After a full round the first brain takes its next queries.
    for (let h = 2; h < STUDY_BRAIN_ORDER.length; h++) await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: hoursLater(h) });
    const round = STUDY_BRAIN_ORDER.length;
    const again = await runBrainWebStudy({ workRoot: root, research: research(calls), extract: twoIdeas(), gpuTempC: 55, now: hoursLater(round) });
    assert.equal(again.brain, STUDY_BRAIN_ORDER[0]);
    assert.deepEqual(calls.slice(-Q), take(STUDY_BRAIN_ORDER[0], Q));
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

  await scenario("an idea two sites back becomes a proposal that carries ayasOneriyor; a one-site idea waits as a one-source proposal", async () => {
    const root = newRoot();
    const seen: { brain?: string } = {};
    const r = await runBrainWebStudy({ workRoot: root, research: research(), extract: twoIdeas(seen), gpuTempC: 55, now: T0 });
    assert.equal(r.ran, true);
    assert.equal(seen.brain, "kurgu");
    assert.equal(r.proposals, 1);
    assert.equal(r.lessonOnly, 1);
    const all = (await listProposals(root)).map((x) => x.proposal);
    assert.equal(all.length, 2, "the one-site idea is filed too (4 Dec 2026)");
    const single = all.find((x) => x.baslik !== "Open every Short with the payoff question first")!;
    assert.equal(single.sayi, 1);
    assert.equal(single.ayasOneriyor, undefined, "one site is not enough for AYAS ÖNERİYOR");
    const p = all.find((x) => x.baslik === "Open every Short with the payoff question first")!;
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

  await scenario("two pages of one site are one source: a one-source proposal; a made-up URL does not count as a source", async () => {
    const root = newRoot();
    const one = async (_b: string, records: readonly StudyRecord[]): Promise<StudyIdea[]> => [
      { title: "Cut every scene at the speaker's last word", reason: "Two pages of the same site recommend cutting on the last word.", part: "director and shot plan", fault: "viewers leave in the first seconds", sources: [records[0]!.url, `${records[0]!.url}?page=2`] },
      { title: "Add subtitles in a safe zone above the buttons", reason: "A page the search never returned is cited, the other one is real.", part: "director and shot plan", fault: "viewers leave in the first seconds", sources: [records[1]!.url, "https://invented.example.net/never-seen"] },
    ];
    const r = await runBrainWebStudy({ workRoot: root, research: research(), extract: one, gpuTempC: 40, now: T0 });
    assert.equal(r.proposals, 0);
    assert.equal(r.lessonOnly, 2);
    const filed = (await listProposals(root)).map((x) => x.proposal);
    assert.equal(filed.length, 2);
    assert.ok(filed.every((x) => x.sayi === 1 && x.kaynaklar.length === 1 && !x.ayasOneriyor), "each one source, none recommended");
    assert.ok(filed.every((x) => !x.kaynaklar.some((k) => k.includes("invented"))), "the made-up site is never a source");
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
    assert.equal(r3.failedQueries, QUERIES_PER_RUN);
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
    // The page's 4,500 characters are cut to ~1,000; the fixed instructions (studio parts, limits) are measured apart.
    assert.ok(prompt.length - studyPrompt("mizah", []).length < 1_300, "page text is cut");
    assert.equal(ideas.length, 1);
  });

  await scenario("the watcher's half-hourly decision: due after half an hour, never while an order runs, off switch, failure back-off", () => {
    const state = { ...EMPTY_STUDY_STATE, lastRunAt: T0.toISOString() };
    const at = (min: number) => new Date(T0.getTime() + min * 60_000);
    assert.equal(brainStudyDue({ state: EMPTY_STUDY_STATE, ordersRunning: false, now: T0, env: {} }), true, "never run: due");
    assert.equal(brainStudyDue({ state, ordersRunning: false, now: at(29), env: {} }), false);
    assert.equal(brainStudyDue({ state, ordersRunning: false, now: at(30), env: {} }), true);
    assert.equal(BRAIN_STUDY_EVERY_MS, 1_800_000, "two brains an hour (4 Dec 2026)");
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

  await scenario("the model reads pages of many sites in turn, not the first site's pages only (4 Dec 2026)", async () => {
    const r = (u: string) => ({ url: u, title: u, text: "x" });
    const many = [...Array.from({ length: 8 }, (_, i) => r(`https://en.wikipedia.org/wiki/P${i}`)), r("https://arxiv.org/abs/1"), r("https://github.com/a/b"), r("https://blog.example.com/x"), r("https://arxiv.org/abs/2")];
    const picked = diverseRecords(many, MAX_RECORDS_FOR_MODEL);
    assert.equal(picked.length, MAX_RECORDS_FOR_MODEL);
    assert.deepEqual(picked.slice(0, 4).map((x) => x.url), ["https://en.wikipedia.org/wiki/P0", "https://arxiv.org/abs/1", "https://github.com/a/b", "https://blog.example.com/x"], "one page of each site first");
    assert.ok(picked.some((x) => x.url === "https://arxiv.org/abs/2"));
    assert.equal(diverseRecords(many.slice(0, 3), 10).length, 3);
  });

  await scenario("a one-site idea filed in one run becomes AYAS ÖNERİYOR when a later run finds it on another site", async () => {
    const root = newRoot();
    const only = (n: number) => async (_b: string, records: readonly StudyRecord[]): Promise<StudyIdea[]> => [
      { title: "Open every Short with the payoff question first", reason: "A page says the payoff question in the first second keeps viewers.", part: "director and shot plan", fault: "viewers leave in the first seconds", sources: [records[n]!.url] },
    ];
    await runBrainWebStudy({ workRoot: root, research: research(), extract: only(0), gpuTempC: 40, now: T0 });
    let p = (await listProposals(root)).map((x) => x.proposal);
    assert.equal(p.length, 1);
    assert.equal(p[0]!.ayasOneriyor, undefined);
    // The round comes back to the same brain after every brain had its hour.
    for (let h = 1; h <= STUDY_BRAIN_ORDER.length; h++) await runBrainWebStudy({ workRoot: root, research: research(), extract: h === STUDY_BRAIN_ORDER.length ? only(1) : async () => [], gpuTempC: 40, now: hoursLater(h) });
    p = (await listProposals(root)).map((x) => x.proposal);
    assert.equal(p.length, 1, "merged, not a second proposal");
    assert.equal(p[0]!.sayi, 2);
    assert.ok(p[0]!.ayasOneriyor, "two sites now: AYAS ÖNERİYOR");
  });

  await scenario("studio fit filter: the 4 Dec 2026 useless ideas are refused, a fitting idea passes (owner: sadece yarayanlar düşsün)", () => {
    const fit = { part: "map and battle animation", fault: "battle arrows overlap the state names on the close map", sources: [] };
    const idea = (title: string, reason = "The pages say this helps a video studio a lot.") => ({ ...fit, title, reason });
    assert.equal(studyFitRefusal(idea("Keep battle arrows clear of state names", "Two map guides say labels must never sit under moving arrows.")), undefined);
    assert.equal(studyFitRefusal(idea("Integrate Qwen35-4b-Remotion GGUF model")), "yeni model indirme/eğitim");
    assert.equal(studyFitRefusal(idea("Implement layered-garment simulation")), "3B/simülasyon stilimize uymaz");
    assert.equal(studyFitRefusal(idea("Implement a topographic map shading engine", "Use a raytracer to shade the maps.")), "3B/simülasyon stilimize uymaz");
    assert.equal(studyFitRefusal(idea("Add a 'Retro Game' visual style preset")), "görünüm değişikliği sahibin kararı");
    assert.equal(studyFitRefusal(idea("Optimize for long-term user retention", "Optimise DAU growth with recommendations.")), "platform öneri sistemi konusu");
    assert.equal(studyFitRefusal(idea("Integrate USGS historical topographic map data")), "tek ülkeye özel veri");
    assert.equal(studyFitRefusal(idea("Implement high-performance TypeScript tooling", "Adopt Deepkit or tsz (Rust-based).")), "derleyici değişimi videoyu iyileştirmez");
    assert.equal(studyFitRefusal(idea("Integrate an FFmpeg command generator tool")), "dış araç/servis ekleme");
    // Already in the studio (owner, 7 Dec 2026): the three ideas that reached the queue and were built for nothing.
    assert.equal(studyFitRefusal(idea("Add historical uniform evolution to research", "An archive of the evolution of uniforms and weapons.")), "bizde zaten var: dönem atlası + dönem arşivcisi");
    assert.equal(studyFitRefusal(idea("Use analog-style Foley techniques for sound effects")), "bizde zaten var: kayıtlı fiziksel efekt sesleri");
    assert.equal(studyFitRefusal(idea("Add digital restoration step to map assets", "Digital restoration improves vintage maps.")), "bizde zaten var: soluk resim restorasyonu");
    assert.equal(studyFitRefusal(idea("Restore faded maps before use")), "bizde zaten var: soluk resim restorasyonu");
    assert.equal(studyFitRefusal(idea("Integrate VMAF for quality assessment")), "referanslı sıkıştırma metriği hattımıza uymaz (referanssız PixelCheck var)");
    assert.equal(studyFitRefusal(idea("Add psychovisual artifact check", "Using SSIMULACRA helps detect compression artifacts.")), "referanslı sıkıştırma metriği hattımıza uymaz (referanssız PixelCheck var)");
    assert.equal(studyFitRefusal(idea("Implement Protocol Buffers for data exchange", "Using protobuf.js between Node and Remotion.")), "Remotion JSON props kullanır, serileştirme darboğaz değil");
    assert.equal(studyFitRefusal(idea("Use parody of religious systems")), "dini sistem parodisi kanal ve reklam uygunluğu kuralına aykırı");
    assert.equal(studyFitRefusal(idea("Implement crowd-sourced fact checking", "Adopt Birdwatch or Fact Bounty.")), "bizde zaten var: kurulda disiplinler arası Birdwatch köprüleme kuralı + birebir kaynak doğrulaması");
    assert.equal(studyFitRefusal(idea("Incorporate phonetic pause measurements")), "bizde zaten var: Timeline.edgeSilence + punchlineGap fonetik duraklama ölçümü");
    assert.equal(studyFitRefusal(idea("Apply LUFS target level to final mix", "Standardize output to -23 LUFS (EBU R128).")), "bizde zaten var: Mixer iki geçişli -14 LUFS / -1.5 dBTP loudnorm + SoundRepair");
    assert.equal(studyFitRefusal(idea("Integrate Whisper support for transcription", "FFmpeg 8.0 adds Whisper speech-to-text processing.")), "bizde zaten var: LipSync ve ExtraSpeech içinde yerel whisper.cpp transkripsiyon ve kelime hizalama");
    assert.equal(studyFitRefusal(idea("Prioritize primary sources for historical claims")), "bizde zaten var: WebResearch ve ScriptPrompts birincil kaynak arşivlerine öncelik veriyor");
    assert.equal(studyFitRefusal(idea("Implement subagent orchestration for comedy", "Use a subagent orchestration approach to manage punchline generation vs setup.")), "bizde zaten var: DirectorCouncil mizah beyni (humourModel) + kurgu/arastirma çapraz tartışması + AYAS satır yeniden yazımı");
    assert.equal(studyFitRefusal(idea("Apply limited animation techniques", "Using modular movements for specific parts like mouth, eyes, and arms.")), "bizde zaten var: Character/Face/Arms modüler 2B sınırlı animasyon kukla sistemi (adımlı ağız viseme, bağımsız göz kırpma, eklemli kol jestleri)");
    assert.equal(studyFitRefusal(idea("Implement a 'Human-in-the-loop' review step", "Suspend for human review upon repeated failure or complex recursion.")), "bizde zaten var: RepairBrain tekrarlayan senaryo/tarih hatasında üretimi insan incelemesi için durduruyor + PublishApproval onay kapısı");
    assert.equal(studyFitRefusal(idea("Give each soldier a rank badge on the uniform")), undefined, "a plain uniform detail is not the atlas");
    assert.equal(studyFitRefusal(idea("Integrate automated video editing tools")), "dış araç/servis ekleme");
    assert.equal(studyFitRefusal({ ...idea("Keep battle arrows clear of state names"), part: "marketing" }), "stüdyonun bir parçasına bağlı değil");
    assert.equal(studyFitRefusal({ title: "Keep battle arrows clear of state names", reason: "r".repeat(30), sources: [] }), "stüdyonun bir parçasına bağlı değil");
    assert.equal(studyFitRefusal({ ...idea("Keep battle arrows clear of state names"), fault: "better" }), "bizde ölçülmüş/görünen bir sorunu çözmüyor");
    assert.equal(studyFitRefusal({ ...idea("Keep battle arrows clear of state names"), part: "  Map and Battle Animation " }), undefined, "part compared trimmed, any case");
    const prompt = studyPrompt("kurgu", [{ title: "Guide", url: "https://alpha.example.com/a", text: "text" }]);
    for (const part of STUDIO_PARTS) assert.ok(prompt.includes(part), part);
    assert.match(prompt, /"part"/);
    assert.match(prompt, /"fault"/);
    const parsed = parseStudyIdeas({ ideas: [{ title: "A title long enough", reason: "r".repeat(30), sources: [], part: " map and  battle animation ", fault: 7 }] });
    assert.equal(parsed[0]!.part, "map and battle animation");
    assert.equal(parsed[0]!.fault, undefined);
  });

  await scenario("an unfit idea in a run is not filed, is counted and logged in elenen-fikirler.jsonl; the fitting one is filed", async () => {
    const root = newRoot();
    const extract = async (_brain: string, records: readonly StudyRecord[]): Promise<StudyIdea[]> => [
      { title: "Keep battle arrows clear of state names", reason: "Both map guides say labels must never sit under moving arrows.", part: "map and battle animation", fault: "battle arrows overlap the state names on the close map", sources: [records[0]!.url, records[1]!.url] },
      { title: "Use AI-generated royalty-free music tools", reason: "Jukedeck makes royalty-free music for videos.", part: "music composer", fault: "music beds are sometimes too short", sources: [records[0]!.url, records[1]!.url] },
    ];
    const r = await runBrainWebStudy({ workRoot: root, research: research(), extract, gpuTempC: 40, now: T0 });
    assert.equal(r.unfit, 1);
    assert.equal(r.proposals, 1);
    assert.match(r.summary, /1 fikir bize uymadığı için elendi/);
    const titles = (await listProposals(root)).map((x) => x.proposal.baslik);
    assert.deepEqual([...new Set(titles)], ["Keep battle arrows clear of state names"]);
    const log = readFileSync(path.join(improvementDir(root), "elenen-fikirler.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { baslik: string; sebep: string; beyin: string });
    assert.equal(log.length, 1);
    assert.equal(log[0]!.baslik, "Use AI-generated royalty-free music tools");
    assert.equal(log[0]!.sebep, "dış araç/servis ekleme");
    assert.equal(log[0]!.beyin, STUDY_BRAIN_ORDER[0]);
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
