import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { listOrders, type ProductionOrder, saveOrder } from "../orders/ProductionOrders";
import { type Fetcher, loadClient, loadToken, tokenSource, type YoutubeSettings } from "./YoutubeAuth";

/**
 * What YouTube itself says about an uploaded video (owner, 30 Nov 2026: "YouTube her zaman kontrol edilecek"). After the
 * upload — and again while YouTube finishes processing it — the video's status is read through the Data API
 * (`videos.list`, part status + contentDetails, 1 quota unit; the scopes the studio already holds): the upload and
 * privacy state, the licence, the made-for-kids flag, the age rating and region restrictions, and the reason of a
 * rejection. Each reading is kept in `<workRoot>/_kutuphane/kanal/youtube-status/<videoId>.json` (the order file belongs
 * to the orders module), and anything restrictive is written onto the order's `yayin.uyari` and into AYAS's inbox so the
 * owner hears about it in the report.
 *
 * What the Data API does NOT give: whether ads are enabled or the "yellow icon" ad-suitability state — that lives in
 * YouTube Studio and in the revenue scope of the Analytics API, which the studio does not hold (it asks for read-only
 * scopes). The reading says so (`monetization.exposedByApi: false`) instead of guessing; the owner's own Studio check
 * stays the last word. Network only through the injected fetcher; used by the watcher's processes, never the live server.
 */

const DATA_API = "https://www.googleapis.com/youtube/v3";

/** One reading of a video's status. */
export interface VideoStatusReading {
  readonly videoId: string;
  readonly checkedAt: string;
  readonly uploadStatus?: string;
  readonly privacyStatus?: string;
  readonly license?: string;
  readonly embeddable?: boolean;
  /** YouTube's own made-for-kids verdict (`madeForKids`) and what the uploader declared. */
  readonly madeForKids?: boolean;
  readonly selfDeclaredMadeForKids?: boolean;
  readonly containsSyntheticMedia?: boolean;
  readonly rejectionReason?: string;
  readonly failureReason?: string;
  readonly publishAt?: string;
  /** contentDetails.contentRating, e.g. { ytRating: "ytAgeRestricted" }; empty when no rating is set. */
  readonly contentRating: Readonly<Record<string, string>>;
  readonly regionAllowed?: readonly string[];
  readonly regionBlocked?: readonly string[];
  readonly licensedContent?: boolean;
  readonly monetization: { readonly exposedByApi: boolean; readonly access?: unknown; readonly note: string };
  /** Everything restrictive in this reading, in the owner's words (empty when nothing is). */
  readonly restrictions: readonly string[];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);
const strings = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);

/** Upload states and rejection reasons that mean the video is not on the channel as it should be. */
const BAD_UPLOAD = new Set(["failed", "rejected", "deleted"]);

/** What a status reading says is restrictive, in Turkish. `expected` is what the studio asked for at upload. */
export function statusRestrictions(r: Omit<VideoStatusReading, "restrictions">, expected: { readonly privacy?: "private" | "public" } = {}): string[] {
  const out: string[] = [];
  if (r.uploadStatus && BAD_UPLOAD.has(r.uploadStatus)) out.push(`yükleme durumu "${r.uploadStatus}"${r.rejectionReason ? ` (red nedeni: ${r.rejectionReason})` : ""}${r.failureReason ? ` (hata: ${r.failureReason})` : ""}`);
  else if (r.rejectionReason) out.push(`YouTube videoyu reddetti: ${r.rejectionReason}`);
  if (r.madeForKids === true) out.push("YouTube videoyu \"çocuklara özel\" saydı: yorumlar, bildirimler ve kişiselleştirilmiş reklamlar kapanır, geliri düşürür");
  if (r.license && r.license !== "youtube") out.push(`lisans "${r.license}" (standart YouTube lisansı beklenir)`);
  const age = Object.entries(r.contentRating).filter(([, v]) => /restrict|18|mature/i.test(v));
  if (age.length) out.push(`yaş sınırı konmuş (${age.map(([k, v]) => `${k}: ${v}`).join(", ")}): reklam geliri sınırlanır`);
  else if (Object.keys(r.contentRating).length) out.push(`içerik derecelendirmesi var (${Object.entries(r.contentRating).map(([k, v]) => `${k}: ${v}`).join(", ")})`);
  if (r.regionBlocked?.length) out.push(`${r.regionBlocked.length} ülkede engelli (${r.regionBlocked.slice(0, 8).join(", ")})`);
  if (r.regionAllowed) out.push(`yalnız ${r.regionAllowed.length} ülkede izleniyor (${r.regionAllowed.slice(0, 8).join(", ")})`);
  if (r.embeddable === false) out.push("videonun gömülmesi kapalı");
  if (expected.privacy && r.privacyStatus && r.privacyStatus !== expected.privacy && r.privacyStatus !== "public") out.push(`gizlilik "${r.privacyStatus}" (beklenen "${expected.privacy}")`);
  if (r.monetization.exposedByApi && r.monetization.access !== undefined) out.push(`gelir ayarı API'de görünüyor: ${JSON.stringify(r.monetization.access).slice(0, 120)}`);
  return out;
}

/** Reads one `videos.list` item into a reading; undefined when the video is not in the answer (deleted, not yet visible). */
export function parseVideoStatus(json: unknown, videoId: string, now: Date, expected: { readonly privacy?: "private" | "public" } = {}): VideoStatusReading | undefined {
  const items = (json as { items?: unknown[] } | null)?.items;
  const item = (Array.isArray(items) ? items : []).find((x) => (x as { id?: unknown } | null)?.id === videoId) as { status?: Record<string, unknown>; contentDetails?: Record<string, unknown>; monetizationDetails?: { access?: unknown } } | undefined;
  if (!item) return undefined;
  const status = item.status ?? {};
  const details = item.contentDetails ?? {};
  const rating = Object.fromEntries(Object.entries((details.contentRating as Record<string, unknown> | undefined) ?? {}).flatMap(([k, v]) => (typeof v === "string" && v ? [[k, v]] : [])));
  const region = details.regionRestriction as { allowed?: unknown; blocked?: unknown } | undefined;
  const allowed = strings(region?.allowed);
  const blocked = strings(region?.blocked);
  const exposed = item.monetizationDetails !== undefined;
  const base: Omit<VideoStatusReading, "restrictions"> = {
    videoId,
    checkedAt: now.toISOString(),
    ...(str(status.uploadStatus) ? { uploadStatus: str(status.uploadStatus)! } : {}),
    ...(str(status.privacyStatus) ? { privacyStatus: str(status.privacyStatus)! } : {}),
    ...(str(status.license) ? { license: str(status.license)! } : {}),
    ...(bool(status.embeddable) !== undefined ? { embeddable: bool(status.embeddable)! } : {}),
    ...(bool(status.madeForKids) !== undefined ? { madeForKids: bool(status.madeForKids)! } : {}),
    ...(bool(status.selfDeclaredMadeForKids) !== undefined ? { selfDeclaredMadeForKids: bool(status.selfDeclaredMadeForKids)! } : {}),
    ...(bool(status.containsSyntheticMedia) !== undefined ? { containsSyntheticMedia: bool(status.containsSyntheticMedia)! } : {}),
    ...(str(status.rejectionReason) ? { rejectionReason: str(status.rejectionReason)! } : {}),
    ...(str(status.failureReason) ? { failureReason: str(status.failureReason)! } : {}),
    ...(str(status.publishAt) ? { publishAt: str(status.publishAt)! } : {}),
    contentRating: rating,
    ...(allowed ? { regionAllowed: allowed } : {}),
    ...(blocked?.length ? { regionBlocked: blocked } : {}),
    ...(bool(details.licensedContent) !== undefined ? { licensedContent: bool(details.licensedContent)! } : {}),
    monetization: exposed
      ? { exposedByApi: true, access: item.monetizationDetails!.access, note: "monetizationDetails answered by the API" }
      : { exposedByApi: false, note: "the Data API does not expose ads or ad suitability to this channel's read-only scopes; check the yellow icon in YouTube Studio" },
  };
  return { ...base, restrictions: statusRestrictions(base, expected) };
}

/** One `videos.list` call for a video's status (part status + contentDetails); throws with YouTube's reason on a refusal. */
export async function readVideoStatus(fetcher: Fetcher, token: string, videoId: string, now: Date = new Date(), expected: { readonly privacy?: "private" | "public" } = {}): Promise<VideoStatusReading | undefined> {
  const q = new URLSearchParams({ part: "status,contentDetails", id: videoId });
  const r = await fetcher(`${DATA_API}/videos?${q.toString()}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`YOUTUBE_VIDEO_STATUS: video durumu okunamadı (http ${r.status})`);
  return parseVideoStatus(await r.json(), videoId, now, expected);
}

export const statusDir = (workRoot: string): string => path.join(workRoot, "_kutuphane", "kanal", "youtube-status");

export interface StatusHistory {
  readonly videoId: string;
  readonly orderId: string;
  readonly readings: readonly VideoStatusReading[];
}

/** Readings kept per video, oldest dropped. */
export const MAX_STATUS_READINGS = 12;

export async function readStatusHistory(workRoot: string, videoId: string): Promise<StatusHistory | undefined> {
  const file = path.join(statusDir(workRoot), `${videoId}.json`);
  if (!existsSync(file)) return undefined;
  return JSON.parse(await fs.readFile(file, "utf8")) as StatusHistory;
}

async function appendReading(workRoot: string, orderId: string, reading: VideoStatusReading): Promise<StatusHistory> {
  const before = await readStatusHistory(workRoot, reading.videoId);
  const history: StatusHistory = { videoId: reading.videoId, orderId, readings: [...(before?.readings ?? []), reading].slice(-MAX_STATUS_READINGS) };
  const file = path.join(statusDir(workRoot), `${reading.videoId}.json`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(history, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
  return history;
}

/** The note a restriction leaves on the order's `yayin.uyari` (what is in the way without stopping it). */
export const RESTRICTION_PREFIX = "YouTube kısıtı: ";

/**
 * Reads the video's status now, keeps the reading, and — when it shows a restriction — writes it onto the order
 * (`yayin.uyari`) and into AYAS's inbox, once per distinct set of restrictions. Returns the reading.
 */
export async function checkUploadedVideo(d: { readonly workRoot: string; readonly orderFile: string; readonly order: ProductionOrder; readonly fetcher: Fetcher; readonly token: string; readonly now?: Date }): Promise<VideoStatusReading | undefined> {
  const y = d.order.yayin;
  if (!y?.videoId) throw new Error(`YOUTUBE_VIDEO_STATUS: ${d.order.id} has no videoId yet`);
  const now = d.now ?? new Date();
  const reading = await readVideoStatus(d.fetcher, d.token, y.videoId, now, { privacy: y.hemen ? "public" : "private" });
  if (!reading) return undefined;
  const history = await appendReading(d.workRoot, d.order.id, reading);
  const note = reading.restrictions.length ? `${RESTRICTION_PREFIX}${reading.restrictions.join("; ")}`.slice(0, 600) : undefined;
  const before = history.readings.at(-2)?.restrictions.join("; ") ?? "";
  // The restriction note replaces an earlier one on the order and leaves any other warning (a refused thumbnail) alone.
  const keep = (y.uyari ?? "").split(RESTRICTION_PREFIX)[0]!.replace(/\s*\|\s*$/, "").trim();
  const next = [keep, note].filter(Boolean).join(" | ") || undefined;
  if (next !== y.uyari) {
    if (next) y.uyari = next;
    else delete y.uyari;
    await saveOrder(d.orderFile, d.order);
  }
  if (note && before !== reading.restrictions.join("; ")) {
    const inbox = path.join(d.workRoot, "_kutuphane", "ayas-gelen-kutusu.jsonl");
    await fs.mkdir(path.dirname(inbox), { recursive: true });
    await fs.appendFile(inbox, `${JSON.stringify({ tarih: now.toISOString(), kaynak: "atolye-v3-youtube", ozet: `"${d.order.konu}" (${y.url ?? y.videoId}): ${note}` })}\n`);
  }
  return reading;
}

/** Read again every this many hours while YouTube is still processing the video, and once more a day after it finished. */
export const RECHECK_PROCESSING_H = 6;
export const RECHECK_FINISHED_H = 24;

/** Whether a published video's status is due for another reading. */
export function statusRecheckDue(history: StatusHistory | undefined, now: Date): boolean {
  const last = history?.readings.at(-1);
  if (!last) return true;
  const ageH = (now.getTime() - Date.parse(last.checkedAt)) / 3_600_000;
  if (last.uploadStatus !== "processed") return ageH >= RECHECK_PROCESSING_H && (history?.readings.length ?? 0) < MAX_STATUS_READINGS;
  const settled = history!.readings.filter((r) => r.uploadStatus === "processed").length;
  return settled < 2 && ageH >= RECHECK_FINISHED_H;
}

/**
 * One pass over the videos on the channel (orders with a videoId, planned or public): the ones due are read again. Never
 * throws for one video (reported in the returned lines); a missing token is a silent no-op, a dead one an error line.
 */
export async function recheckPublishedStatuses(workRoot: string, d: { readonly fetcher: Fetcher; readonly settings: YoutubeSettings; readonly now?: Date }): Promise<string[]> {
  const now = d.now ?? new Date();
  const published = (await listOrders(workRoot)).filter((x) => x.order.yayin?.videoId && (x.order.yayin.durum === "planlandi" || x.order.yayin.durum === "yayinda") && !x.order.yayin.elle);
  const due: typeof published = [];
  for (const x of published) if (statusRecheckDue(await readStatusHistory(workRoot, x.order.yayin!.videoId!), now)) due.push(x);
  if (!due.length) return [];
  const token = await loadToken(d.settings);
  if (!token) return [];
  const access = tokenSource(d.fetcher, await loadClient(d.settings), token);
  const lines: string[] = [];
  for (const x of due) {
    try {
      const r = await checkUploadedVideo({ workRoot, orderFile: x.file, order: x.order, fetcher: d.fetcher, token: await access(), now });
      lines.push(`${x.order.id}: ${r ? `${r.uploadStatus ?? "?"}/${r.privacyStatus ?? "?"}${r.restrictions.length ? ` — KISIT: ${r.restrictions.join("; ")}` : ""}` : "video listede görünmüyor"}`);
    } catch (e) {
      lines.push(`${x.order.id}: durum okunamadı (${(e as Error).message.slice(0, 120)})`);
    }
  }
  return lines;
}
