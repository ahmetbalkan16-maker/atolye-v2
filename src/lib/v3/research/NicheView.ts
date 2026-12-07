import { categoryNameTr } from "../orders/CategoryAnswer";
import { listOrders } from "../orders/ProductionOrders";
import { takenSlots } from "../publish/PublishApproval";
import { nicheCalendarPicks, type NicheSlotPick } from "./NicheCalendar";
import { listNicheReportDates, readLatestUsableNicheReport, readNicheReport } from "./NicheReportStore";
import type { NicheCategory, NicheIdea, NicheReport } from "./NicheTypes";

/**
 * What the AYAS console and the chat show of the niche analyst's daily report (owner, 4 Dec 2026: "güncel günlük rapor
 * verecek, üstüne tıklayınca şu anda en çok hangi videolar izleniyor, biz nasıl video yapalım, hangi konuda yapalım").
 *
 * Reads only through `NicheReportStore` (node:fs + types) and names the categories with `CategoryAnswer`'s Turkish map;
 * both are already reachable from the live server, so nothing here starts a process or reaches the network
 * (`scripts/smoke-ayas-action-firewall-closure.ts`). The shapes are plain JSON: the view crosses the server-action boundary.
 */

/** A report category with the owner's Turkish name beside the recipe id (the client cannot ask the recipes). */
export interface NicheViewCategory extends NicheCategory {
  readonly nameTr: string;
}

export interface NicheViewReport extends Omit<NicheReport, "categories"> {
  readonly categories: readonly NicheViewCategory[];
}

export interface NicheView {
  /** False only when a report file exists but cannot be read (never "empty"): `code` and `error` say which. */
  readonly connected: boolean;
  readonly code?: string;
  readonly error?: string;
  /** The newest report that holds videos; may be older than the latest day when that day was skipped. */
  readonly report?: NicheViewReport;
  /** Why the latest day has no data (its `skipped` sentence, Turkish), when it is newer than `report`. */
  readonly latestNote?: string;
  /** The days that have a report, oldest first. */
  readonly dates: readonly string[];
  /** The report's Short ideas on the next week's publishing slots (NicheCalendar; owner, 7 Dec 2026). */
  readonly takvim?: readonly NicheSlotPick[];
}

/** Said when no report exists yet: the scout runs in the morning (owner brief, 4 Dec 2026). */
export const NICHE_FIRST_REPORT_TEXT = "Henüz niş raporu yok; ilk rapor yarın sabah 07:00'den sonra gelir.";

/** The report with each category's Turkish name added. */
export function nicheViewReport(report: NicheReport): NicheViewReport {
  return { ...report, categories: report.categories.map((c) => ({ ...c, nameTr: categoryNameTr(c.categoryId) })) };
}

/**
 * The console's read model. An unreadable report file is reported as `connected: false` with the store's code, never as
 * "no report"; any other error is not caught (a failing disk must not look like an empty report).
 */
export async function loadNicheView(workRoot: string, now = new Date()): Promise<NicheView> {
  try {
    const dates = await listNicheReportDates(workRoot);
    const usable = await readLatestUsableNicheReport(workRoot);
    const latestDate = dates[dates.length - 1];
    let latestNote: string | undefined;
    if (latestDate && latestDate !== usable?.date) {
      const latest = await readNicheReport(workRoot, latestDate);
      latestNote = latest?.skipped ?? "Son günün raporunda hiç video yok.";
    }
    return { connected: true, ...(usable ? { report: nicheViewReport(usable), takvim: nicheCalendarPicks(usable, now, undefined, takenSlots("short", (await listOrders(workRoot)).map((o) => o.order))) } : {}), ...(latestNote ? { latestNote } : {}), dates };
  } catch (e) {
    const message = (e as Error).message;
    if (!message.startsWith("V3_NICHE_REPORT_UNREADABLE")) throw e;
    return { connected: false, code: "V3_NICHE_REPORT_UNREADABLE", error: "Niş raporu dosyası okunamadı.", dates: [] };
  }
}

/** The idea of `report` that matches a client's order exactly (category, topic and format), else undefined. */
export function findNicheIdea(report: NicheReport, categoryId: string, topic: string, format: string): NicheIdea | undefined {
  const category = report.categories.find((c) => c.categoryId === categoryId);
  return category?.ideas.find((i) => i.topic === topic && i.format === format);
}

const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

/**
 * AYAS's chat answer to "bugün ne video yapalım": one line per category with its first idea (topic, format, why), then
 * where to order. Deterministic, no model; every word comes from the report.
 */
export function nicheChatText(view: NicheView): string {
  if (!view.connected) return `Niş raporunu okuyamadım (${view.error ?? "dosya okunamadı"}). Atölye sekmesindeki Günlük Niş Raporu kartından da bakabilirsin.`;
  const report = view.report;
  if (!report) return view.latestNote ? `Henüz kullanabileceğim bir niş raporu yok. Son rapor veri getirmedi: ${view.latestNote}` : NICHE_FIRST_REPORT_TEXT;
  const lines = report.categories.flatMap((c) => {
    const idea = c.ideas[0];
    if (!idea) return [];
    const limited = idea.risk === "limited" ? " (sınırlı reklam)" : "";
    return [`• ${c.nameTr}: "${idea.topic}" — ${idea.format === "short" ? "Short" : "uzun video"}${limited}; ${clip(idea.why, 160)}`];
  });
  // The week's slots first (owner, 7 Dec 2026: "o günler bize konu önersin, yapacağımız takvime göre").
  const plan = (view.takvim ?? []).map((p) => `• ${p.when} (${p.kind === "tarih" ? "tarih" : "genel konu"}): ${p.idea && p.categoryId ? `"${p.idea.topic}" — ${categoryNameTr(p.categoryId)}${p.idea.risk === "limited" ? " (sınırlı reklam)" : ""}; ${clip(p.idea.why, 140)}` : "raporda bu güne uygun Short önerisi yok"}`);
  const planBlock = plan.length ? ["Yayın takvimimize göre önümüzdeki Short'lar:", ...plan, ""] : [];
  if (!lines.length) return [...planBlock, `${report.date} tarihli niş raporunda henüz konu önerisi yok; en çok izlenen videolar Atölye sekmesindeki Günlük Niş Raporu'nda.`].join("\n");
  return [...planBlock, `${report.date} niş raporuna göre kategorilerin ilk önerileri:`, ...lines, "Atölye sekmesindeki Günlük Niş Raporu'ndan sipariş verebilirsin."].join("\n");
}
