import type { Episode, EpisodeScene, SceneBackgroundQuery, ScenePicture } from "../episode/EpisodeTypes";
import { foldText } from "./LayoutRepair";

/**
 * The retouch round's answer to "no period picture was found" (owner, 4 Dec 2026: "müdahale etmesi gerekirken müdahale
 * etmeyen ... beyinler artık halletsinler"). A scene's picture search (`arka_plan_sorgusu` for the scene's own cutaway,
 * `gorseller[]` for the moments cut in over a line) runs once with what the writer put in `en`, `wiki` and `ara`; when it
 * finds nothing that passes the judge the log says "dönem görseli bulunamadı" and the ortam brain's finding advised "fix the
 * ara/wiki field" — which nobody did, so the scene fell to a painted `an` picture or to no picture at all. The round now
 * widens the search itself, with free sources only (the same Wikipedia / Commons / Wikidata search as the first pass, just
 * with broader words): the scene's own article as a plain search, the article plus the century, the episode's main article
 * with the year, the place with the century, the main article alone. The widened words go first in `ara` (the search
 * takes three) and the episode's main article becomes `wiki` when the scene's own article gave nothing; the old `en` and `an`
 * stay, so a scene whose widened search finds nothing again falls to its designed picture (`an`) exactly as before.
 * Pure: no file, no network, no model.
 */
export const MAX_WIDENED_PER_ROUND = 4;
/** `ara` holds at most this many searches (EpisodeValidator ARKA_PLAN_ARA, GORSEL_ARA). */
const MAX_ARA = 3;
const MAX_TERM = 80;

/** A picture search that found nothing: the scene, and the `gorseller` line for a moment picture (absent: the scene's own picture). */
export interface PictureMiss {
  readonly sahne: string;
  readonly satir?: number;
}

/** The widened search for one miss (Turkish `neden`, for the log and the debate). */
export interface WidenFix {
  readonly sahne: string;
  readonly satir?: number;
  readonly neden: string;
  readonly ara: readonly string[];
  readonly wiki?: string;
}

/** Words that name the kind of picture rather than the subject: dropped when a search is broadened. */
const KIND_WORDS = new Set("painting paintings engraving engravings print prints map maps photograph photographs photo photos illustration drawing lithograph woodcut etching portrait".split(" "));

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).trimEnd());
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** The first year in the episode's period text ("1636–1637" gives 1636), or undefined. */
export function periodYear(donem: string): number | undefined {
  const m = /\b(\d{3,4})\b/.exec(donem);
  const year = m ? Number(m[1]) : undefined;
  return year !== undefined && year >= 100 && year <= 2100 ? year : undefined;
}

/** The article most of the episode's scenes search first; failing that the episode's own topic. */
export function mainArticle(episode: Pick<Episode, "konu" | "sahneler">): string | undefined {
  const counts = new Map<string, { title: string; n: number }>();
  for (const s of episode.sahneler) {
    const w = s.arka_plan_sorgusu.wiki?.trim();
    if (!w) continue;
    const k = foldText(w);
    counts.set(k, { title: w, n: (counts.get(k)?.n ?? 0) + 1 });
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  if (best && best.n >= 2) return best.title;
  const topic = episode.konu.trim();
  return topic ? clip(topic, 80) : undefined;
}

/** The subject words of a search, without its picture-kind words and cut to the first four ("Dutch tulip market painting" → "Dutch tulip market"). */
export function coreWords(en: string): string {
  return en
    .split(/\s+/)
    .filter((w) => w && !KIND_WORDS.has(w.toLowerCase().replace(/[^\p{L}]/gu, "")))
    .slice(0, 4)
    .join(" ");
}

/** The widened search words for a query, best first, without anything the query already searches. */
export function widenedTerms(episode: Pick<Episode, "konu" | "donem" | "sahneler">, scene: Pick<EpisodeScene, "mekan">, q: { readonly en: string; readonly wiki?: string; readonly ara?: readonly string[] }): { readonly ara: string[]; readonly wiki?: string } {
  const year = periodYear(episode.donem);
  const century = year ? `${ordinal(Math.ceil(year / 100))} century` : undefined;
  const own = q.wiki?.trim() || undefined;
  const main = mainArticle(episode);
  const core = coreWords(q.en);
  const place = clip(scene.mekan.trim(), 50);
  const known = new Set([q.en, ...(q.ara ?? [])].map(foldText));
  const candidates = [
    own,
    `${own ?? core} ${century ?? year ?? ""}`,
    main && foldText(main) !== foldText(own ?? "") ? `${main} ${year ?? ""}` : undefined,
    place ? `${place} ${century ?? year ?? ""}` : undefined,
    main && foldText(main) !== foldText(own ?? "") ? main : undefined,
    core ? `${core} engraving` : undefined,
  ];
  const seen = new Set<string>();
  const ara: string[] = [];
  for (const c of candidates) {
    const term = clip((c ?? "").replace(/\s+/g, " ").trim(), MAX_TERM);
    const key = foldText(term);
    if (key.length < 3 || known.has(key) || seen.has(key)) continue;
    seen.add(key);
    ara.push(term);
  }
  // The episode's main article is searched as the page too when the scene's own gave nothing (one `wiki` per query).
  const wiki = main && foldText(main) !== foldText(own ?? "") ? clip(main, 120) : undefined;
  return { ara: ara.slice(0, MAX_ARA), ...(wiki ? { wiki } : {}) };
}

function queryOf(scene: EpisodeScene, satir: number | undefined): (SceneBackgroundQuery | ScenePicture) | undefined {
  if (satir === undefined) return scene.arka_plan_sorgusu.dosya ? undefined : scene.arka_plan_sorgusu;
  return scene.gorseller?.find((g) => g.satir === satir);
}

/**
 * The widened searches for the pictures a production did not find. A query the widening cannot change (its widened words
 * are all searched already, its article is the main one) gets no fix, so a second round never repeats the first.
 */
export function planPictureWiden(episode: Episode, misses: readonly PictureMiss[], opts: { readonly maxPerRound?: number } = {}): WidenFix[] {
  const out: WidenFix[] = [];
  const seen = new Set<string>();
  for (const miss of misses) {
    if (out.length >= (opts.maxPerRound ?? MAX_WIDENED_PER_ROUND)) break;
    const key = `${miss.sahne}#${miss.satir ?? "ana"}`;
    const scene = episode.sahneler.find((s) => s.id === miss.sahne);
    const q = scene ? queryOf(scene, miss.satir) : undefined;
    if (seen.has(key) || !scene || !q) continue;
    seen.add(key);
    const wide = widenedTerms(episode, scene, q);
    if (!wide.ara.length && !wide.wiki) continue;
    // The widened words first (the search takes three), the old ones only to fill what is left.
    const ara = [...wide.ara, ...(q.ara ?? []).filter((a) => !wide.ara.some((w) => foldText(w) === foldText(a)))].slice(0, MAX_ARA);
    // The scene's own article stays searchable as a plain word when it gives way to the main one.
    const own = q.wiki?.trim();
    const withOwn = wide.wiki && own && !ara.some((a) => foldText(a) === foldText(own)) ? [own, ...ara].slice(0, MAX_ARA) : ara;
    out.push({
      sahne: miss.sahne,
      ...(miss.satir !== undefined ? { satir: miss.satir } : {}),
      neden: `dönem görseli bulunamadı; arama genişletildi: ${[...withOwn.map((a) => `"${a}"`), wide.wiki ? `makale "${wide.wiki}"` : ""].filter(Boolean).join(", ")}`,
      ara: withOwn,
      ...(wide.wiki ? { wiki: wide.wiki } : {}),
    });
  }
  return out;
}

/** Every widened search is read in "gorsel" (the pictures are searched there). */
export const widenFixStep = (fixes: readonly WidenFix[]): "gorsel" | undefined => (fixes.length ? "gorsel" : undefined);

/** The script with the widened searches put in; `en` and `an` stay as the writer made them. */
export function applyPictureWiden(episode: Episode, fixes: readonly WidenFix[]): Episode {
  return {
    ...episode,
    sahneler: episode.sahneler.map((sc) => {
      const mine = fixes.filter((x) => x.sahne === sc.id);
      if (!mine.length) return sc;
      let query = sc.arka_plan_sorgusu;
      let pictures = sc.gorseller;
      for (const x of mine) {
        const patch = { ...(x.ara.length ? { ara: x.ara } : {}), ...(x.wiki ? { wiki: x.wiki } : {}) };
        if (x.satir === undefined) query = { ...query, ...patch };
        else if (pictures) {
          const at = pictures.findIndex((g) => g.satir === x.satir);
          if (at >= 0) pictures = pictures.map((g, i) => (i === at ? { ...g, ...patch } : g));
        }
      }
      return { ...sc, arka_plan_sorgusu: query, ...(pictures ? { gorseller: pictures } : {}) };
    }),
  };
}

/** One widened search in a line (Turkish, for the log and the retouch debate). */
export const widenFixLine = (x: WidenFix): string => `${x.sahne}${x.satir !== undefined ? `#${x.satir + 1}` : ""}: ${x.neden}`;
