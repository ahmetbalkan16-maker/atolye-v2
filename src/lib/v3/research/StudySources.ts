import type { StudyBrainId, StudyRecord } from "../council/BrainWebStudy";

/**
 * Extra key-free sources for the brains' web study (owner, 4 Dec 2026: "saatte 2 beyin ve yeni kaynaklar olarak yap
 * genişlet, sistem kendini geliştirsin daha iyi videolar üretelim"). The shared AYAS search (Wikipedia, GitHub,
 * HuggingFace, arXiv, Hacker News) has little on the craft of editing, comedy, sound or costume; the practitioners'
 * own communities do:
 * - Stack Exchange (api.stackexchange.com, no key, 300 requests a day per address): each brain asks the one community of
 *   its field the query picks — video production, film, writing, sound design, music, history, graphic design, and
 *   Stack Overflow for the developer brain. One request per query keeps a day of study (48 runs × 3) under the limit.
 * - Medium's public tag feed (RSS) for the production brains, dev.to's public article API for the developer brain.
 * Reddit refuses key-free clients (403, checked 4 Dec 2026) and is not used. Every source is fetched through `fetchText`
 * (injected; the watcher passes real HTTP), a failing source gives no records and never fails the query on its own.
 */

/** The Stack Exchange communities of each brain's field (API `site` names). */
export const STACK_SITES: Readonly<Record<StudyBrainId, readonly string[]>> = {
  kurgu: ["video", "movies", "writers"],
  arastirma: ["history"],
  mizah: ["writers", "movies"],
  kalite: ["video", "graphicdesign"],
  kostum: ["history", "graphicdesign"],
  ses: ["sound", "music"],
  ortam: ["history", "gis", "sound"],
  gelistirici: ["stackoverflow"],
};

export const STACK_PAGE = 4;
export const MEDIUM_ITEMS = 3;
export const DEVTO_ITEMS = 3;
const TEXT_CHARS = 1500;

export type FetchText = (url: string) => Promise<{ readonly status: number; readonly text: string }>;

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
/** HTML to plain text: tags dropped, the common entities and numeric ones decoded, whitespace folded. */
export function plainText(html: string): string {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+|#39);/gi, (m, e: string) => ENTITIES[e.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

/** The community a query asks: the same query always the same one, the brain's queries spread over its communities. */
export function stackSiteFor(brain: StudyBrainId, query: string): string {
  const sites = STACK_SITES[brain];
  let h = 0;
  for (const ch of query) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return sites[h % sites.length]!;
}

const stackHost = (site: string) => (site === "stackoverflow" ? "stackoverflow.com" : `${site}.stackexchange.com`);

export function stackUrl(site: string, query: string): string {
  return `https://api.stackexchange.com/2.3/search/excerpts?order=desc&sort=relevance&q=${encodeURIComponent(query)}&site=${encodeURIComponent(site)}&pagesize=${STACK_PAGE}`;
}

/** Stack Exchange `search/excerpts` JSON → records (a question or an answer each, with its own link and body). */
export function parseStack(site: string, json: unknown): StudyRecord[] {
  const items = (json as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  const out: StudyRecord[] = [];
  for (const it of items as Record<string, unknown>[]) {
    const answer = it.item_type === "answer" && typeof it.answer_id === "number";
    const id = answer ? it.answer_id : it.question_id;
    if (typeof id !== "number" || typeof it.title !== "string") continue;
    const text = plainText(String(it.body ?? it.excerpt ?? ""));
    if (text.length < 40) continue;
    out.push({ title: plainText(it.title), url: `https://${stackHost(site)}/${answer ? "a" : "q"}/${id}`, text: text.slice(0, TEXT_CHARS) });
  }
  return out;
}

/** The Medium tag a query is: "sound design" → "sound-design". */
export const mediumTag = (query: string) => query.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Medium's tag RSS → records (title, the article link without tracking, the article text). */
export function parseMediumFeed(xml: string): StudyRecord[] {
  const out: StudyRecord[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = m[1]!;
    const title = plainText(/<title>([\s\S]*?)<\/title>/.exec(item)?.[1] ?? "");
    const link = plainText(/<link>([\s\S]*?)<\/link>/.exec(item)?.[1] ?? "").split("?")[0]!;
    const body = plainText(/<content:encoded>([\s\S]*?)<\/content:encoded>/.exec(item)?.[1] ?? /<description>([\s\S]*?)<\/description>/.exec(item)?.[1] ?? "");
    if (!title || !/^https:\/\//.test(link) || body.length < 40) continue;
    out.push({ title, url: link, text: body.slice(0, TEXT_CHARS) });
    if (out.length >= MEDIUM_ITEMS) break;
  }
  return out;
}

/** The dev.to tag a query is (tags are letters and digits only): "Node.js performance" → "nodejsperformance" is no tag, so the first word. */
export const devtoTag = (query: string) => (query.toLowerCase().split(/\s+/)[0] ?? "").replace(/[^a-z0-9]/g, "");

/** dev.to `/api/articles` JSON → records (title, the article's page, its description and tags). */
export function parseDevto(json: unknown): StudyRecord[] {
  if (!Array.isArray(json)) return [];
  const out: StudyRecord[] = [];
  for (const a of json as Record<string, unknown>[]) {
    if (typeof a.title !== "string" || typeof a.url !== "string" || !/^https:\/\/dev\.to\//.test(a.url)) continue;
    const tags = Array.isArray(a.tag_list) ? (a.tag_list as unknown[]).join(", ") : typeof a.tag_list === "string" ? a.tag_list : "";
    const text = plainText(`${a.description ?? ""} ${tags ? `Tags: ${tags}.` : ""}`);
    out.push({ title: a.title, url: a.url, text: text.slice(0, TEXT_CHARS) });
    if (out.length >= DEVTO_ITEMS) break;
  }
  return out;
}

async function json(fetchText: FetchText, url: string): Promise<unknown> {
  const r = await fetchText(url);
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  return JSON.parse(r.text) as unknown;
}

/**
 * The extra records of one query: the brain's Stack Exchange community, plus Medium (production brains) or dev.to (the
 * developer brain). `failures` names the sources that failed (for the study's log); the records of the others stay.
 */
export async function extraStudyRecords(brain: StudyBrainId, query: string, fetchText: FetchText): Promise<{ readonly records: StudyRecord[]; readonly failures: string[] }> {
  const site = stackSiteFor(brain, query);
  const jobs: [string, () => Promise<StudyRecord[]>][] = [
    [`stackexchange:${site}`, async () => parseStack(site, await json(fetchText, stackUrl(site, query)))],
    brain === "gelistirici"
      ? ["dev.to", async () => (devtoTag(query) ? parseDevto(await json(fetchText, `https://dev.to/api/articles?tag=${encodeURIComponent(devtoTag(query))}&per_page=${DEVTO_ITEMS * 2}&top=365`)) : [])]
      : ["medium", async () => {
          const tag = mediumTag(query);
          if (!tag) return [];
          const r = await fetchText(`https://medium.com/feed/tag/${tag}`);
          if (r.status === 404) return [];
          if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
          return parseMediumFeed(r.text);
        }],
  ];
  const settled = await Promise.allSettled(jobs.map(([, run]) => run()));
  const records: StudyRecord[] = [];
  const failures: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") records.push(...s.value);
    else failures.push(`${jobs[i]![0]}: ${(s.reason as Error).message.slice(0, 60)}`);
  });
  return { records, failures };
}

/** Real HTTP for the watcher: a generic client name, 20 s per request, the body as text. */
export const httpFetchText: FetchText = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": "AtolyeStudy/1.0", Accept: "application/json, application/rss+xml, text/xml;q=0.9, */*;q=0.5" }, signal: AbortSignal.timeout(20_000) });
  return { status: r.status, text: await r.text() };
};
