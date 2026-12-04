import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { RECONNECT_NOTICE } from "../publish/YoutubeAnalytics";
import { type Fetcher, isReconnectError, loadClient, loadToken, tokenSource, type YoutubeSettings } from "../publish/YoutubeAuth";
import { dayIndexOf, ideaCandidates, localDateOf, nicheIdeaPrompt, nichePatterns, nicheQueries, parseNicheIdeas, rankTop, SHORT_MAX_S, TOP_N, viewsPerHour } from "./NicheAnalyst";
import { loadRecipe } from "./CategoryRecipe";
import { writeNicheReport } from "./NicheReportStore";
import type { NicheCategory, NicheReport, NicheVideo } from "./NicheTypes";

/**
 * The niche analyst's eyes (owner, 4 Dec 2026): what YouTube shows as most watched in our categories over the last week.
 * One `search.list` (order=viewCount, 100 quota units) and one `videos.list` (1 unit) per query, two queries per category a
 * day, through the studio's own OAuth token (the `youtube.readonly` scope it already holds). The fetcher and the token are
 * injected like `YoutubeAnalytics` does it, so a smoke feeds canned JSON and no test ever touches the network.
 *
 * Only the order watcher's processes and the CLIs import this file (it reaches the OAuth code and, through it, the idle
 * loop's modules); the live server reads the result through `NicheReportStore` alone.
 */

const DATA_API = "https://www.googleapis.com/youtube/v3";
/** The window of "now": videos published in the last this many days. */
export const WINDOW_DAYS = 7;
export const SEARCH_MAX_RESULTS = 15;
/** Quota units a call costs (YouTube Data API v3 quota table). */
export const SEARCH_UNITS = 100;
export const VIDEOS_UNITS = 1;
/** The local model is not asked for ideas at or above this card temperature (°C); the report still carries videos and patterns. */
export const IDEAS_MAX_C = 70;
/** One API call is given this long. */
const CALL_TIMEOUT_MS = 30_000;

/** An ISO-8601 duration (YouTube's `contentDetails.duration`, e.g. PT1H2M3S, P1DT5M) in seconds, or undefined when it is not one. */
export function parseIsoDuration(text: string): number | undefined {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text);
  if (!m || text === "P" || text.endsWith("T")) return undefined;
  const n = (i: number) => Number(m[i] ?? 0);
  return n(1) * 86_400 + n(2) * 3600 + n(3) * 60 + n(4);
}

/** Why a call failed, in the words of the API (reason first), without the response body. */
async function apiFailure(r: Response, what: string): Promise<Error> {
  let reason = "";
  try {
    const j = JSON.parse((await r.text()).slice(0, 65_536)) as { error?: { errors?: { reason?: unknown }[]; status?: unknown; message?: unknown } };
    const x = j.error?.errors?.[0]?.reason ?? j.error?.status ?? j.error?.message;
    reason = typeof x === "string" ? x.slice(0, 120) : "";
  } catch {
    // An unreadable body keeps the status alone.
  }
  const quota = r.status === 403 && /quota/i.test(reason);
  return new Error(`${quota ? "YOUTUBE_QUOTA" : what}: http ${r.status}${reason ? ` ${reason}` : ""}`);
}

const get = (fetcher: Fetcher, token: string, url: string) => fetcher(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
const num = (v: unknown): number | undefined => (typeof v === "string" || typeof v === "number") && Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : undefined;

/**
 * The most viewed videos of one query published after `publishedAfter` (ISO time): `search.list` for the ids, then
 * `videos.list` for the numbers. A video without a view count, a publish time or a real length (a live stream, an upcoming
 * premiere) is left out. Throws on a refused call (`YOUTUBE_QUOTA…` for the daily quota, `YOUTUBE_SEARCH…` otherwise).
 */
export async function searchTop(fetcher: Fetcher, token: string, query: string, publishedAfter: string, now: Date = new Date()): Promise<NicheVideo[]> {
  const search = new URLSearchParams({ part: "snippet", type: "video", order: "viewCount", maxResults: String(SEARCH_MAX_RESULTS), relevanceLanguage: "en", publishedAfter, q: query });
  const sr = await get(fetcher, token, `${DATA_API}/search?${search.toString()}`);
  if (!sr.ok) throw await apiFailure(sr, "YOUTUBE_SEARCH");
  const found = ((await sr.json()) as { items?: { id?: { videoId?: unknown } }[] }).items ?? [];
  const ids = [...new Set(found.map((i) => i.id?.videoId).filter((x): x is string => typeof x === "string" && x !== ""))];
  if (!ids.length) return [];
  const details = new URLSearchParams({ part: "statistics,contentDetails,snippet", id: ids.join(","), maxResults: String(SEARCH_MAX_RESULTS) });
  const vr = await get(fetcher, token, `${DATA_API}/videos?${details.toString()}`);
  if (!vr.ok) throw await apiFailure(vr, "YOUTUBE_VIDEOS");
  const items = ((await vr.json()) as { items?: { id?: unknown; snippet?: Record<string, unknown>; statistics?: Record<string, unknown>; contentDetails?: Record<string, unknown> }[] }).items ?? [];
  const out: NicheVideo[] = [];
  for (const it of items) {
    const views = num(it.statistics?.viewCount);
    const durationS = typeof it.contentDetails?.duration === "string" ? parseIsoDuration(it.contentDetails.duration) : undefined;
    const publishedAt = it.snippet?.publishedAt;
    const title = it.snippet?.title;
    if (typeof it.id !== "string" || views === undefined || !durationS || durationS <= 0 || typeof publishedAt !== "string" || !Number.isFinite(Date.parse(publishedAt)) || typeof title !== "string") continue;
    const likes = num(it.statistics?.likeCount);
    const comments = num(it.statistics?.commentCount);
    out.push({
      id: it.id,
      title,
      channel: typeof it.snippet?.channelTitle === "string" ? it.snippet.channelTitle : "",
      publishedAt,
      views,
      ...(likes !== undefined ? { likes } : {}),
      ...(comments !== undefined ? { comments } : {}),
      durationS,
      isShort: durationS <= SHORT_MAX_S,
      viewsPerHour: viewsPerHour(views, publishedAt, now),
    });
  }
  return out;
}

export interface ScoutResult {
  /** Each category with every video its queries found (not yet ranked). */
  readonly found: readonly { readonly categoryId: string; readonly videos: readonly NicheVideo[] }[];
  readonly quotaUnits: number;
  /** Turkish lines about the queries that failed. */
  readonly notes: readonly string[];
}

/**
 * Runs every category's queries. A failed query is noted and the others go on; the daily quota running out ends the
 * searching (the rest could not answer either). A dead refresh token is not caught here: `getToken` throws
 * `YOUTUBE_RECONNECT…` and the caller says so (`runNicheScout`).
 */
export async function scoutNiche(d: {
  readonly fetcher: Fetcher;
  readonly getToken: () => Promise<string>;
  readonly queries: Readonly<Record<string, readonly string[]>>;
  readonly now: Date;
  readonly log?: (line: string) => void;
}): Promise<ScoutResult> {
  const publishedAfter = new Date(d.now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const found: { categoryId: string; videos: NicheVideo[] }[] = [];
  const notes: string[] = [];
  let quotaUnits = 0;
  let stopped = false;
  for (const [categoryId, queries] of Object.entries(d.queries)) {
    const videos: NicheVideo[] = [];
    for (const query of queries) {
      if (stopped) break;
      const token = await d.getToken();
      quotaUnits += SEARCH_UNITS;
      try {
        const hits = await searchTop(d.fetcher, token, query, publishedAfter, d.now);
        quotaUnits += hits.length ? VIDEOS_UNITS : 0;
        videos.push(...hits);
        d.log?.(`  ${categoryId} "${query}": ${hits.length} video`);
      } catch (e) {
        const message = (e as Error).message.slice(0, 160);
        notes.push(`${categoryId} "${query}" araması başarısız: ${message}`);
        if (message.startsWith("YOUTUBE_QUOTA")) {
          notes.push("YouTube günlük kotası doldu; kalan aramalar yarına kaldı");
          stopped = true;
        }
      }
    }
    found.push({ categoryId, videos });
  }
  return { found, quotaUnits, notes };
}

/** What the channel analyst wrote about the owner's own videos (the headings of its weekly report), when it has one. */
export async function ownChannelLines(workRoot: string, max = 4): Promise<string[] | undefined> {
  const file = path.join(workRoot, "_kutuphane", "kanal", "analiz-raporu.md");
  if (!existsSync(file)) return undefined;
  const lines = (await fs.readFile(file, "utf8")).split(/\r?\n/).filter((l) => /^## \d+\./.test(l)).map((l) => l.replace(/^## /, "").trim().slice(0, 200));
  return lines.length ? lines.slice(0, max) : undefined;
}

export interface NicheScoutRun {
  /** False only when nothing was done and nothing written (an order runs or waits). */
  readonly ran: boolean;
  readonly report?: NicheReport;
  /** One Turkish line for the cycle's log. */
  readonly summary: string;
}

/**
 * One daily run: search, rank, measure, ask the local model for topics, write the report. Never throws for a YouTube or
 * model problem (the report then carries `skipped` or `notes`); a dead connection is `RECONNECT_NOTICE` in `skipped`.
 * Nothing runs while an order runs or waits (nothing is written either, so the watcher asks again). Ideas are asked only
 * when `ideate` is given and the card is readable and under IDEAS_MAX_C; otherwise the report has videos and patterns, no ideas,
 * and a note saying why.
 */
export async function runNicheScout(d: {
  readonly workRoot: string;
  readonly contentRoot: string;
  readonly settings: YoutubeSettings;
  readonly fetcher: Fetcher;
  /** Asks the local model one prompt and returns its parsed JSON answer (undefined when it had none). */
  readonly ideate?: (prompt: string) => Promise<unknown>;
  readonly gpuTempC?: number;
  readonly ordersRunning?: boolean;
  readonly now?: Date;
  readonly log?: (line: string) => void;
}): Promise<NicheScoutRun> {
  const now = d.now ?? new Date();
  if (d.ordersRunning) return { ran: false, summary: "bir V3 siparişi çalışıyor ya da bekliyor; niş raporu sipariş bitince yazılır" };
  const date = localDateOf(now);
  const ownChannel = await ownChannelLines(d.workRoot);
  const base = { date, generatedAt: now.toISOString(), ...(ownChannel ? { ownChannel } : {}) };
  const finish = async (report: NicheReport, summary: string): Promise<NicheScoutRun> => {
    await writeNicheReport(d.workRoot, report);
    return { ran: true, report, summary };
  };

  let scouted: ScoutResult;
  try {
    const token = await loadToken(d.settings);
    if (!token) return finish({ ...base, categories: [], skipped: "YouTube bağlı değil — `npx tsx scripts/v3/youtube.ts baglan`" }, "YouTube bağlı değil; niş raporu veri olmadan yazıldı");
    const getToken = tokenSource(d.fetcher, await loadClient(d.settings), token);
    scouted = await scoutNiche({ fetcher: d.fetcher, getToken, queries: nicheQueries(d.contentRoot, dayIndexOf(date)), now, ...(d.log ? { log: d.log } : {}) });
  } catch (e) {
    const skipped = isReconnectError(e) ? RECONNECT_NOTICE : `YouTube okunamadı: ${(e as Error).message.slice(0, 200)}`;
    return finish({ ...base, categories: [], skipped }, skipped);
  }

  const notes: string[] = [...scouted.notes];
  const tops = scouted.found.map((f) => ({ categoryId: f.categoryId, top: rankTop(f.videos, TOP_N) }));
  const total = tops.reduce((n, t) => n + t.top.length, 0);
  if (!total) {
    const skipped = notes.length ? `arama sonuç vermedi: ${notes[0]}` : `son ${WINDOW_DAYS} günde sonuç bulunamadı`;
    return finish({ ...base, categories: [], skipped, ...(notes.length ? { notes } : {}), quotaUnits: scouted.quotaUnits }, skipped);
  }

  const warm = d.gpuTempC === undefined || !Number.isFinite(d.gpuTempC) || d.gpuTempC >= IDEAS_MAX_C;
  if (!d.ideate) notes.push("konu fikri sorulmadı (model verilmedi)");
  else if (warm) notes.push(d.gpuTempC === undefined || !Number.isFinite(d.gpuTempC) ? "ekran kartı sıcaklığı okunamadı; konu fikirleri sorulmadı" : `ekran kartı ${d.gpuTempC} °C (sınır ${IDEAS_MAX_C}); konu fikirleri sorulmadı, videolar ve örüntüler yazıldı`);
  let modelFailed = false;
  const categories: NicheCategory[] = [];
  for (const { categoryId, top } of tops) {
    const patterns = nichePatterns(top);
    let ideas: NicheCategory["ideas"] = [];
    if (d.ideate && !warm && top.length && !modelFailed) {
      try {
        const answer = await d.ideate(nicheIdeaPrompt(categoryId, top, patterns, loadRecipe(d.contentRoot, categoryId)));
        ideas = parseNicheIdeas(answer, d.contentRoot, top);
        const dropped = ideaCandidates(answer).length - ideas.length;
        if (dropped > 0) notes.push(`${categoryId}: ${dropped} fikir elendi (kısa, kopya, başka kanal adı ya da reklam riski)`);
      } catch (e) {
        modelFailed = true;
        notes.push(`${categoryId}: konu fikri alınamadı (${(e as Error).message.slice(0, 120)}); kalan kategorilerde sorulmadı`);
      }
    }
    categories.push({ categoryId, top, patterns, ideas });
  }
  const ideaCount = categories.reduce((n, c) => n + c.ideas.length, 0);
  const report: NicheReport = { ...base, categories, ...(notes.length ? { notes } : {}), quotaUnits: scouted.quotaUnits };
  return finish(report, `niş raporu ${date}: ${categories.length} kategori, ${total} video, ${ideaCount} konu fikri, ${scouted.quotaUnits} kota birimi${notes.length ? ` (${notes.length} not)` : ""}`);
}
