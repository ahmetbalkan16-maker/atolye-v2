import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";

/**
 * The Depo agent's record book ("depo ajanı"; owner, 30 Nov 2026: "bu yaptıklarımızı kayıt altına alan depo ajanı";
 * design `BECERI_DEPO_TASARIM.md` §B, owner decisions: free and without a model, nothing is ever deleted, a summary of
 * at most 300 characters plus a pointer, never raw text, never `.env`/keys/personal data).
 *
 * One yearly JSONL file per year under `<workRoot>/_kutuphane/depo/kayit-<yyyy>.jsonl`, append only. A record's id is
 * `sha1(tur|source key)`, so recording the same thing twice adds nothing. This module is reachable from the live AYAS
 * server (the Brain console's read-only "Depo" block), so it is PURE plus `node:fs`/`path`/`crypto` only: no process,
 * no network, no memory writer — the git/file readers that fill it live in `DepoIngest.ts` (watcher side only).
 */

/** What a record is about (the design's §B list). */
export const DEPO_TURLER = ["commit", "vaka", "oturum", "el_raporu", "video", "arastirma", "yayin", "canli", "maliyet", "beceri"] as const;
export type DepoTur = (typeof DEPO_TURLER)[number];

/** Display names of the types, as the owner reads them. */
export const DEPO_TUR_AD: Readonly<Record<DepoTur, string>> = {
  commit: "Commit",
  vaka: "Vaka",
  oturum: "Oturum",
  el_raporu: "El raporu",
  video: "Video",
  arastirma: "Araştırma",
  yayin: "Yayın",
  canli: "Canlıya alma",
  maliyet: "Aylık gider",
  beceri: "Beceri",
};

export const MAX_DEPO_SUMMARY = 300;
export const MAX_DEPO_TITLE = 140;
export const MAX_DEPO_POINTER = 260;

/** One recorded thing. `ozet` is a short summary, `isaretci` points at the real thing (sha, path, case id). */
export interface DepoRecord {
  /** `sha1(tur|anahtar)` first 16 hex characters. */
  readonly id: string;
  readonly tur: DepoTur;
  /** When the thing happened (ISO). */
  readonly tarih: string;
  readonly baslik: string;
  readonly ozet: string;
  readonly isaretci: string;
  readonly etiketler?: readonly string[];
  /** `YYYY-MM` of a money record. */
  readonly ay?: string;
  /** A money record's amount; its currency is always stated and USD and TRY are never added together. */
  readonly tutar?: number;
  readonly paraBirimi?: "USD" | "TRY";
  /** otomatik: the idle cycle / `al`; el: `depo.ts ekle`. */
  readonly kaynak: "otomatik" | "el";
}

/** What a writer hands over: the source key makes the record idempotent. */
export interface DepoInput {
  readonly tur: DepoTur;
  /** The thing's identity in its own world (a sha, a path, a case id, `<month>|USD|<total>`). */
  readonly anahtar: string;
  readonly tarih: string;
  readonly baslik: string;
  readonly ozet: string;
  readonly isaretci: string;
  readonly etiketler?: readonly string[];
  readonly ay?: string;
  readonly tutar?: number;
  readonly paraBirimi?: "USD" | "TRY";
  readonly kaynak?: "otomatik" | "el";
}

export const depoDir = (workRoot: string): string => path.join(workRoot, "_kutuphane", "depo");
const yearFile = (workRoot: string, year: string): string => path.join(depoDir(workRoot), `kayit-${year}.jsonl`);

/** The id of a thing: the same type and key always give the same id. */
export function depoId(tur: DepoTur, anahtar: string): string {
  return createHash("sha1").update(`${tur}|${anahtar}`).digest("hex").slice(0, 16);
}

/**
 * Paths that must never enter the Depo (owner: "never .env/keys/personal data"): environment files, key and
 * certificate files, credential/secret/token files. Compared on the path's text as written, forward and back slashes alike.
 */
export function isSensitivePath(p: string): boolean {
  const norm = p.replace(/\\/g, "/");
  return /(^|\/)\.env(\.|$|\/)/i.test(norm) || /\.(pem|key|pfx|p12|kdbx)$/i.test(norm) || /(^|\/)(credentials?|secrets?|id_rsa|id_ed25519|\.npmrc|\.netrc)[^/]*$/i.test(norm);
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b(?:api[_-]?key|secret|token|password|passwd|parola|sifre|şifre)\b\s*[:=]\s*\S+/gi,
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
];

/** A text as the Depo keeps it: control characters and runs of space folded, anything key- or e-mail-shaped replaced. */
export function cleanDepoText(s: string, max: number): string {
  let t = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  for (const re of SECRET_PATTERNS) t = t.replace(re, "[gizli]");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function isDepoTur(x: unknown): x is DepoTur {
  return typeof x === "string" && (DEPO_TURLER as readonly string[]).includes(x);
}

/** A parsed line as a record, or undefined when it is not one (counted as a bad line by the reader). */
function asRecord(x: unknown): DepoRecord | undefined {
  if (typeof x !== "object" || x === null) return undefined;
  const r = x as Record<string, unknown>;
  if (typeof r.id !== "string" || !isDepoTur(r.tur) || typeof r.tarih !== "string" || Number.isNaN(Date.parse(r.tarih)) || typeof r.baslik !== "string" || typeof r.ozet !== "string" || typeof r.isaretci !== "string") return undefined;
  return x as DepoRecord;
}

/** Why an input cannot be recorded; undefined when it can. */
export function depoInputProblem(i: DepoInput): string | undefined {
  if (!isDepoTur(i.tur)) return `bilinmeyen tür: ${String(i.tur)}`;
  if (!i.anahtar.trim()) return "kaynak anahtarı boş";
  if (Number.isNaN(Date.parse(i.tarih))) return `tarih geçersiz: ${i.tarih}`;
  if (!cleanDepoText(i.baslik, MAX_DEPO_TITLE)) return "başlık boş";
  if (isSensitivePath(i.isaretci) || isSensitivePath(i.anahtar)) return "gizli dosya yolu (.env/anahtar/kimlik bilgisi) depoya alınmaz";
  if (i.tutar !== undefined && (!Number.isFinite(i.tutar) || !i.paraBirimi)) return "tutarın para birimi yok ya da sayı değil";
  return undefined;
}

/** All records, oldest first, an id once (the first line wins); `bozuk` counts the lines that were skipped. */
export async function readDepo(workRoot: string): Promise<{ readonly kayitlar: DepoRecord[]; readonly bozuk: number }> {
  const dir = depoDir(workRoot);
  if (!existsSync(dir)) return { kayitlar: [], bozuk: 0 };
  const seen = new Set<string>();
  const kayitlar: DepoRecord[] = [];
  let bozuk = 0;
  for (const name of (await fs.readdir(dir)).filter((f) => /^kayit-\d{4}\.jsonl$/.test(f)).sort()) {
    for (const line of (await fs.readFile(path.join(dir, name), "utf8")).split(/\r?\n/)) {
      if (!line.trim()) continue;
      let rec: DepoRecord | undefined;
      try {
        rec = asRecord(JSON.parse(line));
      } catch {
        rec = undefined;
      }
      if (!rec) {
        bozuk++;
        continue;
      }
      if (seen.has(rec.id)) continue;
      seen.add(rec.id);
      kayitlar.push(rec);
    }
  }
  return { kayitlar, bozuk };
}

export interface DepoAppendResult {
  readonly eklenen: number;
  /** Already in the Depo (same id). */
  readonly atlanan: number;
  readonly reddedilen: readonly { readonly anahtar: string; readonly neden: string }[];
  readonly eklenenler: readonly DepoRecord[];
}

/**
 * Records things, once each. An input whose id is already in the Depo is skipped; one that breaks a rule (secret path,
 * bad date, money without a currency) is refused with its reason and never written. Nothing is rewritten or deleted:
 * lines are appended to the year's file of the thing's own date.
 */
export async function appendDepo(workRoot: string, inputs: readonly DepoInput[]): Promise<DepoAppendResult> {
  const seen = new Set((await readDepo(workRoot)).kayitlar.map((r) => r.id));
  const byYear = new Map<string, DepoRecord[]>();
  const reddedilen: { anahtar: string; neden: string }[] = [];
  const eklenenler: DepoRecord[] = [];
  let atlanan = 0;
  for (const i of inputs) {
    const problem = depoInputProblem(i);
    if (problem) {
      reddedilen.push({ anahtar: cleanDepoText(i.anahtar, 120), neden: problem });
      continue;
    }
    const id = depoId(i.tur, i.anahtar);
    if (seen.has(id)) {
      atlanan++;
      continue;
    }
    seen.add(id);
    const etiketler = (i.etiketler ?? []).map((e) => cleanDepoText(e, 40)).filter(Boolean).slice(0, 8);
    const rec: DepoRecord = {
      id,
      tur: i.tur,
      tarih: new Date(i.tarih).toISOString(),
      baslik: cleanDepoText(i.baslik, MAX_DEPO_TITLE),
      ozet: cleanDepoText(i.ozet, MAX_DEPO_SUMMARY),
      isaretci: cleanDepoText(i.isaretci, MAX_DEPO_POINTER),
      ...(etiketler.length ? { etiketler } : {}),
      ...(i.ay ? { ay: i.ay } : {}),
      ...(i.tutar !== undefined ? { tutar: i.tutar, paraBirimi: i.paraBirimi! } : {}),
      kaynak: i.kaynak ?? "otomatik",
    };
    const year = rec.tarih.slice(0, 4);
    byYear.set(year, [...(byYear.get(year) ?? []), rec]);
    eklenenler.push(rec);
  }
  if (byYear.size) await fs.mkdir(depoDir(workRoot), { recursive: true });
  for (const [year, list] of byYear) {
    const file = yearFile(workRoot, year);
    // A crash can leave a last line without its newline: start on a fresh line so no record is glued to it.
    const lead = existsSync(file) && !(await endsWithNewline(file)) ? "\n" : "";
    await fs.appendFile(file, `${lead}${list.map((r) => JSON.stringify(r)).join("\n")}\n`);
  }
  return { eklenen: eklenenler.length, atlanan, reddedilen, eklenenler };
}

async function endsWithNewline(file: string): Promise<boolean> {
  const size = (await fs.stat(file)).size;
  if (size === 0) return true;
  const h = await fs.open(file, "r");
  try {
    const b = Buffer.alloc(1);
    await h.read(b, 0, 1, size - 1);
    return b[0] === 0x0a;
  } finally {
    await h.close();
  }
}

/** Newest first; a tie keeps the later-written record first. */
function newestFirst(list: readonly DepoRecord[]): DepoRecord[] {
  return list.map((r, i) => ({ r, i })).sort((a, b) => b.r.tarih.localeCompare(a.r.tarih) || b.i - a.i).map((x) => x.r);
}

/** The latest records, optionally of one type. */
export async function lastDepo(workRoot: string, opts: { readonly tur?: DepoTur; readonly n?: number } = {}): Promise<DepoRecord[]> {
  const { kayitlar } = await readDepo(workRoot);
  return newestFirst(opts.tur ? kayitlar.filter((r) => r.tur === opts.tur) : kayitlar).slice(0, Math.max(0, opts.n ?? 10));
}

const foldText = (s: string): string => s.replace(/ı/g, "i").replace(/İ/g, "I").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const STOP = new Set("ve ile icin gibi daha olan olarak artik once sonra kadar her bir bu su da de ki mi ne yok var gore uzerine yerine ayni yeni eski tek iki uc cok az the and with from that this into when then than for not are was were has have also only feat fix wip docs chore".split(" "));

/**
 * A text's words as the brains compare them (the same folding and word rules as `DevBrain.taskWords`). Re-implemented
 * here on purpose: DevBrain reaches `SelfImprovement`, whose import closure starts processes, and this module is
 * reachable from the live AYAS server (the action firewall's closure check).
 */
function taskWords(s: string): string[] {
  return [...new Set(foldText(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w) && !/^[0-9]+$/.test(w)))];
}

/**
 * "When did we do this?": the records most like a question, by shared words (Turkish letters folded, the same words the
 * brains compare) with a bonus when the whole question appears as a phrase — so a short one such as
 * "v3" or a sha still finds its record. No model, no cost; ties go to the newer record.
 */
export async function searchDepo(workRoot: string, query: string, opts: { readonly tur?: DepoTur; readonly n?: number } = {}): Promise<(DepoRecord & { readonly puan: number })[]> {
  const { kayitlar } = await readDepo(workRoot);
  const q = taskWords(query);
  const phrase = foldText(query).replace(/\s+/g, " ").trim();
  if (!q.length && phrase.length < 2) return [];
  const scored = kayitlar.map((r, i) => {
    if (opts.tur && r.tur !== opts.tur) return { r, i, s: 0 };
    const text = [r.baslik, r.ozet, r.isaretci, ...(r.etiketler ?? [])].join(" ");
    const words = new Set(taskWords(text));
    const common = q.filter((w) => words.has(w)).length;
    const phraseHit = phrase.length >= 2 && foldText(text).includes(phrase);
    if (!common && !phraseHit) return { r, i, s: 0 };
    return { r, i, s: (q.length ? common / q.length : 0) + (phraseHit ? 0.5 : 0) };
  });
  return scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.r.tarih.localeCompare(a.r.tarih) || b.i - a.i)
    .slice(0, Math.max(0, opts.n ?? 10))
    .map((x) => ({ ...x.r, puan: Math.round(x.s * 100) / 100 }));
}

export interface DepoSummary {
  readonly toplam: number;
  readonly bozuk: number;
  readonly turler: readonly { readonly tur: DepoTur; readonly adet: number; readonly ilk: string; readonly son: string }[];
  /** The newest recorded total of every month and currency (a total is re-recorded when it changes). */
  readonly aylar: readonly { readonly ay: string; readonly paraBirimi: "USD" | "TRY"; readonly tutar: number }[];
}

/** Counts by type and the newest monthly totals. */
export async function summarizeDepo(workRoot: string): Promise<DepoSummary> {
  const { kayitlar, bozuk } = await readDepo(workRoot);
  const turler = DEPO_TURLER.flatMap((tur) => {
    const list = kayitlar.filter((r) => r.tur === tur);
    if (!list.length) return [];
    const dates = list.map((r) => r.tarih).sort();
    return [{ tur, adet: list.length, ilk: dates[0]!, son: dates[dates.length - 1]! }];
  });
  const latest = new Map<string, DepoRecord>();
  for (const r of kayitlar) {
    if (r.tur !== "maliyet" || !r.ay || !r.paraBirimi || r.tutar === undefined) continue;
    const key = `${r.ay}|${r.paraBirimi}`;
    const prev = latest.get(key);
    if (!prev || r.tarih >= prev.tarih) latest.set(key, r);
  }
  const aylar = [...latest.values()].map((r) => ({ ay: r.ay!, paraBirimi: r.paraBirimi!, tutar: r.tutar! })).sort((a, b) => a.ay.localeCompare(b.ay) || a.paraBirimi.localeCompare(b.paraBirimi));
  return { toplam: kayitlar.length, bozuk, turler, aylar };
}

/** What the Brain console shows (read-only): counts by type and the last records. */
export interface DepoView {
  readonly toplam: number;
  readonly bozuk: number;
  readonly turler: readonly { readonly tur: string; readonly ad: string; readonly adet: number }[];
  readonly son: readonly { readonly tur: string; readonly tarih: string; readonly baslik: string; readonly ozet: string; readonly isaretci: string }[];
}

/** The Depo's view for the Brain console; undefined when nothing was ever recorded, so the old output stays identical. */
export async function loadDepoView(workRoot: string, last = 10): Promise<DepoView | undefined> {
  const { kayitlar, bozuk } = await readDepo(workRoot);
  if (!kayitlar.length && !bozuk) return undefined;
  return {
    toplam: kayitlar.length,
    bozuk,
    turler: DEPO_TURLER.flatMap((tur) => {
      const adet = kayitlar.filter((r) => r.tur === tur).length;
      return adet ? [{ tur, ad: DEPO_TUR_AD[tur], adet }] : [];
    }),
    son: newestFirst(kayitlar).slice(0, last).map((r) => ({ tur: r.tur, tarih: r.tarih, baslik: r.baslik, ozet: r.ozet, isaretci: r.isaretci })),
  };
}

/** One record as a Turkish line for the CLI. */
export function depoLine(r: DepoRecord & { readonly puan?: number }): string {
  const money = r.tutar !== undefined ? ` [${r.paraBirimi === "TRY" ? "₺" : "$"}${r.tutar}${r.ay ? ` ${r.ay}` : ""}]` : "";
  return `${r.tarih.slice(0, 10)}  ${DEPO_TUR_AD[r.tur]}  ${r.baslik}${money}\n    ${r.ozet}\n    → ${r.isaretci}`;
}
