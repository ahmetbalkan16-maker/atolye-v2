/**
 * AYAS smoke: the studio-manager door — "X hakkında video yap" places an Atölye V3 production order, "video durumu"
 * reports orders, ordinary talk about videos is not an order, and the other pre-reasoning intents keep their place.
 * No network; orders are written to a temp work root.
 * Run: npx tsx scripts/smoke-ayas-video-order.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, promises as fs, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveAyasPreReasoningIntent } from "../src/lib/ayas/AyasIntentRouting";
import { answerAyasVideoIntent, detectAyasVideoIntent, lengthOf, ordersReport, periodOf, SHORT_ORDER_LENGTH } from "../src/lib/ayas/AyasVideoOrder";
import { DEFAULT_ORDER_LENGTH, listOrders, MAX_ORDER_TOPIC, MAX_RESUMES, orderProgress, placeOrder, PRODUCTION_STEPS, productionCommand, type ProductionOrder, recoverInterrupted, resumePoint, resumeStep, roundStartLine } from "../src/lib/v3/orders/ProductionOrders";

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

async function main() {
  await scenario("A orders: a video word and a making verb, the topic in the owner's casing, the period when given", () => {
    const a = detectAyasVideoIntent("Sezar'ın Rubicon'u geçmesi hakkında video yap");
    assert.deepEqual(a, { kind: "order", konu: "Sezar'ın Rubicon'u geçmesi", donem: "konunun geçtiği dönem", dil: "en" }, "assert.deepEqual(a, { kind: \"order\", konu: \"Sezar'ın Rubicon'u geçmesi\", donem: \"konunun geçtiği dönem\", dil: \"en\" })");
    const b = detectAyasVideoIntent("Bana 1453 İstanbul'un fethi hakkında bir video hazırlar mısın?");
    assert.equal(b?.kind === "order" ? b.donem : "", "1453", "assert.equal(b?.kind === \"order\" ? b.donem : \"\", \"1453\")");
    const c = detectAyasVideoIntent("Video yap: Kurtuluş Savaşı 1919-1922");
    assert.equal(c?.kind === "order" ? c.donem : "", "1919-1922", "assert.equal(c?.kind === \"order\" ? c.donem : \"\", \"1919-1922\")");
    const d = detectAyasVideoIntent("make a video about the Fall of Rome");
    assert.equal(d?.kind === "order" ? d.konu : "", "the Fall of Rome", "assert.equal(d?.kind === \"order\" ? d.konu : \"\", \"the Fall of Rome\")");
    const e = detectAyasVideoIntent("Napolyon hakkında Türkçe video hazırla");
    assert.equal(e?.kind === "order" ? e.dil : "", "tr", "assert.equal(e?.kind === \"order\" ? e.dil : \"\", \"tr\")");
    assert.equal(periodOf("MÖ 49 Rubicon"), "MÖ 49", "assert.equal(periodOf(\"MÖ 49 Rubicon\"), \"MÖ 49\")");
    assert.equal(periodOf("16. yüzyıl Osmanlı donanması"), "16. yüzyıl", "assert.equal(periodOf(\"16. yüzyıl Osmanlı donanması\"), \"16. yüzyıl\")");
  });

  await scenario("B not orders: talking about videos, watching them, a broken video, weather", () => {
    for (const t of ["Bu video çok güzel olmuş", "Dün bir belgesel izledim", "Video çalışmıyor", "Bursa'da hava nasıl?", "Videoyu yapan kim?", "YouTube videolarımı göster"]) {
      assert.equal(detectAyasVideoIntent(t), null, t);
    }
    assert.equal(resolveAyasPreReasoningIntent("Video çalışmıyor").kind, "guided-repair", "arıza cümlesi onarım akışında kalır");
    assert.equal(resolveAyasPreReasoningIntent("Bu özellik çalışmıyor").kind, "guided-repair", "assert.equal(resolveAyasPreReasoningIntent(\"Bu özellik çalışmıyor\").kind, \"guided-repair\")");
  });

  await scenario("C status questions", () => {
    for (const t of ["video durumu", "Videom hazır mı?", "video siparişleri ne durumda"]) assert.deepEqual(detectAyasVideoIntent(t), { kind: "status" }, t);
    assert.equal(resolveAyasPreReasoningIntent("Rubicon hakkında video yap").kind, "video", "assert.equal(resolveAyasPreReasoningIntent(\"Rubicon hakkında video yap\").kind, \"video\")");
  });

  await scenario("D the answer places exactly one order file (AYAS writes, never produces) and the status reads it back", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "ayas-video-"));
    const intent = detectAyasVideoIntent("Rubicon hakkında video yap")!;
    const said = await answerAyasVideoIntent(intent, root);
    assert.match(said, /Siparişi aldım: "Rubicon"/);
    const orders = await listOrders(root);
    assert.equal(orders.length, 1, "assert.equal(orders.length, 1)");
    assert.deepEqual([orders[0]!.order.durum, orders[0]!.order.kaynak, orders[0]!.order.dil], ["bekliyor", "ayas", "en"], "assert.deepEqual([orders[0]!.order.durum, orders[0]!.order.kaynak, orders[0]!.order.dil], [\"bekliyor\", \"ayas\", \"en\"])");
    assert.equal(readdirSync(path.join(root, "_kutuphane", "siparisler")).filter((n) => n.endsWith(".json")).length, 1, "assert.equal(readdirSync(path.join(root, \"_kutuphane\", \"siparisler\")).filter((n) => n.endsWith(\".json\")).length, 1)");
    assert.match(await answerAyasVideoIntent({ kind: "status" }, root), /"Rubicon" \(20 dk\) sırada/);
  });

  await scenario("D2 a topic the studio already has an order for says so at the door, and the order is still placed (3 Dec 2026)", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "ayas-video-"));
    const first = await answerAyasVideoIntent(detectAyasVideoIntent("Rubicon hakkında video yap")!, root);
    assert.doesNotMatch(first, /daha önce yapılmış/);
    // Order ids carry the second: move the first order's id back so the repeat is not refused as the same file.
    const [earlier] = await listOrders(root);
    await fs.rename(earlier!.file, path.join(path.dirname(earlier!.file), "20260101T000000-rubicon.json"));
    const again = await answerAyasVideoIntent(detectAyasVideoIntent("Rubicon hakkında video yap")!, root);
    assert.match(again, /Siparişi aldım: "Rubicon"/);
    assert.match(again, /Bu konu daha önce yapılmış: "Rubicon"/);
    assert.equal((await listOrders(root)).length, 2);
  });

  await scenario("E an order a gone watcher left running resumes after its last finished step, then is reported as stopped", () => {
    assert.equal(resumeStep(""), "senaryo", "assert.equal(resumeStep(\"\"), \"senaryo\")");
    assert.equal(resumeStep(["beyinlerin hafızası", "✓ senaryo (40 sn)", "✓ gardirop (90 sn)", "✓ ses (141 sn)", "  render 300/3155"].join("\n")), "senkron", "assert.equal(resumeStep([\"beyinlerin hafızası\", \"✓ senaryo (40 sn)\", \"✓ gardirop (90 sn)\", \"✓ ses (141 sn)\", \"  render 300/3155\"].join(\"\\n\")), \"senkron\")");
    assert.equal(resumeStep(["✓ ses (1 sn)", "✓ birlestir (51 sn)"].join("\n")), "birlestir", "a finished production reruns only its last step");
    assert.equal(PRODUCTION_STEPS.length, 9, "assert.equal(PRODUCTION_STEPS.length, 9)");
    assert.equal(DEFAULT_ORDER_LENGTH, "20dk", "an order without a length is a long video (owner, 23 Oct 2026: 20–30 minutes)");
    const order = { id: "x", konu: "k", donem: "49 BC", sure: "120sn", dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: "t", durum: "calisiyor" } as ProductionOrder;
    recoverInterrupted(order, ["✓ senaryo (1 sn)", "✓ gardirop (1 sn)"].join("\n"));
    assert.deepEqual([order.durum, order.devam, order.devamAdimi], ["bekliyor", 1, "ses"], "assert.deepEqual([order.durum, order.devam, order.devamAdimi], [\"bekliyor\", 1, \"ses\"])");
    assert.match(order.ozet ?? "", /ses adımından devam/);
    for (let i = 1; i < MAX_RESUMES; i++) {
      order.durum = "calisiyor";
      recoverInterrupted(order, "");
    }
    order.durum = "calisiyor";
    recoverInterrupted(order, "");
    assert.equal(order.durum, "hata", "assert.equal(order.durum, \"hata\")");
    assert.match(order.ozet ?? "", /yarıda kesildi/);
  });

  await scenario("E2 an order interrupted inside a retouch round resumes that round from its own steps (13 Nov 2026 audit)", () => {
    const round0 = ["✓ senaryo (40 sn)", "✓ gardirop (90 sn)", "✓ ses (1 sn)", "✓ senkron (1 sn)", "✓ gorsel (1 sn)", "✓ render (1 sn)", "✓ kapak (1 sn)", "✓ miks (1 sn)", "✓ birlestir (51 sn)"];
    // The crash right after round 1 started: it resumes at the round's own first step, never at birlestir as round 0.
    const started = [...round0, roundStartLine(1, "gardirop")].join("\n");
    assert.match(started, /^↺ rötuş beyni: 1\. tur başlıyor \("gardirop" adımından\)$/m, "the line the production writes is the line the queue reads");
    assert.deepEqual(resumePoint(started), { step: "gardirop", round: 1 }, "a crash before the round's first step resumes the round at that step");
    assert.equal(resumeStep(started), "gardirop", "resumeStep reads only the round's part of the log");
    const midRound = [started, "  sağlık: iyi", "✓ gardirop (80 sn)", "✓ ses (100 sn)", "  render 300/3155"].join("\n");
    assert.deepEqual(resumePoint(midRound), { step: "senkron", round: 1 }, "assert.deepEqual(resumePoint(midRound), { step: \"senkron\", round: 1 })");
    // Round 2 started from the voices after round 1 finished: round 1's ✓ lines do not count for it.
    const round2 = [midRound, "✓ senkron (1 sn)", "✓ birlestir (1 sn)", roundStartLine(2, "ses")].join("\n");
    assert.deepEqual(resumePoint(round2), { step: "ses", round: 2 }, "assert.deepEqual(resumePoint(round2), { step: \"ses\", round: 2 })");
    assert.deepEqual(resumePoint(round0.slice(0, 3).join("\n")), { step: "senkron", round: 0 }, "no round line: the first production as before");
    const order = { id: "x", konu: "k", donem: "49 BC", sure: "120sn", dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: "t", durum: "calisiyor" } as ProductionOrder;
    recoverInterrupted(order, midRound);
    assert.deepEqual([order.durum, order.devamAdimi, order.rotusTuru], ["bekliyor", "senkron", 1], "the order keeps the round it was in");
    assert.match(order.ozet ?? "", /1\. rötuş turu, senkron adımından devam/);
    const args = productionCommand("/repo", order, "/out", "openai").args;
    assert.deepEqual(args.slice(args.indexOf("--from-step"), args.indexOf("--from-step") + 2), ["--from-step", "senkron"], "assert --from-step senkron");
    assert.deepEqual(args.slice(args.indexOf("--rotus-turu"), args.indexOf("--rotus-turu") + 2), ["--rotus-turu", "1"], "the resumed run is told its round");
    // A round resumed at the script step still names it: without --from-step every file of the round before counts as done.
    const atScript = productionCommand("/repo", { ...order, devamAdimi: "senaryo", rotusTuru: 1 }, "/out", "openai").args;
    assert.ok(atScript.includes("--from-step") && atScript.includes("--rotus-turu"), "a round at senaryo passes --from-step");
    assert.ok(!productionCommand("/repo", { ...order, devamAdimi: "senaryo", rotusTuru: 0 }, "/out", "openai").args.includes("--from-step"), "the first production at senaryo needs no --from-step");
  });

  await scenario("F the owner's length reaches the order; none keeps the long default; numbers in the topic are no length", async () => {
    const len = (t: string) => {
      const i = detectAyasVideoIntent(t);
      return i?.kind === "order" ? [i.konu, i.sure] : null;
    };
    assert.deepEqual(len("Rubicon hakkında kısa bir video yap"), ["Rubicon", SHORT_ORDER_LENGTH], "assert.deepEqual(len(\"Rubicon hakkında kısa bir video yap\"), [\"Rubicon\", SHORT_ORDER_LENGTH])");
    assert.deepEqual(len("Rubicon hakkında 3 dakikalık bir video hazırla"), ["Rubicon", "3dk"], "assert.deepEqual(len(\"Rubicon hakkında 3 dakikalık bir video hazırla\"), [\"Rubicon\", \"3dk\"])");
    assert.deepEqual(len("Rubicon hakkında 90 saniyelik video yap"), ["Rubicon", "90sn"], "assert.deepEqual(len(\"Rubicon hakkında 90 saniyelik video yap\"), [\"Rubicon\", \"90sn\"])");
    assert.deepEqual(len("Rubicon hakkında 2 dk'lık kısa bir video yap"), ["Rubicon", "2dk"], "assert.deepEqual(len(\"Rubicon hakkında 2 dk'lık kısa bir video yap\"), [\"Rubicon\", \"2dk\"])");
    // Owner, 11 Nov 2026: a Short is 3 minutes, a "shorts videosu" order included.
    assert.deepEqual(len("Taranto Baskını hakkında shorts videosu yap"), ["Taranto Baskını", SHORT_ORDER_LENGTH], "a shorts order is a 60-second Short");
    assert.deepEqual(len("Taranto Baskını hakkında 3 dakikalık shorts videosu yap"), ["Taranto Baskını", "3dk"], "a 3-minute shorts order");
    // Owner, 19 Nov 2026 ("ayasa ne diyerek shorts hazırlatacağım"): "shorts" alone, the colon form and "-(y)la ilgili".
    assert.deepEqual(len("Viyana kuşatmasıyla ilgili bir shorts hazırla"), ["Viyana kuşatması", SHORT_ORDER_LENGTH], "shorts as the noun, -yla ilgili");
    assert.deepEqual(len("Mohaç Savaşı'yla ilgili kısa video yap"), ["Mohaç Savaşı", SHORT_ORDER_LENGTH], "apostrophe -yla ilgili");
    assert.deepEqual(len("shorts video yap: 1683 Viyana Kuşatması"), ["1683 Viyana Kuşatması", SHORT_ORDER_LENGTH], "colon form with shorts first");
    assert.deepEqual(len("shorts yap: Taranto Baskını"), ["Taranto Baskını", SHORT_ORDER_LENGTH], "colon form, shorts alone");
    assert.deepEqual(len("video yap: Taranto Baskını"), ["Taranto Baskını", undefined], "the plain colon form keeps the long default");
    assert.equal(detectAyasVideoIntent("shorts nasıl yapılır"), null, "a question about Shorts is no order");
    assert.equal(detectAyasVideoIntent("dünkü shorts güzel olmuş"), null, "talk about a Short is no order");
    assert.deepEqual(len("make a short video about the Fall of Rome"), ["the Fall of Rome", SHORT_ORDER_LENGTH],"assert.deepEqual(len(\"make a short video about the Fall of Rome\"), [\"the Fall of Rome\", SHORT_ORDER_LENGTH])");
    assert.deepEqual(len("make a 3-minute video about the Fall of Rome"), ["the Fall of Rome", "3dk"], "assert.deepEqual(len(\"make a 3-minute video about the Fall of Rome\"), [\"the Fall of Rome\", \"3dk\"])");
    assert.deepEqual(len("Yüz Yıl Savaşı hakkında video yap"), ["Yüz Yıl Savaşı", undefined], "assert.deepEqual(len(\"Yüz Yıl Savaşı hakkında video yap\"), [\"Yüz Yıl Savaşı\", undefined])");
    assert.deepEqual(len("1453 İstanbul'un fethi hakkında 5 dakikalık video yap"), ["1453 İstanbul'un fethi", "5dk"], "assert.deepEqual(len(\"1453 İstanbul'un fethi hakkında 5 dakikalık video yap\"), [\"1453 İstanbul'un fethi\", \"5dk\"])");
    // Owner, 23 Oct 2026: long episodes 20–30 minutes; trials (90 s, 3 min) keep their length.
    assert.equal(lengthOf("45 dakikalık"), "30dk", "long episodes at most 30 minutes");
    assert.equal(lengthOf("15 dakikalık"), "20dk", "long episodes at least 20 minutes");
    assert.equal(lengthOf("25 dakikalık"), "25dk", "assert.equal(lengthOf(\"25 dakikalık\"), \"25dk\")");
    assert.equal(SHORT_ORDER_LENGTH, "60sn", "owner 23 Nov 2026 (Knowledgia study): a Short without a number is 60 s");
    assert.equal(lengthOf("3 dakikalık"), "3dk", "a 3-minute trial stays");
    assert.equal(lengthOf("90 saniyelik"), "90sn", "a 90-second trial stays");
    assert.equal(lengthOf("2400 saniyelik"), "1800sn", "assert.equal(lengthOf(\"2400 saniyelik\"), \"1800sn\")");
    assert.equal(lengthOf("5 saniyelik"), "20sn", "the producer's floor");
    const root = mkdtempSync(path.join(os.tmpdir(), "ayas-video-"));
    assert.match(await answerAyasVideoIntent(detectAyasVideoIntent("Rubicon hakkında kısa bir video yap")!, root), /\(İngilizce, 60 sn\)/);
    assert.match(await answerAyasVideoIntent(detectAyasVideoIntent("Sezar hakkında video yap")!, root), /\(İngilizce, 20 dk\)/);
    assert.deepEqual((await listOrders(root)).map((x) => x.order.sure).sort(), [DEFAULT_ORDER_LENGTH, SHORT_ORDER_LENGTH], "assert.deepEqual((await listOrders(root)).map((x) => x.order.sure).sort(), [DEFAULT_ORDER_LENGTH, SHORT_ORDER_LENGTH])");
  });

  await scenario("G the owner's own progress questions reach the orders, and the answer says the step, the time and why it stopped", async () => {
    for (const t of ["videom ne durumda", "videonun durumu ne", "Sezar videosu ne oldu", "video ne oldu", "videom nerede", "video yapılıyor mu", "verdiğim video siparişi ne oldu", "videoda son durum ne", "az önce istediğim video ne durumda", "is my video ready"]) {
      assert.deepEqual(detectAyasVideoIntent(t), { kind: "status" }, t);
    }
    for (const t of ["Bu video çok güzel olmuş", "Video çalışmıyor", "Ayarlar bölümü nerede?", "Sistem durumu ne?"]) assert.equal(detectAyasVideoIntent(t), null, t);
    const root = mkdtempSync(path.join(os.tmpdir(), "ayas-video-"));
    const failed = { id: "20261022T075847-sezar", konu: "Sezar’ın rubicon’u geçmesi", donem: "konunun geçtiği dönem", sure: "3dk", dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: "2026-10-22T07:58:47.884Z", durum: "hata", baslangic: "2026-10-22T07:58:58.796Z", bitis: "2026-10-22T08:01:30.000Z", cikti: "C:/elsewhere" } as ProductionOrder;
    const running = { ...failed, id: "20261022T090000-rubicon", konu: "Rubicon", olusturuldu: "2026-10-22T09:00:00.000Z", durum: "calisiyor", baslangic: "2026-10-22T09:00:10.000Z" } as ProductionOrder;
    delete (running as { bitis?: string }).bitis;
    const dir = path.join(root, "_kutuphane", "siparisler");
    mkdirSync(dir, { recursive: true });
    for (const o of [failed, running]) {
      writeFileSync(path.join(dir, `${o.id}.json`), JSON.stringify(o));
      mkdirSync(path.join(root, "bolumler", o.id), { recursive: true });
    }
    writeFileSync(path.join(root, "bolumler", failed.id, "uret.log"), ["⚕ onarım beyni [senaryo, deneme 1]: 30 sn bekleyip yeniden — x", "⚕ onarım beyni [senaryo, deneme 2]: 30 sn bekleyip yeniden — y", 'ADIM senaryo başarısız: V3_RESEARCH_NOTHING: "Sezar’ın" için okunabilir Wikipedia makalesi bulunamadı'].join("\n"));
    writeFileSync(path.join(root, "bolumler", running.id, "uret.log"), ["✓ senaryo (40 sn)", "✓ gardirop (90 sn)", "⚕ onarım beyni [ses, deneme 1]: 180 sn bekleyip yeniden — ekran kartı sıcak"].join("\n"));
    const report = await ordersReport(root, new Date("2026-10-22T09:12:10.000Z"));
    const [first, second] = report.split("\n");
    assert.equal(first, '"Rubicon" (3 dk) yapılıyor, 12 dk oldu. Biten adımlar: araştırma ve senaryo, kostüm. Şimdi seslendirme adımında (3/9); onarım beyni 1. denemede: 180 sn bekleyip yeniden — ekran kartı sıcak', "en yeni sipariş önce");
    assert.match(second ?? "", /^"Sezar’ın rubicon’u geçmesi" \(3 dk\) durdu \(3 dk sonra\)\. Araştırma ve senaryo adımında: V3_RESEARCH_NOTHING.*bulunamadı\. Onarım beyni 2 kez denedi\.$/);
    // Since 2 Nov 2026 a delivered video also says where it stands on YouTube (smoke-v3-youtube-yukleme covers the rest).
    assert.equal(orderProgress({ ...failed, durum: "teslim", video: "D:/v/final.mp4", ozet: "Teslim: TAMAM" }, ""), '"Sezar’ın rubicon’u geçmesi" (3 dk) teslim edildi: D:/v/final.mp4. Teslim: TAMAM. YouTube\'a henüz yüklenmedi; izlediysen ve uygunsa "videoyu yükle" de (hemen yayın için "hemen yayınla").', "assert.equal(orderProgress({ ...failed, durum: \"teslim\", video: \"D:/v/final.mp4\", ozet: \"Teslim: TAMAM\" }, \"\"), '\"Sezar’ın rubicon’u geçmesi\" (3 dk) teslim edildi: D:/v/final.mp4. Teslim: TAMAM. YouTube\\'a henüz yüklenmedi; …')");
    assert.equal(orderProgress({ ...failed, durum: "bekliyor", devamAdimi: "render" }, ""), '"Sezar’ın rubicon’u geçmesi" (3 dk) sırada; çizim (render) adımından devam edecek', "assert.equal(orderProgress({ ...failed, durum: \"bekliyor\", devamAdimi: \"render\" }, \"\"), '\"Sezar’ın rubicon’u geçmesi\" (3 dk) sırada; çizim (render) adımından devam edecek')");
  });

  await scenario("H the queue runner starts the producer without a shell: a many-word topic (and & or |) stays one argument", () => {
    const order = { id: "x", konu: "Sezar’ın rubicon’u geçmesi & calc", donem: "konunun geçtiği dönem", sure: "3dk", dil: "en", ton: "mizahi", kaynak: "ayas", olusturuldu: "t", durum: "bekliyor" } as ProductionOrder;
    const { command, args } = productionCommand("D:/repo", order, "D:/out", "openai");
    assert.equal(command, process.execPath, "node itself, not npx through cmd.exe");
    assert.equal(args[args.indexOf("--konu") + 1], "Sezar’ın rubicon’u geçmesi & calc", "assert.equal(args[args.indexOf(\"--konu\") + 1], \"Sezar’ın rubicon’u geçmesi & calc\")");
    assert.equal(args[args.indexOf("--donem") + 1], "konunun geçtiği dönem", "assert.equal(args[args.indexOf(\"--donem\") + 1], \"konunun geçtiği dönem\")");
    assert.match(args[0]!, /tsx[\\/]dist[\\/]cli\.mjs$/);
    assert.ok(!args.includes("--from-step"), "assert.ok(!args.includes(\"--from-step\"))");
    assert.deepEqual(productionCommand("D:/repo", { ...order, devamAdimi: "ses" }, "D:/out", "openai").args.slice(-2), ["--from-step", "ses"], "assert.deepEqual(productionCommand(\"D:/repo\", { ...order, devamAdimi: \"ses\" }, \"D:/out\", \"openai\").args.slice(-2), [\"--from-step\", \"ses\"])");
    const echoed = spawnSync(process.execPath, ["-e", "process.stdout.write(JSON.stringify(process.argv.slice(1)))", ...args.slice(2, 6)], { encoding: "utf8", windowsHide: true });
    assert.deepEqual(JSON.parse(echoed.stdout), ["uret", "--konu", "Sezar’ın rubicon’u geçmesi & calc", "--donem"], "the child receives the topic whole");
  });

  await scenario("I a long topic is kept whole up to the limit and refused beyond it — never cut (the Zanzibar Short lost its payoff at 300)", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "ayas-video-uzun-"));
    const zanzibar = "The Anglo-Zanzibar War (27 August 1896), the shortest war in history: Sultan Khalid bin Barghash seizes the palace, Admiral Rawson's ultimatum runs out at 9:00, five Royal Navy ships shell the palace, the royal yacht Glasgow sinks, the war is over in 38 minutes and Khalid's supporters are made to pay for the shells";
    const kept = await placeOrder(root, { konu: `  ${zanzibar.replace("palace,", "palace,\n ")}  `, donem: "1896", sure: "60sn" });
    assert.equal(kept.konu, zanzibar, "whole, its spaces folded");
    assert.ok(kept.konu.endsWith("pay for the shells"), "assert.ok(kept.konu.endsWith(\"pay for the shells\"))");
    await assert.rejects(placeOrder(root, { konu: "x".repeat(MAX_ORDER_TOPIC + 1), donem: "1896" }), /V3_ORDER_TOPIC_TOO_LONG/);
    assert.equal((await listOrders(root)).length, 1, "the refused one wrote nothing");
  });

  await scenario("J \"bugün ne video yapalım\" is answered from the niche report (no model): first report note, then one line per category; orders keep their place", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "ayas-video-nis-"));
    assert.deepEqual(detectAyasVideoIntent("bugün ne video yapalım"), { kind: "niche" });
    assert.equal(resolveAyasPreReasoningIntent("niş raporu").kind, "video", "the report center's \"rapor\" does not take it");
    assert.match(await answerAyasVideoIntent({ kind: "niche" }, root), /ilk rapor yarın sabah 07:00/);
    mkdirSync(path.join(root, "_kutuphane", "nis"), { recursive: true });
    const report = { date: "2026-12-03", generatedAt: "2026-12-03T07:30:00.000Z", categories: [{ categoryId: "bilim", top: [{ id: "abc", title: "t", channel: "c", publishedAt: "2026-12-03T00:00:00.000Z", views: 10, durationS: 60, isShort: true, viewsPerHour: 5 }], patterns: { sample: 1, shorts: 1, longs: 0, questionTitles: 0, questionWords: { why: 0, how: 0, what: 0 }, medianViewsPerHour: 5, numberTitles: 0, commonNumbers: [], commonWords: [] }, ideas: [{ topic: "How tides work", why: "Short explainers lead here", format: "short", titleExample: "Tides in 60 seconds" }] }] };
    writeFileSync(path.join(root, "_kutuphane", "nis", "rapor-2026-12-03.json"), JSON.stringify(report));
    const said = await answerAyasVideoIntent({ kind: "niche" }, root);
    assert.match(said, /Bilim: "How tides work" — Short; Short explainers lead here/);
    assert.match(said, /Günlük Niş Raporu'ndan sipariş verebilirsin/);
    assert.equal((await listOrders(root)).length, 0, "answering the question orders nothing");
    assert.equal(detectAyasVideoIntent("Rubicon hakkında video yap")?.kind, "order");
  });

  console.log(`AYAS video order smoke: PASS (${scenarios} scenarios)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
