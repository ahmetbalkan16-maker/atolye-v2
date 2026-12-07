/**
 * V3/AYAS smoke: the niche report in the console and the chat (owner, 4 Dec 2026: "güncel günlük rapor ... üstüne
 * tıklayınca şu anda en çok hangi videolar izleniyor, biz nasıl video yapalım, hangi konuda yapalım"). Offline, temp work
 * roots only: the read model (usable fallback past a skipped day, an unreadable file), the chat answer, the order door
 * ("Sipariş et": only an idea of the day's report, the monetization gate, the category passed on) and the action files.
 * Run: npx tsx scripts/smoke-v3-niche-view.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { orderNicheIdea } from "../src/lib/ayas/AyasNicheOrder";
import { resolveAyasPreReasoningIntent } from "../src/lib/ayas/AyasIntentRouting";
import { answerAyasVideoIntent, detectAyasVideoIntent, SHORT_ORDER_LENGTH } from "../src/lib/ayas/AyasVideoOrder";
import { DEFAULT_ORDER_LENGTH, listOrders } from "../src/lib/v3/orders/ProductionOrders";
import { nicheDir, nicheReportFile, writeNicheReport } from "../src/lib/v3/research/NicheReportStore";
import { nicheCalendarPicks } from "../src/lib/v3/research/NicheCalendar";
import { loadNicheView, NICHE_FIRST_REPORT_TEXT, nicheChatText } from "../src/lib/v3/research/NicheView";
import type { NicheCategory, NicheIdea, NicheReport, NicheVideo } from "../src/lib/v3/research/NicheTypes";

let scenarios = 0;
async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios++;
  console.log(`  ok ${name}`);
}

const temp = (name: string) => mkdtempSync(path.join(os.tmpdir(), `v3-niche-view-${name}-`));
const video = (id: string, title: string, over: Partial<NicheVideo> = {}): NicheVideo => ({
  id, title, channel: "Some Channel", publishedAt: "2026-12-03T10:00:00.000Z", views: 12_000, durationS: 600, isShort: false, viewsPerHour: 480, ...over,
});
const idea = (topic: string, over: Partial<NicheIdea> = {}): NicheIdea => ({ topic, why: `Why ${topic} works`, format: "long", titleExample: `${topic}: the real story`, ...over });
const category = (categoryId: string, ideas: NicheIdea[], top: NicheVideo[] = [video(`${categoryId}-1`, `Top of ${categoryId}`)]): NicheCategory => ({
  categoryId,
  top,
  patterns: { sample: top.length, shorts: 0, longs: top.length, questionTitles: 0, questionWords: { why: 0, how: 0, what: 0 }, medianViewsPerHour: 480, numberTitles: 0, commonNumbers: [], commonWords: [] },
  ideas,
});
const report = (date: string, over: Partial<NicheReport> = {}): NicheReport => ({
  date,
  generatedAt: `${date}T07:30:00.000Z`,
  categories: [
    category("tarih-savas", [idea("The Battle of Cannae"), idea("The massacre at Cannae", { risk: "limited", riskReason: "Katliam anlatımı reklamı kısıtlayabilir." }), idea("Hannibal in sixty seconds", { format: "short" })]),
    category("icatlar", [idea("The invention of the printing press")]),
    category("uzay", []),
  ],
  ...over,
});

async function main() {
  await scenario("A view: no report is connected and empty (the first report comes after 07:00); the chat says so", async () => {
    const root = temp("a");
    const view = await loadNicheView(root);
    assert.deepEqual(view, { connected: true, dates: [] }, "assert.deepEqual(view, { connected: true, dates: [] })");
    assert.equal(nicheChatText(view), NICHE_FIRST_REPORT_TEXT, "assert.equal(nicheChatText(view), NICHE_FIRST_REPORT_TEXT)");
    assert.match(NICHE_FIRST_REPORT_TEXT, /07:00/);
  });

  await scenario("B view: a skipped latest day falls back to the last usable report and carries the skipped note; categories get Turkish names", async () => {
    const root = temp("b");
    await writeNicheReport(root, report("2026-12-03"));
    await writeNicheReport(root, { date: "2026-12-04", generatedAt: "2026-12-04T07:30:00.000Z", categories: [], skipped: "YouTube bağlantısı yok; yeniden bağlan." });
    const view = await loadNicheView(root);
    assert.equal(view.connected, true, "assert.equal(view.connected, true)");
    assert.equal(view.report?.date, "2026-12-03", "assert.equal(view.report?.date, \"2026-12-03\")");
    assert.equal(view.latestNote, "YouTube bağlantısı yok; yeniden bağlan.", "assert.equal(view.latestNote, \"YouTube bağlantısı yok; yeniden bağlan.\")");
    assert.deepEqual(view.dates, ["2026-12-03", "2026-12-04"], "assert.deepEqual(view.dates, [\"2026-12-03\", \"2026-12-04\"])");
    assert.deepEqual(view.report?.categories.map((c) => c.nameTr), ["Tarih: savaş", "İcatlar", "Uzay"], "assert.deepEqual(view.report?.categories.map((c) => c.nameTr), [\"Tarih: savaş\", \"İcatlar\", \"Uzay\"])");
    assert.equal(JSON.stringify(view), JSON.stringify(JSON.parse(JSON.stringify(view))), "plain JSON: it crosses the server-action boundary");
  });

  await scenario("C view: only skipped days -> no report, the note; an unreadable file is connected:false with its code, never empty", async () => {
    const only = temp("c1");
    await writeNicheReport(only, { date: "2026-12-04", generatedAt: "2026-12-04T07:30:00.000Z", categories: [], skipped: "Bu hafta kota doldu." });
    const v1 = await loadNicheView(only);
    assert.equal(v1.report, undefined, "assert.equal(v1.report, undefined)");
    assert.equal(v1.latestNote, "Bu hafta kota doldu.", "assert.equal(v1.latestNote, \"Bu hafta kota doldu.\")");
    assert.match(nicheChatText(v1), /Bu hafta kota doldu/);
    const broken = temp("c2");
    await writeNicheReport(broken, report("2026-12-03"));
    writeFileSync(nicheReportFile(broken, "2026-12-04"), "{ not json");
    const v2 = await loadNicheView(broken);
    assert.equal(v2.connected, false, "assert.equal(v2.connected, false)");
    assert.equal(v2.code, "V3_NICHE_REPORT_UNREADABLE", "assert.equal(v2.code, \"V3_NICHE_REPORT_UNREADABLE\")");
    assert.ok(!JSON.stringify(v2).includes(broken), "no server path leaks to the client");
    assert.match(nicheChatText(v2), /okuyamadım/);
  });

  await scenario("D chat text: one line per category with its first idea, the limited flag, the order pointer; empty categories left out", () => {
    const text = nicheChatText({ connected: true, dates: ["2026-12-03"], report: { ...report("2026-12-03"), categories: report("2026-12-03").categories.map((c) => ({ ...c, nameTr: c.categoryId === "tarih-savas" ? "Tarih: savaş" : c.categoryId === "icatlar" ? "İcatlar" : "Uzay" })) } });
    const lines = text.split("\n");
    assert.match(lines[0]!, /2026-12-03 niş raporuna göre/);
    assert.equal(lines.filter((l) => l.startsWith("•")).length, 2, "uzay has no idea");
    assert.match(lines[1]!, /Tarih: savaş: "The Battle of Cannae" — uzun video; Why The Battle of Cannae works/);
    assert.match(lines[2]!, /İcatlar: "The invention of the printing press"/);
    assert.match(lines.at(-1)!, /Atölye sekmesindeki Günlük Niş Raporu'ndan sipariş verebilirsin/);
  });

  await scenario("E chat intent: the owner's phrases reach the niche answer ahead of the report center and the development status", async () => {
    for (const t of ["bugün ne video yapalım", "Bugün ne video yapalım?", "ne video yapalım", "video önerisi", "Video önerisi ver", "niş raporu", "niş raporunu göster", "günlük niş raporu", "trend ne", "trendler neler", "what video should we make today", "video ideas", "niche report", "what's trending"]) {
      assert.deepEqual(detectAyasVideoIntent(t), { kind: "niche" }, t);
      assert.deepEqual(resolveAyasPreReasoningIntent(t), { kind: "video", video: { kind: "niche" } }, t);
    }
    for (const t of ["Rubicon hakkında video yap", "video durumu", "Bu video çok güzel olmuş", "ne yapalım", "trend analizi hakkında uzun bir sohbet etmek istiyorum çünkü geçen hafta bir video önerisi gördüm ve çok beğendim"]) {
      assert.notEqual(detectAyasVideoIntent(t)?.kind, "niche", t);
    }
    const root = temp("e");
    assert.equal(await answerAyasVideoIntent({ kind: "niche" }, root), NICHE_FIRST_REPORT_TEXT, "assert.equal(await answerAyasVideoIntent({ kind: \"niche\" }, root), NICHE_FIRST_REPORT_TEXT)");
    await writeNicheReport(root, report("2026-12-03"));
    assert.match(await answerAyasVideoIntent({ kind: "niche" }, root), /İcatlar: "The invention of the printing press"/);
  });

  await scenario("F order door: only an idea of that day's report is ordered; the rest is refused and nothing is written", async () => {
    const root = temp("f");
    await writeNicheReport(root, report("2026-12-03"));
    const base = { date: "2026-12-03", categoryId: "tarih-savas", topic: "The Battle of Cannae", format: "long" };
    for (const bad of [
      { ...base, topic: "Free text from the client" },
      { ...base, topic: "the battle of cannae" },
      { ...base, format: "short" },
      { ...base, categoryId: "icatlar" },
      { ...base, categoryId: "no-such-category" },
      { ...base, date: "2026-12-02" },
      { ...base, date: "../../etc" },
      { ...base, topic: undefined as unknown as string },
    ]) {
      const r = await orderNicheIdea(root, bad);
      assert.equal(r.ok, false, JSON.stringify(bad));
      assert.equal(r.code, "NICHE_IDEA_NOT_IN_REPORT", JSON.stringify(bad));
    }
    assert.equal((await listOrders(root)).length, 0, "nothing was ordered");
  });

  await scenario("G order door: a long idea is placed with its category and the default length; a Short gets the Short length", async () => {
    const root = temp("g");
    await writeNicheReport(root, report("2026-12-03"));
    const long = await orderNicheIdea(root, { date: "2026-12-03", categoryId: "tarih-savas", topic: "The Battle of Cannae", format: "long" });
    assert.equal(long.ok, true, long.reply);
    assert.match(long.reply, /Siparişi aldım: "The Battle of Cannae"/);
    assert.match(long.reply, /Kategori: tarih-savas\./, "the category is on the order: no category question");
    const short = await orderNicheIdea(root, { date: "2026-12-03", categoryId: "tarih-savas", topic: "Hannibal in sixty seconds", format: "short" });
    assert.equal(short.ok, true, short.reply);
    const orders = (await listOrders(root)).map((x) => x.order);
    assert.equal(orders.length, 2, "assert.equal(orders.length, 2)");
    const byTopic = (t: string) => orders.find((o) => o.konu === t)!;
    assert.equal(byTopic("The Battle of Cannae").sure, DEFAULT_ORDER_LENGTH, "assert.equal(byTopic(\"The Battle of Cannae\").sure, DEFAULT_ORDER_LENGTH)");
    assert.equal(byTopic("The Battle of Cannae").category, "tarih-savas", "assert.equal(byTopic(\"The Battle of Cannae\").category, \"tarih-savas\")");
    assert.equal(byTopic("The Battle of Cannae").kaynak, "ayas", "assert.equal(byTopic(\"The Battle of Cannae\").kaynak, \"ayas\")");
    assert.equal(byTopic("Hannibal in sixty seconds").sure, SHORT_ORDER_LENGTH, "assert.equal(byTopic(\"Hannibal in sixty seconds\").sure, SHORT_ORDER_LENGTH)");
    assert.equal(byTopic("Hannibal in sixty seconds").category, "tarih-savas", "assert.equal(byTopic(\"Hannibal in sixty seconds\").category, \"tarih-savas\")");
  });

  await scenario("H order door: a limited idea is placed with its warning on the order and in the reply", async () => {
    const root = temp("h");
    await writeNicheReport(root, report("2026-12-03"));
    const r = await orderNicheIdea(root, { date: "2026-12-03", categoryId: "tarih-savas", topic: "The massacre at Cannae", format: "long" });
    assert.equal(r.ok, true, r.reply);
    assert.match(r.reply, /Dikkat: bu konuda YouTube reklamı kısıtlayabilir/);
    const order = (await listOrders(root))[0]!.order;
    assert.equal(order.adRisk?.level, "limited", "assert.equal(order.adRisk?.level, \"limited\")");
  });

  await scenario("I order door: an idea the monetization gate forbids is refused even though it is in the report; no order file", async () => {
    const root = temp("i");
    await writeNicheReport(root, report("2026-12-03", { categories: [category("tarih-savas", [idea("The public execution of Mary Queen of Scots")])] }));
    const r = await orderNicheIdea(root, { date: "2026-12-03", categoryId: "tarih-savas", topic: "The public execution of Mary Queen of Scots", format: "long" });
    assert.equal(r.ok, false, "assert.equal(r.ok, false)");
    assert.equal(r.code, "NICHE_ORDER_REFUSED", "assert.equal(r.code, \"NICHE_ORDER_REFUSED\")");
    assert.match(r.reply, /siparişini açmadım/);
    assert.equal((await listOrders(root)).length, 0, "assert.equal((await listOrders(root)).length, 0)");
  });

  await scenario("J order door: a second click on a waiting topic opens no second order; an unreadable report orders nothing", async () => {
    const root = temp("j");
    await writeNicheReport(root, report("2026-12-03"));
    const input = { date: "2026-12-03", categoryId: "icatlar", topic: "The invention of the printing press", format: "long" };
    assert.equal((await orderNicheIdea(root, input)).ok, true, "assert.equal((await orderNicheIdea(root, input)).ok, true)");
    const again = await orderNicheIdea(root, input);
    assert.equal(again.ok, false, "assert.equal(again.ok, false)");
    assert.equal(again.code, "NICHE_ORDER_ALREADY_QUEUED", "assert.equal(again.code, \"NICHE_ORDER_ALREADY_QUEUED\")");
    assert.equal((await listOrders(root)).length, 1, "assert.equal((await listOrders(root)).length, 1)");
    mkdirSync(nicheDir(root), { recursive: true });
    writeFileSync(nicheReportFile(root, "2026-12-05"), "garbage");
    const broken = await orderNicheIdea(root, { ...input, date: "2026-12-05" });
    assert.equal(broken.ok, false, "assert.equal(broken.ok, false)");
    assert.equal(broken.code, "V3_NICHE_REPORT_UNREADABLE", "assert.equal(broken.code, \"V3_NICHE_REPORT_UNREADABLE\")");
  });

  await scenario("K files: both actions sit behind the same session guard as actions.ts; the new modules start no process and fetch nothing", () => {
    const repo = process.cwd();
    const text = (f: string) => readFileSync(path.join(repo, f), "utf8");
    const guardOf = (src: string) => /(?:export )?async function requireBrainSession\(\): Promise<void> \{[\s\S]*?\n\}\n/.exec(src)?.[0].replace(/^export /, "");
    assert.ok(guardOf(text("app/brain/actions.ts")), "actions.ts keeps its guard");
    assert.equal(guardOf(text("app/brain/brainSession.ts")), guardOf(text("app/brain/actions.ts")), "the shared guard is a copy of the pinned one");
    const actions = text("app/brain/nicheActions.ts");
    assert.match(actions, /^"use server";/);
    for (const fn of ["readNicheReportAction", "orderNicheTopicAction"]) {
      const body = new RegExp(`export async function ${fn}\\([^)]*\\)[^{]*\\{\\n([^\\n]*)\\n`).exec(actions)?.[1];
      assert.equal(body?.trim(), "await requireBrainSession();", `${fn}: the session check is the first statement`);
    }
    assert.ok(!/AyasApproval|decideAyas|admitAyasOwner/.test(actions), "no approval authority");
    for (const f of ["src/lib/v3/research/NicheView.ts", "src/lib/v3/research/NicheCalendar.ts", "src/lib/ayas/AyasNicheOrder.ts", "app/brain/nicheActions.ts", "app/brain/brainSession.ts", "src/components/brain/NicheReportPanel.tsx"]) {
      assert.ok(!/child_process|\bfetch\(|util\/Proc/.test(text(f)), `${f}: no process, no network`);
    }
    assert.ok(existsSync(path.join(repo, "src/components/brain/NicheReportPanel.tsx")), "assert.ok(existsSync(path.join(repo, \"src/components/brain/NicheReportPanel.tsx\")))");
    const brain = text("src/components/brain/BrainConsoleView.tsx");
    assert.match(brain, /case "production":\s*\n\s*return <><NicheReportPanel \/><AyasAtolyePanel/, "the card sits above the Atölye panel");
    assert.ok(!/NicheReportPanel/.test(text("src/components/homepage/AyasHomepage.tsx")), "nothing new on the homepage");
  });

  await scenario("L calendar (owner, 7 Dec 2026: the niche brain proposes for our Tue history / Thu general / Sat history slots, Shorts only)", async () => {
    const monday = new Date("2026-11-02T12:00:00Z");
    const r = report("2026-11-02", {
      categories: [
        category("tarih-savas", [idea("Hannibal in sixty seconds", { format: "short" }), idea("Cannae's trap", { format: "short" }), idea("The whole Punic war")], [video("s", "Top", { viewsPerHour: 900 })]),
        category("tarih-olay", [idea("The Eiffel Tower sale", { format: "short" })], [video("o", "Top", { viewsPerHour: 300 })]),
        category("icatlar", [idea("The printing press, long"), idea("The first fridge that killed", { format: "short" })]),
        category("uzay", [idea("Sputnik's beep", { format: "short" })], [video("u", "Top", { viewsPerHour: 50 })]),
      ],
    });
    const picks = nicheCalendarPicks(r, monday);
    assert.deepEqual(picks.map((p) => [p.at, p.kind, p.categoryId, p.idea?.topic]), [
      ["2026-11-03T20:00:00.000Z", "tarih", "tarih-savas", "Hannibal in sixty seconds"],
      ["2026-11-05T20:00:00.000Z", "genel", "icatlar", "The first fridge that killed"],
      ["2026-11-07T20:00:00.000Z", "tarih", "tarih-olay", "The Eiffel Tower sale"],
    ], "Tuesday's best history Short, Thursday a general Short (never a long idea), Saturday another history category");
    assert.match(picks[0]!.when, /3 Kasım Salı/);
    // Only long ideas left for Thursday: the slot says so instead of offering a long video.
    const thin = nicheCalendarPicks(report("2026-11-02"), monday);
    assert.equal(thin[1]!.idea, undefined);
    const root = temp("l");
    await writeNicheReport(root, r);
    const view = await loadNicheView(root, monday);
    assert.equal(view.takvim?.length, 3);
    const chat = nicheChatText(view);
    assert.ok(chat.startsWith(`Yayın takvimimize göre önümüzdeki Short'lar:\n• 3 Kasım Salı 23:00 (tarih): "Hannibal in sixty seconds"`), chat);
  });

  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
