import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { listCases, researchNote } from "../council/DevBrain";
import { commitCases, commitLessons } from "../council/CommitLessons";
import { improvementDir } from "../council/SelfImprovement";
import { buildLedger, monthOfIso, recordFromMaliyet } from "../finance/ExpenseLedger";
import { collectSpend, dirs, readJson } from "../finance/SpendSources";
import { listOrders, type ProductionOrder } from "../orders/ProductionOrders";
import { runProcess } from "../util/Proc";
import { appendDepo, type DepoInput, type DepoTur } from "./DepoStore";

/**
 * The Depo agent's readers (owner, 30 Nov 2026: "bu yaptıklarımızı kayıt altına alan depo ajanı"; design
 * `BECERI_DEPO_TASARIM.md` §B): turns what the studio already keeps — Git commits, the case library, the checkpoint's
 * sessions, hand-over reports, orders and their costs, YouTube uploads, research notes, go-lives, monthly spend — into
 * short Depo records (`DepoStore`). PROCESS SIDE ONLY: it runs git and reads files all over the machine, so the live AYAS
 * server never imports it (that is why `DepoStore` is a separate, pure module). Read-only on every source, no model, no
 * network, free; it only appends to `<workRoot>/_kutuphane/depo/`. Idempotent: every record's id comes from its source
 * key, so a second pass adds nothing.
 */

export interface IngestOptions {
  readonly repoRoot: string;
  readonly workRoot: string;
  /** The studio data folder with `content/v3/sabit-giderler.json` (default `<repoRoot>/content/v3`). */
  readonly contentRoot?: string;
  /** The main app's `data` folder (go-lives, the old line's ai-usage); default `<repoRoot>/data`. */
  readonly ayasData?: string;
  /** Hand-over reports, `SESSION_*\*.md` (default `D:\ÜRETİM\handover`). */
  readonly handoverRoot?: string;
  /** The branch the commits are labelled with when they are on it (default: the checked-out branch). */
  readonly anaDal?: string;
  /** All of history (`al --tumu`) instead of the last `gun` days of commits. */
  readonly tumu?: boolean;
  /** Commit window of a normal pass, in days. */
  readonly gun?: number;
  readonly now?: Date;
  readonly log?: (s: string) => void;
}

export interface IngestPart {
  readonly tur: DepoTur;
  readonly okunan: number;
  readonly eklenen: number;
  readonly atlanan: number;
  readonly reddedilen: number;
  /** Things read but not recordable for a reason that is not an error (no date, still running). */
  readonly gecilen: number;
}

export interface IngestReport {
  readonly parcalar: readonly IngestPart[];
  /** A source that could not be read, with its reason — the others are still ingested. */
  readonly hatalar: readonly string[];
  readonly eklenen: number;
  readonly ozet: string;
}

export const DEFAULT_HANDOVER_ROOT = "D:\\ÜRETİM\\handover";
const COMMIT_DAYS = 30;

const git = (cwd: string, args: readonly string[]) => runProcess("git", ["-c", "core.quotepath=false", ...args], { cwd, timeoutMs: 180_000, maxOutputBytes: 96 * 1024 * 1024 });

const fileDate = async (file: string): Promise<string> => (await fs.stat(file)).mtime.toISOString();

const TR_MONTHS: Readonly<Record<string, string>> = { ocak: "01", subat: "02", mart: "03", nisan: "04", mayis: "05", haziran: "06", temmuz: "07", agustos: "08", eylul: "09", ekim: "10", kasim: "11", aralik: "12" };
const foldTr = (s: string): string => s.replace(/ı/g, "i").replace(/İ/g, "I").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** The date a checkpoint heading names (`2026-11-26` or `30 Kasım 2026`), as ISO noon UTC; undefined when it names none. */
export function headingDate(heading: string): string | undefined {
  const iso = /(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/.exec(heading);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T12:00:00.000Z`;
  const tr = /\b(0?[1-9]|[12]\d|3[01])\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(20\d\d)\b/.exec(heading);
  const month = tr ? TR_MONTHS[foldTr(tr[2]!)] : undefined;
  if (tr && month) return `${tr[3]}-${month}-${tr[1]!.padStart(2, "0")}T12:00:00.000Z`;
  return undefined;
}

type Collected = { readonly inputs: DepoInput[]; readonly okunan: number; readonly gecilen: number };

/** Commits (all branches; `tumu` = whole history): the subject, how many lessons and cases, files, the branch. */
async function collectCommits(o: IngestOptions): Promise<Collected> {
  const since = o.tumu ? [] : [`--since=${o.gun ?? COMMIT_DAYS}.days.ago`];
  const r = await git(o.repoRoot, ["log", "--all", "--source", "--no-merges", "--shortstat", ...since, "--format=%x1e%H%x1f%cI%x1f%S%x1f%s%x1f%B%x1f"]);
  if (r.code !== 0) throw new Error(`git log çalışmadı (kod ${r.code}): ${r.stderr.slice(0, 200)}`);
  if (r.truncated) throw new Error("git log çıktısı sınırı aştı; --tumu yerine gün aralığını daraltın");
  // `--source` names the first ref a commit was reached from, which is arbitrary for shared history. What the main line
  // (`anaDal`, default the checked-out branch) holds is labelled with it; only the rest takes the ref `--source` found.
  const mainLine = o.anaDal ?? ((await git(o.repoRoot, ["rev-parse", "--abbrev-ref", "HEAD"])).stdout.trim() || "HEAD");
  const onMain = new Set<string>();
  const m = await git(o.repoRoot, ["rev-list", "--no-merges", mainLine, "--"]);
  if (m.code !== 0 || m.truncated) throw new Error(`git rev-list ${mainLine} çalışmadı (kod ${m.code}): ${m.stderr.slice(0, 200)}`);
  for (const sha of m.stdout.split(/\r?\n/)) if (sha.trim()) onMain.add(sha.trim());
  const inputs: DepoInput[] = [];
  let okunan = 0;
  for (const chunk of r.stdout.split("\x1e").map((e) => e.replace(/^\s+/, "")).filter(Boolean)) {
    const [sha = "", tarih = "", ref = "", subject = "", body = "", stat = ""] = chunk.split("\x1f");
    if (!sha || !tarih) continue;
    okunan++;
    const files = /(\d+) files? changed/.exec(stat)?.[1] ?? "0";
    const ders = commitLessons(body).length;
    const vaka = commitCases(body).length;
    const branch = onMain.has(sha) ? mainLine : ref.replace(/^refs\/(heads|remotes\/origin|remotes|tags)\//, "");
    const scope = /^(\w+)(?:\(([^)]{1,40})\))?!?:/.exec(subject.trim());
    inputs.push({
      tur: "commit",
      anahtar: sha,
      tarih,
      baslik: subject,
      ozet: `${files} dosya; ${ders} ders, ${vaka} vaka satırı; dal: ${branch || "?"}`,
      isaretci: sha,
      etiketler: [scope?.[1], scope?.[2], branch].filter((x): x is string => !!x),
    });
  }
  return { inputs, okunan, gecilen: 0 };
}

/** The case library (`vakalar.jsonl`): topic, what was seen, the case id as pointer. */
async function collectCases(o: IngestOptions): Promise<Collected> {
  const cases = await listCases(o.workRoot);
  return {
    inputs: cases.map((c) => ({
      tur: "vaka" as const,
      anahtar: c.id,
      tarih: c.tarih,
      baslik: c.konu,
      ozet: c.belirti,
      isaretci: `vaka:${c.id}${c.commit ? ` (commit ${c.commit.slice(0, 10)})` : ""}`,
      etiketler: [...c.beyinler, c.kaynak],
    })),
    okunan: cases.length,
    gecilen: 0,
  };
}

/** `## ` headings of the checkpoint = one working session each; undated headings cannot be placed in time and are counted. */
async function collectCheckpoint(o: IngestOptions): Promise<Collected> {
  const file = path.join(o.repoRoot, "ATOLYE_CHECKPOINT.md");
  if (!existsSync(file)) throw new Error(`${file} yok`);
  const lines = (await fs.readFile(file, "utf8")).split(/\r?\n/);
  const inputs: DepoInput[] = [];
  let okunan = 0;
  let gecilen = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^## (\S.*)$/.exec(lines[i]!);
    if (!m) continue;
    okunan++;
    const heading = m[1]!.trim();
    const tarih = headingDate(heading);
    if (!tarih) {
      gecilen++;
      continue;
    }
    let first = "";
    for (let j = i + 1; j < lines.length && !lines[j]!.startsWith("## "); j++) {
      const t = lines[j]!.replace(/^[\s>*#-]+/, "").trim();
      if (t.length >= 20) {
        first = t;
        break;
      }
    }
    inputs.push({ tur: "oturum", anahtar: heading, tarih, baslik: heading, ozet: first, isaretci: `ATOLYE_CHECKPOINT.md ## ${heading.slice(0, 80)}` });
  }
  return { inputs, okunan, gecilen };
}

/** Hand-over reports: `<handoverRoot>/SESSION_*\/*.md`, the first heading and the path. */
async function collectHandover(o: IngestOptions): Promise<Collected> {
  const root = o.handoverRoot ?? DEFAULT_HANDOVER_ROOT;
  if (!existsSync(root)) throw new Error(`${root} yok`);
  const inputs: DepoInput[] = [];
  let okunan = 0;
  for (const session of (await dirs(root)).filter((d) => /^SESSION_/.test(d)).sort()) {
    const dir = path.join(root, session);
    for (const name of (await fs.readdir(dir)).filter((f) => f.endsWith(".md")).sort()) {
      okunan++;
      const file = path.join(dir, name);
      const text = await fs.readFile(file, "utf8");
      const lines = text.split(/\r?\n/);
      const h = lines.find((l) => /^#{1,3}\s+\S/.test(l));
      const para = lines.slice(h ? lines.indexOf(h) + 1 : 0).map((l) => l.replace(/^[\s>*#-]+/, "").trim()).find((l) => l.length >= 20);
      const dayName = /SESSION_(\d{4}-\d{2}-\d{2})/.exec(session)?.[1];
      inputs.push({
        tur: "el_raporu",
        anahtar: `${session}/${name}`,
        tarih: dayName ? `${dayName}T12:00:00.000Z` : await fileDate(file),
        baslik: h ? h.replace(/^#+\s+/, "") : name,
        ozet: para ?? "",
        isaretci: file,
      });
    }
  }
  return { inputs, okunan, gecilen: 0 };
}

const orderFinal = (o: ProductionOrder): boolean => o.durum === "teslim" || o.durum === "uyariyla_teslim" || o.durum === "hata";

/** Orders (finished ones), their cost (`maliyet.json` via the expense table's own reader), YouTube package and uploads. */
async function collectVideos(o: IngestOptions): Promise<{ readonly video: Collected; readonly yayin: Collected }> {
  const orders = await listOrders(o.workRoot);
  const video: DepoInput[] = [];
  const yayin: DepoInput[] = [];
  const uploaded = new Set<string>();
  let gecilen = 0;
  for (const { order } of orders) {
    if (!orderFinal(order)) {
      gecilen++;
      continue;
    }
    const dir = order.cikti && existsSync(order.cikti) ? order.cikti : path.join(o.workRoot, "bolumler", order.id);
    const when = order.bitis ?? order.olusturuldu;
    let cost: { tutar: number; ay: string } | undefined;
    const costFile = path.join(dir, "maliyet.json");
    if (existsSync(costFile)) {
      const ay = monthOfIso(when) ?? monthOfIso(order.olusturuldu);
      if (ay) {
        const rec = recordFromMaliyet(await readJson(costFile), { kaynak: costFile, ay, video: order.id, kategori: "video" });
        if (rec.tutar !== null) cost = { tutar: rec.tutar, ay };
      }
    }
    let ytTitle: string | undefined;
    const ytFile = path.join(dir, "youtube.json");
    if (existsSync(ytFile)) {
      const yt = (await readJson(ytFile)) as { paket?: { basliklar?: unknown } };
      const first = Array.isArray(yt.paket?.basliklar) ? yt.paket.basliklar[0] : undefined;
      if (typeof first === "string") ytTitle = first;
    }
    const state = order.durum === "teslim" ? "teslim edildi" : order.durum === "uyariyla_teslim" ? "uyarıyla teslim edildi" : "hata";
    video.push({
      tur: "video",
      anahtar: order.id,
      tarih: when,
      baslik: order.konu,
      ozet: `${state}; ${order.sure}, ${order.dil}, ${order.ton}${ytTitle ? `; YouTube başlığı: ${ytTitle}` : ""}${!cost && order.durum === "hata" && order.ozet ? `; ${order.ozet}` : ""}`,
      isaretci: order.id,
      etiketler: [order.durum, order.dil, ...(order.dizi ? [order.dizi.ad] : [])],
      ...(cost ? { ay: cost.ay, tutar: cost.tutar, paraBirimi: "USD" as const } : {}),
    });
    const y = order.yayin;
    if (y?.videoId) {
      uploaded.add(y.videoId);
      yayin.push({ tur: "yayin", anahtar: y.videoId, tarih: y.bitis ?? y.yayinZamani ?? y.onay, baslik: ytTitle ?? order.konu, ozet: `YouTube: ${y.durum}${y.yayinZamani ? `; yayın zamanı ${y.yayinZamani}` : ""}${y.elle ? "; elle yüklendi" : ""}`, isaretci: y.url ?? `https://youtu.be/${y.videoId}`, etiketler: [y.durum] });
    }
  }
  // Uploads with no order (a hand-made Short): `bolumler/<name>/yukleme.json`.
  const root = path.join(o.workRoot, "bolumler");
  if (existsSync(root)) {
    for (const name of (await dirs(root)).sort()) {
      const file = path.join(root, name, "yukleme.json");
      if (!existsSync(file)) continue;
      const u = (await readJson(file)) as { videoId?: unknown; url?: unknown; yayinZamani?: unknown; yuklendi?: unknown; baslik?: unknown };
      if (typeof u.videoId !== "string" || uploaded.has(u.videoId)) continue;
      uploaded.add(u.videoId);
      const when = typeof u.yuklendi === "string" ? u.yuklendi : typeof u.yayinZamani === "string" ? u.yayinZamani : await fileDate(file);
      yayin.push({ tur: "yayin", anahtar: u.videoId, tarih: when, baslik: typeof u.baslik === "string" ? u.baslik : name, ozet: `YouTube'a yüklendi${typeof u.yayinZamani === "string" ? `; yayın zamanı ${u.yayinZamani}` : ""}`, isaretci: typeof u.url === "string" ? u.url : `https://youtu.be/${u.videoId}` });
    }
  }
  return { video: { inputs: video, okunan: orders.length, gecilen }, yayin: { inputs: yayin, okunan: yayin.length, gecilen: 0 } };
}

/** The developer brain's research notes (`gelisim/isler/<job>/arastirma.md`): title and its verdict. */
async function collectResearch(o: IngestOptions): Promise<Collected> {
  const jobs = path.join(improvementDir(o.workRoot), "isler");
  if (!existsSync(jobs)) return { inputs: [], okunan: 0, gecilen: 0 };
  const inputs: DepoInput[] = [];
  let okunan = 0;
  for (const id of (await dirs(jobs)).sort()) {
    const file = researchNote(o.workRoot, id);
    if (!existsSync(file)) continue;
    okunan++;
    const text = await fs.readFile(file, "utf8");
    const title = /^#\s+(.+)$/m.exec(text)?.[1]?.replace(/^Geliştirici beyninin araştırması\s*[—-]\s*/, "") ?? id;
    const at = /^Tarih:\s*(\S+)/m.exec(text)?.[1];
    const verdict = /\*\*Kararı:\*\*\s*(.+)/.exec(text)?.[1];
    inputs.push({ tur: "arastirma", anahtar: id, tarih: at && !Number.isNaN(Date.parse(at)) ? at : await fileDate(file), baslik: title, ozet: verdict ? `Karar: ${verdict}` : "", isaretci: `gelisim/isler/${id}/arastirma.md` });
  }
  return { inputs, okunan, gecilen: 0 };
}

/** Go-lives (read-only): the observer's `auto-live-publish.json`, PUBLISHED attempts only. */
async function collectGoLives(o: IngestOptions): Promise<Collected> {
  const file = path.join(o.ayasData ?? path.join(o.repoRoot, "data"), "brain", "self-improvement", "update-trials", "auto-live-publish.json");
  if (!existsSync(file)) return { inputs: [], okunan: 0, gecilen: 0 };
  const j = (await readJson(file)) as { attempts?: { commitSha?: unknown; status?: unknown; startedAt?: unknown; finishedAt?: unknown }[] };
  const attempts = Array.isArray(j.attempts) ? j.attempts : [];
  const inputs: DepoInput[] = [];
  for (const a of attempts) {
    if (a.status !== "PUBLISHED" || typeof a.commitSha !== "string") continue;
    const at = typeof a.finishedAt === "string" ? a.finishedAt : typeof a.startedAt === "string" ? a.startedAt : undefined;
    if (!at) continue;
    const secs = typeof a.startedAt === "string" && typeof a.finishedAt === "string" ? Math.round((Date.parse(a.finishedAt) - Date.parse(a.startedAt)) / 1000) : undefined;
    inputs.push({ tur: "canli", anahtar: a.commitSha, tarih: at, baslik: `Canlıya alındı: ${a.commitSha.slice(0, 10)}`, ozet: `otomatik canlı yayın başarılı${secs !== undefined && Number.isFinite(secs) ? ` (${secs} sn)` : ""}`, isaretci: a.commitSha });
  }
  return { inputs, okunan: attempts.length, gecilen: attempts.length - inputs.length };
}

/** Monthly real spend, USD and TRY apart, from the expense table's own reader and builder (one source of numbers). */
async function collectCosts(o: IngestOptions): Promise<Collected> {
  const now = o.now ?? new Date();
  const contentRoot = o.contentRoot ?? path.join(o.repoRoot, "content", "v3");
  const spend = await collectSpend({ workRoot: o.workRoot, ayasData: o.ayasData ?? path.join(o.repoRoot, "data"), fixedFile: path.join(contentRoot, "sabit-giderler.json"), now });
  const ledger = buildLedger(spend.records, spend.usage, { donemsiz: spend.donemsiz, notlar: spend.notlar });
  const thisMonth = now.toISOString().slice(0, 7);
  const inputs: DepoInput[] = [];
  let okunan = 0;
  for (const row of ledger.aylikToplam) {
    if (row.durum !== "gerceklesen") continue;
    for (const [cur, sum] of [["USD", row.usd], ["TRY", row.try]] as const) {
      if (!sum) continue;
      okunan++;
      const [y, m] = row.ay.split("-").map(Number) as [number, number];
      const endOfMonth = new Date(Date.UTC(y, m, 0, 23, 59, 59)).toISOString();
      inputs.push({
        tur: "maliyet",
        anahtar: `${row.ay}|${cur}|${sum.toplam.toFixed(6)}`,
        tarih: row.ay === thisMonth ? now.toISOString() : endOfMonth,
        baslik: `${row.ay} gerçekleşen gider (${cur})`,
        ozet: `${sum.kayit} kayıt${sum.bilinmeyen ? `, ${sum.bilinmeyen} tanesinin tutarı bilinmiyor` : ""}; USD ve TL ayrı tutulur, çevrilmez`,
        isaretci: "scripts/v3/giderler.ts",
        ay: row.ay,
        tutar: sum.toplam,
        paraBirimi: cur,
      });
    }
  }
  return { inputs, okunan, gecilen: 0 };
}

/** One pass over every source; a source that fails is named in `hatalar` and the others still run. */
export async function ingestDepo(o: IngestOptions): Promise<IngestReport> {
  const sources: { readonly ad: string; readonly run: () => Promise<{ readonly tur: DepoTur; readonly c: Collected }[]> }[] = [
    { ad: "commit", run: async () => [{ tur: "commit", c: await collectCommits(o) }] },
    { ad: "vaka", run: async () => [{ tur: "vaka", c: await collectCases(o) }] },
    { ad: "checkpoint", run: async () => [{ tur: "oturum", c: await collectCheckpoint(o) }] },
    { ad: "el raporu", run: async () => [{ tur: "el_raporu", c: await collectHandover(o) }] },
    {
      ad: "video",
      run: async () => {
        const v = await collectVideos(o);
        return [
          { tur: "video", c: v.video },
          { tur: "yayin", c: v.yayin },
        ];
      },
    },
    { ad: "araştırma", run: async () => [{ tur: "arastirma", c: await collectResearch(o) }] },
    { ad: "canlıya alma", run: async () => [{ tur: "canli", c: await collectGoLives(o) }] },
    { ad: "maliyet", run: async () => [{ tur: "maliyet", c: await collectCosts(o) }] },
  ];
  const parcalar: IngestPart[] = [];
  const hatalar: string[] = [];
  for (const s of sources) {
    try {
      for (const { tur, c } of await s.run()) {
        const r = await appendDepo(o.workRoot, c.inputs);
        for (const x of r.reddedilen) o.log?.(`  depo: ${tur} reddedildi (${x.neden}): ${x.anahtar}`);
        parcalar.push({ tur, okunan: c.okunan, eklenen: r.eklenen, atlanan: r.atlanan, reddedilen: r.reddedilen.length, gecilen: c.gecilen });
      }
    } catch (e) {
      const msg = `${s.ad}: ${(e as Error).message}`;
      hatalar.push(msg);
      o.log?.(`  depo: ${msg}`);
    }
  }
  const eklenen = parcalar.reduce((n, p) => n + p.eklenen, 0);
  const detail = parcalar.filter((p) => p.eklenen).map((p) => `${p.tur} ${p.eklenen}`).join(", ");
  const ozet = `depo: ${eklenen} yeni kayıt${detail ? ` (${detail})` : ""}${hatalar.length ? `; ${hatalar.length} kaynak okunamadı` : ""}`;
  return { parcalar, hatalar, eklenen, ozet };
}
