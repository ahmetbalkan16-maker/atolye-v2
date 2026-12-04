import { listOrders, type ProductionOrder } from "@/lib/v3/orders/ProductionOrders";
import { findNicheIdea } from "@/lib/v3/research/NicheView";
import { readNicheReport } from "@/lib/v3/research/NicheReportStore";
import { periodOf, placeOrderIntent, SHORT_ORDER_LENGTH } from "./AyasVideoOrder";

/**
 * The console's "Sipariş et" button next to a niche idea (owner, 4 Dec 2026: the owner's click is the order approval).
 * The client names an idea (day, category, topic, format); nothing it sends is trusted as text to order: the day's report
 * is read again here and the order is placed only when the idea is exactly one of that report's ideas. The order then goes
 * through the very door a chat order takes (`placeOrderIntent`: monetization gate, category check, repeat-work line), with
 * the idea's category so no category question is needed. Nothing is produced here; the queue runner makes the video.
 */
export interface NicheOrderInput {
  readonly date: string;
  readonly categoryId: string;
  readonly topic: string;
  readonly format: string;
}

export interface NicheOrderResult {
  readonly ok: boolean;
  /** Present when `ok` is false: NICHE_IDEA_NOT_IN_REPORT, NICHE_ORDER_ALREADY_QUEUED, NICHE_ORDER_REFUSED, NICHE_ORDER_FAILED. */
  readonly code?: string;
  /** AYAS's answer in Turkish: the order placed, or what stopped it. */
  readonly reply: string;
}

const OPEN_STATES: ReadonlySet<ProductionOrder["durum"]> = new Set(["bekliyor", "calisiyor", "category-pending"]);
const fold = (s: string): string => s.replace(/\s+/g, " ").trim();

/** A video for this idea's topic that still waits or runs (a double tap, or the same idea ordered from two devices). */
function queuedOrder(orders: readonly ProductionOrder[], topic: string): ProductionOrder | undefined {
  const wanted = fold(topic);
  return orders.find((o) => OPEN_STATES.has(o.durum) && fold(o.konu) === wanted);
}

export async function orderNicheIdea(workRoot: string, input: NicheOrderInput): Promise<NicheOrderResult> {
  const stale: NicheOrderResult = { ok: false, code: "NICHE_IDEA_NOT_IN_REPORT", reply: "Bu fikir o günün raporunda yok (rapor yenilenmiş olabilir). Sayfayı yenileyip yeniden dene." };
  if (![input.date, input.categoryId, input.topic, input.format].every((v) => typeof v === "string")) return stale;
  let report;
  try {
    report = await readNicheReport(workRoot, input.date);
  } catch (e) {
    return { ok: false, code: "V3_NICHE_REPORT_UNREADABLE", reply: `Niş raporu okunamadı, sipariş verilmedi (${(e as Error).message.slice(0, 80)}).` };
  }
  const idea = report ? findNicheIdea(report, input.categoryId, input.topic, input.format) : undefined;
  if (!idea) return stale;
  const open = queuedOrder((await listOrders(workRoot)).map((x) => x.order), idea.topic);
  if (open) return { ok: false, code: "NICHE_ORDER_ALREADY_QUEUED", reply: `"${open.konu}" zaten sırada ya da yapılıyor; ikinci bir sipariş açmadım. Durumunu "video durumu" diye sorabilirsin.` };
  try {
    const placed = await placeOrderIntent({
      kind: "order",
      konu: idea.topic,
      donem: periodOf(idea.topic),
      dil: "en",
      // A Short gets the length the chat gives it; a long video keeps the order's default length.
      ...(idea.format === "short" ? { sure: SHORT_ORDER_LENGTH } : {}),
      category: input.categoryId,
    }, workRoot);
    return placed.placed ? { ok: true, reply: placed.reply } : { ok: false, code: "NICHE_ORDER_REFUSED", reply: placed.reply };
  } catch (e) {
    const message = (e as Error).message;
    if (message.startsWith("V3_ORDER_EXISTS")) return { ok: false, code: "NICHE_ORDER_ALREADY_QUEUED", reply: "Bu sipariş az önce verildi; ikincisini açmadım." };
    return { ok: false, code: "NICHE_ORDER_FAILED", reply: `Sipariş yazılamadı (${message.slice(0, 160)}).` };
  }
}
