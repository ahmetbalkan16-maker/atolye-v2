import { createHash } from "node:crypto";
import { appendDepo, type DepoInput } from "./DepoStore";
import { topicWords } from "../orders/PreviousWork";

/**
 * Work done, and work not redone, written to the Depo (owner, 30 Nov 2026: "Depoda yapılan iş tekrar yapılmayacak, kayıtlar
 * tutulacak"). The research bank's records are in `research/ResearchReuse`; this is the period-picture lookup's ledger and
 * the one place a production writes such a line. Watcher-side; the live server only reads the Depo (DepoStore).
 */

/** One Depo line written for a production; a refused or failed write is told to `log` and the production goes on. */
export async function depoNote(workRoot: string, input: DepoInput, log: (s: string) => void): Promise<{ readonly added: boolean }> {
  try {
    const r = await appendDepo(workRoot, [input]);
    if (r.reddedilen.length) log(`  depo kaydı reddedildi: ${r.reddedilen[0]!.neden}`);
    return { added: r.eklenen > 0 };
  } catch (e) {
    log(`  depo kaydı yazılamadı: ${(e as Error).message.slice(0, 120)}`);
    return { added: false };
  }
}

/** The identity of a period-picture lookup: what was asked for (its words, order-free) and the period's end year. */
export function pictureLookupKey(query: string, periodEnd: number | undefined): string {
  return createHash("sha1").update(`${[...topicWords(query)].sort().join(" ")}|${periodEnd ?? "?"}`).digest("hex").slice(0, 16);
}

/**
 * Records a period-picture lookup and says whether the same one was made before: the first time a `picture|<key>` line is
 * written; a repeat adds a `picture-reuse|<key>|<production>` line and returns true — the HTTP layer then answers from
 * `_onbellek/commons` (answers, previews and downloaded files kept by address; backgrounds/CommonsProvider), so the lookup
 * costs no network call while those files stand.
 */
export async function noteLookup(workRoot: string, lookup: { readonly query: string; readonly periodEnd: number | undefined; readonly production: string }, log: (s: string) => void, now = new Date()): Promise<boolean> {
  const key = pictureLookupKey(lookup.query, lookup.periodEnd);
  const base = { tur: "arastirma" as const, tarih: now.toISOString(), isaretci: `_onbellek/commons (arama ${key})`, etiketler: ["donem-gorseli"] };
  const first = await depoNote(workRoot, { ...base, anahtar: `picture|${key}`, baslik: `Dönem görseli arandı: ${lookup.query.slice(0, 90)}`, ozet: `Arama yapıldı (dönem sonu ${lookup.periodEnd ?? "?"}); sonuçlar önbelleğe alındı.` }, log);
  if (first.added) return false;
  await depoNote(workRoot, { ...base, anahtar: `picture-reuse|${key}|${lookup.production}`, baslik: `Dönem görseli araması yeniden kullanıldı: ${lookup.query.slice(0, 80)}`, ozet: `Aynı arama daha önce yapılmıştı; ${lookup.production} önbellekten okudu.` }, log);
  return true;
}
