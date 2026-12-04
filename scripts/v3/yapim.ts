/**
 * Atölye V3 production orders — the door AYAS (the manager) uses: an order is a topic; the queue runner makes the whole
 * video (research → script → costume → voices → faces → settings → render → mix) with every brain and the repair
 * brain, and the quality brain's delivery is written back to the order. Orders live in runtime storage
 * (`<workRoot>/_kutuphane/siparisler/`); the live server only writes them, this separate process makes them.
 *
 *   npx tsx scripts/v3/yapim.ts siparis --konu "…" --donem "…" [--sure 120sn] [--dil en] [--ton mizahi] [--kaynak ayas]
 *        [--dizi "<dizi adı>" --dizi-no <n>] [--kategori <tarih-savas|tarih-olay|ekonomi|siyaset|bilim|uzay>]
 *                                               # a topic the monetization gate forbids is never ordered, whoever asks
 *   npx tsx scripts/v3/yapim.ts category <order id> <category>   # answers an order waiting for its category; it goes back to the queue
 *   npx tsx scripts/v3/yapim.ts kuyruk          # makes every waiting order once, one after another
 *   npx tsx scripts/v3/yapim.ts izle            # keeps watching for orders (started at logon, one instance); idle:
 *                                                 the brains' self-improvement cycle (scripts/v3/gelisim.ts), and
 *                                                 from 16:30 the development queue (scripts/v3/gelistirici.ts aksam)
 *   npx tsx scripts/v3/yapim.ts durum           # lists orders and their state
 *   npx tsx scripts/v3/yapim.ts onayla <id> [--hemen]   # the owner's YouTube approval of a delivered video
 *   npx tsx scripts/v3/yapim.ts yayinla         # uploads the approved videos once (`izle` does it every 30 s)
 */
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { brainStudyDue, readStudyState } from "../../src/lib/v3/council/BrainWebStudy";
import { ayasScopeEnabled, developerWindow, nextJob } from "../../src/lib/v3/council/DevQueue";
import { openEvolutionJobs } from "../../src/lib/v3/council/EvolutionJobs";
import { listStudyRequests } from "../../src/lib/v3/council/ReferenceStore";
import { localDateOf, nicheScoutDue } from "../../src/lib/v3/research/NicheAnalyst";
import { readLatestNicheReport } from "../../src/lib/v3/research/NicheReportStore";
import { listLinkRequests, listSearchRequests } from "../../src/lib/ayas/research/AyasLinkRequests";
import { categoryStudyIsDue, CYCLE_EVERY_H, cycleDue, graceApproveBrainProposals, improvementDir, listCycles, listProposals } from "../../src/lib/v3/council/SelfImprovement";
import { answerCategory, type CategoryResolution, categoryChoices, EXIT_CATEGORY_PENDING, listOrders, orderDir, ordersSummary, placeOrder, productionCommand, type ProductionOrder, publishLine, recoverInterrupted, saveOrder, waitForCategory } from "../../src/lib/v3/orders/ProductionOrders";
import type { GateSummary } from "../../src/lib/v3/council/QualityGate";
import { previousWorkLine } from "../../src/lib/v3/orders/PreviousWork";
import { approvePublish } from "../../src/lib/v3/publish/PublishApproval";
import { publishApproved } from "../../src/lib/v3/publish/PublishOrder";
import { youtubeSettings } from "../../src/lib/v3/publish/YoutubeAuth";
import { recheckPublishedStatuses } from "../../src/lib/v3/publish/YoutubeVideoStatus";
import { loadEnvFile, resolveV3Paths, type V3Paths } from "../../src/lib/v3/V3Paths";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function makeOrder(paths: V3Paths, file: string, order: ProductionOrder): Promise<void> {
  const out = path.join(paths.workRoot, "bolumler", order.id);
  await fs.mkdir(out, { recursive: true });
  Object.assign(order, { durum: "calisiyor", baslangic: new Date().toISOString(), cikti: out });
  await saveOrder(file, order);
  console.log(`üretim başladı: ${order.id}`);
  if (order.previouslyMade) console.log(`  ${previousWorkLine(order.previouslyMade)}`);
  const logFile = createWriteStream(path.join(out, "uret.log"), { flags: "a" });
  const { command, args } = productionCommand(paths.repoRoot, order, out, process.env.ATOLYE_V3_SCRIPT_PROVIDER ?? "openai");
  const code = await new Promise<number>((resolve) => {
    const child = spawn(command, args, { cwd: paths.repoRoot, env: process.env, windowsHide: true });
    child.stdout.pipe(logFile, { end: false });
    child.stderr.pipe(logFile, { end: false });
    child.on("exit", (c) => resolve(c ?? 1));
    child.on("error", () => resolve(1));
  });
  logFile.end();
  // The production stopped before its script step: the category is unsure. The order waits for the owner's answer, it did not fail.
  const resolutionFile = path.join(out, "kategori-cozumu.json");
  if (code === EXIT_CATEGORY_PENDING && existsSync(resolutionFile)) {
    const resolution = JSON.parse(await fs.readFile(resolutionFile, "utf8")) as CategoryResolution;
    if (resolution.status === "unknown") {
      waitForCategory(order, resolution);
      await saveOrder(file, order);
      console.log(`category-pending: ${order.id} — ${order.ozet}`);
      return;
    }
  }
  const video = path.join(out, "final.mp4");
  const qc = existsSync(path.join(out, "QC.md")) ? await fs.readFile(path.join(out, "QC.md"), "utf8") : "";
  const delivery = /Teslim: (.+)/.exec(qc)?.[1] ?? "";
  // The quality gate's verdict travels with the order: PublishApproval refuses a blocked one without the owner's override.
  const gate = existsSync(path.join(out, "kalite-kapisi.json")) ? ((await fs.readFile(path.join(out, "kalite-kapisi.json"), "utf8").then((t) => JSON.parse(t) as GateSummary).catch(() => undefined))) : undefined;
  Object.assign(order, {
    ...(gate?.karar ? { kalite: { karar: gate.karar, puan: gate.puan, engeller: gate.engeller ?? [], zayif: gate.zayif ?? [] } } : {}),
    bitis: new Date().toISOString(),
    durum: code === 0 && existsSync(video) ? (/UYARIYLA/.test(delivery) ? "uyariyla_teslim" : "teslim") : "hata",
    ...(existsSync(video) ? { video } : {}),
    ozet: code === 0 ? delivery || "teslim edildi" : `üretim durdu (çıkış ${code}); ayrıntı uret.log ve yapim-raporu.json`,
  });
  await saveOrder(file, order);
  console.log(`${order.durum}: ${order.id}`);
}

async function runQueue(paths: V3Paths): Promise<number> {
  let made = 0;
  for (const { file, order } of await listOrders(paths.workRoot)) {
    if (order.durum !== "bekliyor") continue;
    await makeOrder(paths, file, order);
    made++;
  }
  return made;
}

/** After a cycle that ended badly, the watcher waits this long before it starts another. */
const CYCLE_RETRY_MS = 30 * 60_000;
let lastCycleFailure = 0;
const CATEGORY_STUDY_RETRY_MS = 5 * 60_000;
let lastCategoryStudyFailure = 0;

/**
 * The brains' self-improvement while the studio is idle (owner approval, 2 Nov 2026; scripts/v3/gelisim.ts): a cycle
 * runs as its own process when no order waits or runs, and the pause since the last cycle is over or an owner's video
 * link waits to be studied; it stops at its next task when an order comes in. `ATOLYE_V3_GELISIM=0` turns it off.
 */
async function idleImprovement(paths: V3Paths): Promise<void> {
  if (process.env.ATOLYE_V3_GELISIM === "0" || Date.now() - lastCycleFailure < CYCLE_RETRY_MS) return;
  if ((await listOrders(paths.workRoot)).some((x) => x.order.durum === "bekliyor" || x.order.durum === "calisiyor")) return;
  // A video, a web link or an internet search the owner gave AYAS starts a cycle without waiting for the pause.
  const requestsWaiting = (await listStudyRequests(paths.workRoot)).some((x) => x.request.durum === "bekliyor")
    || (await listLinkRequests(paths.repoRoot)).some((x) => x.request.durum === "bekliyor")
    || (await listSearchRequests(paths.repoRoot)).some((x) => x.request.durum === "bekliyor");
  const everyH = Number(process.env.ATOLYE_V3_GELISIM_ARALIK_SA) || CYCLE_EVERY_H;
  if (!cycleDue(await listCycles(paths.workRoot), { everyH, requestsWaiting })) return;
  const dir = improvementDir(paths.workRoot);
  await fs.mkdir(dir, { recursive: true });
  const logFile = createWriteStream(path.join(dir, "dongu.log"), { flags: "a" });
  logFile.write(`\n=== ${new Date().toISOString()} gelişim döngüsü${requestsWaiting ? " (owner isteği var)" : ""}\n`);
  console.log("gelişim döngüsü başladı");
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [path.join(paths.repoRoot, "node_modules", "tsx", "dist", "cli.mjs"), path.join(paths.repoRoot, "scripts", "v3", "gelisim.ts"), "dongu"], { cwd: paths.repoRoot, env: process.env, windowsHide: true });
    child.stdout.pipe(logFile, { end: false });
    child.stderr.pipe(logFile, { end: false });
    child.on("exit", (c) => resolve(c ?? 1));
    child.on("error", () => resolve(1));
  });
  logFile.end();
  if (code !== 0) lastCycleFailure = Date.now();
  console.log(`gelişim döngüsü bitti (çıkış ${code})`);
}

/** One domain-matched YouTube study per elapsed hour, when the studio is idle. */
async function hourlyCategoryStudy(paths: V3Paths): Promise<void> {
  if (process.env.ATOLYE_V3_GELISIM === "0" || Date.now() - lastCategoryStudyFailure < CATEGORY_STUDY_RETRY_MS) return;
  if ((await listOrders(paths.workRoot)).some((x) => x.order.durum === "bekliyor" || x.order.durum === "calisiyor")) return;
  if (!(await categoryStudyIsDue(paths.workRoot))) return;
  const dir = improvementDir(paths.workRoot);
  await fs.mkdir(dir, { recursive: true });
  const logFile = createWriteStream(path.join(dir, "kategori-izleme.log"), { flags: "a" });
  logFile.write(`\n=== ${new Date().toISOString()} saatlik kategori videosu\n`);
  console.log("saatlik kategori video incelemesi başladı");
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [path.join(paths.repoRoot, "node_modules", "tsx", "dist", "cli.mjs"), path.join(paths.repoRoot, "scripts", "v3", "gelisim.ts"), "kategori-izle"], { cwd: paths.repoRoot, env: process.env, windowsHide: true });
    child.stdout.pipe(logFile, { end: false });
    child.stderr.pipe(logFile, { end: false });
    child.on("exit", (c) => resolve(c ?? 1));
    child.on("error", () => resolve(1));
  });
  logFile.end();
  if (code !== 0) lastCategoryStudyFailure = Date.now();
  console.log(`saatlik kategori video incelemesi bitti (çıkış ${code})`);
}

/** A brain-study run is killed after this long (a stuck search must not hold the watcher). */
const BRAIN_STUDY_TIMEOUT_MS = 25 * 60_000;
let lastBrainStudyFailure = 0;

/**
 * One brain studies its own field on the web every half hour (two brains an hour, 4 Dec 2026) while no order runs or waits (owner, 3 Dec 2026: "hepsi sırayla 1
 * saatte bir arama yapsın"). The idle cycle only comes every 4 hours, so the watcher starts `gelisim.ts dongu --yalniz
 * brainStudy` itself when `brainStudyDue` says the half hour is over; the run itself checks the card's health again.
 */
async function hourlyBrainStudy(paths: V3Paths): Promise<void> {
  if (process.env.ATOLYE_V3_GELISIM === "0") return;
  const ordersRunning = (await listOrders(paths.workRoot)).some((x) => x.order.durum === "bekliyor" || x.order.durum === "calisiyor");
  if (!brainStudyDue({ state: await readStudyState(paths.workRoot), ordersRunning, ...(lastBrainStudyFailure ? { lastFailureAt: lastBrainStudyFailure } : {}) })) return;
  const dir = improvementDir(paths.workRoot);
  await fs.mkdir(dir, { recursive: true });
  const logFile = createWriteStream(path.join(dir, "beyin-web-ogrenme.log"), { flags: "a" });
  logFile.write(`
=== ${new Date().toISOString()} beyinlerin internet çalışması
`);
  console.log("beyinlerin internet çalışması başladı");
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [path.join(paths.repoRoot, "node_modules", "tsx", "dist", "cli.mjs"), path.join(paths.repoRoot, "scripts", "v3", "gelisim.ts"), "dongu", "--yalniz", "brainStudy"], { cwd: paths.repoRoot, env: process.env, windowsHide: true });
    const timer = setTimeout(() => {
      logFile.write(`zaman aşımı (${BRAIN_STUDY_TIMEOUT_MS / 60_000} dk): süreç durduruldu
`);
      child.kill();
    }, BRAIN_STUDY_TIMEOUT_MS);
    child.stdout.pipe(logFile, { end: false });
    child.stderr.pipe(logFile, { end: false });
    child.on("exit", (c) => {
      clearTimeout(timer);
      resolve(c ?? 1);
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(1);
    });
  });
  logFile.write(`çıkış ${code}
`);
  logFile.end();
  if (code !== 0) lastBrainStudyFailure = Date.now();
  console.log(`beyinlerin internet çalışması bitti (çıkış ${code})`);
}

/** A niche-report run is killed after this long (a stuck search or model call must not hold the watcher). */
const NICHE_SCOUT_TIMEOUT_MS = 20 * 60_000;
let lastNicheScoutFailure = 0;

/**
 * The niche analyst's daily report (owner, 4 Dec 2026: "güncel günlük rapor"): once a local day after 07:00, while no order
 * runs or waits, the watcher starts `gelisim.ts dongu --zorla --yalniz nicheScout` itself (--zorla: the 20-hour task pause must not hide a day that has no report; the task keeps its own one-report-a-day guard) (`nicheScoutDue` decides; the run checks
 * the orders and the card again). `ATOLYE_V3_NIS=0` stops it. A non-zero exit is retried after half an hour.
 */
async function dailyNicheScout(paths: V3Paths): Promise<void> {
  if (process.env.ATOLYE_V3_GELISIM === "0") return;
  const ordersRunning = (await listOrders(paths.workRoot)).some((x) => x.order.durum === "bekliyor" || x.order.durum === "calisiyor");
  const lastReportDate = (await readLatestNicheReport(paths.workRoot))?.date;
  if (!nicheScoutDue({ now: new Date(), ordersRunning, ...(lastReportDate ? { lastReportDate } : {}), ...(lastNicheScoutFailure ? { lastFailureAt: lastNicheScoutFailure } : {}) })) return;
  const dir = improvementDir(paths.workRoot);
  await fs.mkdir(dir, { recursive: true });
  const logFile = createWriteStream(path.join(dir, "nis-analisti.log"), { flags: "a" });
  logFile.write(`
=== ${new Date().toISOString()} niş analisti günlük raporu
`);
  console.log("niş analisti günlük raporu başladı");
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [path.join(paths.repoRoot, "node_modules", "tsx", "dist", "cli.mjs"), path.join(paths.repoRoot, "scripts", "v3", "gelisim.ts"), "dongu", "--zorla", "--yalniz", "nicheScout"], { cwd: paths.repoRoot, env: process.env, windowsHide: true });
    const timer = setTimeout(() => {
      logFile.write(`zaman aşımı (${NICHE_SCOUT_TIMEOUT_MS / 60_000} dk): süreç durduruldu
`);
      child.kill();
    }, NICHE_SCOUT_TIMEOUT_MS);
    child.stdout.pipe(logFile, { end: false });
    child.stderr.pipe(logFile, { end: false });
    child.on("exit", (c) => {
      clearTimeout(timer);
      resolve(c ?? 1);
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(1);
    });
  });
  logFile.write(`çıkış ${code}
`);
  logFile.end();
  // A clean exit that left no report for today (an order came in, the PC was resting) is retried after the same half hour,
  // never every 30 s.
  if (code !== 0 || (await readLatestNicheReport(paths.workRoot))?.date !== localDateOf(new Date())) lastNicheScoutFailure = Date.now();
  console.log(`niş analisti günlük raporu bitti (çıkış ${code})`);
}

/** After an evening run the watcher looks at the development queue again this much later at the soonest. */
const EVENING_RECHECK_MS = 10 * 60_000;
let lastEvening = 0;

/**
 * The evening's development (owner, 3 Nov 2026: "her akşam otomatik olarak Claude bunları işleme alsın, 16:30'da"):
 * while the developer is switched on and inside its hours, no order waits or runs and an approved job waits,
 * `gelistirici.ts aksam` builds the queue — the developer brain's research note first, Claude in its own worktree, the
 * studio's checks, then the brain grades itself. The switch is read from `.env.v3.local` each time, so turning it on or
 * off needs no restart.
 */
async function eveningDevelopment(paths: V3Paths): Promise<void> {
  if (Date.now() - lastEvening < EVENING_RECHECK_MS) return;
  const env = { ...loadEnvFile(path.join(paths.repoRoot, ".env.v3.local")), ...process.env };
  if (!developerWindow(env).acik) return;
  if ((await listOrders(paths.workRoot)).some((x) => x.order.durum === "bekliyor" || x.order.durum === "calisiyor")) return;
  // A controlled-evolution gap without a strategy becomes a main-AYAS job (owner decision 2026-11-10), before the queue
  // is looked at, so an empty queue still gets it the same evening.
  if (ayasScopeEnabled(env)) for (const p of await openEvolutionJobs(paths.workRoot, paths.repoRoot).catch(() => [])) console.log(`kontrollü evrimden iş açıldı: ${p.baslik}`);
  if (!nextJob((await listProposals(paths.workRoot)).map((x) => x.proposal))) return;
  lastEvening = Date.now();
  const dir = improvementDir(paths.workRoot);
  await fs.mkdir(dir, { recursive: true });
  const logFile = createWriteStream(path.join(dir, "gelistirici.log"), { flags: "a" });
  logFile.write(`\n=== ${new Date().toISOString()} akşam geliştirmesi\n`);
  console.log("akşam geliştirmesi başladı");
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [path.join(paths.repoRoot, "node_modules", "tsx", "dist", "cli.mjs"), path.join(paths.repoRoot, "scripts", "v3", "gelistirici.ts"), "aksam"], { cwd: paths.repoRoot, env: process.env, windowsHide: true });
    child.stdout.pipe(logFile, { end: false });
    child.stderr.pipe(logFile, { end: false });
    child.on("exit", (c) => resolve(c ?? 1));
    child.on("error", () => resolve(1));
  });
  logFile.end();
  console.log(`akşam geliştirmesi bitti (çıkış ${code})`);
}

/** One watcher at a time: a lock file with our pid; a stale lock (its process gone) is taken over. */
async function takeLock(file: string): Promise<boolean> {
  if (existsSync(file)) {
    const pid = Number((await fs.readFile(file, "utf8")).trim());
    try {
      if (pid) {
        process.kill(pid, 0);
        return false;
      }
    } catch {
      // The process that held the lock is gone.
    }
  }
  await fs.writeFile(file, String(process.pid));
  return true;
}

async function main() {
  const paths = resolveV3Paths();
  await fs.mkdir(orderDir(paths.workRoot), { recursive: true });
  const cmd = process.argv[2];
  if (cmd === "siparis") {
    const konu = arg("--konu");
    const donem = arg("--donem");
    if (!konu || !donem) throw new Error('Kullanım: yapim.ts siparis --konu "…" --donem "…"');
    const order = await placeOrder(paths.workRoot, { konu, donem, ...(arg("--sure") ? { sure: arg("--sure")! } : {}), ...(arg("--dil") ? { dil: arg("--dil") as "tr" | "en" } : {}), ...(arg("--ton") ? { ton: arg("--ton")! } : {}), ...(arg("--dizi") ? { dizi: { ad: arg("--dizi")!, no: Number(arg("--dizi-no") ?? 1) } } : {}), ...(arg("--kategori") ? { category: arg("--kategori")! } : {}), kaynak: arg("--kaynak") ?? "owner", contentRoot: paths.contentRoot });
    console.log(`sipariş alındı: ${order.id}${order.category ? ` (kategori: ${order.category})` : order.categoryGuess?.ask === false ? ` (kategori tahmini: ${order.categoryGuess.category})` : " (kategori araştırmadan sonra belli olacak; emin olamazsam soracağım)"}${order.adRisk ? ` — UYARI: sınırlı reklam: ${order.adRisk.reason}` : ""}`);
    if (order.previouslyMade) console.log(`DEPO: ${previousWorkLine(order.previouslyMade)}`);
    if (order.previousWorkError) console.log(`DEPO UYARI: tekrar denetimi yapılamadı — ${order.previousWorkError}`);
    return;
  }
  if (cmd === "category") {
    const id = process.argv[3];
    const kategori = process.argv[4];
    const all = await listOrders(paths.workRoot);
    const hit = all.find((x) => x.order.id === id);
    if (!hit || !kategori) {
      for (const { order: o } of all.filter((x) => x.order.durum === "category-pending")) console.log(`${o.id}: ${o.categoryQuestion?.reason ?? ""} (öneri: ${o.categoryQuestion?.suggested ?? "yok"})`);
      throw new Error(`Kullanım: yapim.ts category <sipariş id> <kategori> — kategori şunlardan biri: ${categoryChoices(paths.contentRoot).join(", ")}${id && !hit ? `; "${id}" siparişi bulunamadı` : ""}`);
    }
    answerCategory(hit.order, kategori, paths.contentRoot);
    await saveOrder(hit.file, hit.order);
    console.log(`kategori verildi: ${hit.order.id} → ${hit.order.category}; sipariş sıraya döndü`);
    return;
  }
  if (cmd === "durum") {
    const orders = await listOrders(paths.workRoot);
    for (const { order: o } of orders) console.log(`${o.durum.padEnd(16)} ${o.id}  ${o.video ?? ""}${o.ozet ? `\n${" ".repeat(17)}${o.ozet}` : ""}${publishLine(o) ? `\n${" ".repeat(16)}${publishLine(o)}` : ""}`);
    console.log(ordersSummary(orders.map((x) => x.order)));
    return;
  }
  if (cmd === "onayla") {
    const id = process.argv[3];
    const all = await listOrders(paths.workRoot);
    const hit = all.find((x) => x.order.id === id);
    if (!hit) throw new Error(`Kullanım: yapim.ts onayla <sipariş id> [--hemen] [--zorla] — "${id ?? ""}" bulunamadı`);
    approvePublish(hit.order, all.map((x) => x.order), process.argv.includes("--hemen"), new Date(), { zorla: process.argv.includes("--zorla") });
    await saveOrder(hit.file, hit.order);
    console.log(`onaylandı: ${hit.order.id}${publishLine(hit.order)}`);
    return;
  }
  if (cmd === "yayinla") {
    console.log(`YouTube'a yüklenen: ${await publishApproved(paths.workRoot, { fetcher: fetch, settings: youtubeSettings(paths.repoRoot), log: console.log })}`);
    return;
  }
  if (cmd === "kuyruk") {
    await runQueue(paths);
    return;
  }
  if (cmd === "izle") {
    const lock = path.join(orderDir(paths.workRoot), ".izleyici.pid");
    if (!(await takeLock(lock))) {
      console.log("izleyici zaten çalışıyor");
      return;
    }
    console.log(`sipariş izleyici başladı (pid ${process.pid}): ${orderDir(paths.workRoot)}`);
    // Holding the one-watcher lock, an order still "calisiyor" was left by a watcher that is gone.
    for (const { file, order } of await listOrders(paths.workRoot)) {
      if (order.durum !== "calisiyor") continue;
      const log = order.cikti && existsSync(path.join(order.cikti, "uret.log")) ? await fs.readFile(path.join(order.cikti, "uret.log"), "utf8") : "";
      recoverInterrupted(order, log);
      await saveOrder(file, order);
      console.log(`yarıda kalan sipariş: ${order.id} → ${order.durum}${order.devamAdimi ? ` (${order.devamAdimi} adımından)` : ""}`);
    }
    // Uploads run beside the productions, so an approved video never waits behind an overnight episode; each loop
    // writes only its own orders (a production's order is never a delivered one).
    const settings = youtubeSettings(paths.repoRoot);
    void (async () => {
      for (;;) {
        await publishApproved(paths.workRoot, { fetcher: fetch, settings, log: console.log }).catch((e: Error) => console.error(`YouTube hatası: ${e.message}`));
        // Uploaded videos are read again while YouTube processes them (restrictions show up late): a few quota units a day.
        for (const line of await recheckPublishedStatuses(paths.workRoot, { fetcher: fetch, settings }).catch((e: Error) => [`video durumu okunamadı: ${e.message.slice(0, 160)}`])) console.log(`YouTube durumu: ${line}`);
        await new Promise((r) => setTimeout(r, 30_000));
      }
    })();
    for (;;) {
      await runQueue(paths).catch((e: Error) => console.error(`kuyruk hatası: ${e.message}`));
      // The brains proposals AYAS put before the owner: approved after the same 5-minute grace as AYAS ÖNERİYOR (owner,
      // 4 Dec 2026). Every 30 s here, so the card's deadline holds; it only queues work, nothing is built or applied.
      await graceApproveBrainProposals(paths.workRoot, process.env)
        .then((r) => { for (const id of r.approved) console.log(`beyin önerisi kendiliğinden onaylandı (sahip itiraz etmedi): ${id}`); })
        .catch((e: Error) => console.error(`beyin önerileri otomatik onayı hatası: ${e.message}`));
      await idleImprovement(paths).catch((e: Error) => console.error(`gelişim döngüsü hatası: ${e.message}`));
      await hourlyCategoryStudy(paths).catch((e: Error) => console.error(`saatlik kategori video incelemesi hatası: ${e.message}`));
      await hourlyBrainStudy(paths).catch((e: Error) => console.error(`beyinlerin internet çalışması hatası: ${e.message}`));
      await dailyNicheScout(paths).catch((e: Error) => console.error(`niş analisti hatası: ${e.message}`));
      await eveningDevelopment(paths).catch((e: Error) => console.error(`akşam geliştirmesi hatası: ${e.message}`));
      await new Promise((r) => setTimeout(r, 30_000));
    }
  }
  throw new Error("Kullanım: yapim.ts siparis | category <id> <kategori> | kuyruk | izle | durum | onayla <id> [--hemen] | yayinla");
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
