/**
 * The studio's expense table ("gider tablosu"; owner, 30 Nov 2026: "muhasebe için bize gider tablosu … video gider,
 * claude kullanım hakları, OpenAI gibi"). Pure: the CLI (`scripts/v3/giderler.ts`) reads the real files and hands the
 * parsed JSON here. The accountant role's rules (`src/lib/office-preview/brains/muhasebe.ts`) are the contract:
 * a number comes from a real record or is "bilinmiyor" — never guessed; realised and estimated stay apart; the
 * currency and the month are always stated; USD and TRY are never converted into each other (no exchange rate is
 * invented, they sit in two columns).
 *
 * What is money and what is not: OpenAI/Ollama calls are priced per call (V3Budget writes `maliyet.json`, the brains'
 * idle cycle writes `donguler.jsonl`, the apprentice's exams `yazma.jsonl`, the old documentary line `ai-usage.json`).
 * Claude Code is a subscription and is not metered per call — its development jobs are listed as usage, never as money.
 * An OpenAI credit top-up is cash out, not usage: it is listed on its own and never added to the usage it pays for.
 */

export type Currency = "USD" | "TRY";
export type Basis = "gerceklesen" | "tahmin";
export type CategoryKey = "video" | "beyin" | "deneme" | "sabit" | "kredi" | "ayasv2";

/** Display order and names of the categories (the first four are the owner's list; the rest keep other money apart). */
export const CATEGORY_LABELS: Readonly<Record<CategoryKey, string>> = {
  video: "Video üretimi (OpenAI)",
  beyin: "Beyin döngüleri / araştırma",
  deneme: "Deneme/ölçüm",
  sabit: "Sabit abonelikler",
  kredi: "OpenAI kredi yüklemesi (nakit; kullanımla toplanmaz)",
  ayasv2: "Eski AYAS belgesel hattı (V2, OpenAI)",
};
const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS) as CategoryKey[];
/** Cash-out categories that must not be added on top of the usage they pay for. */
const NOT_IN_TOTAL: ReadonlySet<CategoryKey> = new Set<CategoryKey>(["kredi"]);

/** One real (or owner-entered) spend line. `tutar: null` = unknown, kept as "bilinmiyor". */
export interface SpendRecord {
  readonly kaynak: string;
  readonly kategori: CategoryKey;
  /** `YYYY-MM`. */
  readonly ay: string;
  readonly durum: Basis;
  readonly paraBirimi: Currency | null;
  readonly tutar: number | null;
  /** Further unknown items inside this record (e.g. ledger steps without a price). */
  readonly bilinmeyen?: number;
  readonly video?: string;
  readonly baslik?: string;
  /** An earlier, discarded attempt of the same video (`onceki-deneme-N`). */
  readonly onceki?: boolean;
  readonly adim?: number;
  /** Identity of the ledger steps; a copy of another folder's ledger carries the same print and is counted once. */
  readonly parmakIzi?: string;
  readonly not?: string;
}

/** One Claude Code / apprentice development job, as usage (not money). */
export interface UsageRecord {
  readonly ay: string;
  readonly yazan: "claude" | "cirak";
  readonly deneme: number;
  readonly is: string;
}

/** `content/v3/sabit-giderler.json` entry (the owner fills `tutar`). */
export interface FixedCost {
  readonly ad: string;
  readonly kategori: string;
  readonly tutar: number | null;
  readonly para_birimi: Currency | null;
  readonly donem: "aylik" | "tek";
  /** `YYYY-MM`; null = the owner has not said when it started, so it cannot be placed in a month. */
  readonly baslangic: string | null;
  /** Optional last month (`YYYY-MM`) of a monthly cost. */
  readonly bitis?: string | null;
  /** Optional: `tahmin` for a planned amount; default `gerceklesen`. */
  readonly durum?: Basis;
  readonly not?: string;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const isMoney = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `YYYY-MM` of an ISO date or timestamp, or undefined when it is not one. */
export function monthOfIso(iso: unknown): string | undefined {
  if (typeof iso !== "string") return undefined;
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  return m && MONTH.test(`${m[1]}-${m[2]}`) ? `${m[1]}-${m[2]}` : undefined;
}

/**
 * The month a video folder belongs to: the start stamp in its name (`20261127T145623-…`, the order's start), a date
 * at the end of a comparison folder's name (`…-2026-10-26`), the production report's date, last the file's own date.
 * A video's whole spend is booked to the month it started (its maliyet.json is cumulative and carries no per-call date).
 */
export function monthOfFolder(name: string, reportDate?: unknown, fileDate?: unknown): { readonly ay: string; readonly kaynak: string } | undefined {
  const stamp = /^(\d{4})(\d{2})(\d{2})T\d{6}/.exec(name);
  if (stamp && MONTH.test(`${stamp[1]}-${stamp[2]}`)) return { ay: `${stamp[1]}-${stamp[2]}`, kaynak: "klasör adı" };
  const tail = /(\d{4})-(\d{2})-\d{2}$/.exec(name);
  if (tail && MONTH.test(`${tail[1]}-${tail[2]}`)) return { ay: `${tail[1]}-${tail[2]}`, kaynak: "klasör adı" };
  const fromReport = monthOfIso(reportDate);
  if (fromReport) return { ay: fromReport, kaynak: "yapım raporu" };
  const fromFile = monthOfIso(fileDate);
  return fromFile ? { ay: fromFile, kaynak: "dosya tarihi" } : undefined;
}

/** A folder holding a test or measurement, not a delivered video: kept in its own group. */
export function isTrialFolder(name: string): boolean {
  return /^(deneme|olcut)-/.test(name);
}

export interface MaliyetMeta {
  readonly kaynak: string;
  readonly ay: string;
  readonly video: string;
  readonly baslik?: string;
  readonly kategori: "video" | "deneme";
  readonly onceki?: boolean;
  readonly not?: string;
}

/**
 * One video's `maliyet.json` as a record. The file is cumulative (every rerun adds to it), so the sum of its steps is
 * the video's spend; a step without a numeric `costUsd` is counted as unknown, never as zero. `toplamUsd` is only a
 * cross-check: a mismatch is said in the record's note.
 */
export function recordFromMaliyet(json: unknown, meta: MaliyetMeta): SpendRecord {
  const base = { kaynak: meta.kaynak, kategori: meta.kategori, ay: meta.ay, durum: "gerceklesen" as const, video: meta.video, ...(meta.baslik ? { baslik: meta.baslik } : {}), ...(meta.onceki ? { onceki: true } : {}) };
  if (!isRecord(json) || !Array.isArray(json.adimlar)) return { ...base, paraBirimi: "USD", tutar: null, not: "maliyet.json okunamadı ya da adım listesi yok" };
  let sum = 0;
  let unknown = 0;
  for (const step of json.adimlar) {
    if (isRecord(step) && isMoney(step.costUsd)) sum += step.costUsd;
    else unknown++;
  }
  const notes: string[] = meta.not ? [meta.not] : [];
  if (isMoney(json.toplamUsd) && Math.abs(json.toplamUsd - sum) > 1e-4 && unknown === 0) notes.push(`toplamUsd ($${json.toplamUsd}) adımların toplamından ($${round6(sum)}) farklı; adımların toplamı alındı`);
  return {
    ...base,
    paraBirimi: "USD",
    tutar: round6(sum),
    ...(unknown ? { bilinmeyen: unknown } : {}),
    adim: json.adimlar.length,
    parmakIzi: JSON.stringify(json.adimlar),
    ...(notes.length ? { not: notes.join("; ") } : {}),
  };
}

/** The brains' idle cycles (`_kutuphane/gelisim/donguler.jsonl`): each cycle's `maliyetUsd`, booked to its end month. */
export function recordsFromCycles(cycles: readonly unknown[], kaynak: string): SpendRecord[] {
  return cycles.flatMap((c) => {
    if (!isRecord(c)) return [];
    const ay = monthOfIso(c.bitis) ?? monthOfIso(c.basla);
    if (!ay) return [];
    return [{ kaynak, kategori: "beyin" as const, ay, durum: "gerceklesen" as const, paraBirimi: "USD" as const, tutar: isMoney(c.maliyetUsd) ? c.maliyetUsd : null }];
  });
}

/**
 * The apprentice's writing exams (`gelisim/gelistirici/yazma.jsonl`). An exam that ran inside a cycle's time window is
 * already in that cycle's `maliyetUsd` (gelisim.ts adds `writerSpent` to the cycle record), so only exams outside every
 * cycle (a hand run of `cirak-yaz.ts` / `gelistirici.ts`) are booked here — otherwise they would be counted twice.
 */
export function recordsFromWriteExams(exams: readonly unknown[], cycles: readonly unknown[], kaynak: string): SpendRecord[] {
  const windows = cycles.flatMap((c) => {
    if (!isRecord(c) || typeof c.basla !== "string" || typeof c.bitis !== "string") return [];
    const a = Date.parse(c.basla);
    const b = Date.parse(c.bitis);
    return Number.isFinite(a) && Number.isFinite(b) ? [[a - 1_000, b + 1_000] as const] : [];
  });
  return exams.flatMap((e) => {
    if (!isRecord(e)) return [];
    const ay = monthOfIso(e.tarih);
    const t = typeof e.tarih === "string" ? Date.parse(e.tarih) : Number.NaN;
    if (!ay || !Number.isFinite(t)) return [];
    if (windows.some(([a, b]) => t >= a && t <= b)) return [];
    return [{ kaynak, kategori: "beyin" as const, ay, durum: "gerceklesen" as const, paraBirimi: "USD" as const, tutar: isMoney(e.maliyetUsd) ? e.maliyetUsd : null, not: "çırağın elle çalıştırılan yazma sınavı (döngü dışı)" }];
  });
}

/**
 * One old-line (V2) project's `ai-usage.json`. A record priced "known" counts its `estimatedCost`; a free provider
 * (mock, Ollama) counts 0; an OpenAI call without a price stays unknown (older records carry none).
 */
export function recordFromAyasUsage(json: unknown, meta: { readonly kaynak: string; readonly proje: string; readonly baslik?: string }): SpendRecord | undefined {
  if (!isRecord(json) || !Array.isArray(json.records)) return undefined;
  const first = json.records.find((r): r is Record<string, unknown> => isRecord(r) && typeof r.createdAt === "string");
  const ay = monthOfIso(isRecord(first) ? first.createdAt : undefined) ?? monthOfIso(json.createdAt);
  if (!ay) return undefined;
  let sum = 0;
  let unknown = 0;
  for (const r of json.records) {
    if (!isRecord(r)) continue;
    if ((r.pricingStatus === "known" || r.pricingStatus === "free") && isMoney(r.estimatedCost)) sum += r.estimatedCost;
    else if (r.pricingStatus === "free" || r.provider === "mock" || r.provider === "ollama") continue;
    else unknown++;
  }
  return { kaynak: meta.kaynak, kategori: "ayasv2", ay, durum: "gerceklesen", paraBirimi: "USD", tutar: round6(sum), ...(unknown ? { bilinmeyen: unknown } : {}), video: meta.proje, ...(meta.baslik ? { baslik: meta.baslik } : {}), adim: json.records.length };
}

/** Validates `sabit-giderler.json` (an array, or an object with `giderler`); a malformed entry throws with its position. */
export function parseFixedCosts(json: unknown): FixedCost[] {
  const list = Array.isArray(json) ? json : isRecord(json) && Array.isArray(json.giderler) ? json.giderler : undefined;
  if (!list) throw new Error("sabit-giderler.json: dizi ya da { giderler: [...] } bekleniyor");
  return list.map((x, i): FixedCost => {
    const at = `sabit-giderler.json[${i}]`;
    if (!isRecord(x)) throw new Error(`${at}: nesne bekleniyor`);
    if (typeof x.ad !== "string" || !x.ad.trim()) throw new Error(`${at}: "ad" gerekli`);
    if (x.tutar !== null && x.tutar !== undefined && !isMoney(x.tutar)) throw new Error(`${at} (${x.ad}): "tutar" sayı ya da null olmalı`);
    if (x.para_birimi !== null && x.para_birimi !== undefined && x.para_birimi !== "USD" && x.para_birimi !== "TRY") throw new Error(`${at} (${x.ad}): "para_birimi" USD, TRY ya da null olmalı`);
    if (x.donem !== "aylik" && x.donem !== "tek") throw new Error(`${at} (${x.ad}): "donem" aylik ya da tek olmalı`);
    if (x.baslangic !== null && x.baslangic !== undefined && !(typeof x.baslangic === "string" && MONTH.test(x.baslangic))) throw new Error(`${at} (${x.ad}): "baslangic" YYYY-AA olmalı ya da null`);
    if (x.bitis !== null && x.bitis !== undefined && !(typeof x.bitis === "string" && MONTH.test(x.bitis))) throw new Error(`${at} (${x.ad}): "bitis" YYYY-AA olmalı ya da null`);
    if (x.durum !== undefined && x.durum !== "gerceklesen" && x.durum !== "tahmin") throw new Error(`${at} (${x.ad}): "durum" gerceklesen ya da tahmin olmalı`);
    return {
      ad: x.ad.trim(),
      kategori: typeof x.kategori === "string" ? x.kategori : "",
      tutar: x.tutar ?? null,
      para_birimi: (x.para_birimi as Currency | null | undefined) ?? null,
      donem: x.donem,
      baslangic: (x.baslangic as string | null | undefined) ?? null,
      ...(x.bitis ? { bitis: x.bitis as string } : {}),
      ...(x.durum ? { durum: x.durum } : {}),
      ...(typeof x.not === "string" && x.not ? { not: x.not } : {}),
    };
  });
}

/** The cost's own category: the OpenAI top-up (cash) is kept out of the usage total, the rest are subscriptions. */
function fixedCategory(c: FixedCost): CategoryKey {
  return /kred[iıİI]/i.test(c.kategori) ? "kredi" : "sabit";
}

/** Months `from`..`to` inclusive (`YYYY-MM`). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export interface UndatedFixed {
  readonly ad: string;
  readonly kategori: string;
  readonly tutar: number | null;
  readonly paraBirimi: Currency | null;
  readonly donem: "aylik" | "tek";
}

/**
 * Fixed costs as month lines up to `bugunAy`: a monthly cost on every month from its start (to its end, if any), a
 * one-off on its start month. An entry with no start month cannot be placed in a month and is returned separately.
 * `tutar: null` stays unknown on every month it covers.
 */
export function expandFixedCosts(items: readonly FixedCost[], bugunAy: string, kaynak: string): { readonly records: SpendRecord[]; readonly donemsiz: UndatedFixed[] } {
  const records: SpendRecord[] = [];
  const donemsiz: UndatedFixed[] = [];
  for (const c of items) {
    if (!c.baslangic) {
      donemsiz.push({ ad: c.ad, kategori: c.kategori, tutar: c.tutar, paraBirimi: c.para_birimi, donem: c.donem });
      continue;
    }
    const to = c.donem === "tek" ? c.baslangic : c.bitis && c.bitis < bugunAy ? c.bitis : bugunAy;
    for (const ay of monthsBetween(c.baslangic, to)) {
      records.push({ kaynak, kategori: fixedCategory(c), ay, durum: c.durum ?? "gerceklesen", paraBirimi: c.para_birimi, tutar: c.tutar, baslik: c.ad, ...(c.not ? { not: c.not } : {}) });
    }
  }
  return { records, donemsiz };
}

/** One development job of the studio's queue (`gelisim/oneriler/*.json`, field `is`): usage, never money. */
export function usageFromProposals(proposals: readonly unknown[]): UsageRecord[] {
  return proposals.flatMap((p) => {
    const proposal = isRecord(p) && isRecord(p.proposal) ? p.proposal : p;
    if (!isRecord(proposal) || !isRecord(proposal.is)) return [];
    const job = proposal.is;
    // Only jobs an agent really ran have a transcript folder (`kayit`); "already existed" answers do not.
    if (typeof job.kayit !== "string") return [];
    const ay = monthOfIso(job.baslangic);
    if (!ay) return [];
    return [{ ay, yazan: job.yazan === "cirak" ? "cirak" : "claude", deneme: typeof job.deneme === "number" && job.deneme > 0 ? job.deneme : 1, is: typeof proposal.id === "string" ? proposal.id : "" }];
  });
}

// ---- aggregation ----------------------------------------------------------------------------------------------

/** Sum of one currency: `kayit` lines, of which `bilinmeyen` have no amount. */
export interface CurrencySum {
  readonly toplam: number;
  readonly kayit: number;
  readonly bilinmeyen: number;
}

export interface MonthlyRow {
  readonly ay: string;
  readonly kategori: CategoryKey;
  readonly durum: Basis;
  readonly usd: CurrencySum | null;
  readonly try: CurrencySum | null;
  /** Records whose currency is not known: counted, never summed. */
  readonly paraBirimiBilinmeyen: number;
}

export interface MonthTotalRow {
  readonly ay: string;
  readonly durum: Basis;
  readonly usd: CurrencySum | null;
  readonly try: CurrencySum | null;
  readonly paraBirimiBilinmeyen: number;
}

export interface VideoRow {
  readonly video: string;
  readonly baslik: string;
  readonly ay: string;
  readonly kategori: "video" | "deneme" | "ayasv2";
  /** The video's own ledger. */
  readonly anaUsd: number;
  /** Its discarded earlier attempts (`onceki-deneme-N`). */
  readonly oncekiUsd: number;
  readonly toplamUsd: number;
  readonly adim: number;
  readonly bilinmeyen: number;
}

export interface UsageRow {
  readonly ay: string;
  readonly yazan: "claude" | "cirak";
  readonly is: number;
  readonly deneme: number;
}

export interface Ledger {
  readonly ay?: string;
  readonly aylik: readonly MonthlyRow[];
  readonly aylikToplam: readonly MonthTotalRow[];
  readonly videolar: readonly VideoRow[];
  readonly kullanim: readonly UsageRow[];
  readonly donemsiz: readonly UndatedFixed[];
  readonly notlar: readonly string[];
}

interface Acc {
  usd: { toplam: number; kayit: number; bilinmeyen: number } | null;
  try: { toplam: number; kayit: number; bilinmeyen: number } | null;
  paraBirimiBilinmeyen: number;
}

function addTo(acc: Acc, r: SpendRecord): void {
  const extra = r.bilinmeyen ?? 0;
  if (r.paraBirimi === null) {
    acc.paraBirimiBilinmeyen += 1 + extra;
    return;
  }
  const key = r.paraBirimi === "USD" ? "usd" : "try";
  const cur = (acc[key] ??= { toplam: 0, kayit: 0, bilinmeyen: 0 });
  cur.kayit += 1;
  cur.toplam += r.tutar ?? 0;
  cur.bilinmeyen += (r.tutar === null ? 1 : 0) + extra;
}

const finish = (c: Acc["usd"]): CurrencySum | null => (c ? { toplam: round6(c.toplam), kayit: c.kayit, bilinmeyen: c.bilinmeyen } : null);

/**
 * Builds the tables. Records with the same ledger print (a comparison folder that is a copy of a video's own
 * `maliyet.json`) are counted once, the first one wins; the skipped copies are named in the notes. `ay` keeps one month.
 */
export function buildLedger(records: readonly SpendRecord[], usage: readonly UsageRecord[], options: { readonly ay?: string; readonly donemsiz?: readonly UndatedFixed[]; readonly notlar?: readonly string[] } = {}): Ledger {
  const notlar: string[] = [...(options.notlar ?? [])];
  const seen = new Map<string, string>();
  const kept: SpendRecord[] = [];
  for (const r of records) {
    if (r.parmakIzi && r.tutar !== null && r.tutar > 0) {
      const first = seen.get(r.parmakIzi);
      if (first) {
        notlar.push(`${r.video ?? r.kaynak} aynı adım listesine sahip (${first} kopyası); iki kez sayılmadı`);
        continue;
      }
      seen.set(r.parmakIzi, r.video ?? r.kaynak);
    }
    kept.push(r);
  }
  const inScope = options.ay ? kept.filter((r) => r.ay === options.ay) : kept;

  const monthly = new Map<string, { ay: string; kategori: CategoryKey; durum: Basis; acc: Acc }>();
  const totals = new Map<string, { ay: string; durum: Basis; acc: Acc }>();
  for (const r of inScope) {
    const mk = `${r.ay}|${r.kategori}|${r.durum}`;
    const m = monthly.get(mk) ?? { ay: r.ay, kategori: r.kategori, durum: r.durum, acc: { usd: null, try: null, paraBirimiBilinmeyen: 0 } };
    monthly.set(mk, m);
    addTo(m.acc, r);
    if (NOT_IN_TOTAL.has(r.kategori)) continue;
    const tk = `${r.ay}|${r.durum}`;
    const t = totals.get(tk) ?? { ay: r.ay, durum: r.durum, acc: { usd: null, try: null, paraBirimiBilinmeyen: 0 } };
    totals.set(tk, t);
    addTo(t.acc, r);
  }
  const byCategory = (a: CategoryKey, b: CategoryKey) => CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b);
  const aylik: MonthlyRow[] = [...monthly.values()]
    .sort((a, b) => a.ay.localeCompare(b.ay) || byCategory(a.kategori, b.kategori) || a.durum.localeCompare(b.durum))
    .map((m) => ({ ay: m.ay, kategori: m.kategori, durum: m.durum, usd: finish(m.acc.usd), try: finish(m.acc.try), paraBirimiBilinmeyen: m.acc.paraBirimiBilinmeyen }));
  const aylikToplam: MonthTotalRow[] = [...totals.values()]
    .sort((a, b) => a.ay.localeCompare(b.ay) || a.durum.localeCompare(b.durum))
    .map((t) => ({ ay: t.ay, durum: t.durum, usd: finish(t.acc.usd), try: finish(t.acc.try), paraBirimiBilinmeyen: t.acc.paraBirimiBilinmeyen }));

  const perVideo = new Map<string, { video: string; baslik: string; ay: string; kategori: VideoRow["kategori"]; ana: number; onceki: number; adim: number; bilinmeyen: number }>();
  for (const r of inScope) {
    if (!r.video || (r.kategori !== "video" && r.kategori !== "deneme" && r.kategori !== "ayasv2")) continue;
    const v = perVideo.get(`${r.kategori}|${r.video}`) ?? { video: r.video, baslik: r.baslik ?? r.video, ay: r.ay, kategori: r.kategori, ana: 0, onceki: 0, adim: 0, bilinmeyen: 0 };
    perVideo.set(`${r.kategori}|${r.video}`, v);
    if (r.onceki) v.onceki += r.tutar ?? 0;
    else v.ana += r.tutar ?? 0;
    v.adim += r.adim ?? 0;
    v.bilinmeyen += (r.tutar === null ? 1 : 0) + (r.bilinmeyen ?? 0);
    if (!r.onceki && r.baslik) v.baslik = r.baslik;
  }
  const videolar: VideoRow[] = [...perVideo.values()]
    .sort((a, b) => a.video.localeCompare(b.video))
    .map((v) => ({ video: v.video, baslik: v.baslik, ay: v.ay, kategori: v.kategori, anaUsd: round6(v.ana), oncekiUsd: round6(v.onceki), toplamUsd: round6(v.ana + v.onceki), adim: v.adim, bilinmeyen: v.bilinmeyen }));

  const use = new Map<string, { ay: string; yazan: "claude" | "cirak"; is: number; deneme: number }>();
  for (const u of options.ay ? usage.filter((x) => x.ay === options.ay) : usage) {
    const k = `${u.ay}|${u.yazan}`;
    const row = use.get(k) ?? { ay: u.ay, yazan: u.yazan, is: 0, deneme: 0 };
    use.set(k, row);
    row.is += 1;
    row.deneme += u.deneme;
  }
  const kullanim = [...use.values()].sort((a, b) => a.ay.localeCompare(b.ay) || a.yazan.localeCompare(b.yazan));
  return { ...(options.ay ? { ay: options.ay } : {}), aylik, aylikToplam, videolar, kullanim, donemsiz: options.donemsiz ?? [], notlar };
}

// ---- rendering ------------------------------------------------------------------------------------------------

const usdText = (n: number): string => `$${n.toFixed(4)}`;
const tryText = (n: number): string => `${n.toFixed(2)} TL`;

/** A currency cell: "-" when none, "bilinmiyor" when every line is unknown, "x + n bilinmiyor" when some are. */
export function sumCell(s: CurrencySum | null, fmt: (n: number) => string): string {
  if (!s) return "-";
  if (s.bilinmeyen > 0 && s.toplam === 0) return "bilinmiyor";
  return s.bilinmeyen > 0 ? `${fmt(s.toplam)} + ${s.bilinmeyen} bilinmiyor` : fmt(s.toplam);
}

const basisText = (d: Basis): string => (d === "gerceklesen" ? "gerçekleşen" : "tahmin");
const noCurrencyNote = (n: number): string => (n > 0 ? `${n} kayıtta para birimi bilinmiyor` : "");

function mdTable(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  return [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");
}

function usageName(y: "claude" | "cirak"): string {
  return y === "claude" ? "Claude Code (abonelik, kullanım — para değil)" : "Stüdyo çırağı (OpenAI, parası beyin harcamasında)";
}

/** Fixed-width table for the terminal. */
function textTable(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (r: readonly string[]) => r.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ").trimEnd();
  return [line(head), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

function monthlyTableRows(l: Ledger): string[][] {
  return l.aylik.map((r) => [r.ay, CATEGORY_LABELS[r.kategori], basisText(r.durum), sumCell(r.usd, usdText), sumCell(r.try, tryText), noCurrencyNote(r.paraBirimiBilinmeyen)]);
}
function totalTableRows(l: Ledger): string[][] {
  return l.aylikToplam.map((r) => [r.ay, basisText(r.durum), sumCell(r.usd, usdText), sumCell(r.try, tryText), noCurrencyNote(r.paraBirimiBilinmeyen)]);
}
function videoTableRows(l: Ledger, kategori: VideoRow["kategori"]): string[][] {
  return l.videolar.filter((v) => v.kategori === kategori).map((v) => [v.ay, v.video, v.baslik, usdText(v.anaUsd), v.oncekiUsd ? usdText(v.oncekiUsd) : "-", usdText(v.toplamUsd), v.bilinmeyen ? `${v.bilinmeyen} adım bilinmiyor` : ""]);
}
function usageTableRows(l: Ledger): string[][] {
  return l.kullanim.map((u) => [u.ay, usageName(u.yazan), String(u.is), String(u.deneme)]);
}

const MONTHLY_HEAD = ["Dönem", "Kategori", "Durum", "USD", "TRY", "Not"] as const;
const TOTAL_HEAD = ["Dönem", "Durum", "USD", "TRY", "Not"] as const;
const VIDEO_HEAD = ["Dönem", "Klasör", "Başlık", "USD (ana)", "USD (önceki denemeler)", "USD (toplam)", "Not"] as const;
const USAGE_HEAD = ["Dönem", "Kim", "İş sayısı", "Deneme sayısı"] as const;

function undatedLine(u: UndatedFixed): string {
  const amount = u.tutar === null ? "bilinmiyor" : `${u.tutar} ${u.paraBirimi ?? "(para birimi bilinmiyor)"}`;
  return `${u.ad} (${u.kategori || "kategori yok"}, ${u.donem === "aylik" ? "aylık" : "tek sefer"}): tutar ${amount}; başlangıç ayı yazılmadığı için aylara konamadı`;
}

/** The terminal summary (Turkish). */
export function renderText(l: Ledger): string {
  const out: string[] = [`GİDER TABLOSU${l.ay ? ` — ${l.ay}` : ""}`, "Gerçekleşen ve tahmin ayrı; USD ve TL ayrı sütunlarda (kur çevrilmedi); bilinmeyen 'bilinmiyor' kalır.", ""];
  out.push("AYLIK GİDER", textTable(MONTHLY_HEAD, monthlyTableRows(l)), "");
  out.push("AYLIK TOPLAM (nakit olan kredi yüklemesi hariç)", textTable(TOTAL_HEAD, totalTableRows(l)), "");
  out.push("VİDEO BAŞINA (teslim edilen çalışma klasörleri)", textTable(VIDEO_HEAD, videoTableRows(l, "video")), "");
  const trials = videoTableRows(l, "deneme");
  if (trials.length) out.push("DENEME / ÖLÇÜM", textTable(VIDEO_HEAD, trials), "");
  const old = videoTableRows(l, "ayasv2");
  if (old.length) out.push("ESKİ AYAS BELGESEL HATTI (V2)", textTable(VIDEO_HEAD, old), "");
  if (l.kullanim.length) out.push("KULLANIM (para değil)", textTable(USAGE_HEAD, usageTableRows(l)), "");
  if (l.donemsiz.length) out.push("DÖNEMİ YAZILMAMIŞ SABİT GİDERLER", ...l.donemsiz.map((u) => `- ${undatedLine(u)}`), "");
  if (l.notlar.length) out.push("NOTLAR", ...l.notlar.map((n) => `- ${n}`), "");
  return `${out.join("\n").trimEnd()}\n`;
}

/** The Markdown report. */
export function renderMarkdown(l: Ledger, generatedAt: string): string {
  const parts: string[] = [`# Gider tablosu${l.ay ? ` — ${l.ay}` : ""}`, "", `Hazırlanma: ${generatedAt}. Para birimi her satırda belli; USD ve TL birbirine çevrilmedi. Gerçekleşen ve tahmin ayrı. Kaynağı olmayan rakam yazılmadı: bilinmeyen "bilinmiyor" kalır.`, ""];
  parts.push("## Aylık gider (kategoriye göre)", "", mdTable(MONTHLY_HEAD, monthlyTableRows(l)), "");
  parts.push("## Aylık toplam", "", "Nakit olan OpenAI kredi yüklemesi toplama katılmaz (harcadığı kullanımın üstüne ikinci kez eklenmesin diye).", "", mdTable(TOTAL_HEAD, totalTableRows(l)), "");
  parts.push("## Video başına", "", "Bir videonun parası, üretimin başladığı aya yazılır (`maliyet.json` birikimlidir, çağrı tarihi taşımaz). 'Önceki denemeler' aynı videonun atılan önceki denemeleridir.", "", mdTable(VIDEO_HEAD, videoTableRows(l, "video")), "");
  const trials = videoTableRows(l, "deneme");
  if (trials.length) parts.push("## Deneme / ölçüm", "", mdTable(VIDEO_HEAD, trials), "");
  const old = videoTableRows(l, "ayasv2");
  if (old.length) parts.push("## Eski AYAS belgesel hattı (V2)", "", mdTable(VIDEO_HEAD, old), "");
  if (l.kullanim.length) parts.push("## Kullanım (para değil)", "", "Claude Code abonelikle çalışır, çağrı başına ücretlenmez; burada yalnız geliştirme kuyruğunda çalıştığı iş ve deneme sayısı görünür.", "", mdTable(USAGE_HEAD, usageTableRows(l)), "");
  if (l.donemsiz.length) parts.push("## Dönemi yazılmamış sabit giderler", "", ...l.donemsiz.map((u) => `- ${undatedLine(u)}`), "", "Doldurmak için: `content/v3/sabit-giderler.json`.", "");
  if (l.notlar.length) parts.push("## Notlar ve kaynaklar", "", ...l.notlar.map((n) => `- ${n}`), "");
  return `${parts.join("\n").trimEnd()}\n`;
}

const CSV_SEP = ";";

/** A CSV field: quoted when it holds the separator, a quote or a line break. */
function csvField(s: string): string {
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** Turkish Excel reads a decimal comma. */
const csvNum = (n: number): string => String(round6(n)).replace(".", ",");
function csvSum(s: CurrencySum | null): string {
  if (!s) return "";
  if (s.bilinmeyen > 0 && s.toplam === 0) return "bilinmiyor";
  return s.bilinmeyen > 0 ? `${csvNum(s.toplam)} + ${s.bilinmeyen} bilinmiyor` : csvNum(s.toplam);
}

/**
 * The CSV for Turkish Excel: UTF-8 with a byte-order mark (so the Turkish letters open right), semicolon separator,
 * decimal comma, CRLF lines. One flat table with a `Bölüm` column to filter on (Aylık, Aylık toplam, Video, Kullanım).
 */
export function renderCsv(l: Ledger): string {
  const head = ["Bölüm", "Dönem", "Kategori / klasör", "Başlık", "Durum", "USD", "TRY", "Not"];
  const rows: string[][] = [];
  for (const r of l.aylik) rows.push(["Aylık", r.ay, CATEGORY_LABELS[r.kategori], "", basisText(r.durum), csvSum(r.usd), csvSum(r.try), noCurrencyNote(r.paraBirimiBilinmeyen)]);
  for (const r of l.aylikToplam) rows.push(["Aylık toplam", r.ay, "Toplam (kredi yüklemesi hariç)", "", basisText(r.durum), csvSum(r.usd), csvSum(r.try), noCurrencyNote(r.paraBirimiBilinmeyen)]);
  for (const v of l.videolar) {
    const group = v.kategori === "video" ? "Video" : v.kategori === "deneme" ? "Deneme/ölçüm" : "Eski AYAS (V2)";
    const note = [v.oncekiUsd ? `önceki denemeler dahil: ${csvNum(v.oncekiUsd)} USD` : "", v.bilinmeyen ? `${v.bilinmeyen} adım bilinmiyor` : ""].filter(Boolean).join("; ");
    rows.push([group, v.ay, v.video, v.baslik, "gerçekleşen", csvNum(v.toplamUsd), "", note]);
  }
  for (const u of l.kullanim) rows.push(["Kullanım", u.ay, usageName(u.yazan), "", "", "", "", `${u.is} iş, ${u.deneme} deneme (para değil)`]);
  for (const u of l.donemsiz) rows.push(["Dönemi yazılmamış", "", u.ad, u.kategori, "", u.tutar === null || u.paraBirimi !== "USD" ? "bilinmiyor" : csvNum(u.tutar), u.tutar === null || u.paraBirimi !== "TRY" ? "bilinmiyor" : csvNum(u.tutar), "başlangıç ayı yazılmamış"]);
  return `﻿${[head, ...rows].map((r) => r.map(csvField).join(CSV_SEP)).join("\r\n")}\r\n`;
}
