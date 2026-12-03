import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { DepoInput } from "../depo/DepoStore";
import { topicWords } from "../orders/PreviousWork";
import { type ResearchResult, researchDepth, researchTopic } from "./SourceResearch";

/**
 * Research is done once per topic (owner, 30 Nov 2026, absolute rule: "Depoda yapılan iş tekrar yapılmayacak, kayıtlar
 * tutulacak"). `researchTopic` caches its Wikipedia GETs for 24 h (`_onbellek/wikipedia`), but the paid step — the model that
 * turns the articles into quote-verified facts — ran again for every production, and a production of the same topic a day
 * later also read every article again. A finished bank is kept by topic, period, language and depth under
 * `_kutuphane/arastirma-bankasi/<key>.json`; the next production of the same topic reads it and makes no network call and no
 * model call. Each reuse and each new bank is written to the Depo (`reuseDepoInput`) so the studio can say what it did not
 * redo. Watcher-side (it starts the research); the pieces the live server needs are in PreviousWork and DepoStore.
 */

/** A kept bank older than this is researched again (the articles it quotes change; the revision ids it holds do not). */
export const RESEARCH_BANK_MAX_AGE_DAYS = 45;

export const researchBankDir = (workRoot: string): string => path.join(workRoot, "_kutuphane", "arastirma-bankasi");

/** The identity of one research: the topic's words (order-free, folded), the period, the language and the depth. */
export function researchKey(input: { readonly konu: string; readonly donem: string; readonly dil: string; readonly seconds?: number; readonly extraTitles?: readonly string[] }): string {
  const words = [...topicWords(input.konu)].sort().join(" ");
  const period = topicWords(input.donem).sort().join(" ");
  const depth = researchDepth(input.seconds).long ? "long" : "short";
  // Articles the owner named by hand (--wiki) are a different research of the same topic.
  const extra = [...new Set((input.extraTitles ?? []).map((t) => topicWords(t).sort().join(" ")))].sort().join(";");
  return createHash("sha1").update(`${words}|${period}|${input.dil}|${depth}|${extra}`).digest("hex").slice(0, 16);
}

/** The bank file as kept. */
export interface KeptResearch {
  readonly version: 1;
  readonly key: string;
  readonly konu: string;
  readonly donem: string;
  readonly dil: string;
  readonly storedAt: string;
  readonly production?: string;
  readonly result: ResearchResult;
}

export interface ResearchReuseOptions {
  readonly bankDir: string;
  readonly maxAgeDays?: number;
  readonly now?: Date;
  /** The production that asks (its folder name): written into the kept file and the Depo record. */
  readonly production?: string;
  /** The research function (tests pass a fake that counts its calls); default the studio's `researchTopic`. */
  readonly research?: typeof researchTopic;
  /** Called when a kept bank was used (nothing was fetched or paid for). */
  readonly onReuse?: (r: { readonly key: string; readonly storedAt: string; readonly keptFrom?: string; readonly facts: number }) => void | Promise<void>;
  /** Called when a new bank was made and kept. */
  readonly onStore?: (r: { readonly key: string; readonly facts: number }) => void | Promise<void>;
}

const factCount = (r: ResearchResult): number => r.bank.olgular.length;

/**
 * `researchTopic`, once per topic: a fresh kept bank is returned as it is (no fetch, no model); otherwise the research runs
 * and its result is kept (atomically). A kept file that cannot be read is said in the log and researched again, never
 * trusted half-way.
 */
export async function researchTopicReusing(input: Parameters<typeof researchTopic>[0], opts: ResearchReuseOptions): Promise<ResearchResult & { readonly reused?: { readonly key: string; readonly storedAt: string } }> {
  const log = input.log ?? (() => {});
  const key = researchKey(input);
  const file = path.join(opts.bankDir, `${key}.json`);
  const now = opts.now ?? new Date();
  if (existsSync(file)) {
    try {
      const kept = JSON.parse(await fs.readFile(file, "utf8")) as KeptResearch;
      const ageDays = (now.getTime() - Date.parse(kept.storedAt)) / 86_400_000;
      if (kept.version === 1 && kept.key === key && kept.result?.bank && Number.isFinite(ageDays) && ageDays <= (opts.maxAgeDays ?? RESEARCH_BANK_MAX_AGE_DAYS)) {
        log(`araştırma: bu konu daha önce araştırıldı (${kept.storedAt.slice(0, 10)}, ${factCount(kept.result)} olgu) — kayıtlı kaynak bankası yeniden kullanıldı, ağa çıkılmadı`);
        await opts.onReuse?.({ key, storedAt: kept.storedAt, ...(kept.production ? { keptFrom: kept.production } : {}), facts: factCount(kept.result) });
        return { ...kept.result, reused: { key, storedAt: kept.storedAt } };
      }
      log(`araştırma: kayıtlı banka ${kept.version === 1 && kept.key === key ? `${Math.round(ageDays)} günlük (en çok ${opts.maxAgeDays ?? RESEARCH_BANK_MAX_AGE_DAYS})` : "bu konuya ait değil"}; yeniden araştırılıyor`);
    } catch (e) {
      log(`araştırma: kayıtlı banka okunamadı (${(e as Error).message.slice(0, 100)}); yeniden araştırılıyor`);
    }
  }
  const result = await (opts.research ?? researchTopic)(input);
  const kept: KeptResearch = { version: 1, key, konu: input.konu, donem: input.donem, dil: input.dil, storedAt: now.toISOString(), ...(opts.production ? { production: opts.production } : {}), result };
  await fs.mkdir(opts.bankDir, { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify(kept));
  await fs.rename(`${file}.tmp`, file);
  await opts.onStore?.({ key, facts: factCount(result) });
  return result;
}

/**
 * The Depo record of a research made or reused (`arastirma`): a new bank is keyed by its research, a reuse by the research
 * and the production that did not redo it, so every reuse is its own line ("kayıtlar tutulacak").
 */
export function researchDepoInput(kind: "made" | "reused", r: { readonly key: string; readonly konu: string; readonly facts: number; readonly production?: string; readonly keptFrom?: string; readonly storedAt?: string }, now = new Date()): DepoInput {
  return {
    tur: "arastirma",
    anahtar: kind === "made" ? `research|${r.key}` : `research-reuse|${r.key}|${r.production ?? now.toISOString()}`,
    tarih: now.toISOString(),
    baslik: `${kind === "made" ? "Araştırma yapıldı" : "Araştırma yeniden kullanıldı"}: ${r.konu}`,
    ozet: kind === "made" ? `Kaynak bankası yazıldı, ${r.facts} doğrulanmış olgu.` : `Daha önceki kaynak bankası (${r.storedAt?.slice(0, 10) ?? "?"}${r.keptFrom ? `, ${r.keptFrom}` : ""}, ${r.facts} olgu) kullanıldı; ağ ve model çağrısı yapılmadı.`,
    isaretci: `_kutuphane/arastirma-bankasi/${r.key}.json`,
    etiketler: ["arastirma-bankasi", kind === "made" ? "yeni" : "yeniden-kullanim"],
  };
}
