/**
 * V3 smoke: category labels for the brains' learning (owner plan, 30 Nov 2026, "kendini geliştirme kategoriye göre").
 * A lesson and a measured video may carry the production's `category`; recall with a category reads the lessons of that
 * category and the uncategorised ones; old records without a category read as before. Run:
 * npx tsx scripts/smoke-v3-category-learning.ts
 */
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { criticBriefing, lessonMix } from "../src/lib/v3/council/BrainBriefing";
import { allLessons, memoryDir, recall, remember } from "../src/lib/v3/council/ExperienceMemory";
import { CATEGORY_ID, readProductionCategory } from "../src/lib/v3/council/ProductionCategory";
import { loadChannelGoals, PERFORMANCE_METRICS, type VideoPerformanceRecord } from "../src/lib/v3/publish/ChannelGoals";
import { analyticsRecord } from "../src/lib/v3/publish/ChannelAnalyticsMap";
import { judgeAndTeach, teachRetention } from "../src/lib/v3/publish/ChannelLearning";
import { listPerformance, parsePerformanceInput, savePerformance } from "../src/lib/v3/publish/VideoPerformanceStore";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  scenarios++;
  console.log(`  ✓ ${name}`);
}

const tmp = (tag: string) => mkdtempSync(path.join(os.tmpdir(), `v3-cat-${tag}-`));
const texts = (ls: readonly { metin: string }[]) => ls.map((l) => l.metin);

async function seed(root: string): Promise<void> {
  // An old lesson as the memory held it before categories: no `category` key at all.
  mkdirSync(memoryDir(root), { recursive: true });
  appendFileSync(path.join(memoryDir(root), "kurgu.jsonl"), `${JSON.stringify({ tarih: "2026-11-01T00:00:00Z", bolum: "old", beyin: "kurgu", tur: "ders", konu: "senaryo", metin: "Old uncategorised lesson about pacing." })}\n`);
  await remember(root, { bolum: "war-1", beyin: "kurgu", tur: "ders", konu: "senaryo", metin: "War lesson: open on the army's move.", category: "tarih-savas" });
  await remember(root, { bolum: "sci-1", beyin: "kurgu", tur: "ders", konu: "senaryo", metin: "Science lesson: show the wow moment first.", category: "bilim" });
  await remember(root, { bolum: "any-1", beyin: "kurgu", tur: "ders", konu: "senaryo", metin: "Any-category lesson: keep the first line short." });
  await remember(root, { bolum: "rule", beyin: "kurgu", tur: "kural", konu: "kural", metin: "Standing owner rule: never leave a scene to the narrator alone." });
}

async function main(): Promise<void> {
  await scenario("a lesson keeps its category on disk; one written before categories still reads", async () => {
    const root = tmp("a");
    await seed(root);
    const all = await allLessons(root, "kurgu");
    assert.equal(all.length, 5, "assert.equal(all.length, 5)");
    assert.equal(all.find((l) => l.bolum === "war-1")!.category, "tarih-savas", "assert.equal(all.find((l) => l.bolum === \"war-1\")!.category, \"tarih-savas\")");
    assert.equal(all.find((l) => l.bolum === "old")!.category, undefined, "assert.equal(all.find((l) => l.bolum === \"old\")!.category, undefined)");
    assert.equal("category" in JSON.parse(readFileSync(path.join(memoryDir(root), "kurgu.jsonl"), "utf8").split("\n")[1]!), true, "assert.equal(\"category\" in JSON.parse(readFileSync(path.join(memoryDir(root), \"kurgu.jsonl\"), \"utf8\").split(\"\\n\")[1]!), true)");
  });

  await scenario("recall without a category is exactly as before: every lesson", async () => {
    const root = tmp("b");
    await seed(root);
    const r = await recall(root, "kurgu", { tur: ["kural", "ders"], limit: 10 });
    assert.equal(r.length, 5, "assert.equal(r.length, 5)");
  });

  await scenario("recall with a category reads that category and the uncategorised ones, never another category's; the owner's rules always stay", async () => {
    const root = tmp("c");
    await seed(root);
    const war = texts(await recall(root, "kurgu", { tur: ["kural", "ders"], limit: 10, category: "tarih-savas" }));
    assert.ok(war.includes("War lesson: open on the army's move."), "assert.ok(war.includes(\"War lesson: open on the army's move.\"))");
    assert.ok(war.includes("Old uncategorised lesson about pacing."), "the old uncategorised lesson is kept");
    assert.ok(war.includes("Any-category lesson: keep the first line short."), "assert.ok(war.includes(\"Any-category lesson: keep the first line short.\"))");
    assert.ok(war.includes("Standing owner rule: never leave a scene to the narrator alone."), "rules are never filtered by category");
    assert.ok(!war.includes("Science lesson: show the wow moment first."), "another category's lesson is left out");
    const none = texts(await recall(root, "kurgu", { tur: "ders", limit: 10, category: "ekonomi" }));
    assert.deepEqual(none.sort(), ["Any-category lesson: keep the first line short.", "Old uncategorised lesson about pacing."], "a category with no lessons still gets the shared ones");
  });

  await scenario("of equally relevant lessons the asked category comes first, even when older", async () => {
    const root = tmp("d");
    await remember(root, { bolum: "war-1", beyin: "kurgu", tur: "ders", konu: "senaryo", metin: "Older war lesson.", category: "tarih-savas" });
    await remember(root, { bolum: "any-1", beyin: "kurgu", tur: "ders", konu: "senaryo", metin: "Newer shared lesson." });
    assert.deepEqual(texts(await recall(root, "kurgu", { tur: "ders", limit: 1, category: "tarih-savas" })), ["Older war lesson."], "assert.deepEqual(texts(await recall(root, \"kurgu\", { tur: \"ders\", limit: 1, category: \"tarih-savas\" })), [\"Older war lesson.\"])");
    assert.deepEqual(texts(await recall(root, "kurgu", { tur: "ders", limit: 1 })), ["Newer shared lesson."], "without a category the newest wins as before");
  });

  await scenario("the briefings pass the category through", async () => {
    const root = tmp("e");
    await seed(root);
    const mixed = await lessonMix(root, "kurgu", { konu: "senaryo pacing army", category: "tarih-savas" });
    assert.ok(!mixed.includes("Science lesson: show the wow moment first."), "assert.ok(!mixed.includes(\"Science lesson: show the wow moment first.\"))");
    assert.ok(mixed.length >= 2, "assert.ok(mixed.length >= 2)");
    const critic = await criticBriefing(root, "kurgu", "senaryo", undefined, "bilim");
    assert.ok(critic.includes("Science lesson: show the wow moment first."), "assert.ok(critic.includes(\"Science lesson: show the wow moment first.\"))");
    assert.ok(!critic.includes("War lesson: open on the army's move."), "assert.ok(!critic.includes(\"War lesson: open on the army's move.\"))");
    const plain = await criticBriefing(root, "kurgu", "senaryo");
    assert.ok(plain.includes("War lesson: open on the army's move.") || plain.includes("Science lesson: show the wow moment first."), "without a category nothing is filtered");
  });

  await scenario("the production's category comes from kategori-cozumu.json; a placeholder is none, a broken file is loud", async () => {
    const dir = tmp("f");
    assert.equal(await readProductionCategory(dir), undefined, "no file");
    assert.equal(await readProductionCategory(undefined), undefined, "assert.equal(await readProductionCategory(undefined), undefined)");
    writeFileSync(path.join(dir, "kategori-cozumu.json"), JSON.stringify({ kategori: "tarih-savas", guven: 0.9 }));
    assert.equal(await readProductionCategory(dir), "tarih-savas", "assert.equal(await readProductionCategory(dir), \"tarih-savas\")");
    writeFileSync(path.join(dir, "kategori-cozumu.json"), JSON.stringify({ kategori: "tarif.schema" }));
    assert.equal(await readProductionCategory(dir), undefined, "assert.equal(await readProductionCategory(dir), undefined)");
    assert.ok(!CATEGORY_ID.test("Bad Id") && CATEGORY_ID.test("uzay-1"), "assert.ok(!CATEGORY_ID.test(\"Bad Id\") && CATEGORY_ID.test(\"uzay-1\"))");
    writeFileSync(path.join(dir, "kategori-cozumu.json"), "{ nope");
    await assert.rejects(readProductionCategory(dir), /V3_CATEGORY_UNREADABLE/);
  });

  await scenario("a measured video carries its category; old records without one still read", async () => {
    const root = tmp("g");
    const parsed = parsePerformanceInput({ videoId: "q8JW_i5Gt0M", sureSn: 44, olcumAni: "48s", olcumTarihi: "2026-11-20", category: "tarih-savas", metrikler: { goruntuleme: 1000 } });
    assert.equal(parsed.category, "tarih-savas", "assert.equal(parsed.category, \"tarih-savas\")");
    assert.equal(parsePerformanceInput({ videoId: "q8JW_i5Gt0M", sureSn: 44, olcumAni: "48s", metrikler: {} }).category, undefined, "optional");
    assert.equal(parsePerformanceInput({ videoId: "q8JW_i5Gt0M", sureSn: 44, olcumAni: "48s", category: "Bad Id!", metrikler: {} }).category, undefined, "a malformed label is dropped");
    await savePerformance(root, parsed);
    // A record file written before categories: no `category` key.
    const old = { ...parsePerformanceInput({ videoId: "AAAAAAAAAAA", sureSn: 30, olcumAni: "7g", olcumTarihi: "2026-11-01", metrikler: {} }) };
    await savePerformance(root, old);
    const listed = await listPerformance(root);
    assert.equal(listed.length, 2, "assert.equal(listed.length, 2)");
    assert.deepEqual(listed.map((r) => r.category).sort((a, b) => String(a).localeCompare(String(b))), ["tarih-savas", undefined], "assert.deepEqual(listed.map((r) => r.category).sort((a, b) => String(a).localeCompare(String(b))), [\"tarih-savas\", undefined])");
    const api = analyticsRecord({ video: { videoId: "q8JW_i5Gt0M", title: "t", durationS: 44, publishedAt: "2026-11-18T10:00:00Z", views: 5 } as never, moment: { olcumAni: "48s", endDate: "2026-11-20" }, category: "bilim" });
    assert.equal(api.category, "bilim", "assert.equal(api.category, \"bilim\")");
    assert.equal(analyticsRecord({ video: { videoId: "q8JW_i5Gt0M", title: "t", durationS: 44, publishedAt: "2026-11-18T10:00:00Z", views: 5 } as never, moment: { olcumAni: "48s", endDate: "2026-11-20" } }).category, undefined, "assert.equal(analyticsRecord({ video: { videoId: \"q8JW_i5Gt0M\", title: \"t\", durationS: 44, publishedAt: \"2026-11-18T10:00:00Z\", views: 5 } as never, moment: { olcumAni: \"48s\", endDate: \"2026-11-20\" } }).category, undefined)");
  });

  await scenario("lessons taught from a measured video carry its category (judge and retention), uncategorised records teach as before", async () => {
    const goals = loadChannelGoals(path.join(process.cwd(), "content", "v3"))!;
    const record = (category?: string): VideoPerformanceRecord => ({
      schemaVersion: 1,
      videoId: "q8JW_i5Gt0M",
      baslik: "How did a general cross the Alps?",
      sureSn: 44,
      olcumTarihi: "2026-11-20",
      olcumAni: "48s",
      kaynak: "studio-elle",
      metrikler: Object.fromEntries(PERFORMANCE_METRICS.map((k) => [k, k === "izlemeyiSecenler" ? 0.52 : k === "ortIzlemeSn" ? 23 : null])) as VideoPerformanceRecord["metrikler"],
      ...(category ? { category } : {}),
    });
    const root = tmp("h");
    await judgeAndTeach({ workRoot: root, goals, record: record("tarih-savas"), others: [] });
    const lessons = await allLessons(root, "kurgu");
    assert.ok(lessons.length >= 1, "assert.ok(lessons.length >= 1)");
    assert.ok(lessons.every((l) => l.category === "tarih-savas"), "assert.ok(lessons.every((l) => l.category === \"tarih-savas\"))");
    const plain = tmp("i");
    await judgeAndTeach({ workRoot: plain, goals, record: record(), others: [] });
    assert.ok((await allLessons(plain, "kurgu")).every((l) => l.category === undefined), "assert.ok((await allLessons(plain, \"kurgu\")).every((l) => l.category === undefined))");
    const found = await teachRetention(root, { ...record("tarih-savas"), tutma: [] } as VideoPerformanceRecord);
    assert.ok(Array.isArray(found), "assert.ok(Array.isArray(found))");
  });

  await scenario("the producer labels its own lessons and recalls by category", () => {
    const producer = readFileSync(path.join(process.cwd(), "scripts", "atolye-v3.ts"), "utf8");
    assert.match(producer, /const categoryLabel = \(\) => readProductionCategory\(work\)/);
    assert.match(producer, /tur: "ders", konu: "senaryo", metin: l\.metin, \.\.\.labelled/);
    assert.match(producer, /recall\(paths\.workRoot, "kurgu", \{ limit: 4, filter: \(l\) => !isReferenceLesson\(l\), \.\.\.\(category \? \{ category \} : \{\}\) \}\)/);
    assert.match(producer, /categoryLabel\(\)\.then\(\(cat\) => criticBriefing\(/);
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
