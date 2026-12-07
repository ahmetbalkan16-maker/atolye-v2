import { MONETIZATION_BLOCK_PREFIX } from "../council/QualityGate";
import type { ProductionOrder } from "../orders/ProductionOrders";
import { isHistoryTopic, nextSlot, type VideoKind, videoKind } from "./PublishCalendar";

/**
 * The owner's YouTube approval of a delivered V3 video (owner, 2 Nov 2026: "ilk videolarda yükleme yapmasın, kalite
 * kontrolünü biz yapalım, onay verirsek yüklemeyi yapsın"). Only the order changes here; the queue runner's
 * PublishOrder does the upload. Network-free, so AYAS's conversation (the live server) may call it.
 */

export const isDelivered = (o: ProductionOrder): boolean => (o.durum === "teslim" || o.durum === "uyariyla_teslim") && Boolean(o.video);

/** Slots the other videos of the kind hold (approved, uploading, scheduled or public). */
export function takenSlots(kind: VideoKind, others: readonly ProductionOrder[]): string[] {
  return others.flatMap((o) => (o.yayin?.yayinZamani && o.yayin.durum !== "hata" && videoKind(o.sure) === kind ? [o.yayin.yayinZamani] : []));
}

/**
 * The blockers that keep a video from earning (QualityGate's "monetization" kind). Owner, 30 Nov 2026: "para kazanmayı
 * engelleyecek paylaşımlar yapılmayacak; ben söylersem bile" — so these are the one kind of blocker the director's
 * "yine de yükle" does not pass.
 */
export const monetizationBlockers = (order: Pick<ProductionOrder, "kalite">): string[] => (order.kalite?.engeller ?? []).filter((e) => e.startsWith(MONETIZATION_BLOCK_PREFIX));

/**
 * Approves a delivered video: it takes the next free weekly slot of its kind (or none with `hemen`). A video already
 * approved, uploading or on the channel is left alone; a stopped one ("hata") may be approved again.
 */
export function approvePublish(order: ProductionOrder, others: readonly ProductionOrder[], hemen: boolean, now = new Date(), opts: { readonly zorla?: boolean } = {}): ProductionOrder {
  if (!isDelivered(order)) throw new Error("YOUTUBE_NOT_DELIVERED: video teslim edilmeden yüklenmez");
  // A finding that keeps the video from earning is refused even with "yine de yükle" (owner, 30 Nov 2026: "ben söylersem
  // bile"): the only blocker `zorla` does not pass. The message tells the owner plainly; AYAS then asks for another topic.
  const monetization = monetizationBlockers(order);
  if (monetization.length) throw new Error(`YOUTUBE_MONETIZATION_BLOCKED: bu video para kazanmayı engelleyecek, "yine de yükle" demen bile yüklenmesine izin vermez — ${monetization.slice(0, 3).join(" · ")}. Videoyu düzeltip yeniden yapmak ya da başka bir konu seçmek gerekir.`);
  // A historical or technical publishing error found by the quality gate is never uploaded on a plain approval (owner,
  // 27 Nov 2026: "giderilmeden video yayınlanmaya hazır kabul edilmemeli"); the owner, the director, may still say
  // "yine de yükle" ("Ben yönetmen olarak son kararı vereceğim").
  if (order.kalite?.karar === "engelli" && !opts.zorla) throw new Error(`YOUTUBE_QUALITY_BLOCKED: kalite kapısı yayını durdurdu — ${order.kalite.engeller.slice(0, 3).join(" · ")}`);
  if (order.yayin && order.yayin.durum !== "hata") throw new Error(`YOUTUBE_ALREADY: bu videonun yayını zaten "${order.yayin.durum}"`);
  const kind = videoKind(order.sure);
  order.yayin = hemen ? { durum: "onaylandi", onay: now.toISOString(), hemen: true } : { durum: "onaylandi", onay: now.toISOString(), yayinZamani: nextSlot(kind, takenSlots(kind, others.filter((o) => o.id !== order.id)), now, { history: isHistoryTopic(order.category) }) };
  return order;
}

/** Delivered videos still waiting for the owner, newest first. */
export function awaitingApproval(orders: readonly ProductionOrder[]): ProductionOrder[] {
  return orders.filter((o) => isDelivered(o) && (!o.yayin || o.yayin.durum === "hata")).sort((a, b) => (b.bitis ?? b.olusturuldu).localeCompare(a.bitis ?? a.olusturuldu));
}
