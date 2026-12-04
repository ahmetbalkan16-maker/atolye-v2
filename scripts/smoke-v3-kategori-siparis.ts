/**
 * V3 smoke: topic-category selection and order intake that fail closed (3 Dec 2026 audit):
 * whole-word Turkish + English matching on held-out topics, no silent war fallback, a wrong --kategori refused, the
 * monetization gate (a forbidden topic is never ordered), and the order that waits for the owner's category answer.
 * Deterministic, no network, no spend; orders and productions live in a temp work root, no real production starts.
 * Run: npx tsx scripts/smoke-v3-kategori-siparis.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectAyasVideoIntent, answerAyasVideoIntent } from "../src/lib/ayas/AyasVideoOrder";
import { AdRiskRefused, adGate, adRisk } from "../src/lib/v3/orders/AdRisk";
import {
  answerCategory,
  EXIT_CATEGORY_PENDING,
  listOrders,
  orderProgress,
  placeOrder,
  productionCommand,
  type ProductionOrder,
  waitForCategory,
} from "../src/lib/v3/orders/ProductionOrders";
import { CATEGORY_UNKNOWN, kategoriListesi, kategoriYukle, KATEGORI_GUVEN_ESIGI, secKategori } from "../src/lib/v3/research/CategorySelector";
import { foldTurkish } from "../src/lib/v3/research/TopicWords";
import { resolveV3Paths } from "../src/lib/v3/V3Paths";

const paths = resolveV3Paths();
const root = paths.contentRoot;
let scenarios = 0;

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

const tempRoot = () => mkdtempSync(path.join(os.tmpdir(), "v3-kategori-siparis-"));

async function main(): Promise<void> {
  // The held-out topics must not be recipe examples, or the test would only prove the example list.
  const examples = new Set(kategoriListesi(root).flatMap((id) => kategoriYukle(root, id).ornekKonular.map(foldTurkish)));

  await scenario("held-out English topics reach their recipe with enough confidence (orders default to English)", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["Berlin Wall", "siyaset"],
      ["Titanic", "tarih-olay"],
      ["Chernobyl", "bilim"],
      ["Eiffel Tower sale", "tarih-olay"],
      ["Great Depression", "ekonomi"],
      ["Weimar hyperinflation", "ekonomi"],
      ["Cuban Missile Crisis", "siyaset"],
      ["Manhattan Project", "bilim"],
      ["1929 stock market crash", "ekonomi"],
      ["Battle of Kosovo 1389", "tarih-savas"],
    ];
    for (const [topic, expected] of cases) {
      assert(!examples.has(foldTurkish(topic)), `${topic}: held-out konu ornekKonular içinde`);
      const s = secKategori(topic, undefined, undefined, root);
      assert.equal(s.kategori, expected, `${topic} → ${s.kategori} (${s.gerekce})`);
      assert(s.guven >= KATEGORI_GUVEN_ESIGI && !s.ask, `${topic}: güven ${s.guven}`);
    }
  });

  await scenario("held-out Turkish topics: endings, Turkish letters and 'Soğuk Savaş' (a longer hint beats 'savaş')", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["Büyük Buhran", "ekonomi"],
      ["Soğuk Savaş", "siyaset"],
      ["Titanik'in batışı", "tarih-olay"],
      ["Manhattan Projesi", "bilim"],
      ["Kosova Savaşı 1389", "tarih-savas"],
      ["Ay'a iniş 1969", "uzay"],
  ["Daktilonun icadı", "icatlar"],
    ];
    for (const [topic, expected] of cases) {
      assert(!examples.has(foldTurkish(topic)), `${topic}: held-out konu ornekKonular içinde`);
      const s = secKategori(topic, undefined, undefined, root);
      assert.equal(s.kategori, expected, `${topic} → ${s.kategori} (${s.gerekce})`);
      assert(!s.ask, `${topic}: güven ${s.guven}`);
    }
  });

  await scenario("clear war topics stay war with the old confidence (Cannae, Stalingrad, a siege)", () => {
    for (const topic of ["Cannae", "Stalingrad savaşı", "Siege of Vienna 1683", "Lake Trasimene", "Çanakkale"]) {
      const s = secKategori(topic, undefined, undefined, root);
      assert.equal(s.kategori, "tarih-savas", topic);
      assert(!s.ask, topic);
    }
  });

  await scenario("no match is unknown with guven 0 (never a silent war), and no 2-letter or generic word matches", () => {
    for (const topic of ["Anna Karenina", "How cats purr", "Hannibal in 217 BC", "Santa Anna", "Bir olay ve sahne", "Rubicon"]) {
      const s = secKategori(topic, undefined, undefined, root);
      assert.equal(s.kategori, CATEGORY_UNKNOWN, `${topic} → ${s.kategori}`);
      assert.equal(s.guven, 0, topic);
      assert.equal(s.ask, true, topic);
    }
  });

  await scenario("two recipes that tie are asked, with the runner-up", () => {
    const s = secKategori("Cold War battle", undefined, undefined, root);
    assert.equal(s.ask, true, "assert.equal(s.ask, true)");
    assert(s.guven < KATEGORI_GUVEN_ESIGI);
    assert.deepEqual([s.onerilenKategori, s.runnerUp].sort(), ["siyaset", "tarih-savas"], "assert.deepEqual([s.onerilenKategori, s.runnerUp].sort(), [\"siyaset\", \"tarih-savas\"])");
  });

  await scenario("research text decides only when the topic's own words say nothing", () => {
    const research = "Battle of Lake Trasimene\nHannibal's army ambushed the Roman army; the battle ended the siege plans.";
    assert.equal(secKategori("Hannibal in 217 BC", undefined, undefined, root).kategori, CATEGORY_UNKNOWN, "assert.equal(secKategori(\"Hannibal in 217 BC\", undefined, undefined, root).kategori, CATEGORY_UNKNOWN)");
    const withResearch = secKategori("Hannibal in 217 BC", undefined, undefined, root, research);
    assert.equal(withResearch.kategori, "tarih-savas", "assert.equal(withResearch.kategori, \"tarih-savas\")");
    assert(!withResearch.ask, `araştırmayla güven ${withResearch.guven}`);
    const eiffel = secKategori("Eiffel Tower sale", undefined, undefined, root, `${research} ${research} war war war army battle siege`);
    assert.equal(eiffel.kategori, "tarih-olay", "konunun kendi kelimeleri varken araştırma karar vermez");
  });

  await scenario("a wrong --kategori is refused with the valid list, a right one is taken (guven 1)", () => {
    assert.throws(() => secKategori("herhangi bir konu", undefined, "ekonmi", root), /V3_CATEGORY_UNKNOWN.*ekonomi/);
    assert.throws(() => secKategori("herhangi bir konu", undefined, "belirsiz", root), /V3_CATEGORY_UNKNOWN/);
    assert.equal(secKategori("herhangi bir konu", undefined, "ekonomi", root).guven, 1, "assert.equal(secKategori(\"herhangi bir konu\", undefined, \"ekonomi\", root).guven, 1)");
  });

  await scenario("kategoriListesi leaves out the schema file and every recipe loads with English hints", () => {
    const ids = kategoriListesi(root);
    assert(!ids.includes("tarif.schema"));
    for (const id of ids) {
      const r = kategoriYukle(root, id);
      assert(r.keywordsEn && r.keywordsEn.length >= 8, `${id}: İngilizce ipucu yok`);
      assert(r.adRisk?.default, `${id}: adRisk yok`);
    }
  });

  await scenario("recipe selector data carries no generic or typo words (the 3 Dec 2026 noise list)", () => {
    const all = kategoriListesi(root).flatMap((id) => {
      const r = kategoriYukle(root, id);
      return [...r.tanimaIpuclari, ...(r.keywordsEn ?? []), ...r.ornekKonular];
    }).map(foldTurkish);
    for (const bad of ["harala", "zarif", "keisf", "ayassa", "ayrica", "kuba muhimmesi", "an", "olay", "sahne", "para", "askeri"]) {
      assert(!all.includes(bad), `gürültü kelime duruyor: ${bad}`);
    }
  });

  await scenario("monetization gate: forbidden topics (ongoing war, execution, torture, self-harm, child abuse) in English and Turkish", () => {
    for (const topic of ["Ukraine war", "The Russian invasion of Ukraine", "Ukrayna savaşı", "Execution of Charles I", "How torture was used in the Inquisition", "idam edilen padişahlar", "giyotin ve terör dönemi", "A history of suicide", "Child abuse in orphanages", "Gaza war explained"]) {
      const r = adRisk(topic, undefined, root);
      assert.equal(r.level, "forbidden", `${topic} → ${r.level}`);
      assert(r.reason.length > 10, topic);
    }
  });

  await scenario("monetization gate: Eiffel Tower sale, Cannae, Apollo 13, Tulip mania and similar words stay safe", () => {
    for (const topic of ["Eiffel Tower sale", "The Battle of Cannae", "Apollo 13", "Tulip mania", "Hanging Gardens of Babylon", "Executive Order 9066", "Chernobyl", "Stalingrad savaşı", "Berlin Wall"]) {
      assert.equal(adRisk(topic, undefined, root).level, "safe", topic);
    }
    assert.equal(adGate("Eiffel Tower sale", undefined, root).level, "safe", "assert.equal(adGate(\"Eiffel Tower sale\", undefined, root).level, \"safe\")");
  });

  await scenario("monetization gate: graphic tragedy is limited; research text can raise to limited but never refuse", () => {
    assert.equal(adRisk("Glencoe massacre", undefined, root).level, "limited", "assert.equal(adRisk(\"Glencoe massacre\", undefined, root).level, \"limited\")");
    assert.equal(adRisk("Glencoe 1692", "The massacre of Glencoe", root).level, "limited", "assert.equal(adRisk(\"Glencoe 1692\", \"The massacre of Glencoe\", root).level, \"limited\")");
    const fromResearch = adRisk("Charles I", "He faced execution in 1649 after the trial.", root);
    assert.equal(fromResearch.level, "limited", "assert.equal(fromResearch.level, \"limited\")");
    assert.throws(() => adGate("Execution of Charles I", undefined, root), AdRiskRefused);
  });

  await scenario("a forbidden order is never created, even by the owner, and the refusal gives the reason and two safe topics", async () => {
    const work = tempRoot();
    await assert.rejects(placeOrder(work, { konu: "Ukraine war", donem: "2022", kaynak: "owner", contentRoot: root }), (e: unknown) => {
      assert(e instanceof AdRiskRefused);
      assert.equal(e.code, "V3_ORDER_AD_RISK", "assert.equal(e.code, \"V3_ORDER_AD_RISK\")");
      assert.equal(e.suggestions.length, 2, "assert.equal(e.suggestions.length, 2)");
      assert.notEqual(e.suggestions[0], e.suggestions[1]);
      for (const s of e.suggestions) assert.equal(adRisk(s, undefined, root).level, "safe", s);
      assert.match(e.ownerText, /açmadım/);
      return true;
    });
    assert.equal((await listOrders(work)).length, 0, "reddedilen sipariş dosyası yazıldı");
  });

  await scenario("AYAS: the refusal reply states the reason and suggestions and places nothing; Eiffel states its category", async () => {
    const work = tempRoot();
    const refused = detectAyasVideoIntent("Ukrayna savaşı hakkında video yap");
    assert.equal(refused?.kind, "order", "assert.equal(refused?.kind, \"order\")");
    const reply = await answerAyasVideoIntent(refused!, work);
    assert.match(reply, /açmadım/);
    assert.match(reply, /örneğin/);
    assert.equal((await listOrders(work)).length, 0, "assert.equal((await listOrders(work)).length, 0)");

    const eiffel = await answerAyasVideoIntent(detectAyasVideoIntent("Eiffel Tower sale hakkında video yap")!, work);
    assert.match(eiffel, /Siparişi aldım/);
    assert.match(eiffel, /Kategori tahminim: tarih-olay/);
    const unsure = await answerAyasVideoIntent(detectAyasVideoIntent("Hannibal in 217 BC hakkında video yap")!, work);
    assert.match(unsure, /emin değilim/);
    assert.equal((await listOrders(work)).length, 2, "assert.equal((await listOrders(work)).length, 2)");
  });

  await scenario("an order takes a valid --kategori into the production command, refuses an unknown one, and keeps the guess otherwise", async () => {
    const work = tempRoot();
    const given = await placeOrder(work, { konu: "Tulip mania", donem: "1637", category: "ekonomi", contentRoot: root });
    assert.equal(given.category, "ekonomi", "assert.equal(given.category, \"ekonomi\")");
    assert.equal(given.categoryGuess, undefined, "assert.equal(given.categoryGuess, undefined)");
    const args = productionCommand(paths.repoRoot, given, "out", "ollama").args;
    assert.equal(args[args.indexOf("--kategori") + 1], "ekonomi", "assert.equal(args[args.indexOf(\"--kategori\") + 1], \"ekonomi\")");
    await assert.rejects(placeOrder(work, { konu: "Tulip mania again", donem: "1637", category: "ekonmi", contentRoot: root }), /V3_CATEGORY_UNKNOWN/);
    const guessed = await placeOrder(work, { konu: "Great Depression", donem: "1929", contentRoot: root });
    assert.equal(guessed.category, undefined, "assert.equal(guessed.category, undefined)");
    assert.equal(guessed.categoryGuess?.category, "ekonomi", "assert.equal(guessed.categoryGuess?.category, \"ekonomi\")");
    assert(!productionCommand(paths.repoRoot, guessed, "out", "ollama").args.includes("--kategori"));
  });

  await scenario("a low-confidence order waits with the question, and continues with the owner's category after the answer", async () => {
    const work = tempRoot();
    const order = await placeOrder(work, { konu: "Hannibal in 217 BC", donem: "217 BC", contentRoot: root });
    assert.equal(order.categoryGuess?.ask, true, "assert.equal(order.categoryGuess?.ask, true)");
    // What the production leaves behind when it stops before the script step (scripts/atolye-v3.ts).
    order.durum = "calisiyor";
    waitForCategory(order, { status: "unknown", kategori: CATEGORY_UNKNOWN, guven: 0, gerekce: "hiçbir tarifle eşleşmedi", onerilen: "tarih-savas", runnerUp: "siyaset" });
    assert.equal(order.durum, "category-pending", "assert.equal(order.durum, \"category-pending\")");
    assert.equal(order.categoryQuestion?.suggested, "tarih-savas", "assert.equal(order.categoryQuestion?.suggested, \"tarih-savas\")");
    assert.equal(order.categoryQuestion?.runnerUp, "siyaset", "assert.equal(order.categoryQuestion?.runnerUp, \"siyaset\")");
    const said = orderProgress(order, "");
    assert.match(said, /kategori cevabı bekliyor/);
    assert.match(said, /Önerim: tarih-savas, ikinci aday: siyaset/);
    assert.match(said, /yapim\.ts category /);
    assert.throws(() => answerCategory(order, "tarih-savaş", root), /V3_CATEGORY_UNKNOWN/);
    assert.equal(order.durum, "category-pending", "yanlış cevap siparişi serbest bırakmamalı");
    answerCategory(order, "tarih-savas", root);
    assert.equal(order.durum, "bekliyor", "assert.equal(order.durum, \"bekliyor\")");
    assert.equal(order.category, "tarih-savas", "assert.equal(order.category, \"tarih-savas\")");
    assert.equal(order.categoryQuestion, undefined, "assert.equal(order.categoryQuestion, undefined)");
    assert(productionCommand(paths.repoRoot, order, "out", "ollama").args.includes("tarih-savas"));
    order.durum = "calisiyor";
    assert.throws(() => answerCategory(order, "tarih-savas", root), /V3_ORDER_CATEGORY_LOCKED/);
  });

  // The real processes, in a temp work root: the production stops before its script step with the exit code the queue
  // runner understands, the runner parks the order, and the answer command releases it. Nothing is produced.
  const tsx = path.join(paths.repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
  const work = tempRoot();
  const env = { ...process.env, ATOLYE_V3_WORK_ROOT: work, ATOLYE_V3_SCRIPT_PROVIDER: "ollama", ATOLYE_V3_GELISIM: "0" };
  const run = (script: string, ...args: string[]) => spawnSync(process.execPath, [tsx, path.join(paths.repoRoot, script), ...args], { env, encoding: "utf8", timeout: 180_000, windowsHide: true });

  await scenario("atolye-v3 uret stops before the script step with exit code 3 and a machine-readable kategori-cozumu.json", () => {
    const out = path.join(work, "dogrudan");
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, "konu-cozumu.json"), JSON.stringify({ konu: "Hannibal", donem: "217 BC", wiki: [] }));
    const r = run("scripts/atolye-v3.ts", "uret", "--konu", "Hannibal in 217 BC", "--donem", "217 BC", "--sure", "60sn", "--cikti", out);
    assert.equal(r.status, EXIT_CATEGORY_PENDING, `çıkış ${r.status}: ${r.stderr.slice(0, 300)}`);
    const resolution = JSON.parse(readFileSync(path.join(out, "kategori-cozumu.json"), "utf8")) as { status: string; kategori: string };
    assert.equal(resolution.status, "unknown", "assert.equal(resolution.status, \"unknown\")");
    assert.equal(resolution.kategori, CATEGORY_UNKNOWN, "assert.equal(resolution.kategori, CATEGORY_UNKNOWN)");
    assert(!existsSync(path.join(out, "episode.json")), "senaryo yazıldı");
    assert.match(r.stdout, /CATEGORY_PENDING/);
  });

  await scenario("atolye-v3 uret refuses a forbidden topic and a wrong --kategori before any work", () => {
    const out = path.join(work, "yasak");
    mkdirSync(out, { recursive: true });
    const a = run("scripts/atolye-v3.ts", "uret", "--konu", "Ukraine war", "--donem", "2022", "--sure", "60sn", "--cikti", out);
    assert.equal(a.status, 1, "assert.equal(a.status, 1)");
    assert.match(a.stderr, /V3_ORDER_AD_RISK/);
    const b = run("scripts/atolye-v3.ts", "uret", "--konu", "Tulip mania", "--donem", "1637", "--kategori", "ekonmi", "--sure", "60sn", "--cikti", out);
    assert.equal(b.status, 1, "assert.equal(b.status, 1)");
  });

  await scenario("yapim.ts: the queue runner parks the order in category-pending, the category command releases it", async () => {
    const placed = run("scripts/v3/yapim.ts", "siparis", "--konu", "Hannibal in 217 BC", "--donem", "217 BC", "--sure", "60sn");
    assert.equal(placed.status, 0, placed.stderr);
    const queued = (await listOrders(work))[0]!.order;
    const outDir = path.join(work, "bolumler", queued.id);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, "konu-cozumu.json"), JSON.stringify({ konu: "Hannibal", donem: "217 BC", wiki: [] }));
    const queue = run("scripts/v3/yapim.ts", "kuyruk");
    assert.equal(queue.status, 0, queue.stderr);
    let order: ProductionOrder = (await listOrders(work))[0]!.order;
    assert.equal(order.durum, "category-pending", `${order.durum}: ${order.ozet}`);
    assert.equal(order.categoryQuestion?.confidence, 0, "assert.equal(order.categoryQuestion?.confidence, 0)");

    const wrong = run("scripts/v3/yapim.ts", "category", order.id, "ekonmi");
    assert.equal(wrong.status, 1, "assert.equal(wrong.status, 1)");
    assert.match(wrong.stderr, /V3_CATEGORY_UNKNOWN/);
    const answered = run("scripts/v3/yapim.ts", "category", order.id, "tarih-savas");
    assert.equal(answered.status, 0, answered.stderr);
    order = (await listOrders(work))[0]!.order;
    assert.deepEqual([order.durum, order.category], ["bekliyor", "tarih-savas"], "assert.deepEqual([order.durum, order.category], [\"bekliyor\", \"tarih-savas\"])");

    const refused = run("scripts/v3/yapim.ts", "siparis", "--konu", "Execution of Charles I", "--donem", "1649");
    assert.equal(refused.status, 1, "assert.equal(refused.status, 1)");
    assert.match(refused.stderr, /V3_ORDER_AD_RISK/);
    assert.equal(readdirSync(path.join(work, "_kutuphane", "siparisler")).filter((n) => n.endsWith(".json")).length, 1, "yasak sipariş dosyası yazıldı");
  });

  console.log(`\nPASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exitCode = 1;
});
