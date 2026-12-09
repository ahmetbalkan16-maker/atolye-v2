import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { type CreditRecord, judgeLicense } from "./LicenseFilter";
import { restorePicture, type RestorePlan } from "./PictureRestore";

/**
 * Wikimedia Commons search with license metadata (extmetadata). Responses are cached on disk; images are
 * downloaded once and kept as local assets (never hotlinked). Only whitelisted licenses are returned.
 */
const API = "https://commons.wikimedia.org/w/api.php";
export const USER_AGENT = "AtolyeV3/0.1 (personal documentary studio; local tool)";

/**
 * The User-Agent for one request. Wikimedia's User-Agent policy asks a client for a way to reach its operator, and
 * clients without one are throttled first (Gallipoli, 10 Nov 2026: the visual step took 6734 s, most of it 429
 * waits). The owner approved sending a contact on 11 Nov 2026 ("onaylıyorum"); it is read from
 * ATOLYE_V3_WIKIMEDIA_CONTACT (the git-ignored .env.v3.local, never the repo) and goes only to Wikimedia's own hosts.
 */
export function userAgentFor(url: string, env: Readonly<Record<string, string | undefined>> = process.env): string {
  const contact = env.ATOLYE_V3_WIKIMEDIA_CONTACT?.replace(/[()\r\n;]+/g, " ").replace(/\s+/g, " ").trim();
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return USER_AGENT;
  }
  // OpenStreetMap's own Nominatim and the main Overpass servers (the close maps' coasts, walls and castles) get the same
  // contact only with the owner's separate yes, ATOLYE_V3_OSM_CONTACT=1: the approval of 11 Nov 2026 named Wikimedia.
  const osm = env.ATOLYE_V3_OSM_CONTACT === "1" && /^(nominatim\.openstreetmap\.org|overpass-api\.de|overpass-api\.openhistoricalmap\.org)$/.test(host);
  return contact && (osm || /(^|\.)(wikimedia|wikipedia|wikidata)\.org$/.test(host)) ? `AtolyeV3/0.1 (personal documentary studio; ${contact})` : USER_AGENT;
}

/**
 * The metadata asked of every file. NonFree marks a Wikipedia's fair-use upload; License and Copyrighted are the
 * machine-readable fields a local Wikipedia file must show before it is taken (see commonsByTitles).
 */
export const EXTMETADATA = "LicenseShortName|UsageTerms|Artist|Credit|AttributionRequired|LicenseUrl|ObjectName|ImageDescription|DateTimeOriginal|NonFree|Restrictions|License|Copyrighted";

export interface CommonsCandidate {
  readonly title: string;
  /** Where it was found: a Wikipedia article about the subject, a Commons search, or a museum collection. */
  readonly source?: "wikipedia" | "commons" | "met" | "openverse" | "aic" | "cleveland" | "europeana" | "nasa" | "chronicling" | "loc-maps";
  /** The institution an Openverse result really comes from ("Smithsonian Institution"), for its on-screen caption. */
  readonly provider?: string;
  /** Found as the subject's own (its Commons category, a Wikidata work depicting it, its article in another language). */
  readonly subject?: boolean;
  /** Year the image was made, when the metadata says (a 2013 photo of a 1452 fortress is not a period image). */
  readonly year?: number;
  readonly url: string;
  /** Standard-size rendition (Commons refuses arbitrary thumbnail widths). */
  readonly downloadUrl: string;
  /** A small standard rendition (960 px) for judging a candidate before downloading it in full. */
  readonly previewUrl: string;
  /** Commons description and date, plain text (for judging relevance). */
  readonly description: string;
  readonly width: number;
  readonly height: number;
  readonly mime: string;
  readonly descriptionUrl: string;
  readonly credit: Omit<CreditRecord, "assetId" | "kind" | "sha256">;
}

interface ImageInfo {
  url: string;
  thumburl?: string;
  width: number;
  height: number;
  mime: string;
  descriptionurl: string;
  extmetadata?: Record<string, { value?: string }>;
}

/** Commons' {{Unknown|author}} template repeats its text in a hidden span ("Unknown author<span style="display:
 *  none;">Unknown author</span>") — hidden elements are dropped before the tags, or the credit reads the name twice. */
const HIDDEN_ELEMENT = /<(\w+)\b[^>]*\bstyle\s*=\s*["'][^"']*display\s*:\s*none[^"']*["'][^>]*>[\s\S]*?<\/\1\s*>/gi;
export const stripHtml = (s: string | undefined) =>
  (s ?? "").replace(HIDDEN_ELEMENT, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/**
 * A JSON answer cached for a day. `timeoutMs` (absent: no limit, as for every older source) bounds the request, so a
 * source that hangs (a Cloudflare challenge page, a dead host) fails soft instead of holding the visual step.
 */
export async function cachedJson(cacheDir: string, url: string, timeoutMs?: number): Promise<unknown> {
  const key = createHash("sha256").update(url).digest("hex").slice(0, 24);
  const file = path.join(cacheDir, `${key}.json`);
  if (existsSync(file)) {
    const stat = await fs.stat(file);
    if (Date.now() - stat.mtimeMs < 24 * 3600_000) return JSON.parse(await fs.readFile(file, "utf8"));
  }
  const res = await politeFetch(url, 5, timeoutMs);
  if (!res.ok) throw new Error(`COMMONS_HTTP_${res.status}`);
  const json = await res.json();
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(file, JSON.stringify(json));
  return json;
}

/**
 * GET with Wikimedia's manners: our User-Agent, and on 429/503 (rate limit, the Rubicon run hit it while judging
 * dozens of previews) a wait — Retry-After when given, else 2, 4, 8, 16 s — before up to four more tries.
 */
let lastWikimedia = 0;

export async function politeFetch(url: string, tries = 5, timeoutMs?: number): Promise<Response> {
  for (let i = 0; ; i++) {
    // At most one request a second to Wikimedia (its thumbnail servers rate-limit bursts). Each call books its own
    // second before it waits: the portrait search fetches eight previews at once, and when every call read the same
    // last time they all went together (Waterloo, 6 Nov 2026: four of Napoleon's eight portraits lost to 429s).
    if (/wikimedia\.org|wikipedia\.org/.test(url)) {
      const slot = Math.max(Date.now(), lastWikimedia + 1_000);
      lastWikimedia = slot;
      const wait = slot - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    // The Art Institute of Chicago answers its image server only with its own header (403 without it, 21 Oct 2026).
    const res = await fetch(url, { headers: { "User-Agent": userAgentFor(url), ...(/(^|\.)artic\.edu$/.test(new URL(url).hostname) ? { "AIC-User-Agent": USER_AGENT } : {}) }, ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) });
    if ((res.status !== 429 && res.status !== 503) || i >= tries - 1) return res;
    const after = Number(res.headers.get("retry-after"));
    const pause = Number.isFinite(after) && after > 0 ? Math.min(after, 60) * 1000 : 2000 * 2 ** i;
    // A rate limit holds every Wikimedia call, not only this one: the queued ones kept going a second apart into it
    // (Waterloo, 6 Nov 2026: Wellington's six and Blücher's four previews lost while single requests passed minutes later).
    if (/wikimedia\.org|wikipedia\.org/.test(url)) lastWikimedia = Math.max(lastWikimedia, Date.now() + pause);
    await new Promise((r) => setTimeout(r, pause));
  }
}

/**
 * Artwork titles often carry Wikidata QuickStatements (`title QS:P1476,en:"The Sultan Mehmet II" label QS:…`):
 * the English title is kept, the machinery dropped. A multilingual name flattened to text without them (Maccari's
 * painting came out as `Italian: Cicerone denuncia CatilinaCicero Denounces Catilinetitle denuncia…` on screen) gives
 * way to the file's own name.
 */
export function cleanObjectName(raw: string, fileTitle = ""): string {
  const fromFile = fileTitle.replace(/^File:/, "").replace(/\.(jpe?g|png|tiff?|gif|webp)$/i, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  let t = raw;
  if (/QS:/.test(t)) {
    // English as `title QS:P1476,en:"…"` or as a label `label QS:Len,"…"`.
    const en = /(?:\ben:|QS:Len,)"([^"]+)"/.exec(t);
    if (en) return en[1]!.replace(/\s+/g, " ").trim();
    t = t.replace(/\b(?:title|label)?\s*QS:[^,\s]*,(?:[a-z-]+:)?"[^"]*"/g, "").replace(/\b(?:title|label)?\s*QS:\S+/g, "");
  }
  t = t.replace(/\s+/g, " ").trim();
  if (fromFile && (!t || /"|[a-z](title|label)\b|^[A-Z][a-z]+: /.test(t))) return fromFile;
  return t;
}

/** First plausible year (1000–2099, or a three-digit one) in a metadata date such as "circa 1838" or "2013-09-21". */
export function yearOf(text: string | undefined): number | undefined {
  const m = /\b(1\d{3}|20\d{2}|[1-9]\d{2})\b/.exec(text ?? "");
  return m ? Number(m[1]) : undefined;
}

function toCandidate(title: string, info: ImageInfo, source: CommonsCandidate["source"] = "commons"): CommonsCandidate | undefined {
  const m = info.extmetadata ?? {};
  if (/^true$/i.test(stripHtml(m.NonFree?.value))) return undefined;
  const verdict = judgeLicense(stripHtml(m.LicenseShortName?.value), stripHtml(m.UsageTerms?.value));
  if (!verdict.ok) return undefined;
  const restrictions = stripHtml(m.Restrictions?.value);
  const year = yearOf(stripHtml(m.DateTimeOriginal?.value));
  return {
    title,
    source,
    ...(year ? { year } : {}),
    url: info.url,
    downloadUrl: info.thumburl ?? info.url,
    // 500 is one of Commons' standard thumbnail steps, enough for the vision judge, and the most often pre-rendered (the
    // 960 step hit the rate limit on long judging runs); an original smaller than the requested width has no thumb.
    previewUrl: info.thumburl ? info.thumburl.replace(/\/\d+px-/, "/500px-") : info.url,
    description: [stripHtml(m.ImageDescription?.value), stripHtml(m.DateTimeOriginal?.value)].filter(Boolean).join(" · ").slice(0, 400),
    width: info.width,
    height: info.height,
    mime: info.mime,
    descriptionUrl: info.descriptionurl,
    credit: {
      title: cleanObjectName(stripHtml(m.ObjectName?.value), title) || title.replace(/^File:/, ""),
      author: stripHtml(m.Artist?.value) || stripHtml(m.Credit?.value) || "Wikimedia Commons",
      license: stripHtml(m.LicenseShortName?.value) || verdict.family,
      ...(m.LicenseUrl?.value ? { licenseUrl: stripHtml(m.LicenseUrl.value) } : {}),
      sourceUrl: info.descriptionurl,
      attributionRequired: verdict.attributionRequired || m.AttributionRequired?.value === "true",
      // Non-copyright restrictions (trademark, personality rights, insignia) are kept with the credit for the reader.
      ...(restrictions ? { note: `kısıtlama: ${restrictions.slice(0, 120)}` } : {}),
    },
  };
}

/** Full-text file search; keeps raster images at least `minWidth` wide with a whitelisted license. */
export async function searchCommons(cacheDir: string, query: string, opts: { minWidth?: number; limit?: number; landscape?: boolean } = {}): Promise<CommonsCandidate[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `filetype:bitmap ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(opts.limit ?? 30),
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiextmetadatafilter: EXTMETADATA,
    iiurlwidth: "3840",
  });
  const json = (await cachedJson(cacheDir, `${API}?${params}`)) as { query?: { pages?: Record<string, { title: string; index?: number; imageinfo?: ImageInfo[] }> } };
  const out: { c: CommonsCandidate; rank: number }[] = [];
  for (const page of Object.values(json.query?.pages ?? {})) {
    const info = page.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|png)$/.test(info.mime)) continue;
    if (info.width < (opts.minWidth ?? 1600)) continue;
    if (opts.landscape !== false && info.width < info.height * 1.15) continue;
    const c = toCandidate(page.title, info);
    if (c) out.push({ c, rank: page.index ?? out.length });
  }
  // Commons' relevance order (pages arrive keyed by id): the first candidates are the ones worth judging.
  return out.sort((a, b) => a.rank - b.rank).map((x) => x.c);
}

/** The largest archive film downloaded (bytes): a newsreel reel is tens of MB; a whole feature film is not needed. */
export const MAX_FILM_BYTES = 400 * 1024 * 1024;

/**
 * Free archive film on Commons (owner, 23 Oct 2026, after DFT Tarih's Çanakkale: real 1915 footage; no copyrighted
 * archive such as Pathé): videos in the public domain, CC0 or CC BY — mostly newsreels and the US National
 * Archives' uploads. `previewUrl` is a still from the film for the judge; `downloadUrl` the film itself.
 */
export async function searchCommonsVideos(cacheDir: string, query: string, limit = 20): Promise<CommonsCandidate[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `filetype:video ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(limit),
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiextmetadatafilter: EXTMETADATA,
    iiurlwidth: "960",
  });
  const json = (await cachedJson(cacheDir, `${API}?${params}`)) as { query?: { pages?: Record<string, { title: string; index?: number; imageinfo?: (ImageInfo & { size?: number })[] }> } };
  const out: { c: CommonsCandidate; rank: number }[] = [];
  for (const page of Object.values(json.query?.pages ?? {})) {
    const info = page.imageinfo?.[0];
    if (!info || !/^(video\/|application\/ogg)/.test(info.mime) || !info.thumburl) continue;
    if ((info.size ?? 0) > MAX_FILM_BYTES || info.width < 320) continue;
    const c = toCandidate(page.title, info);
    // Share-alike film is left out: a whole clip in the video could put the video under BY-SA (the owner's caution with
    // ready-made BY-SA maps, 23 Oct 2026); public domain, CC0 and CC BY only.
    const m = info.extmetadata ?? {};
    const licence = judgeLicense(stripHtml(m.LicenseShortName?.value), stripHtml(m.UsageTerms?.value));
    if (c && licence.ok && licence.family !== "CC-BY-SA") out.push({ c: { ...c, downloadUrl: info.url, previewUrl: info.thumburl }, rank: page.index ?? out.length });
  }
  return out.sort((a, b) => a.rank - b.rank).map((x) => x.c);
}

/** One file by its exact title ("File:…"), or undefined when missing or not freely licensed. */
export async function commonsByTitle(cacheDir: string, title: string): Promise<CommonsCandidate | undefined> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    titles: title,
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiextmetadatafilter: EXTMETADATA,
    iiurlwidth: "3840",
  });
  const json = (await cachedJson(cacheDir, `${API}?${params}`)) as { query?: { pages?: Record<string, { title: string; imageinfo?: ImageInfo[] }> } };
  const page = Object.values(json.query?.pages ?? {})[0];
  const info = page?.imageinfo?.[0];
  return page && info ? toCandidate(page.title, info) : undefined;
}

/**
 * Several files by exact title (≤ 50, any order kept), skipping missing and non-free ones. `api` another wiki's
 * (a Wikipedia's own uploads): there only its local files count — a shared one is Commons' and was judged there.
 */
export async function commonsByTitles(cacheDir: string, titles: readonly string[], source: CommonsCandidate["source"] = "commons", api = API): Promise<CommonsCandidate[]> {
  if (!titles.length) return [];
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    titles: titles.slice(0, 50).join("|"),
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiextmetadatafilter: EXTMETADATA,
    iiurlwidth: "3840",
  });
  const json = (await cachedJson(cacheDir, `${api}?${params}`)) as {
    query?: { normalized?: { from: string; to: string }[]; pages?: Record<string, { title: string; imagerepository?: string; imageinfo?: ImageInfo[] }> };
  };
  const byTitle = new Map(Object.values(json.query?.pages ?? {}).map((p) => [p.title, p]));
  const norm = new Map((json.query?.normalized ?? []).map((n) => [n.from, n.to]));
  const out: CommonsCandidate[] = [];
  for (const t of titles.slice(0, 50)) {
    const page = byTitle.get(norm.get(t) ?? t);
    const info = page?.imageinfo?.[0];
    if (!page || !info || !/^image\/(jpeg|png)$/.test(info.mime)) continue;
    if (api !== API && (page.imagerepository !== "local" || !freeLocalFile(info))) continue;
    const c = toCandidate(page.title, info, source);
    if (c) out.push(c);
  }
  return out;
}

/**
 * A Wikipedia's own upload (not on Commons) is taken only when clearly free: public domain or CC0 by its short name AND
 * by a machine-readable field (License "pd…"/"cc0", or Copyrighted "False"), never NonFree. Files kept off Commons are
 * mostly fair use or free in the United States only; a CC BY one would be on Commons.
 */
export function freeLocalFile(info: Pick<ImageInfo, "extmetadata">): boolean {
  const m = info.extmetadata ?? {};
  if (/^true$/i.test(stripHtml(m.NonFree?.value))) return false;
  const v = judgeLicense(stripHtml(m.LicenseShortName?.value), stripHtml(m.UsageTerms?.value));
  if (!v.ok || (v.family !== "PD" && v.family !== "CC0")) return false;
  return /^(pd|cc0)/i.test(stripHtml(m.License?.value)) || /^false$/i.test(stripHtml(m.Copyrighted?.value));
}

/** A file title as MediaWiki compares it ("File:Lloyd_mathews.JPG" is "File:Lloyd mathews.JPG"). */
const titleKey = (t: string) => t.replace(/_/g, " ").trim().toLowerCase();

/**
 * Files a Wikipedia article names: from Commons, then the ones uploaded to that Wikipedia itself, which Commons does not
 * have. "Lloyd mathews.JPG" — the only portrait of Zanzibar's army commander, the lead image of his article, PD-US — is
 * such a local en.wikipedia file: the Zanzibar Short of 3 Nov 2026 asked only Commons, found nothing and drew him from a
 * description. The licence check is the same for both; a local file must also pass freeLocalFile (12 Nov 2026).
 */
export async function wikiFilesByTitles(cacheDir: string, titles: readonly string[], lang = "en", source: CommonsCandidate["source"] = "wikipedia"): Promise<CommonsCandidate[]> {
  const fromCommons = await commonsByTitles(cacheDir, titles, source);
  const have = new Set(fromCommons.map((c) => titleKey(c.title)));
  const rest = titles.filter((t) => !have.has(titleKey(t)));
  if (!rest.length) return fromCommons;
  const local = await commonsByTitles(cacheDir, rest, source, `https://${lang}.wikipedia.org/w/api.php`).catch(() => [] as CommonsCandidate[]);
  if (!local.length) return fromCommons;
  // The article's own order (its lead picture first).
  const at = (c: CommonsCandidate) => titles.findIndex((t) => titleKey(t) === titleKey(c.title));
  return [...fromCommons, ...local].sort((a, b) => at(a) - at(b));
}

/** Outputs the restorer may rewrite: still pictures only (video, animation and scientific formats stay as downloaded). */
const STILL_FILE = /\.(jpe?g|png)$/i;

/**
 * Downloads a candidate (standard rendition, at most 3840 px wide) as a local asset with its credit. A still picture whose
 * tones are faded is restored on the way in (see PictureRestore; `opts.restore: false` downloads it as published). The
 * cache keeps the original bytes, so a later run restores from the same download rather than from a twice-stretched one.
 */
export async function downloadCommons(c: CommonsCandidate, outFile: string, cacheDir?: string, opts: { readonly restore?: boolean } = {}): Promise<CreditRecord> {
  // A picture downloaded once is kept by its address: a later run never loses it to the network (the 21 Oct Rubicon run
  // lost Boulanger's painting, chosen in every earlier run, to a "fetch failed" on the shared line).
  const kept = cacheDir ? path.join(cacheDir, "indirilen", `${createHash("sha256").update(c.downloadUrl).digest("hex").slice(0, 24)}${path.extname(new URL(c.downloadUrl).pathname) || ".jpg"}`) : undefined;
  let buf: Buffer | undefined = kept && existsSync(kept) ? await fs.readFile(kept) : undefined;
  // The big rendition is generated on demand and is the first to be rate-limited: then a smaller standard step,
  // then the original file (the Rubicon run lost its chosen painting to a 429 on the 3840 px thumbnail). A network
  // error moves on to the next address too, and the whole list is tried once more after a pause.
  const urls = [...new Set([c.downloadUrl, c.downloadUrl.replace(/\/3840px-/, "/1920px-"), c.url])];
  let last = "?";
  for (let round = 0; round < 2 && !buf; round++) {
    if (round > 0) await new Promise((r) => setTimeout(r, 5_000));
    for (const url of urls) {
      try {
        const res = await politeFetch(url);
        if (!res.ok) {
          last = String(res.status);
          continue;
        }
        buf = Buffer.from(await res.arrayBuffer());
        break;
      } catch (e) {
        last = (e as Error).message.slice(0, 60);
      }
    }
  }
  if (!buf) throw new Error(`COMMONS_DOWNLOAD_${last}`);
  if (kept && !existsSync(kept)) {
    await fs.mkdir(path.dirname(kept), { recursive: true });
    await fs.writeFile(kept, buf);
  }
  let delivered = buf;
  let plan: RestorePlan | undefined;
  if (opts.restore !== false && STILL_FILE.test(outFile)) {
    const restored = await restorePicture(buf);
    delivered = restored.buf;
    plan = restored.plan;
  }
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, delivered);
  // CC BY asks that a change be stated, so a restored still says so in its credit line (an existing note keeps its say).
  const note = plan ? (c.credit.note ? `${c.credit.note}; tones restored (levels/paper tint)` : "tones restored (levels/paper tint)") : c.credit.note;
  return { ...c.credit, ...(note ? { note } : {}), assetId: path.basename(outFile), kind: "image", sha256: createHash("sha256").update(buf).digest("hex") };
}

/** The candidate's small preview (for judging), downloaded once into the cache. */
export async function commonsPreview(cacheDir: string, c: CommonsCandidate): Promise<Buffer> {
  const file = path.join(cacheDir, "onizleme", `${createHash("sha256").update(c.previewUrl).digest("hex").slice(0, 24)}${path.extname(new URL(c.previewUrl).pathname) || ".jpg"}`);
  if (existsSync(file)) return fs.readFile(file);
  let last = "?";
  for (const url of previewUrls(c.previewUrl)) {
    const res = await politeFetch(url, 3).catch((e: Error) => ((last = e.message.slice(0, 40)), undefined));
    if (!res) continue;
    if (!res.ok) {
      last = String(res.status);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, buf);
    return buf;
  }
  throw new Error(`COMMONS_PREVIEW_${last}`);
}

/**
 * A preview's address, then the same picture at Commons' other standard widths: a thumbnail not yet rendered is the one
 * Wikimedia rate-limits (429), and a neighbouring width is often already cached (the Kosovo 1389 trial lost Bayezid's and
 * Lazar's portraits to 429s on the 500 px step). Other addresses (museums) are tried alone.
 */
export function previewUrls(url: string): string[] {
  if (!/\/\d+px-/.test(url)) return [url];
  return [...new Set([url, ...[330, 250, 960, 640].map((w) => url.replace(/\/\d+px-/, `/${w}px-`))])];
}
