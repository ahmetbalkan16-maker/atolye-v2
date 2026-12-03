import type { DepoRecord } from "../depo/DepoStore";
import type { ProductionOrder } from "./ProductionOrders";

/**
 * "Depoda yapılan iş tekrar yapılmayacak, kayıtlar tutulacak" (owner, 30 Nov 2026, absolute rule). At the door, an order
 * for a topic the studio has already made — a delivered or running order, or a record in the Depo — is told to the owner
 * and kept on the order (`previouslyMade`); it is never blocked (a second video on the same topic can be wanted: another
 * length, another angle). Pure: the orders and the Depo's records are handed in. This module is reachable from the live
 * AYAS server (ProductionOrders), so it imports types only.
 */

/** A topic's words as compared (Turkish letters folded, the studio's usual folding); short and filler words are left out. */
const STOP = new Set("the and for with from that this into when then than how why what did does was were has have are not who which where about over under after before ever never ve ile icin gibi daha olan olarak once sonra kadar nasil neden niye nedir hangi oldu".split(" "));

const fold = (s: string): string => s.replace(/ı/g, "i").replace(/İ/g, "I").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** The folded words of a topic: letters or digits, at least three characters (a year counts), no filler. */
export function topicWords(topic: string): string[] {
  return [...new Set(fold(topic).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

/**
 * How much two topics overlap (0..1): shared words against the shorter topic, so "How did the Eiffel Tower get sold twice?"
 * and "Eiffel Tower sold" match. Two shared words are needed (a single shared word only when a topic is one word long).
 */
export function topicOverlap(a: string, b: string): number {
  const wa = topicWords(a);
  const wb = new Set(topicWords(b));
  if (!wa.length || !wb.size) return 0;
  const common = wa.filter((w) => wb.has(w)).length;
  const small = Math.min(wa.length, wb.size);
  if (common < Math.min(2, small)) return 0;
  return Math.round((common / small) * 100) / 100;
}

/** An order or Depo record is "the same topic" at this overlap or more. */
export const SAME_TOPIC_OVERLAP = 0.6;

/** What was already made, kept on the order record. Field names are English; the owner text comes from `previousWorkLine`. */
export interface PreviousWork {
  readonly orders: readonly { readonly id: string; readonly topic: string; readonly state: string; readonly length: string; readonly language: string; readonly video?: string; readonly overlap: number }[];
  readonly depot: readonly { readonly id: string; readonly kind: string; readonly title: string; readonly date: string; readonly pointer: string; readonly overlap: number }[];
}

/** Earlier orders in these states count as "made or being made" (an errored one made nothing). */
const COUNTED: ReadonlySet<ProductionOrder["durum"]> = new Set(["teslim", "uyariyla_teslim", "calisiyor", "bekliyor", "category-pending"]);

/**
 * The earlier work on a topic: orders (delivered, running or waiting) and Depo `video`/`yayin` records whose topic overlaps
 * enough, the best match first, each at most `max`. A Depo record that only repeats an order found above (its pointer is the
 * order id) is not listed twice. Undefined when nothing matches.
 */
export function findPreviousWork(topic: string, orders: readonly ProductionOrder[], depot: readonly DepoRecord[], max = 5): PreviousWork | undefined {
  const matchedOrders = orders
    .filter((o) => COUNTED.has(o.durum))
    .map((o) => ({ o, overlap: topicOverlap(topic, o.konu) }))
    .filter((x) => x.overlap >= SAME_TOPIC_OVERLAP)
    .sort((a, b) => b.overlap - a.overlap || b.o.olusturuldu.localeCompare(a.o.olusturuldu))
    .slice(0, max);
  const orderIds = new Set(orders.map((o) => o.id));
  const matchedDepot = depot
    .filter((r) => (r.tur === "video" || r.tur === "yayin") && !orderIds.has(r.isaretci))
    .map((r) => ({ r, overlap: topicOverlap(topic, r.baslik) }))
    .filter((x) => x.overlap >= SAME_TOPIC_OVERLAP)
    .sort((a, b) => b.overlap - a.overlap || b.r.tarih.localeCompare(a.r.tarih))
    .slice(0, max);
  if (!matchedOrders.length && !matchedDepot.length) return undefined;
  return {
    orders: matchedOrders.map(({ o, overlap }) => ({ id: o.id, topic: o.konu, state: o.durum, length: o.sure, language: o.dil, ...(o.video ? { video: o.video } : {}), overlap })),
    depot: matchedDepot.map(({ r, overlap }) => ({ id: r.id, kind: r.tur, title: r.baslik, date: r.tarih.slice(0, 10), pointer: r.isaretci, overlap })),
  };
}

const STATE_TR: Readonly<Record<string, string>> = { teslim: "teslim edildi", uyariyla_teslim: "uyarıyla teslim edildi", calisiyor: "şu an yapılıyor", bekliyor: "sırada bekliyor", "category-pending": "kategori cevabı bekliyor" };

/**
 * The owner's sentence (Turkish) for an order that repeats earlier work: what was made, when and in which state. Empty
 * when the order repeats nothing. Said by the order command and by AYAS's reply; the order is still placed.
 */
export function previousWorkLine(p: PreviousWork | undefined): string {
  if (!p) return "";
  const parts = [
    ...p.orders.slice(0, 3).map((o) => `"${o.topic.slice(0, 70)}" (${o.length}, ${o.language}; ${STATE_TR[o.state] ?? o.state}; sipariş ${o.id})`),
    ...p.depot.slice(0, 3).map((d) => `"${d.title.slice(0, 70)}" (depo: ${d.kind}, ${d.date}; ${d.pointer})`),
  ];
  return `Bu konu daha önce yapılmış: ${parts.join("; ")}. Sipariş yine de alındı; aynı videoyu tekrar yapmak istemiyorsan söyle, araştırma ve dönem görselleri kayıtlardan yeniden kullanılır.`;
}
