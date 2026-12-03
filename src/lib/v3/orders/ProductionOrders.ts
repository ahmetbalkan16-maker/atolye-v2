import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { slotText } from "../publish/PublishCalendar";
import type { GateSummary } from "../council/QualityGate";
import { CATEGORY_UNKNOWN, kategoriListesi, secKategori, validateCategory } from "../research/CategorySelector";
import { type AdRiskLevel, adGate } from "./AdRisk";
import { resolveV3Paths } from "../V3Paths";
import { readDepo } from "../depo/DepoStore";
import { findPreviousWork, type PreviousWork } from "./PreviousWork";

/**
 * Video production orders — the door between AYAS (the manager) and Atölye V3. An order is a JSON file in runtime
 * storage; AYAS writes one when the owner asks for a video, the queue runner (`scripts/v3/yapim.ts izle`, a separate
 * process — the live server never starts a production) makes it and writes the delivery back. Append-only in spirit:
 * an order's file is only ever updated with its own progress.
 */
export type OrderState = "bekliyor" | "calisiyor" | "teslim" | "uyariyla_teslim" | "hata" | "category-pending";

/**
 * The exit code with which `atolye-v3.ts uret` stops before the script step when it cannot tell the topic's category
 * (kategori-cozumu.json then reads `status: "unknown"`); the queue runner turns it into the order state
 * "category-pending" instead of "hata" (owner decision, 30 Nov 2026: AYAS asks, the order waits).
 */
export const EXIT_CATEGORY_PENDING = 3;

/** The question a waiting order carries: the suggestion, why, and the runner-up (machine-readable). */
export interface CategoryQuestion {
  readonly suggested?: string;
  readonly runnerUp?: string;
  readonly confidence: number;
  readonly reason: string;
  readonly at: string;
}

/** What `atolye-v3.ts` and `senaryo-yaz.ts` write to kategori-cozumu.json (a pre-3-Dec file has no `status`). */
export interface CategoryResolution {
  readonly status?: "known" | "unknown";
  readonly kategori?: string;
  readonly guven: number;
  readonly gerekce: string;
  readonly onerilen?: string;
  readonly runnerUp?: string;
  readonly adRisk?: AdRiskLevel;
}

/** The production steps in order (scripts/atolye-v3.ts runs them; a resumed order starts after the last one done). */
export const PRODUCTION_STEPS = ["senaryo", "gardirop", "ses", "senkron", "gorsel", "render", "kapak", "miks", "birlestir"] as const;
export type ProductionStep = (typeof PRODUCTION_STEPS)[number];

/** A video ordered without a length (owner, 21 Oct 2026: videos are at least 15–20 minutes). */
export const DEFAULT_ORDER_LENGTH = "20dk";

/** How many times an interrupted order is resumed before it is reported as stopped. */
export const MAX_RESUMES = 2;

export interface ProductionOrder {
  readonly id: string;
  readonly konu: string;
  readonly donem: string;
  readonly sure: string;
  readonly dil: "tr" | "en";
  readonly ton: string;
  /** Who placed it: "owner" from the command line, "ayas" from a conversation. */
  readonly kaynak: string;
  /** An episode of a series ("Fatih 06"): its writer is told what the series' earlier episodes told. */
  readonly dizi?: { readonly ad: string; readonly no: number };
  /**
   * The category the owner chose (--kategori, or the answer to a waiting order): the production gets it as `--kategori`
   * and the selector is not asked. Absent: the selector decides from the topic and its research.
   */
  category?: string;
  /** The selector's guess from the topic alone when the order was placed (informational; the production decides with its research). */
  readonly categoryGuess?: { readonly category: string; readonly confidence: number; readonly ask: boolean; readonly reason: string };
  /** Present while the state is "category-pending": what AYAS asks the owner. */
  categoryQuestion?: CategoryQuestion;
  /** A topic the monetization gate let through with limited ads (AdRisk "limited"): said to the owner, kept on the order. */
  readonly adRisk?: { readonly level: AdRiskLevel; readonly reason: string };
  /**
   * Earlier orders and Depo records on the same topic, found when the order was placed (owner, 30 Nov 2026: "depoda yapılan
   * iş tekrar yapılmayacak, kayıtlar tutulacak"). Never blocks the order; the owner is told (PreviousWork.previousWorkLine).
   */
  readonly previouslyMade?: PreviousWork;
  /** Set when the Depo or the orders could not be read at the door: the repeat check did not run (never a silent pass). */
  readonly previousWorkError?: string;
  readonly olusturuldu: string;
  durum: OrderState;
  baslangic?: string;
  bitis?: string;
  cikti?: string;
  video?: string;
  ozet?: string;
  /** Times the order was resumed after its production stopped mid-way (PC off, crash). */
  devam?: number;
  /** The step the resumed production starts from. */
  devamAdimi?: ProductionStep;
  /** The retouch round to resume (its plan is rotus-plani.json in the work dir); a resumed order without it forgot it. */
  rotusTuru?: number;
  /**
   * The Video Quality Gate's verdict of the delivered cut (kalite-kapisi.json; owner, 27 Nov 2026, the quality standard):
   * "engelli" keeps it from YouTube until the owner overrides it (PublishApproval). Absent on orders made before the gate.
   */
  kalite?: GateSummary;
  /** YouTube: absent until the owner approves the delivered video (owner, 2 Nov 2026: no upload without approval). */
  yayin?: OrderPublish;
}

/**
 * onaylandi → the watcher uploads it; yukleniyor → an upload is on its way (an interrupted one resumes);
 * planlandi → on the channel, private until its slot; yayinda → public; hata → stopped, a new approval retries.
 */
export type PublishState = "onaylandi" | "yukleniyor" | "planlandi" | "yayinda" | "hata";

export interface OrderPublish {
  durum: PublishState;
  /** When the owner approved. */
  readonly onay: string;
  /** Public at once instead of the next weekly slot ("hemen yayınla"). */
  readonly hemen?: boolean;
  /** The slot it goes public in (ISO). */
  yayinZamani?: string;
  videoId?: string;
  url?: string;
  /** What is in the way without stopping it (no connection yet, a refused thumbnail). */
  uyari?: string;
  hata?: string;
  /** Upload passes so far, and the last one's time (a dropped network waits longer each pass). */
  deneme?: number;
  sonDeneme?: string;
  bitis?: string;
  /** Put on the channel by the owner's own hand before AYAS uploaded; never uploaded again. */
  readonly elle?: boolean;
}

/**
 * The line the production logs when it starts a retouch round (scripts/atolye-v3.ts):
 * `↺ rötuş beyni: 1. tur başlıyor ("gardirop" adımından)`.
 */
const ROUND_START = /^↺ rötuş beyni: (\d+)\. tur başlıyor \("([a-z]+)" adımından\)/gm;

/** The round-start line itself (written only here, so resumePoint always reads what the production wrote). */
export function roundStartLine(round: number, step: ProductionStep): string {
  return `↺ rötuş beyni: ${round}. tur başlıyor ("${step}" adımından)`;
}

/**
 * Where an interrupted production resumes: the retouch round the log last started (0 = the first production) and the
 * step after the last one that round shows done ("✓ ses (141 sn)") — the round's own first step when it shows none.
 * Until 13 Nov 2026 the highest "✓" of the whole appended log decided and the round was forgotten: a crash in round 1
 * resumed from `birlestir` as round 0 and overwrote tur0/.
 */
export function resumePoint(log: string): { readonly step: ProductionStep; readonly round: number } {
  let round = 0;
  let from = 0;
  let roundStep: ProductionStep | undefined;
  for (const m of log.matchAll(ROUND_START)) {
    round = Number(m[1]);
    from = m.index + m[0].length;
    roundStep = PRODUCTION_STEPS.includes(m[2] as ProductionStep) ? (m[2] as ProductionStep) : undefined;
  }
  let last = -1;
  for (const m of log.slice(from).matchAll(/^✓ ([a-z]+) \(/gm)) last = Math.max(last, PRODUCTION_STEPS.indexOf(m[1] as ProductionStep));
  if (last < 0 && roundStep) return { step: roundStep, round };
  return { step: PRODUCTION_STEPS[Math.min(last + 1, PRODUCTION_STEPS.length - 1)]!, round };
}

/** The step an interrupted production resumes from (resumePoint without the round). */
export function resumeStep(log: string): ProductionStep {
  return resumePoint(log).step;
}

/**
 * An order a gone watcher left "calisiyor" (the PC was switched off or the production crashed): it waits again and
 * resumes from its last finished step, up to MAX_RESUMES times; then it is reported as stopped. Until 21 Oct 2026 such
 * an order stayed "calisiyor" forever — never made, never reported.
 */
export function recoverInterrupted(order: ProductionOrder, log: string, now = new Date()): void {
  const resumes = order.devam ?? 0;
  if (resumes >= MAX_RESUMES) {
    Object.assign(order, { durum: "hata", bitis: now.toISOString(), ozet: `üretim ${resumes + 1}. kez yarıda kesildi (bilgisayar kapandı ya da süreç çöktü); ayrıntı uret.log` });
    return;
  }
  const { step, round } = resumePoint(log);
  Object.assign(order, { durum: "bekliyor", devam: resumes + 1, devamAdimi: step, rotusTuru: round, ozet: `yarıda kesildi; ${round ? `${round}. rötuş turu, ` : ""}${step} adımından devam edecek` });
}

/**
 * How the queue runner starts one production: node runs tsx's CLI directly, never through a shell. Until 22 Oct 2026
 * it went through `npx` with `shell: true`, and Windows' shell split every argument at its spaces — the first AYAS
 * order ("Sezar’ın rubicon’u geçmesi") reached the producer as "Sezar’ın" — and would have run `&`, `|` in a topic.
 */
export function productionCommand(repoRoot: string, order: ProductionOrder, out: string, provider: string): { readonly command: string; readonly args: readonly string[] } {
  return {
    command: process.execPath,
    args: [
      path.join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs"),
      path.join(repoRoot, "scripts", "atolye-v3.ts"),
      "uret", "--konu", order.konu, "--donem", order.donem, "--sure", order.sure, "--dil", order.dil, "--ton", order.ton, "--saglayici", provider, "--cikti", out,
      ...(order.dizi ? ["--dizi", order.dizi.ad, "--dizi-no", String(order.dizi.no)] : []),
      ...(order.category ? ["--kategori", order.category] : []),
      // A retouch round always names its step: without --from-step every file of the round before counts as done.
      ...(order.devamAdimi && (order.devamAdimi !== "senaryo" || (order.rotusTuru ?? 0) > 0) ? ["--from-step", order.devamAdimi] : []),
      ...(order.rotusTuru && order.rotusTuru > 0 ? ["--rotus-turu", String(order.rotusTuru)] : []),
    ],
  };
}

/** The steps in the owner's words, for AYAS's progress answer. */
export const STEP_NAMES: Readonly<Record<ProductionStep, string>> = {
  senaryo: "araştırma ve senaryo",
  gardirop: "kostüm",
  ses: "seslendirme",
  senkron: "dudak senkronu",
  gorsel: "arka planlar",
  render: "çizim (render)",
  kapak: "kapak",
  miks: "müzik ve ses miksi",
  birlestir: "birleştirme",
};

function minutesBetween(from: string | undefined, to: Date): string {
  const ms = from ? to.getTime() - Date.parse(from) : NaN;
  if (!Number.isFinite(ms) || ms < 0) return "";
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`;
}

/**
 * One order in the owner's words with what its production log shows: the steps done, the one running, the repair
 * brain's last remedy, why it stopped. AYAS reads only the order file and its `uret.log`; nothing is produced here.
 */
export function orderProgress(order: ProductionOrder, log: string, now = new Date()): string {
  const done = [...log.matchAll(/^✓ ([a-z]+) \(/gm)].map((m) => m[1] as ProductionStep).filter((s) => PRODUCTION_STEPS.includes(s));
  const failed = /^ADIM ([a-z]+) başarısız: (.+)$/m.exec(log);
  const repairs = [...log.matchAll(/^⚕ onarım beyni \[([a-z]+), deneme (\d+)\]: (.+)$/gm)];
  const name = (s: string) => STEP_NAMES[s as ProductionStep] ?? s;
  const head = `"${order.konu}" (${order.sure.replace(/dk$/, " dk").replace(/sn$/, " sn")})`;
  if (order.durum === "category-pending") return `${head} kategori cevabı bekliyor. ${categoryQuestionText(order)}`;
  if (order.durum === "bekliyor") return `${head} sırada${order.devamAdimi ? `; ${name(order.devamAdimi)} adımından devam edecek` : ""}`;
  if (order.durum === "calisiyor") {
    const current = PRODUCTION_STEPS[Math.min(done.length ? PRODUCTION_STEPS.indexOf(done[done.length - 1]!) + 1 : 0, PRODUCTION_STEPS.length - 1)]!;
    const repair = repairs.at(-1);
    const fixing = repair && repair[1] === current ? `; onarım beyni ${repair[2]}. denemede: ${repair[3]!.slice(0, 160)}` : "";
    return `${head} yapılıyor, ${minutesBetween(order.baslangic, now) || "yeni"} oldu. ${done.length ? `Biten adımlar: ${done.map(name).join(", ")}. ` : ""}Şimdi ${name(current)} adımında (${PRODUCTION_STEPS.indexOf(current) + 1}/${PRODUCTION_STEPS.length})${fixing}`;
  }
  if (order.durum === "hata") {
    const took = minutesBetween(order.baslangic, order.bitis ? new Date(order.bitis) : now);
    const why = (failed ? `${name(failed[1]!)} adımında: ${failed[2]!.slice(0, 200).trim()}` : order.ozet ?? "").replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase("tr")).replace(/(?<=[^.!?])$/u, ".");
    return `${head} durdu${took ? ` (${took} sonra)` : ""}. ${why}${repairs.length ? ` Onarım beyni ${repairs.length} kez denedi.` : ""}`.trim();
  }
  const delivered = `${head} ${order.durum === "uyariyla_teslim" ? "uyarıyla teslim edildi" : "teslim edildi"}${order.video ? `: ${order.video}` : ""}${order.ozet ? `. ${order.ozet.slice(0, 200)}` : ""}`;
  const youtube = publishLine(order, now);
  return youtube ? `${delivered}${/[.!?]$/.test(delivered) ? "" : "."}${youtube}` : delivered;
}

/** Where a delivered video stands on YouTube, and how the owner approves it when it waits. */
export function publishLine(order: ProductionOrder, now = new Date()): string {
  const y = order.yayin;
  if (!y) return order.video ? ` YouTube'a henüz yüklenmedi; izlediysen ve uygunsa "videoyu yükle" de (hemen yayın için "hemen yayınla").` : "";
  const warn = y.uyari ? ` (${y.uyari})` : "";
  if (y.durum === "onaylandi") return ` YouTube: onaylandı, yüklenecek; ${y.yayinZamani ? `${slotText(y.yayinZamani)} yayına çıkacak` : "yüklenince hemen yayında"}${warn}.`;
  if (y.durum === "yukleniyor") return ` YouTube: yükleniyor${warn}.`;
  if (y.durum === "planlandi" && y.yayinZamani && Date.parse(y.yayinZamani) > now.getTime()) return ` YouTube: yüklendi, ${slotText(y.yayinZamani)} yayına çıkacak: ${y.url ?? ""}${warn}.`;
  if (y.durum === "planlandi" || y.durum === "yayinda") return ` YouTube: yayında${y.url ? `: ${y.url}` : ""}${y.elle ? " (elle yüklenmişti)" : ""}${warn}.`;
  return ` YouTube yüklemesi durdu: ${y.hata ?? "bilinmeyen hata"}. Yeniden denemek için "videoyu yükle" de.`;
}

export function orderDir(workRoot: string): string {
  return path.join(workRoot, "_kutuphane", "siparisler");
}

function slug(text: string): string {
  return text.toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "siparis";
}

/**
 * The longest topic an order takes. A longer one is refused, never cut: the Zanzibar Short of 3 Nov 2026 was ordered with
 * 330 characters, kept 300 ("…Khalid's supporters are made to pa") and lost its payoff — Britain billing them for the
 * shells — without anyone noticing.
 */
export const MAX_ORDER_TOPIC = 600;

/**
 * Places an order. Two checks at the door (3 Dec 2026 audit): the monetization gate (a "forbidden" topic throws
 * AdRiskRefused and no file is written, whoever asks), and the category — a `category` the owner gives must name a
 * recipe (an unknown one throws), otherwise the selector's guess from the topic alone is kept on the order. The guess
 * never blocks here: the production asks again with its research and stops there when it is still unsure.
 */
export async function placeOrder(workRoot: string, o: { konu: string; donem: string; sure?: string; dil?: "tr" | "en"; ton?: string; kaynak?: string; dizi?: { ad: string; no: number }; category?: string; contentRoot?: string }, now = new Date()): Promise<ProductionOrder> {
  const konu = o.konu.trim().replace(/\s+/g, " ");
  if (konu.length > MAX_ORDER_TOPIC) throw new Error(`V3_ORDER_TOPIC_TOO_LONG: konu ${konu.length} karakter, en çok ${MAX_ORDER_TOPIC} — kısaltıp yeniden ver (kesilirse sonu kaybolur)`);
  const contentRoot = o.contentRoot ?? resolveV3Paths().contentRoot;
  const risk = adGate(konu, undefined, contentRoot);
  const category = o.category?.trim() ? validateCategory(contentRoot, o.category.trim()) : undefined;
  const guess = category ? undefined : secKategori(konu, o.donem, undefined, contentRoot);
  const dir = orderDir(workRoot);
  await fs.mkdir(dir, { recursive: true });
  // Has the studio made this before? Delivered and queued orders and the Depo's video and upload records are asked; the
  // order is placed either way (a second video on a topic can be wanted), and says so.
  let previouslyMade: PreviousWork | undefined;
  let previousWorkError: string | undefined;
  try {
    previouslyMade = findPreviousWork(konu, (await listOrders(workRoot)).map((x) => x.order), (await readDepo(workRoot)).kayitlar);
  } catch (e) {
    previousWorkError = (e as Error).message.slice(0, 160);
  }
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "");
  const order: ProductionOrder = { id: `${stamp}-${slug(konu)}`, konu, donem: o.donem.trim().slice(0, 120), sure: o.sure ?? DEFAULT_ORDER_LENGTH, dil: o.dil ?? "en", ton: o.ton ?? "mizahi", kaynak: o.kaynak ?? "owner", ...(category ? { category } : {}), ...(guess ? { categoryGuess: { category: guess.kategori, confidence: guess.guven, ask: guess.ask, reason: guess.gerekce } } : {}), ...(risk.level === "limited" ? { adRisk: { level: risk.level, reason: risk.reason } } : {}), ...(previouslyMade ? { previouslyMade } : {}), ...(previousWorkError ? { previousWorkError } : {}), ...(o.dizi?.ad.trim() ? { dizi: { ad: o.dizi.ad.trim().slice(0, 40), no: Math.max(1, Math.min(99, Math.round(o.dizi.no))) } } : {}), olusturuldu: now.toISOString(), durum: "bekliyor" };
  const file = path.join(dir, `${order.id}.json`);
  if (existsSync(file)) throw new Error(`V3_ORDER_EXISTS: ${order.id}`);
  await fs.writeFile(file, `${JSON.stringify(order, null, 2)}\n`);
  return order;
}

export async function listOrders(workRoot: string): Promise<{ file: string; order: ProductionOrder }[]> {
  const dir = orderDir(workRoot);
  if (!existsSync(dir)) return [];
  const names = (await fs.readdir(dir)).filter((n) => n.endsWith(".json")).sort();
  const out: { file: string; order: ProductionOrder }[] = [];
  for (const n of names) {
    try {
      out.push({ file: path.join(dir, n), order: JSON.parse(await fs.readFile(path.join(dir, n), "utf8")) as ProductionOrder });
    } catch {
      // A half-written file is skipped this time and read on the next pass.
    }
  }
  return out;
}

export async function saveOrder(file: string, order: ProductionOrder): Promise<void> {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(order, null, 2)}\n`);
  await fs.rename(tmp, file);
}

/** One-line Turkish summary of the orders for AYAS's answer. */
export function ordersSummary(orders: readonly ProductionOrder[]): string {
  if (!orders.length) return "Atölye'de bekleyen ya da yapılan video siparişi yok.";
  const recent = [...orders].sort((a, b) => b.olusturuldu.localeCompare(a.olusturuldu)).slice(0, 4);
  const word: Readonly<Record<OrderState, string>> = { bekliyor: "sırada", calisiyor: "yapılıyor", teslim: "teslim edildi", uyariyla_teslim: "uyarıyla teslim edildi", hata: "durdu", "category-pending": "kategori cevabı bekliyor" };
  return recent.map((o) => `"${o.konu}" ${word[o.durum]}${o.video && (o.durum === "teslim" || o.durum === "uyariyla_teslim") ? ` (${o.video})` : ""}`).join("; ") + ".";
}

/** The order's category question in the owner's words, with the way to answer it. */
export function categoryQuestionText(order: ProductionOrder, categories: readonly string[] = categoryChoices()): string {
  const q = order.categoryQuestion;
  if (!q) return "Kategori sorusu kayıtlı değil.";
  const suggestion = q.suggested && q.suggested !== CATEGORY_UNKNOWN ? `Önerim: ${q.suggested}${q.runnerUp ? `, ikinci aday: ${q.runnerUp}` : ""}.` : "Hiçbir kategoriye uymadı, öneri yok.";
  return `Konunun kategorisinden emin olamadım (${q.reason.slice(0, 220)}) ${suggestion} Cevap için: yapim.ts category ${order.id} <kategori>${categories.length ? ` (${categories.join(" | ")})` : ""}`;
}

/**
 * The production stopped before its script step because the category is unsure (EXIT_CATEGORY_PENDING): the order
 * waits for the owner's answer instead of being reported as a failure, and carries the question.
 */
export function waitForCategory(order: ProductionOrder, resolution: CategoryResolution, now = new Date()): void {
  const question: CategoryQuestion = {
    ...(resolution.onerilen ? { suggested: resolution.onerilen } : {}),
    ...(resolution.runnerUp ? { runnerUp: resolution.runnerUp } : {}),
    confidence: resolution.guven,
    reason: resolution.gerekce,
    at: now.toISOString(),
  };
  Object.assign(order, { durum: "category-pending", categoryQuestion: question, ozet: `kategori cevabı bekleniyor (öneri: ${resolution.onerilen ?? "yok"}); yapim.ts category ${order.id} <kategori>` });
}

/**
 * The owner's answer: the category must name a recipe (an unknown one throws), and only an order that has not started
 * (waiting for its category, or still queued) takes it. The order then waits in the queue again and the production
 * is started with `--kategori`.
 */
export function answerCategory(order: ProductionOrder, category: string, contentRoot: string = resolveV3Paths().contentRoot): void {
  const id = validateCategory(contentRoot, category.trim());
  if (order.durum !== "category-pending" && order.durum !== "bekliyor") throw new Error(`V3_ORDER_CATEGORY_LOCKED: "${order.id}" siparişi ${order.durum} durumunda; kategori yalnız başlamamış sipariş için verilir`);
  order.category = id;
  delete order.categoryQuestion;
  Object.assign(order, { durum: "bekliyor", ozet: `kategori ${id} olarak verildi; sırada` });
}

/** The categories an owner may answer with (the recipes' ids). */
export function categoryChoices(contentRoot: string = resolveV3Paths().contentRoot): readonly string[] {
  return kategoriListesi(contentRoot);
}
