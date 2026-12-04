/**
 * AYAS smoke: the owner answers a waiting category question in the chat (3 Dec 2026): the status reply shows the
 * question, "ekonomi" / "kategori ekonomi olsun" / "evet önerdiğin olsun" / "Lale videosu bilim olsun" answer the right
 * order, an unknown id is refused with the list, several waiting orders are told apart by topic words, and ordinary
 * chat is untouched when nothing waits. Orders live in a temp work root; no network, no production starts.
 * Run: npx tsx scripts/smoke-ayas-video-order-category.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveAyasPreReasoningIntent, resolveAyasPreReasoningIntentWithOrders } from "../src/lib/ayas/AyasIntentRouting";
import { answerAyasVideoIntent, categoryAnswerContext, detectAyasVideoIntent, ordersReport } from "../src/lib/ayas/AyasVideoOrder";
import { CATEGORY_UNKNOWN } from "../src/lib/v3/research/CategorySelector";
import { listOrders, placeOrder, saveOrder, waitForCategory } from "../src/lib/v3/orders/ProductionOrders";
import { resolveV3Paths } from "../src/lib/v3/V3Paths";

const contentRoot = resolveV3Paths().contentRoot;
const repoRoot = resolveV3Paths().repoRoot;
let scenarios = 0;
const roots: string[] = [];

async function scenario(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
  scenarios += 1;
  console.log(`PASS: ${name}`);
}

const tempRoot = () => {
  const r = mkdtempSync(path.join(os.tmpdir(), "ayas-kategori-sohbet-"));
  roots.push(r);
  return r;
};

/** A placed order that the production parked with its question (what scripts/atolye-v3.ts + yapim.ts leave behind). */
async function waitingOrder(work: string, konu: string, suggested: string | undefined, runnerUp?: string): Promise<string> {
  const placed = await placeOrder(work, { konu, donem: "konunun geçtiği dönem", contentRoot });
  const entry = (await listOrders(work)).find((x) => x.order.id === placed.id)!;
  entry.order.durum = "calisiyor";
  waitForCategory(entry.order, { status: "unknown", kategori: CATEGORY_UNKNOWN, guven: 0.2, gerekce: "iki tarifle eşit uzaklıkta", ...(suggested ? { onerilen: suggested } : {}), ...(runnerUp ? { runnerUp } : {}) });
  await saveOrder(entry.file, entry.order);
  return placed.id;
}

const stateOf = async (work: string, id: string) => (await listOrders(work)).find((x) => x.order.id === id)!.order;

/** The chat path: context from the waiting orders, then the resolver, then the answer. */
async function say(work: string, text: string, history: readonly { role: string; text: string }[] = []): Promise<string> {
  const ctx = await categoryAnswerContext(text, history, work, contentRoot);
  const intent = resolveAyasPreReasoningIntent(text, history, ctx);
  assert.equal(intent.kind, "video", `"${text}" should be taken as a video/category intent, got ${intent.kind}`);
  if (intent.kind !== "video") throw new Error("unreachable");
  assert.equal(intent.video.kind, "category", text);
  return answerAyasVideoIntent(intent.video, work, repoRoot, contentRoot);
}

async function main(): Promise<void> {
  await scenario("the status reply shows the question: suggestion, reason, runner-up, the ids with their Turkish names", async () => {
    const work = tempRoot();
    await waitingOrder(work, "Tulip mania", "ekonomi", "tarih-olay");
    const report = await ordersReport(work, new Date(), contentRoot);
    assert.match(report, /"Tulip mania"/);
    assert.match(report, /kategori cevabı bekliyor/);
    assert.match(report, /Önerim: ekonomi \(Ekonomi\), ikinci aday: tarih-olay \(Tarih: olay/);
    assert.match(report, /iki tarifle eşit uzaklıkta/);
    for (const id of ["bilim", "ekonomi", "siyaset", "tarih-olay", "tarih-savas", "uzay", "icatlar"]) assert.match(report, new RegExp(`${id} \\(`), id);
    assert.doesNotMatch(report, /yapim\.ts/, "the owner cannot use the CLI; the reply must not tell him to");
    assert.match(report, /evet önerdiğin olsun/);
    // and through the real intent path
    const status = detectAyasVideoIntent("video durumu");
    assert.equal(status?.kind, "status", "assert.equal(status?.kind, \"status\")");
    assert.match(await answerAyasVideoIntent(status!, work, repoRoot, contentRoot), /Önerim: ekonomi/);
  });

  await scenario('"ekonomi" answers the waiting order and releases it to the queue with that category', async () => {
    const work = tempRoot();
    const id = await waitingOrder(work, "Tulip mania", "ekonomi");
    const reply = await say(work, "ekonomi");
    assert.match(reply, /Tulip mania/);
    assert.match(reply, /ekonomi \(Ekonomi\)/);
    const order = await stateOf(work, id);
    assert.equal(order.durum, "bekliyor", "assert.equal(order.durum, \"bekliyor\")");
    assert.equal(order.category, "ekonomi", "assert.equal(order.category, \"ekonomi\")");
    assert.equal(order.categoryQuestion, undefined, "assert.equal(order.categoryQuestion, undefined)");
    for (const text of ["kategori ekonomi olsun", "Kategori: ekonomi", "ekonomiye olsun"]) {
      const w2 = tempRoot();
      const id2 = await waitingOrder(w2, "Tulip mania", "bilim");
      await say(w2, text);
      assert.equal((await stateOf(w2, id2)).category, "ekonomi", text);
    }
  });

  await scenario("an unknown id is refused with the list and the order keeps waiting (never an invented id)", async () => {
    const work = tempRoot();
    const id = await waitingOrder(work, "Tulip mania", "ekonomi");
    for (const text of ["kategori mutfak olsun", "ekonmi", "kategori ekonmi olsun"]) {
      const reply = await say(work, text);
      assert.match(reply, /diye bir kategori yok/, text);
      assert.match(reply, /Geçerli olanlar: .*bilim \(Bilim\).*uzay \(Uzay\)/, text);
      const order = await stateOf(work, id);
      assert.equal(order.durum, "category-pending", `${text}: the order must keep waiting`);
      assert.equal(order.category, undefined, "assert.equal(order.category, undefined)");
    }
  });

  await scenario("two waiting orders: the topic words pick the right one, none or too little asks back", async () => {
    const work = tempRoot();
    const lale = await waitingOrder(work, "Lale çılgınlığı", "ekonomi");
    const cernobil = await waitingOrder(work, "Çernobil faciası", "bilim");
    const ask = await say(work, "ekonomi");
    assert.match(ask, /2 sipariş var/);
    assert.match(ask, /Lale çılgınlığı/);
    assert.match(ask, /Çernobil faciası/);
    assert.equal((await stateOf(work, lale)).durum, "category-pending", "assert.equal((await stateOf(work, lale)).durum, \"category-pending\")");
    assert.equal((await stateOf(work, cernobil)).durum, "category-pending", "assert.equal((await stateOf(work, cernobil)).durum, \"category-pending\")");
    assert.match(await say(work, "evet önerdiğin olsun"), /2 sipariş var/, "taking the suggestion is also ambiguous with two waiting");
    await say(work, "Lale videosu bilim olsun");
    assert.equal((await stateOf(work, lale)).category, "bilim", "assert.equal((await stateOf(work, lale)).category, \"bilim\")");
    assert.equal((await stateOf(work, lale)).durum, "bekliyor", "assert.equal((await stateOf(work, lale)).durum, \"bekliyor\")");
    assert.equal((await stateOf(work, cernobil)).durum, "category-pending", "the other order is untouched");
    assert.match(await say(work, "Kosova videosu uzay olsun"), /bulamadım/);
    await say(work, "Çernobil için önerdiğin olsun");
    assert.equal((await stateOf(work, cernobil)).category, "bilim", "assert.equal((await stateOf(work, cernobil)).category, \"bilim\")");
  });

  await scenario('"evet" takes the suggestion (bare "evet" only right after AYAS asked); no suggestion asks for a category', async () => {
    const work = tempRoot();
    const id = await waitingOrder(work, "Tulip mania", "ekonomi");
    // Bare "evet" with no category question just before is not read (it could answer anything).
    const noAsk = resolveAyasPreReasoningIntent("evet", [{ role: "brain", text: "Hava güzel." }], await categoryAnswerContext("evet", [{ role: "brain", text: "Hava güzel." }], work, contentRoot));
    assert.notEqual(noAsk.kind, "video");
    const reply = await say(work, "evet", [{ role: "brain", text: "Konunun kategorisinden emin olamadım. Önerim: ekonomi." }]);
    assert.match(reply, /ekonomi \(Ekonomi\)/);
    assert.equal((await stateOf(work, id)).category, "ekonomi", "assert.equal((await stateOf(work, id)).category, \"ekonomi\")");

    const w2 = tempRoot();
    const id2 = await waitingOrder(w2, "Mystery topic", undefined);
    assert.match(await say(w2, "evet önerdiğin olsun"), /önerim yoktu/);
    assert.equal((await stateOf(w2, id2)).durum, "category-pending", "assert.equal((await stateOf(w2, id2)).durum, \"category-pending\")");
  });

  await scenario("ordinary chat is untouched: nothing waiting means no category reading; orders and questions stay what they were", async () => {
    const work = tempRoot();
    assert.equal(await categoryAnswerContext("ekonomi", [], work, contentRoot), undefined, "no waiting order, no context");
    assert.notEqual(resolveAyasPreReasoningIntent("ekonomi").kind, "video");
    assert.equal(detectAyasVideoIntent("ekonomi"), null, "assert.equal(detectAyasVideoIntent(\"ekonomi\"), null)");
    await waitingOrder(work, "Tulip mania", "ekonomi");
    const ctx = await categoryAnswerContext("x", [], work, contentRoot);
    assert.ok(ctx, "assert.ok(ctx)");
    for (const text of [
      "Lale hakkında video yap",
      "ekonomi hakkında video yap",
      "ekonomi nedir?",
      "ekonomi dersi çalışıyorum",
      "bugün hava nasıl olsun",
      "video durumu",
      "Rubicon videosunu yükle",
      "bilim ve ekonomi arasında fark ne",
    ]) {
      const intent = resolveAyasPreReasoningIntent(text, [], ctx);
      assert.notEqual(intent.kind === "video" && intent.video.kind === "category", true, text);
    }
    assert.equal(detectAyasVideoIntent("ekonomi hakkında video yap", ctx)?.kind, "order", "assert.equal(detectAyasVideoIntent(\"ekonomi hakkında video yap\", ctx)?.kind, \"order\")");
    assert.equal(detectAyasVideoIntent("video durumu", ctx)?.kind, "status", "assert.equal(detectAyasVideoIntent(\"video durumu\", ctx)?.kind, \"status\")");
    // a long message never reads the order folder
    assert.equal(await categoryAnswerContext("a".repeat(400), [], work, contentRoot), undefined, "assert.equal(await categoryAnswerContext(\"a\".repeat(400), [], work, contentRoot), undefined)");
  });

  await scenario("the routes' resolver wraps the lookup: an answer is a video/category intent only while an order waits", async () => {
    const work = tempRoot();
    assert.notEqual((await resolveAyasPreReasoningIntentWithOrders("ekonomi", [], work, contentRoot)).kind, "video");
    assert.equal((await resolveAyasPreReasoningIntentWithOrders("Bursa'da hava nasıl?", [], work, contentRoot)).kind, resolveAyasPreReasoningIntent("Bursa'da hava nasıl?").kind, "assert.equal((await resolveAyasPreReasoningIntentWithOrders(\"Bursa'da hava nasıl?\", [], work, contentRoot)).kind, resolveAyasPreReasoningIntent(\"Bursa'da hava nasıl?\").kind)");
    await waitingOrder(work, "Tulip mania", "ekonomi");
    const intent = await resolveAyasPreReasoningIntentWithOrders("ekonomi", [], work, contentRoot);
    assert.equal(intent.kind === "video" ? intent.video.kind : intent.kind, "category", "assert.equal(intent.kind === \"video\" ? intent.video.kind : intent.kind, \"category\")");
  });

  for (const r of roots) rmSync(r, { recursive: true, force: true });
  console.log(`PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
  console.error(e);
  process.exit(1);
});
