/**
 * V3 smoke: quality and reuse by category (docs/v3/13, owner plan 30 Nov 2026, stage 4 and the "Depoda yapılan iş tekrar
 * yapılmayacak" rule): the quality gate's first-turn row per category, the quality exam per category, the case library
 * per category, and the depot reuse (an order for a topic made before, a research bank and period-picture lookups read
 * twice). Temp folders and fakes only: no network (a counting fake `fetch`), no model, no spend.
 * Run: npx tsx scripts/smoke-v3-category-quality.ts
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { commonsPreview, cachedJson, type CommonsCandidate } from "../src/lib/v3/backgrounds/CommonsProvider";
import { brainCases } from "../src/lib/v3/council/BrainBriefing";
import { commitCases } from "../src/lib/v3/council/CommitLessons";
import { listCases, recordCase, similarCases, type DevCase } from "../src/lib/v3/council/DevBrain";
import { recall } from "../src/lib/v3/council/ExperienceMemory";
import { firstTurnCheck, firstTurnEvidence, firstTurnScriptProblems, maxEventGapOf } from "../src/lib/v3/council/FirstTurn";
import type { Episode } from "../src/lib/v3/episode/EpisodeTypes";
import { nonWarOpeningBlock } from "../src/lib/v3/script/CategoryPrompts";
import { openingProblems } from "../src/lib/v3/script/ScriptEngine";
import type { ScriptBrief } from "../src/lib/v3/script/ScriptPrompts";
import { newQuestion, type FrameQuestion, questionProblems, selectQuestions } from "../src/lib/v3/council/QualityExam";
import { qcRowCheck, scoreGate } from "../src/lib/v3/council/QualityGate";
import { teachFrame } from "../src/lib/v3/council/QualityBrain";
import { noteLookup } from "../src/lib/v3/depo/DepoReuse";
import { appendDepo, readDepo } from "../src/lib/v3/depo/DepoStore";
import { findPreviousWork, previousWorkLine, topicOverlap } from "../src/lib/v3/orders/PreviousWork";
import { listOrders, placeOrder, saveOrder } from "../src/lib/v3/orders/ProductionOrders";
import { loadRecipe, recipeIds, validateRecipe } from "../src/lib/v3/research/CategoryRecipe";
import type { KategoriTarifi } from "../src/lib/v3/research/CategorySelector";
import { researchDepoInput, researchKey, researchTopicReusing } from "../src/lib/v3/research/ResearchReuse";
import type { ResearchResult } from "../src/lib/v3/research/SourceResearch";
import { openingScreenChecks } from "../src/lib/v3/script/ShortOpening";

let scenarios = 0;
const queue: { name: string; fn: () => Promise<void> | void }[] = [];
const scenario = (name: string, fn: () => Promise<void> | void) => void queue.push({ name, fn });

const content = path.join(process.cwd(), "content", "v3");
const tmp = mkdtempSync(path.join(os.tmpdir(), "v3-catq-"));
const recipe = (id: string) => loadRecipe(content, id);

// ---- 1. the quality gate by category ----

/** A Short's first lines at 0, 2.5, 5, 7.5 and 11 s on the voice timeline. */
const starts = [0, 2.5, 5, 7.5, 11];
const lineStart = (_scene: number, line: number): number | undefined => starts[line];
const episodeOf = (lines: string[], cards: { tur: string; satir: number }[] = []) => ({ sahneler: [{ satirlar: lines.map((metin) => ({ metin })), bilgi_kartlari: cards }] });

scenario("every recipe that is not war states a checkable first turn; war needs none; a recipe without it is refused", () => {
  const ids = recipeIds(content);
  assert.ok(ids.length >= 6, ids.join(","));
  for (const id of ids) {
    const r = recipe(id);
    if (id === "tarih-savas") assert.equal(r.kaliteOlcutleri?.firstTurn, undefined, "war keeps its first-move rows");
    else assert.ok(r.kaliteOlcutleri?.firstTurn && r.kaliteOlcutleri.firstTurn.maxSeconds > 0, `${id} has firstTurn`);
  }
  const raw = JSON.parse(JSON.stringify(recipe("ekonomi"))) as { kaliteOlcutleri: Record<string, unknown> };
  delete raw.kaliteOlcutleri.firstTurn;
  assert.ok(validateRecipe(raw, "ekonomi").some((p) => p.includes("firstTurn is required")));
  raw.kaliteOlcutleri.firstTurn = { kind: "x", maxSeconds: 99, cardKinds: ["nope"], pictureCounts: "yes", cues: [] };
  const problems = validateRecipe(raw, "ekonomi").join(" | ");
  assert.ok(problems.includes("maxSeconds") && problems.includes("cardKinds") && problems.includes("pictureCounts"), problems);
});

scenario("economy: the money crashing in the first 10 s passes; a slow, bare opening fails with the recipe's own words", () => {
  const eco = recipe("ekonomi");
  const good = firstTurnCheck(episodeOf(["Everyone in Amsterdam wanted one flower.", "Then the market collapsed overnight.", "Fortunes vanished."]), eco, lineStart, []);
  assert.ok(good?.ok, good?.text);
  assert.ok(good!.text.startsWith("Açılışta ilk dönüş (paranin batisi/firlamasi): 2.5 sn'de"), good!.text);
  const slow = firstTurnCheck(episodeOf(["Amsterdam was a rich port.", "Its merchants liked gardens.", "Tulips had arrived from the east.", "People talked about them.", "Then the market collapsed."]), eco, lineStart, []);
  assert.equal(slow?.ok, false, "the crash comes at 11 s, after the 10 s the recipe allows");
  assert.ok(slow!.text.includes("ilk 10 sn içinde GÖRÜNMÜYOR"), slow!.text);
  const card = firstTurnCheck(episodeOf(["Amsterdam was a rich port.", "Its merchants liked gardens."], [{ tur: "sayac", satir: 1 }]), eco, lineStart, []);
  assert.ok(card?.ok && card.text.includes("kart"), "a counter card on line 2 is the money shock");
  const pic = firstTurnCheck(episodeOf(["Amsterdam was a rich port."]), eco, lineStart, [{ start: 1, end: 5 }]);
  assert.equal(pic?.ok, false, "economy does not count a real picture as its turn");
});

scenario("space and science accept a real picture; words match from a word's start only; war and no recipe are untouched", () => {
  const space = firstTurnEvidence(episodeOf(["Three men sat inside a tin can."]), recipe("uzay"), lineStart, [{ start: 0.5, end: 6 }]);
  assert.equal(space?.found?.via, "picture");
  assert.equal(firstTurnCheck(episodeOf(["An island in the sea."]), recipe("uzay"), lineStart, [])?.ok, false, '"land" is not "island"');
  assert.equal(firstTurnCheck(episodeOf(["The rocket began its launch sequence."]), recipe("uzay"), lineStart, [])?.ok, true);
  assert.equal(firstTurnCheck(episodeOf(["Fleming noticed a strange mold."]), recipe("bilim"), lineStart, [])?.ok, true);
  assert.equal(firstTurnCheck(episodeOf(["x"]), recipe("tarih-savas"), lineStart, []), undefined, "war has no first-turn row");
  assert.equal(firstTurnCheck(episodeOf(["x"]), undefined, lineStart, []), undefined, "no recipe = today");
  // war's rows are the old two, byte for byte
  const rows = openingScreenChecks({ sahneler: [] }, () => undefined, [], 2, "war");
  assert.equal(rows.length, 2);
  assert.ok(rows[0]!.text.startsWith("Açılışta ilk hamle:"));
});

scenario("the writer is asked the first turn before any voice (tulip Short, 4 Dec): words timed at 2.4 a second, cards and promised pictures count", () => {
  const eco = recipe("ekonomi");
  // The tulip Short's opening shape: question, then background — no crash, no number, no counter card in ~10 s.
  const tulip = episodeOf([
    "How did one tulip cost more than a house?",
    "In the 1630s the Dutch Republic was the richest place in Europe, full of merchants with money to spend.",
    "Tulips had come from the Ottoman gardens, and the striped ones were rare.",
    "Then in February 1637 the market crashed.",
  ]);
  const asked = firstTurnScriptProblems(tulip, eco);
  assert.equal(asked.length, 1, "the crash comes after ~40 words, past 10 s");
  assert.ok(asked[0]!.endsWith("— FIRST TURN") && asked[0]!.includes("money-shock") && asked[0]!.includes("sayac"), asked[0]);
  const early = episodeOf(["How did one tulip cost more than a house?", "In 1637 one bulb sold for 5,000 guilders, then the market crashed in a week.", "Background later."]);
  assert.deepEqual(firstTurnScriptProblems(early, eco), [], "the crash on the line after the question passes");
  const card = episodeOf(["How did one tulip cost more than a house?", "One bulb sold for the price of a canal house."], [{ tur: "sayac", satir: 1 }]);
  assert.deepEqual(firstTurnScriptProblems(card, eco), [], "a counter card on the line after the question is the shock");
  const space = { sahneler: [{ satirlar: [{ metin: "Why did three men sit in a tin can?" }, { metin: "Nobody had tried it before.", gorseller: [{ sorgu: "Apollo 8 crew" }] }] }] };
  assert.deepEqual(firstTurnScriptProblems(space, recipe("uzay")), [], "space counts a promised real picture");
  assert.deepEqual(firstTurnScriptProblems(tulip, recipe("tarih-savas")), [], "war keeps its own first-move asks");
  assert.deepEqual(firstTurnScriptProblems(tulip, undefined), [], "no recipe asks nothing");
  // The ask rides in the Short's opening asks (repair and length rounds), and the writer is told the turn up front.
  assert.ok(openingProblems(tulip as unknown as Episode, eco).some((p) => p.endsWith("— FIRST TURN")));
  assert.ok(!openingProblems(tulip as unknown as Episode).some((p) => p.endsWith("— FIRST TURN")), "no recipe: the asks as before");
  const prompt = nonWarOpeningBlock({ dil: "en", konu: "tulips", hedefSureSn: 60, kategori: "ekonomi", kategoriTarifi: eco } as unknown as ScriptBrief, eco);
  assert.ok(prompt.includes("FIRST TURN (measured on the finished video)") && prompt.includes("within the first 10 s") && prompt.includes("sayac card"), prompt);
  const long = nonWarOpeningBlock({ dil: "en", konu: "tulips", hedefSureSn: 1200, kategori: "ekonomi", kategoriTarifi: eco } as unknown as ScriptBrief, eco);
  assert.ok(!long.includes("FIRST TURN"), "a long video is not asked the Short's first turn");
});

scenario("the gate files the new row under the hook, scored by its weight; a category's own gap ceiling replaces 6 s, war never", () => {
  const row = qcRowCheck("- [ ] Açılışta ilk dönüş (yörünge/varış): ilk 8 sn içinde GÖRÜNMÜYOR (hedef ≤ 8 sn)", true)!;
  assert.deepEqual([row.known, row.area, row.stage, row.weight, row.ok], [true, "kanca", "sahneler", 3, false]);
  assert.equal(qcRowCheck("- [x] Açılışta ilk olay: 2.0 sn'de (s1 2. satır) (hedef ≤ 8 sn)", true)!.known, true);
  const r = scoreGate([{ stage: row.stage, area: row.area, ok: row.ok, text: row.text, ...(row.weight !== undefined ? { weight: row.weight } : {}) }]);
  assert.equal(r.areas.find((a) => a.area === "kanca")!.score, 7, "10 − the row's 3 points");
  const eco = JSON.parse(JSON.stringify(recipe("ekonomi"))) as { kaliteOlcutleri: { tempo: Record<string, unknown> } };
  assert.equal(maxEventGapOf(eco as unknown as KategoriTarifi, 6), 6, "no key: the gate's own number");
  eco.kaliteOlcutleri.tempo.maxEventGapS = 8;
  assert.equal(maxEventGapOf(eco as unknown as KategoriTarifi, 6), 8);
  const war = JSON.parse(JSON.stringify(recipe("tarih-savas"))) as { kaliteOlcutleri: { tempo: Record<string, unknown> } };
  war.kaliteOlcutleri.tempo.maxEventGapS = 20;
  assert.equal(maxEventGapOf(war as unknown as KategoriTarifi, 6), 6, "war keeps 6 s whatever the file says");
  assert.equal(maxEventGapOf(undefined, 6), 6);
  eco.kaliteOlcutleri.tempo.maxEventGapS = 99;
  assert.ok(validateRecipe(eco, "ekonomi").some((p) => p.includes("maxEventGapS")));
});

// ---- 2. the quality exam by category ----

const q = (id: string, kategori?: string): FrameQuestion => ({ id, kaynak: `bolumler/x/${id}.mp4`, saniye: 3, donem: "1900", tur: "sahne", kusurlu: false, ne: "fine", ...(kategori ? { kategori } : {}) });

scenario("the exam sits a category's own frames and the uncategorised ones; without a category every question, as before", () => {
  const all = [q("a-old"), q("b-war", "tarih-savas"), q("c-space", "uzay"), q("d-space2", "uzay")];
  assert.deepEqual(selectQuestions(all).map((x) => x.id), ["a-old", "b-war", "c-space", "d-space2"]);
  assert.deepEqual(selectQuestions(all, "uzay").map((x) => x.id), ["a-old", "c-space", "d-space2"]);
  assert.deepEqual(selectQuestions(all, "bilim").map((x) => x.id), ["a-old"]);
});

scenario("a new exam item records its category and is checked; a bad id, a repeat or a bad category is refused", () => {
  const made = newQuestion([q("a-old")], q("e-new"), "uzay");
  assert.equal(made.kategori, "uzay");
  assert.equal(newQuestion([], q("f-plain"), undefined).kategori, undefined);
  assert.throws(() => newQuestion([q("a-old")], q("a-old"), "uzay"), /aynı kimlik/);
  assert.throws(() => newQuestion([], q("Bad Id"), "uzay"), /kimlik/);
  assert.ok(questionProblems([q("g-bad", "Not A Recipe")]).some((p) => p.includes("kategori")));
});

scenario("a taught frame carries its category into the quality brain's memory and is recalled by it", async () => {
  const wr = path.join(tmp, "quality");
  const frame = path.join(tmp, "frame.jpg");
  writeFileSync(frame, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  assert.equal(await teachFrame({ workRoot: wr, ffmpeg: "unused", ad: "space-frame", kind: "sahne", kusurlu: true, metin: "a planet drawn as a flat disc", bolum: "x", frame, category: "uzay" }), true);
  assert.equal((await recall(wr, "kalite", { tur: "ders", category: "uzay" })).length, 1);
  assert.equal((await recall(wr, "kalite", { tur: "ders", category: "tarih-savas" })).length, 0, "another category does not read it");
  assert.equal((await recall(wr, "kalite", { tur: "ders" })).length, 1, "no category: as before");
});

// ---- 3. the case library by category ----

const caseOf = (id: string, konu: string, category?: string): DevCase => ({ id, tarih: "2026-12-01T10:00:00.000Z", kaynak: "el", konu, belirti: `${konu} the map arrows crossed over the lake and hid the unit labels`, neden: "label avoidance ran before the arrows", yakala: "look at the arrows over labels", beyinler: ["kurgu"], ...(category ? { category } : {}) });

scenario("a commit's Vaka-kategori line sets the case's category; a wrong one is said and dropped", () => {
  const warns: string[] = [];
  const cases = commitCases("fix(v3): x\n\nVaka[labels]: arrows hid unit labels\nVaka-neden: order\nVaka-kategori: tarih-savas\nVaka-beyin: kurgu\n\nVaka[other]: a second\nVaka-kategori: Not A Recipe\n", (w) => warns.push(w));
  assert.equal(cases[0]!.category, "tarih-savas");
  assert.equal(cases[1]!.category, undefined);
  assert.ok(warns.some((w) => w.includes("tarif kimliği değil")), warns.join("|"));
  assert.equal(commitCases("Vaka[a]: b")[0]!.category, undefined, "no line: it holds for any category");
});

scenario("same-category cases come first, then the general ones; another category's are left out; no category: all, as before", async () => {
  const wr = path.join(tmp, "cases");
  await recordCase(wr, caseOf("c1", "arrows labels lake overlap general"));
  await recordCase(wr, caseOf("c2", "arrows labels lake overlap war", "tarih-savas"));
  await recordCase(wr, caseOf("c3", "arrows labels lake overlap space", "uzay"));
  assert.equal((await listCases(wr)).find((c) => c.id === "c2")!.category, "tarih-savas", "the category is stored");
  const text = "arrows labels lake overlap hid unit labels";
  assert.deepEqual((await similarCases(wr, text, 5)).map((c) => c.id).sort(), ["c1", "c2", "c3"], "without a category: every case");
  const war = await similarCases(wr, text, 5, { category: "tarih-savas" });
  assert.deepEqual(war.map((c) => c.id), ["c2", "c1"], "own category first, the general one next, space left out");
  const lines = await brainCases(wr, ["kurgu"], [text], 3, 400, "uzay");
  assert.equal(lines.length, 2);
  assert.ok(lines[0]!.includes("space") && !lines.some((l) => l.includes("war")), lines.join("\n"));
  assert.equal((await brainCases(wr, ["kurgu"], [text], 3, 400)).length, 3, "brainCases without a category: all three");
});

// ---- 4. depot reuse ----

scenario("the topic overlap folds Turkish letters and filler; one shared word is not a match", () => {
  assert.ok(topicOverlap("How did the Eiffel Tower get sold twice?", "Eiffel Tower sold") >= 0.6);
  assert.ok(topicOverlap("Şahmaran ve İstanbul'un fethi", "sahmaran istanbul fethi") >= 0.6);
  assert.equal(topicOverlap("The Siege of Baghdad 1638", "The Siege of Vienna 1683"), 0);
  assert.equal(topicOverlap("", "anything"), 0);
});

scenario("placing an order for a topic already delivered, running or in the Depo records previouslyMade and says so; it still places the order", async () => {
  const wr = path.join(tmp, "orders");
  const t0 = new Date("2026-12-01T10:00:00.000Z");
  const first = await placeOrder(wr, { konu: "How did the Eiffel Tower get sold twice?", donem: "1925", contentRoot: content }, t0);
  assert.equal(first.previouslyMade, undefined, "nothing before");
  // deliver it
  const listed = (await listOrders(wr)).find((x) => x.order.id === first.id)!;
  await saveOrder(listed.file, { ...listed.order, durum: "teslim", bitis: "2026-12-01T12:00:00.000Z", video: "x.mp4" });
  const second = await placeOrder(wr, { konu: "Eiffel Tower sold twice", donem: "1925", contentRoot: content }, new Date("2026-12-02T10:00:00.000Z"));
  assert.equal(second.previouslyMade?.orders[0]?.id, first.id);
  assert.equal(second.previouslyMade?.orders[0]?.state, "teslim");
  assert.equal(second.durum, "bekliyor", "not blocked");
  const line = previousWorkLine(second.previouslyMade);
  assert.ok(line.startsWith("Bu konu daha önce yapılmış:") && line.includes(first.id) && line.includes("teslim edildi"), line);
  const other = await placeOrder(wr, { konu: "The Great Fire of London in 1666", donem: "1666", contentRoot: content }, new Date("2026-12-03T10:00:00.000Z"));
  assert.equal(other.previouslyMade, undefined);
  assert.equal(previousWorkLine(undefined), "");
  // a Depo-only record (a video made on another machine) is found too; an order's own Depo twin is not listed twice
  await appendDepo(wr, [
    { tur: "video", anahtar: "vid-1", tarih: "2026-11-20T10:00:00.000Z", baslik: "The Great Fire of London 1666", ozet: "teslim edildi", isaretci: "20261120T100000-great-fire" },
    { tur: "video", anahtar: first.id, tarih: "2026-12-01T12:00:00.000Z", baslik: "How did the Eiffel Tower get sold twice?", ozet: "teslim edildi", isaretci: first.id },
  ]);
  const third = await placeOrder(wr, { konu: "The Great Fire of London in 1666 as a Short", donem: "1666", contentRoot: content }, new Date("2026-12-04T10:00:00.000Z"));
  assert.equal(third.previouslyMade?.depot.length, 1);
  assert.equal(third.previouslyMade?.depot[0]?.pointer, "20261120T100000-great-fire");
  const eiffelAgain = findPreviousWork("Eiffel Tower sold twice", (await listOrders(wr)).map((x) => x.order), (await readDepo(wr)).kayitlar);
  assert.equal(eiffelAgain?.depot.length, 0, "the Depo line that only repeats an order is not a second entry");
});

scenario("an unreadable Depo does not stop the order and is said on it, never a silent pass", async () => {
  const wr = path.join(tmp, "orders-broken");
  mkdirSync(path.join(wr, "_kutuphane"), { recursive: true });
  writeFileSync(path.join(wr, "_kutuphane", "depo"), "this is a file where the Depo folder should be");
  const o = await placeOrder(wr, { konu: "The Siege of Malta", donem: "1565", contentRoot: content });
  assert.equal(o.durum, "bekliyor");
  assert.ok(o.previousWorkError && o.previousWorkError.length > 0, "the failure is on the order");
});

/** A fake network that counts its calls: Wikimedia's polite fetch uses the global fetch. */
const realFetch = globalThis.fetch;
let fetchCalls = 0;

scenario("a second identical lookup makes no network call: the JSON answers and the previews are kept by address", async () => {
  globalThis.fetch = (async () => {
    fetchCalls++;
    return new Response(JSON.stringify({ query: { pages: {} } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const cache = path.join(tmp, "commons");
    const url = "https://example.org/w/api.php?action=query&titles=Eiffel";
    await cachedJson(cache, url);
    assert.equal(fetchCalls, 1);
    await cachedJson(cache, url);
    assert.equal(fetchCalls, 1, "the second identical GET came from the cache");
    // a preview image
    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response(Buffer.from([1, 2, 3]), { status: 200 });
    }) as typeof fetch;
    const cand = { previewUrl: "https://example.org/img/960px-Eiffel.jpg" } as CommonsCandidate;
    await commonsPreview(cache, cand);
    const after = fetchCalls;
    await commonsPreview(cache, cand);
    assert.equal(fetchCalls, after, "the second preview came from the cache");
  } finally {
    globalThis.fetch = realFetch;
  }
});

const fakeResult = { bank: { olgular: [{ metin: "A fact." }], kaynaklar: [], alintilar: [], aciklama: "", reddedilen: 0 }, articles: ["Eiffel Tower"] } as unknown as ResearchResult;

scenario("research is done once per topic: the second identical research makes no fetch and no model call, and each reuse is written to the Depo", async () => {
  const wr = path.join(tmp, "research");
  const bankDir = path.join(wr, "_kutuphane", "arastirma-bankasi");
  let researched = 0;
  let netCalls = 0;
  const research = (async () => {
    researched++;
    // what the real research does first: a cached Wikipedia GET through the counting fake
    globalThis.fetch = (async () => (netCalls++, new Response(JSON.stringify({ ok: 1 }), { status: 200 }))) as typeof fetch;
    try {
      await cachedJson(path.join(wr, "_onbellek", "wikipedia"), `https://example.org/w?q=${researched}`);
    } finally {
      globalThis.fetch = realFetch;
    }
    return fakeResult;
  }) as unknown as typeof import("../src/lib/v3/research/SourceResearch").researchTopic;
  const input = { cacheDir: path.join(wr, "c"), konu: "Eiffel Tower sale", donem: "1925", dil: "en" as const, seconds: 90 } as unknown as Parameters<typeof research>[0];
  const depo: ReturnType<typeof researchDepoInput>[] = [];
  const opts = {
    bankDir,
    production: "prod-2",
    research,
    onStore: (r: { key: string; facts: number }) => void depo.push(researchDepoInput("made", { ...r, konu: "Eiffel Tower sale" })),
    onReuse: (r: { key: string; storedAt: string; facts: number }) => void depo.push(researchDepoInput("reused", { ...r, konu: "Eiffel Tower sale", production: "prod-2" })),
  };
  const first = await researchTopicReusing(input, opts);
  assert.equal(researched, 1);
  assert.equal(netCalls, 1);
  assert.equal(first.reused, undefined);
  const second = await researchTopicReusing({ ...input, konu: "sale of the Eiffel Tower" }, opts);
  assert.equal(researched, 1, "the same topic in other words: no second research");
  assert.equal(netCalls, 1, "no second network call");
  assert.ok(second.reused);
  assert.deepEqual(depo.map((d) => d.anahtar.split("|")[0]), ["research", "research-reuse"]);
  // both lines reach the Depo; writing the reuse twice for the same production adds nothing
  const written = await appendDepo(wr, depo);
  assert.equal(written.eklenen, 2, JSON.stringify(written.reddedilen));
  assert.equal((await appendDepo(wr, depo)).eklenen, 0);
  // another period, a long video, or hand-named articles are other researches
  await researchTopicReusing({ ...input, donem: "1889" }, opts);
  await researchTopicReusing({ ...input, seconds: 1200 }, opts);
  assert.equal(researched, 3);
  assert.notEqual(researchKey({ ...input, extraTitles: ["Eiffel Tower"] } as never), researchKey(input as never));
  // too old: researched again
  await researchTopicReusing(input, { ...opts, now: new Date(Date.now() + 90 * 86_400_000) });
  assert.equal(researched, 4, "a bank older than the limit is not trusted");
});

scenario("a kept bank that cannot be read is said and researched again, never half-trusted", async () => {
  const wr = path.join(tmp, "research-broken");
  const bankDir = path.join(wr, "bank");
  let researched = 0;
  const research = (async () => (researched++, fakeResult)) as unknown as typeof import("../src/lib/v3/research/SourceResearch").researchTopic;
  const input = { cacheDir: wr, konu: "Eiffel Tower sale", donem: "1925", dil: "en" as const, seconds: 90 } as unknown as Parameters<typeof research>[0];
  const logs: string[] = [];
  await researchTopicReusing({ ...input, log: (s: string) => logs.push(s) } as never, { bankDir, research });
  writeFileSync(path.join(bankDir, `${researchKey(input as never)}.json`), "{ not json");
  await researchTopicReusing({ ...input, log: (s: string) => logs.push(s) } as never, { bankDir, research });
  assert.equal(researched, 2);
  assert.ok(logs.some((l) => l.includes("okunamadı")), logs.join("|"));
});

scenario("a repeated period-picture lookup is told and written to the Depo once per production", async () => {
  const wr = path.join(tmp, "pictures");
  const logs: string[] = [];
  const ask = (production: string) => noteLookup(wr, { query: "Eiffel Tower construction 1888", periodEnd: 1889, production }, (s) => logs.push(s), new Date("2026-12-03T10:00:00.000Z"));
  assert.equal(await ask("prod-1"), false, "first time: made");
  assert.equal(await ask("prod-2"), true, "second time: reused");
  assert.equal(await ask("prod-2"), true);
  const kept = (await readDepo(wr)).kayitlar;
  assert.equal(kept.length, 2, "one lookup record and one reuse record for prod-2");
  assert.ok(kept.some((r) => r.baslik.includes("yeniden kullanıldı") && r.ozet.includes("prod-2")));
  assert.deepEqual(logs, []);
});

(async () => {
  for (const { name, fn } of queue) {
    try {
      await fn();
    } catch (e) {
      throw new Error(`${name}: ${(e as Error).stack ?? (e as Error).message}`);
    }
    scenarios++;
    console.log(`  ✓ ${name}`);
  }
  console.log(`PASS (${scenarios} scenarios)`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
