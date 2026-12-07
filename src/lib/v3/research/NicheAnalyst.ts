import { adRisk } from "../orders/AdRisk";
import { loadRecipe, recipeIds, recipeYoutube } from "./CategoryRecipe";
import type { KategoriTarifi } from "./CategorySelector";
import type { NicheFormat, NicheIdea, NichePatterns, NicheVideo } from "./NicheTypes";
import { wordsOf } from "./TopicWords";

/**
 * The niche analyst's brain (owner, 4 Dec 2026: "Niş yapay zekâ istiyorum: güncel günlük rapor verecek; üstüne tıklayınca
 * şu anda en çok hangi videolar izleniyor, biz nasıl video yapalım, hangi konuda yapalım — görevi o olacak"): what to
 * search for per category, the facts measured on the videos found, the prompt that asks the local model for topics and the
 * checks an answer must pass. No network, no model, no process and no write: the recipes and the monetization word list
 * are read from content/v3 (read-only), and everything else is data in, data out. The search and the store are
 * `NicheScout` and `NicheReportStore`.
 */
export type { NicheCategory, NicheFormat, NicheIdea, NichePatterns, NicheReport, NicheVideo } from "./NicheTypes";

/** A video this long or shorter is a Short (owner's channel rule; YouTube's own limit is 3 minutes since Oct 2024). */
export const SHORT_MAX_S = 180;
/** Videos kept per category in the report. */
export const TOP_N = 10;
/** Ideas kept per category. */
export const MAX_IDEAS = 4;
/** search.list costs 100 quota units: two queries a category a day keeps seven categories at 1,400 of the 10,000 daily units. */
export const QUERIES_PER_CATEGORY = 2;
/** The report is written once a day after this local hour (owner, 4 Dec 2026). */
export const NICHE_START_HOUR = 7;
/** A model topic shorter than this or a reason shorter than this is not an idea. */
export const MIN_TOPIC_CHARS = 8;
export const MIN_WHY_CHARS = 20;

/** The local day (YYYY-MM-DD, the machine's clock) a report belongs to. */
export function localDateOf(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Days since 1970 of a YYYY-MM-DD date: the number the day's query choice rotates on. */
export function dayIndexOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.floor(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000);
}

/**
 * The watcher's daily decision (pure): whether to start `gelisim.ts dongu --yalniz nicheScout` now. Once a local day after
 * NICHE_START_HOUR, never while an order runs or waits, a failed run is retried after `retryMs` (30 min), and
 * `ATOLYE_V3_NIS=0` switches it off. `lastReportDate` is the date of the newest report on disk (a skipped report counts: the
 * next try is tomorrow, so a dead connection does not ask Google every half hour).
 */
export function nicheScoutDue(d: {
  readonly now: Date;
  readonly lastReportDate?: string;
  readonly ordersRunning: boolean;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly lastFailureAt?: number;
  readonly retryMs?: number;
}): boolean {
  if ((d.env ?? process.env).ATOLYE_V3_NIS === "0") return false;
  if (d.ordersRunning) return false;
  if (d.now.getHours() < NICHE_START_HOUR) return false;
  if (d.lastFailureAt !== undefined && d.now.getTime() - d.lastFailureAt < (d.retryMs ?? 30 * 60_000)) return false;
  return d.lastReportDate !== localDateOf(d.now);
}

/**
 * The search queries of each category: its recipe's own English `youtube.tagHints` (nothing is hard-coded here, so a new
 * recipe is searched the day it is added), QUERIES_PER_CATEGORY of them a day, the pair moving along the list with the day
 * so a week looks at most of the hints.
 */
export function nicheQueries(contentRoot: string, dayIndex: number): Readonly<Record<string, readonly string[]>> {
  const out: Record<string, readonly string[]> = {};
  for (const id of recipeIds(contentRoot)) {
    const hints = recipeYoutube(loadRecipe(contentRoot, id))?.tagHints ?? [];
    if (!hints.length) continue;
    const start = (((dayIndex * QUERIES_PER_CATEGORY) % hints.length) + hints.length) % hints.length;
    out[id] = [...new Set(Array.from({ length: Math.min(QUERIES_PER_CATEGORY, hints.length) }, (_, i) => hints[(start + i) % hints.length]!))];
  }
  return out;
}

/** Views per hour since publication; a video under an hour old counts as one hour so a fresh upload does not rank on a sliver of time. */
export function viewsPerHour(views: number, publishedAt: string, now: Date): number {
  const hours = Math.max(1, (now.getTime() - Date.parse(publishedAt)) / 3_600_000);
  return Math.round((views / hours) * 100) / 100;
}

/** The videos most watched now: one entry per id, most views per hour first (then most views), at most TOP_N. */
export function rankTop(videos: readonly NicheVideo[], n = TOP_N): NicheVideo[] {
  const byId = new Map<string, NicheVideo>();
  for (const v of videos) if (!byId.has(v.id)) byId.set(v.id, v);
  return [...byId.values()].sort((a, b) => b.viewsPerHour - a.viewsPerHour || b.views - a.views || a.id.localeCompare(b.id)).slice(0, n);
}

function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round(((s[mid - 1]! + s[mid]!) / 2) * 100) / 100;
}

const STOP_WORDS = new Set([
  "this", "that", "with", "from", "your", "what", "when", "where", "which", "about", "into", "they", "their", "have", "been", "were",
  "will", "would", "could", "should", "than", "then", "them", "more", "most", "does", "just", "only", "also", "here", "there",
  "these", "those", "over", "some", "every", "video", "shorts", "short", "ever",
]);

function topCounts(perTitle: readonly (readonly string[])[], limit: number): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const items of perTitle) for (const x of new Set(items)) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts.entries()].filter(([, c]) => c >= 2).map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)).slice(0, limit);
}

/**
 * The facts of a category's videos: how many are Shorts, how many titles open with Why / How / What, the median lengths and
 * speed, the numbers and words several titles share. Counts and medians of the data only: nothing is estimated and no
 * word is "likely a trend".
 */
export function nichePatterns(videos: readonly NicheVideo[]): NichePatterns {
  const first = (v: NicheVideo) => wordsOf(v.title)[0];
  const questionWords = {
    why: videos.filter((v) => first(v) === "why").length,
    how: videos.filter((v) => first(v) === "how").length,
    what: videos.filter((v) => first(v) === "what").length,
  };
  const numbersOf = (v: NicheVideo) => (v.title.match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/[,.]+$/, ""));
  const wordsIn = (v: NicheVideo) => wordsOf(v.title).filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
  const shorts = videos.filter((v) => v.isShort);
  const longs = videos.filter((v) => !v.isShort);
  const medShort = median(shorts.map((v) => v.durationS));
  const medLong = median(longs.map((v) => v.durationS));
  return {
    sample: videos.length,
    shorts: shorts.length,
    longs: longs.length,
    questionTitles: questionWords.why + questionWords.how + questionWords.what,
    questionWords,
    ...(medShort !== undefined ? { medianShortDurationS: medShort } : {}),
    ...(medLong !== undefined ? { medianLongDurationS: medLong } : {}),
    medianViewsPerHour: median(videos.map((v) => v.viewsPerHour)) ?? 0,
    numberTitles: videos.filter((v) => numbersOf(v).length > 0).length,
    commonNumbers: topCounts(videos.map(numbersOf), 5),
    commonWords: topCounts(videos.map(wordsIn), 8).map(({ value, count }) => ({ word: value, count })),
  };
}

function patternLines(p: NichePatterns): string[] {
  const lines = [`${p.sample} videos: ${p.shorts} Shorts, ${p.longs} long; median ${p.medianViewsPerHour} views per hour.`];
  if (p.medianShortDurationS !== undefined) lines.push(`Median Short length: ${p.medianShortDurationS} s.`);
  if (p.medianLongDurationS !== undefined) lines.push(`Median long video length: ${p.medianLongDurationS} s.`);
  lines.push(`${p.questionTitles} of ${p.sample} titles open with Why/How/What (why ${p.questionWords.why}, how ${p.questionWords.how}, what ${p.questionWords.what}); ${p.numberTitles} carry a number.`);
  if (p.commonWords.length) lines.push(`Words in several titles: ${p.commonWords.map((w) => `${w.word} (${w.count})`).join(", ")}.`);
  if (p.commonNumbers.length) lines.push(`Numbers in several titles: ${p.commonNumbers.map((n) => `${n.value} (${n.count})`).join(", ")}.`);
  return lines;
}

/**
 * The English prompt that asks the local model for up to MAX_IDEAS new topics of one category, JSON out. It sees the top
 * videos' titles and the measured facts (never the channel names) plus what the recipe says the category is. The rules
 * in it are the studio's: explanatory history-style subjects, no living person's scandal, no copy of a title, and the
 * answer is checked again by `parseNicheIdeas` whatever the model says.
 */
export function nicheIdeaPrompt(categoryId: string, top: readonly NicheVideo[], patterns: NichePatterns, recipe: KategoriTarifi | undefined): string {
  const youtube = recipe ? recipeYoutube(recipe) : undefined;
  const list = top.map((v, i) => `${i + 1}. "${v.title.slice(0, 120)}" - ${v.views} views, ${v.viewsPerHour} per hour, ${v.isShort ? "Short" : "long"} (${v.durationS} s)`).join("\n");
  return [
    "You are the niche analyst of an animated, narrated, humorous stick-figure channel that explains history and the world (American English).",
    `Category: ${categoryId}${youtube ? ` - ${youtube.descriptionLine}` : ""}`,
    youtube ? `Search themes of the category: ${youtube.tagHints.join(", ")}.` : "",
    "These videos were the most watched in this category over the last 7 days (ranked by views per hour):",
    list || "(none)",
    "Facts measured on them:",
    ...patternLines(patterns).map((l) => `- ${l}`),
    "",
    `Propose up to ${MAX_IDEAS} NEW video topics our channel could make in this category, as a viewer of these videos would want next.`,
    // Owner, 7 Dec 2026 (channel review): long videos are paused; a Short opens on a known name and a number.
    'Long videos are paused: every topic is a 60-second Short (format "short"), one moment a viewer gets in a minute, whose title can carry a known name and a number.',
    "Rules: each topic is a historical or explanatory subject, specific enough to research (a place, an event, a thing, a year); never a real living person's scandal; never another channel's name; do not copy a title above word for word; do not use a subject about execution, torture, suicide, child abuse or an ongoing war.",
    'Answer with JSON only: {"ideas":[{"topic":"<at least 8 characters>","why":"<at least 20 characters: what in the data above makes it a good bet>","format":"short" or "long","titleExample":"<a title in the style the facts show>"}]}. If nothing fits, answer {"ideas":[]}.',
  ].filter((l) => l !== "").join("\n");
}

const foldedText = (s: string): string => wordsOf(s).join(" ");

/** The list the model answered, or [] when the answer has none (also how the scout counts what was thrown away). */
export function ideaCandidates(answer: unknown): readonly unknown[] {
  const list = answer && typeof answer === "object" ? (answer as { ideas?: unknown }).ideas : undefined;
  return Array.isArray(list) ? list : [];
}

/**
 * The model's answer as ideas, with the studio's checks (the model is asked nicely above and trusted for nothing):
 * a topic under MIN_TOPIC_CHARS or a reason under MIN_WHY_CHARS is dropped, so is a format that is neither short nor long,
 * an idea whose topic or title example is a top video's title word for word, one that names a top video's channel
 * (shortcut: only names of 8+ letters or several words, so a one-word channel such as "History" does not block every idea;
 * upgrade when a generic channel name slips through), and one the monetization gate marks "forbidden" (adRisk, read from
 * `contentRoot`). A "limited" one is kept and marked. At most MAX_IDEAS, no topic twice.
 */
export function parseNicheIdeas(answer: unknown, contentRoot: string, top: readonly NicheVideo[] = []): NicheIdea[] {
  const titles = new Set(top.map((v) => foldedText(v.title)));
  const channels = [...new Set(top.map((v) => foldedText(v.channel)))].filter((c) => c.includes(" ") || c.length >= 8);
  const out: NicheIdea[] = [];
  const seen = new Set<string>();
  for (const item of ideaCandidates(answer)) {
    if (!item || typeof item !== "object") continue;
    const o = item as { topic?: unknown; why?: unknown; format?: unknown; titleExample?: unknown };
    if (typeof o.topic !== "string" || typeof o.why !== "string" || typeof o.titleExample !== "string" || typeof o.format !== "string") continue;
    const topic = o.topic.replace(/\s+/g, " ").trim().slice(0, 160);
    const why = o.why.replace(/\s+/g, " ").trim().slice(0, 400);
    const titleExample = o.titleExample.replace(/\s+/g, " ").trim().slice(0, 120);
    const format = o.format.trim().toLowerCase();
    if (topic.length < MIN_TOPIC_CHARS || why.length < MIN_WHY_CHARS || !titleExample || (format !== "short" && format !== "long")) continue;
    const key = foldedText(topic);
    if (!key || seen.has(key)) continue;
    if (titles.has(key) || titles.has(foldedText(titleExample))) continue;
    const padded = ` ${key} ${foldedText(titleExample)} `;
    if (channels.some((c) => padded.includes(` ${c} `))) continue;
    const risks = [adRisk(topic, undefined, contentRoot), adRisk(titleExample, undefined, contentRoot)];
    if (risks.some((r) => r.level === "forbidden")) continue;
    const limited = risks.find((r) => r.level === "limited");
    seen.add(key);
    out.push({ topic, why, format: format as NicheFormat, titleExample, ...(limited ? { risk: "limited" as const, riskReason: limited.reason } : {}) });
    if (out.length >= MAX_IDEAS) break;
  }
  return out;
}
