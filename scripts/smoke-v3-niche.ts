/**
 * V3 smoke: the niche analyst (owner, 4 Dec 2026: "Niş yapay zekâ istiyorum: güncel günlük rapor verecek ..."). Offline: a
 * fake fetcher answers the OAuth token, search.list and videos.list calls with canned JSON, a fake model answers the idea
 * prompts; no network, no model, no order. Run: npx tsx scripts/smoke-v3-niche.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TASK_BRAIN } from "../src/lib/v3/council/BrainCouncilFeed";
import { CYCLE_TASKS, cycleDue, type CycleRecord, TASK_EVERY_H, TASK_NAMES } from "../src/lib/v3/council/SelfImprovement";
import { RECONNECT_NOTICE } from "../src/lib/v3/publish/YoutubeAnalytics";
import type { Fetcher } from "../src/lib/v3/publish/YoutubeAuth";
import { recipeIds, loadRecipe, recipeYoutube } from "../src/lib/v3/research/CategoryRecipe";
import { dayIndexOf, ideaCandidates, localDateOf, MAX_IDEAS, nicheIdeaPrompt, nichePatterns, nicheQueries, nicheScoutDue, parseNicheIdeas, QUERIES_PER_CATEGORY, rankTop, TOP_N, viewsPerHour } from "../src/lib/v3/research/NicheAnalyst";
import { listNicheReportDates, nicheLatestFile, nicheReportFile, readLatestNicheReport, readLatestUsableNicheReport, readNicheReport, writeNicheReport } from "../src/lib/v3/research/NicheReportStore";
import { parseIsoDuration, runNicheScout, searchTop, SEARCH_UNITS } from "../src/lib/v3/research/NicheScout";
import type { NicheReport, NicheVideo } from "../src/lib/v3/research/NicheTypes";

const repo = process.cwd();
const contentRoot = path.join(repo, "content", "v3");
const NOW = new Date(2026, 11, 4, 9, 0, 0);
const HOUR = 3_600_000;

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
  console.log(`  ✓ ${name}`);
}

const video = (id: string, title: string, over: Partial<NicheVideo> = {}): NicheVideo => ({
  id,
  title,
  channel: "Some Channel",
  publishedAt: new Date(NOW.getTime() - 10 * HOUR).toISOString(),
  views: 1000,
  durationS: 600,
  isShort: false,
  viewsPerHour: 100,
  ...over,
});

/** A fake YouTube: the OAuth token endpoint, search.list and videos.list, counting every call and remembering the URLs. */
function fakeYoutube(opts: { reconnect?: boolean; quotaAfter?: number } = {}) {
  const calls = { token: 0, search: 0, videos: 0 };
  const urls: string[] = [];
  const catalog = new Map<string, Record<string, unknown>>();
  const fetcher: Fetcher = async (input) => {
    urls.push(input);
    if (input.startsWith("https://oauth2.googleapis.com/token")) {
      calls.token++;
      return opts.reconnect ? new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }) : new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    }
    if (input.includes("/youtube/v3/search?")) {
      calls.search++;
      if (opts.quotaAfter !== undefined && calls.search > opts.quotaAfter) return new Response(JSON.stringify({ error: { errors: [{ reason: "quotaExceeded" }] } }), { status: 403 });
      const n = calls.search;
      const query = new URL(input).searchParams.get("q") ?? "";
      const ids = ["a", "b", "c"].map((k) => `v${n}${k}`);
      ids.forEach((id, i) => {
        catalog.set(id, {
          id,
          snippet: { title: i === 0 ? `Why ${query} still matters ${n}` : `The story of ${query} part ${n}${i}`, channelTitle: `Channel ${n}${i}`, publishedAt: new Date(NOW.getTime() - (i + 2) * HOUR).toISOString() },
          statistics: { viewCount: String(10_000 * (3 - i) * n), likeCount: "50" },
          contentDetails: { duration: i === 1 ? "PT45S" : "PT10M30S" },
        });
      });
      return new Response(JSON.stringify({ items: ids.map((id) => ({ id: { videoId: id } })) }), { status: 200 });
    }
    if (input.includes("/youtube/v3/videos?")) {
      calls.videos++;
      const ids = (new URL(input).searchParams.get("id") ?? "").split(",");
      return new Response(JSON.stringify({ items: ids.map((id) => catalog.get(id)).filter(Boolean) }), { status: 200 });
    }
    throw new Error(`unexpected URL in the smoke: ${input}`);
  };
  return { fetcher, calls, urls };
}

/** A secrets folder with a Desktop-app client and a token file, as `youtube.ts baglan` leaves them. */
function secretsDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "v3-niche-secrets-"));
  writeFileSync(path.join(dir, "client.json"), JSON.stringify({ installed: { client_id: "id", client_secret: "secret" } }));
  writeFileSync(path.join(dir, "token.json"), JSON.stringify({ refreshToken: "r", channelId: "UC".padEnd(24, "x"), channelTitle: "t", scope: "x", baglandi: "2026-12-01T00:00:00Z" }));
  return dir;
}

const IDEAS_ANSWER = {
  ideas: [
    { topic: "The fall of Constantinople in 1453", why: "Several top titles carry a year, and a siege story fits the measured length.", format: "long", titleExample: "How Constantinople Fell in 1453" },
    { topic: "Public execution at the Tower of London", why: "It is a grim topic that the numbers above happen to favour.", format: "short", titleExample: "The Tower of London Executions" },
    { topic: "The Dust Bowl and the great migration", why: "A short explanatory topic that the data shows is watched a lot.", format: "Short", titleExample: "Why the Dust Bowl Happened" },
    { topic: "tiny", why: "this reason is long enough to pass the length check here", format: "long", titleExample: "x" },
  ],
};

async function main(): Promise<void> {
  await scenario("queries come from each recipe's own tag hints: every category, two distinct hints each, moving with the day", () => {
    const a = nicheQueries(contentRoot, 100);
    const b = nicheQueries(contentRoot, 101);
    assert.deepEqual(Object.keys(a).sort(), recipeIds(contentRoot));
    assert.ok(Object.keys(a).length >= 7, "seven categories since inventions (4 Dec 2026)");
    for (const id of recipeIds(contentRoot)) {
      const hints = recipeYoutube(loadRecipe(contentRoot, id))!.tagHints;
      assert.equal(a[id]!.length, QUERIES_PER_CATEGORY, id);
      assert.equal(new Set(a[id]).size, QUERIES_PER_CATEGORY, id);
      for (const q of [...a[id]!, ...b[id]!]) assert.ok(hints.includes(q), `${id}: "${q}" is not one of the recipe's tagHints`);
      assert.notDeepEqual(a[id], b[id], `${id}: the next day asks different hints`);
    }
    assert.equal(dayIndexOf("1970-01-02"), 1);
    assert.ok(source("src/lib/v3/research/NicheAnalyst.ts").indexOf("military history") < 0, "no query is written in the analyst");
  });

  await scenario("ranking is by views per hour (a fresh upload counts as one hour), one entry per id, at most ten", () => {
    assert.equal(viewsPerHour(600, new Date(NOW.getTime() - 3 * HOUR).toISOString(), NOW), 200);
    assert.equal(viewsPerHour(500, new Date(NOW.getTime() - 60_000).toISOString(), NOW), 500, "under an hour is one hour");
    const many = Array.from({ length: 14 }, (_, i) => video(`id${i}`, `Title ${i}`, { viewsPerHour: i * 10, views: 5 }));
    const top = rankTop([...many, video("id3", "dupe", { viewsPerHour: 9999 })]);
    assert.equal(top.length, TOP_N);
    assert.deepEqual(top.map((v) => v.id).slice(0, 3), ["id13", "id12", "id11"]);
    assert.equal(top.filter((v) => v.id === "id3").length, 0, "the first sight of an id is kept (id3 is below the cut)");
    assert.ok(top.every((v, i) => i === 0 || top[i - 1]!.viewsPerHour >= v.viewsPerHour));
  });

  await scenario("durations parse from ISO-8601 and a live stream's P0D or a bad text is not a length", () => {
    assert.equal(parseIsoDuration("PT1H2M3S"), 3723);
    assert.equal(parseIsoDuration("PT45S"), 45);
    assert.equal(parseIsoDuration("PT10M"), 600);
    assert.equal(parseIsoDuration("P1DT5M"), 86_700);
    assert.equal(parseIsoDuration("P0D"), 0);
    for (const bad of ["", "PT", "P", "1:02", "10 minutes"]) assert.equal(parseIsoDuration(bad), undefined, bad);
  });

  await scenario("searchTop asks search.list by view count for the last 7 days, then videos.list; Shorts are split, unusable videos dropped", async () => {
    const urls: string[] = [];
    const search = { items: [{ id: { videoId: "s1" } }, { id: { videoId: "s2" } }, { id: { videoId: "s3" } }, { id: { videoId: "s4" } }, { id: { kind: "youtube#channel" } }] };
    const published = new Date(NOW.getTime() - 5 * HOUR).toISOString();
    const details = {
      items: [
        { id: "s1", snippet: { title: "Long one", channelTitle: "A", publishedAt: published }, statistics: { viewCount: "5000", likeCount: "10", commentCount: "3" }, contentDetails: { duration: "PT12M" } },
        { id: "s2", snippet: { title: "A Short", channelTitle: "B", publishedAt: published }, statistics: { viewCount: "9000" }, contentDetails: { duration: "PT59S" } },
        { id: "s3", snippet: { title: "Live", channelTitle: "C", publishedAt: published }, statistics: { viewCount: "9000" }, contentDetails: { duration: "P0D" } },
        { id: "s4", snippet: { title: "Hidden views", channelTitle: "D", publishedAt: published }, statistics: {}, contentDetails: { duration: "PT5M" } },
      ],
    };
    const fetcher: Fetcher = async (url) => {
      urls.push(url);
      return new Response(JSON.stringify(url.includes("/search?") ? search : details), { status: 200 });
    };
    const after = new Date(NOW.getTime() - 7 * 24 * HOUR).toISOString();
    const out = await searchTop(fetcher, "tok", "animated military history", after, NOW);
    const s = new URL(urls[0]!).searchParams;
    assert.equal(s.get("order"), "viewCount");
    assert.equal(s.get("type"), "video");
    assert.equal(s.get("maxResults"), "15");
    assert.equal(s.get("relevanceLanguage"), "en");
    assert.equal(s.get("publishedAfter"), after);
    assert.equal(s.get("q"), "animated military history");
    const v = new URL(urls[1]!).searchParams;
    assert.equal(v.get("part"), "statistics,contentDetails,snippet");
    assert.equal(v.get("id"), "s1,s2,s3,s4");
    assert.deepEqual(out.map((x) => [x.id, x.isShort, x.durationS, x.views, x.likes, x.comments]), [["s1", false, 720, 5000, 10, 3], ["s2", true, 59, 9000, undefined, undefined]]);
    assert.equal(out[1]!.viewsPerHour, 1800);
    const refused: Fetcher = async () => new Response(JSON.stringify({ error: { errors: [{ reason: "quotaExceeded" }] } }), { status: 403 });
    await assert.rejects(searchTop(refused, "tok", "q", after, NOW), /^Error: YOUTUBE_QUOTA: http 403 quotaExceeded/);
    const broken: Fetcher = async () => new Response("nope", { status: 500 });
    await assert.rejects(searchTop(broken, "tok", "q", after, NOW), /YOUTUBE_SEARCH: http 500/);
  });

  await scenario("patterns are counts and medians of the data: questions, Shorts, lengths, numbers, shared words", () => {
    const videos = [
      video("1", "Why Rome Fell in 476", { durationS: 600, viewsPerHour: 300 }),
      video("2", "How the Roman Empire Fell", { durationS: 1200, viewsPerHour: 200 }),
      video("3", "What Rome Did in 476", { durationS: 50, isShort: true, viewsPerHour: 100 }),
      video("4", "The Empire Strikes 2 Times", { durationS: 70, isShort: true, viewsPerHour: 400 }),
      video("5", "Whyte Horses", { durationS: 900, viewsPerHour: 50 }),
    ];
    const p = nichePatterns(videos);
    assert.equal(p.sample, 5);
    assert.deepEqual([p.shorts, p.longs], [2, 3]);
    assert.deepEqual(p.questionWords, { why: 1, how: 1, what: 1 });
    assert.equal(p.questionTitles, 3, "Whyte is not Why");
    assert.equal(p.medianShortDurationS, 60);
    assert.equal(p.medianLongDurationS, 900);
    assert.equal(p.medianViewsPerHour, 200);
    assert.equal(p.numberTitles, 3);
    assert.deepEqual(p.commonNumbers, [{ value: "476", count: 2 }]);
    assert.deepEqual(p.commonWords.map((w) => [w.word, w.count]), [["empire", 2], ["fell", 2], ["rome", 2]]);
    const none = nichePatterns([]);
    assert.deepEqual([none.sample, none.medianViewsPerHour, none.medianShortDurationS, none.commonWords.length], [0, 0, undefined, 0]);
    const prompt = nicheIdeaPrompt("tarih-savas", videos, p, loadRecipe(contentRoot, "tarih-savas"));
    assert.match(prompt, /^You are the niche analyst/);
    assert.match(prompt, /JSON only/);
    assert.match(prompt, /Why Rome Fell in 476/);
    assert.ok(!prompt.includes("Some Channel"), "channel names are not shown to the model");
    assert.match(prompt, /up to 4 NEW video topics/);
  });

  await scenario("an answer is checked: short topic or reason, bad format, copied title, another channel's name and a forbidden topic are dropped; limited is marked", () => {
    const top = [video("t1", "How the Roman Empire Fell", { channel: "Kurzgesagt Style" }), video("t2", "The Dust Bowl Explained", { channel: "History" })];
    const ok = { topic: "The siege of Vienna in 1683", why: "A siege story with a year in the title, like the top ones.", format: "long", titleExample: "How Vienna Held in 1683" };
    const answer = {
      ideas: [
        ok,
        { ...ok, topic: "Tiny", titleExample: "A different title" },
        { ...ok, topic: "The Silk Road trade in detail", why: "too short" },
        { ...ok, topic: "The Panama Canal story told fast", format: "medium" },
        { ...ok, topic: "How the Roman Empire Fell" },
        { ...ok, topic: "The great plague of London", titleExample: "the dust bowl explained!" },
        { ...ok, topic: "Why kurzgesagt style videos win", titleExample: "A fresh title here" },
        { ...ok, topic: "Public execution at the Tower of London", titleExample: "Tower of London Executions" },
        { ...ok, topic: "The massacre at Wounded Knee, 1890", titleExample: "Wounded Knee Explained" },
        { ...ok, topic: "The siege of Vienna in 1683", titleExample: "Duplicate topic" },
        { ...ok, topic: "The Dust Bowl and the great migration", format: " Short ", titleExample: "Why the Dust Bowl Happened" },
        "not an object",
        { topic: 5 },
      ],
    };
    assert.equal(ideaCandidates(answer).length, 13);
    const ideas = parseNicheIdeas(answer, contentRoot, top);
    assert.deepEqual(ideas.map((i) => i.topic), ["The siege of Vienna in 1683", "The massacre at Wounded Knee, 1890", "The Dust Bowl and the great migration"]);
    const knee = ideas.find((i) => i.topic.includes("Wounded Knee"))!;
    assert.equal(knee.risk, "limited");
    assert.match(knee.riskReason ?? "", /\S/);
    assert.equal(ideas.find((i) => i.topic.includes("Vienna"))!.risk, undefined);
    assert.equal(ideas.find((i) => i.topic.includes("Dust Bowl"))!.format, "short", "the format is read case-insensitively");
    assert.ok(!ideas.some((i) => /execution|Tiny|kurzgesagt|Roman Empire Fell|plague/i.test(i.topic)), "forbidden, short, channel-named, copied ones are gone");
    assert.deepEqual(parseNicheIdeas(undefined, contentRoot), []);
    assert.deepEqual(parseNicheIdeas({ ideas: "x" }, contentRoot), []);
    const flood = { ideas: Array.from({ length: 9 }, (_, i) => ({ ...ok, topic: `The siege number ${i} of the long war`, titleExample: `Siege ${i}` })) };
    assert.equal(parseNicheIdeas(flood, contentRoot).length, MAX_IDEAS);
  });

  await scenario("the store writes the dated report and son.json atomically and reads them back; an unreadable file is an error, not an empty report", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-niche-store-"));
    assert.equal(await readLatestNicheReport(root), undefined);
    assert.deepEqual(await listNicheReportDates(root), []);
    const good: NicheReport = { date: "2026-12-02", generatedAt: "2026-12-02T08:00:00.000Z", categories: [{ categoryId: "uzay", top: [video("x", "Moon")], patterns: nichePatterns([video("x", "Moon")]), ideas: [] }], quotaUnits: 1212 };
    const skipped: NicheReport = { date: "2026-12-03", generatedAt: "2026-12-03T08:00:00.000Z", categories: [], skipped: RECONNECT_NOTICE };
    await writeNicheReport(root, good);
    await writeNicheReport(root, skipped);
    assert.deepEqual(await readLatestNicheReport(root), skipped);
    assert.deepEqual(await readNicheReport(root, "2026-12-02"), good);
    assert.equal(await readNicheReport(root, "2026-12-09"), undefined);
    assert.equal(await readNicheReport(root, "../x"), undefined);
    assert.deepEqual(await listNicheReportDates(root), ["2026-12-02", "2026-12-03"]);
    assert.deepEqual(await readLatestUsableNicheReport(root), good, "the last day with videos, past a skipped day");
    assert.ok(!existsSyncTmp(nicheLatestFile(root)) && !existsSyncTmp(nicheReportFile(root, "2026-12-03")), "no temp file is left");
    writeFileSync(nicheLatestFile(root), "{ broken");
    await assert.rejects(readLatestNicheReport(root), /V3_NICHE_REPORT_UNREADABLE/);
    writeFileSync(nicheLatestFile(root), JSON.stringify({ date: "x" }));
    await assert.rejects(readLatestNicheReport(root), /V3_NICHE_REPORT_UNREADABLE/);
    await assert.rejects(writeNicheReport(root, { ...good, date: "yesterday" }), /V3_NICHE_REPORT_DATE/);
  });

  await scenario("a full run: two searches per category (100 units each + one videos call each), videos ranked, ideas checked, report and son.json written", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-niche-run-"));
    mkdirSync(path.join(root, "_kutuphane", "kanal"), { recursive: true });
    writeFileSync(path.join(root, "_kutuphane", "kanal", "analiz-raporu.md"), "# Kanal analisti\n\n## 1. Kanca: ilk 5 saniye\n\n- Bulgu: x\n\n## 2. Süre: kısa daha iyi\n");
    const yt = fakeYoutube();
    const prompts: string[] = [];
    const n = recipeIds(contentRoot).length;
    const run = await runNicheScout({ workRoot: root, contentRoot, settings: { dir: secretsDir() }, fetcher: yt.fetcher, gpuTempC: 55, now: NOW, ideate: async (p) => (prompts.push(p), IDEAS_ANSWER) });
    assert.equal(run.ran, true);
    assert.equal(yt.calls.search, 2 * n, "every category, two queries each");
    assert.equal(yt.calls.videos, 2 * n);
    assert.equal(yt.calls.token, 1, "one access token serves the whole run");
    assert.ok(yt.calls.search * SEARCH_UNITS <= 1400, "seven categories stay at 1,400 search units");
    const report = run.report!;
    assert.equal(report.date, "2026-12-04");
    assert.equal(report.quotaUnits, 2 * n * SEARCH_UNITS + 2 * n);
    assert.equal(report.skipped, undefined);
    assert.deepEqual(report.ownChannel, ["1. Kanca: ilk 5 saniye", "2. Süre: kısa daha iyi"]);
    assert.deepEqual(report.categories.map((c) => c.categoryId).sort(), recipeIds(contentRoot));
    for (const c of report.categories) {
      assert.equal(c.top.length, 6, "two queries of three videos");
      assert.ok(c.top.every((v, i) => i === 0 || c.top[i - 1]!.viewsPerHour >= v.viewsPerHour), "ranked by views per hour");
      assert.equal(c.patterns.sample, 6);
      assert.equal(c.patterns.shorts, 2);
      assert.deepEqual(c.ideas.map((i) => i.topic), ["The fall of Constantinople in 1453", "The Dust Bowl and the great migration"], `${c.categoryId}: the execution idea and the tiny one are dropped`);
    }
    assert.equal(prompts.length, n);
    assert.match(report.notes?.join(" ") ?? "", /2 fikir elendi/);
    assert.deepEqual(await readLatestNicheReport(root), report);
    assert.ok(existsSync(nicheReportFile(root, "2026-12-04")));
    assert.equal(readFileSync(nicheLatestFile(root), "utf8"), readFileSync(nicheReportFile(root, "2026-12-04"), "utf8"), "son.json is a copy of the day's file");
    const s = new URL(yt.urls.find((u) => u.includes("/search?"))!).searchParams;
    assert.equal(s.get("publishedAfter"), new Date(NOW.getTime() - 7 * 24 * HOUR).toISOString());
  });

  await scenario("a warm card (72 °C) or an unreadable one: videos and patterns are written, ideas are empty, a note says why, the model is never asked", async () => {
    for (const temp of [72, undefined]) {
      const root = mkdtempSync(path.join(os.tmpdir(), "v3-niche-hot-"));
      let asked = 0;
      const run = await runNicheScout({ workRoot: root, contentRoot, settings: { dir: secretsDir() }, fetcher: fakeYoutube().fetcher, ...(temp === undefined ? {} : { gpuTempC: temp }), now: NOW, ideate: async () => (asked++, IDEAS_ANSWER) });
      assert.equal(asked, 0);
      assert.ok(run.report!.categories.length === recipeIds(contentRoot).length && run.report!.categories.every((c) => c.top.length > 0 && c.ideas.length === 0));
      assert.match((run.report!.notes ?? []).join(" "), temp === undefined ? /sıcaklığı okunamadı/ : /72 °C/);
    }
  });

  await scenario("a dead refresh token is a report that says so (RECONNECT_NOTICE), never a throw; an earlier good day stays readable", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-niche-dead-"));
    const earlier: NicheReport = { date: "2026-12-03", generatedAt: "2026-12-03T08:00:00.000Z", categories: [{ categoryId: "uzay", top: [video("m", "Moon")], patterns: nichePatterns([video("m", "Moon")]), ideas: [] }] };
    await writeNicheReport(root, earlier);
    const yt = fakeYoutube({ reconnect: true });
    const run = await runNicheScout({ workRoot: root, contentRoot, settings: { dir: secretsDir() }, fetcher: yt.fetcher, gpuTempC: 50, now: NOW, ideate: async () => IDEAS_ANSWER });
    assert.equal(run.ran, true);
    assert.equal(run.report!.skipped, RECONNECT_NOTICE);
    assert.deepEqual(run.report!.categories, []);
    assert.equal(yt.calls.search, 0);
    assert.equal((await readLatestNicheReport(root))!.skipped, RECONNECT_NOTICE);
    assert.deepEqual(await readLatestUsableNicheReport(root), earlier);
    const noToken = mkdtempSync(path.join(os.tmpdir(), "v3-niche-notoken-"));
    const r2 = await runNicheScout({ workRoot: root, contentRoot, settings: { dir: noToken }, fetcher: yt.fetcher, now: new Date(NOW.getTime() + 24 * HOUR) });
    assert.match(r2.report!.skipped ?? "", /YouTube bağlı değil/);
  });

  await scenario("the daily quota running out ends the searching and is noted; what was found is kept; a run with nothing found says so", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-niche-quota-"));
    const yt = fakeYoutube({ quotaAfter: 3 });
    const run = await runNicheScout({ workRoot: root, contentRoot, settings: { dir: secretsDir() }, fetcher: yt.fetcher, gpuTempC: 50, now: NOW });
    assert.equal(yt.calls.search, 4, "the fourth search is refused and no fifth is asked");
    assert.ok(run.report!.categories.some((c) => c.top.length > 0));
    assert.match((run.report!.notes ?? []).join(" "), /günlük kotası doldu/);
    assert.match((run.report!.notes ?? []).join(" "), /model verilmedi/);
    const root2 = mkdtempSync(path.join(os.tmpdir(), "v3-niche-quota0-"));
    const r2 = await runNicheScout({ workRoot: root2, contentRoot, settings: { dir: secretsDir() }, fetcher: fakeYoutube({ quotaAfter: 0 }).fetcher, now: NOW });
    assert.match(r2.report!.skipped ?? "", /arama sonuç vermedi/);
    assert.deepEqual(r2.report!.categories, []);
  });

  await scenario("nothing runs and nothing is written while an order runs or waits", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v3-niche-order-"));
    const yt = fakeYoutube();
    const run = await runNicheScout({ workRoot: root, contentRoot, settings: { dir: secretsDir() }, fetcher: yt.fetcher, ordersRunning: true, now: NOW });
    assert.equal(run.ran, false);
    assert.equal(yt.urls.length, 0);
    assert.equal(await readLatestNicheReport(root), undefined);
  });

  await scenario("the watcher's daily decision: after 07:00, once a day, never with an order, off with ATOLYE_V3_NIS=0, a failure waits half an hour", () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 4, h, m);
    const base = { ordersRunning: false, env: {} };
    assert.equal(localDateOf(at(9)), "2026-12-04");
    assert.equal(nicheScoutDue({ ...base, now: at(6, 59) }), false, "before 07:00");
    assert.equal(nicheScoutDue({ ...base, now: at(7) }), true);
    assert.equal(nicheScoutDue({ ...base, now: at(23), lastReportDate: "2026-12-03" }), true, "yesterday's report");
    assert.equal(nicheScoutDue({ ...base, now: at(9), lastReportDate: "2026-12-04" }), false, "already today (a skipped report counts too)");
    assert.equal(nicheScoutDue({ ...base, now: at(9), ordersRunning: true }), false);
    assert.equal(nicheScoutDue({ ...base, now: at(9), env: { ATOLYE_V3_NIS: "0" } }), false);
    assert.equal(nicheScoutDue({ ...base, now: at(9), lastFailureAt: at(8, 45).getTime() }), false, "30-minute back-off");
    assert.equal(nicheScoutDue({ ...base, now: at(9), lastFailureAt: at(8, 20).getTime() }), true);
  });

  await scenario("the task is in the idle cycle before brainStudy (20 h, research brain), the watcher starts it, and its cycles do not push the full cycle back", () => {
    const tasks = CYCLE_TASKS as readonly string[];
    assert.equal(tasks.indexOf("nicheScout"), tasks.indexOf("brainStudy") - 1);
    assert.equal(TASK_NAMES.nicheScout, "Niş analisti: günlük trend raporu ve konu önerileri");
    assert.equal(TASK_EVERY_H.nicheScout, 20);
    assert.equal(TASK_BRAIN.nicheScout, "arastirma");
    const rec = (bitis: string, gorev: string): CycleRecord => ({ basla: bitis, bitis, maliyetUsd: 0, gorevler: [{ gorev, sonuc: "tamam", ayrinti: "x", bitis }] }) as unknown as CycleRecord;
    const full = rec("2026-12-04T00:00:00Z", "istekler");
    const niche = rec("2026-12-04T05:00:00Z", "nicheScout");
    assert.equal(cycleDue([full, niche], { now: Date.parse("2026-12-04T05:30:00Z") }), true, "5 h after the full cycle is due although a niche-only cycle ran 30 minutes ago");
    const gelisim = source("scripts/v3/gelisim.ts");
    assert.match(gelisim, /task === "nicheScout"[\s\S]*runNicheScout\([\s\S]*provider: "ollama"[\s\S]*gpuTemperature\(\)/);
    assert.match(gelisim, /ATOLYE_V3_NIS === "0"/);
    const yapim = source("scripts/v3/yapim.ts");
    assert.match(yapim, /dailyNicheScout\(paths\)\.catch/);
    assert.match(yapim, /"dongu", "--zorla", "--yalniz", "nicheScout"/);
    assert.match(yapim, /NICHE_SCOUT_TIMEOUT_MS = 20 \* 60_000/);
    assert.match(yapim, /nicheScoutDue\(/);
    assert.doesNotMatch(yapim.slice(yapim.indexOf("async function dailyNicheScout"), yapim.indexOf("async function eveningDevelopment")), /kuyruk|siparis/, "the daily run never starts an order");
  });

  await scenario("NicheReportStore (read by the live server) imports nothing but node:fs, node:path and types; the types file imports nothing", () => {
    const imports = (file: string) => [...source(file).matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']/gm)].map((m) => m[1]!).sort();
    assert.deepEqual(imports("src/lib/v3/research/NicheReportStore.ts"), ["./NicheTypes", "node:fs", "node:path"]);
    assert.doesNotMatch(code("src/lib/v3/research/NicheReportStore.ts"), /\bimport\(|require\(|child_process|ExperienceMemory|Proc\b/);
    assert.match(source("src/lib/v3/research/NicheReportStore.ts"), /import type \{ NicheReport \} from "\.\/NicheTypes"/);
    assert.deepEqual(imports("src/lib/v3/research/NicheTypes.ts"), []);
    assert.doesNotMatch(code("src/lib/v3/research/NicheTypes.ts"), /\bimport\b.*from/);
    // The analyst itself stays free of the network and of processes.
    assert.doesNotMatch(code("src/lib/v3/research/NicheAnalyst.ts"), /child_process|\bfetch\(|node:fs|Proc\b/);
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

function source(rel: string): string {
  return readFileSync(path.join(repo, rel), "utf8");
}

function existsSyncTmp(file: string): boolean {
  return existsSync(`${file}.tmp`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

/** A source file without its comments, so a doc comment may name what the code must not touch. */
function code(rel: string): string {
  return source(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}
