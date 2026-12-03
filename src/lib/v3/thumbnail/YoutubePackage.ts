import { readJsonAnswer } from "../council/Council";
import type { Episode } from "../episode/EpisodeTypes";
import { questionTags, questionTitleFaults, questionVideoTitle } from "../script/QuestionTitle";
import type { AdRules } from "../council/AdSuitability";
import type { KategoriTarifi } from "../research/CategorySelector";
import { recipeYoutube } from "../research/CategoryRecipe";
import { adClean, choosePackagePair, lintDescriptionLead, lintPackageAds, lintPair, type PackageCheck, type PackageIssue } from "./PackageLint";

/**
 * The YouTube package of an episode (owner approval 20 Oct 2026; knowledge from the higgsfield-youtube-thumbnail and
 * kostja94 YouTube skills, used without their paid services): title options under 60 characters with the main
 * keyword early, thumbnail headlines of 2–4 true words that open a question, chapter titles, tags and hashtags, and a
 * description whose first 160 characters carry the keyword and the hook. Chapters follow YouTube's rules (start at
 * 0:00, at least three, each at least 10 seconds).
 */
export interface YoutubePackage {
  readonly basliklar: readonly string[];
  readonly kapakBasliklari: readonly string[];
  /** One title per scene, in scene order. */
  readonly bolumler: readonly string[];
  readonly etiketler: readonly string[];
  readonly hashtagler: readonly string[];
  readonly aciklamaGiris: string;
  /** The title–thumbnail gate's verdict on the first title + first headline (PackageLint); absent in older packages. */
  readonly denetim?: PackageCheck;
  /** The description's first lines against the chosen title (PackageLint.lintDescriptionLead); absent in older packages. */
  readonly aciklamaDenetim?: readonly PackageIssue[];
  /**
   * A Short's comment for the owner to pin by hand (27 Nov 2026; the YouTube API cannot pin one): the closing line's open
   * question and the channel's promise (ChannelGoals.subscribeTexts). Absent when the closing line asks nothing.
   */
  readonly sabitYorum?: string;
  /**
   * The category's two description lines (owner, 3 Dec 2026): what this kind of episode is, and "Playlist: <title>"; placed
   * before the credits. Absent for war, for no category and in older packages (their description stays as it was).
   */
  readonly kategoriSatirlari?: string;
  /** The channel playlist this video belongs to (the category recipe's `youtube.playlist`); absent as above. */
  readonly oynatmaListesi?: string;
  /** What the advertiser-friendly word lists still found in the package after the clean alternatives were chosen; absent when clean or not checked. */
  readonly reklamDenetim?: readonly PackageIssue[];
}

/**
 * The block placed in the description before the credits: the category's sentence and playlist line and a blank line, or
 * nothing for a package without a category (war, no recipe, older packages).
 */
export function categoryDescriptionBlock(paket: Pick<YoutubePackage, "kategoriSatirlari"> | undefined): string {
  return paket?.kategoriSatirlari ? `${paket.kategoriSatirlari}\n\n` : "";
}

/** Options of readPackage: the production's category recipe and the advertiser-friendly rules (both optional; none leaves the old behaviour). */
export interface PackageOptions {
  readonly recipe?: KategoriTarifi;
  readonly adRules?: AdRules;
}

/**
 * The description lines of a non-war category: its one sentence and the playlist, placed before the credits (owner, 3 Dec
 * 2026). Undefined for war and for no recipe.
 */
export function categoryDescriptionLines(recipe: KategoriTarifi | undefined): string | undefined {
  const y = recipeYoutube(recipe);
  return y ? `${y.descriptionLine}\nPlaylist: ${y.playlist}` : undefined;
}

/**
 * Long episodes open every chapter with a "bolum" card (LongForm): those scenes and titles are the video's chapters,
 * for YouTube and for the package prompt (a list of 80 scenes would ask for 80 chapter titles).
 */
export function chapterScenes(episode: Pick<Episode, "sahneler">): { index: number; baslik: string }[] {
  return episode.sahneler.flatMap((s, i) => {
    const card = (s.yazi_karti ?? []).find((k) => k.stil === "bolum");
    return card ? [{ index: i, baslik: card.metin.slice(0, 40) }] : [];
  });
}

/**
 * The question a Short's package is built on (Episode.soru, QuestionTitle; owner, 23 Nov 2026, after Knowledgia's Shorts:
 * every title a question, its tags the question's search variants): only a well-formed one, else undefined.
 */
export function packageQuestion(episode: Pick<Episode, "soru">, shorts: boolean): string | undefined {
  const q = episode.soru?.trim();
  return shorts && q && !questionTitleFaults(q).some((x) => x === "yok" || x === "soru-degil" || x === "uzunluk") ? q : undefined;
}

/**
 * The description's lead block: the package's hook sentences, then a Short's subscribe line (the channel's promise and
 * days, ChannelGoals.subscribeTexts; owner, 27 Nov 2026) — under the question and its short answer, so the search
 * keyword stays in the first 150 characters and the promise is the next thing a viewer who opens the description reads.
 */
export function descriptionLead(aciklamaGiris: string | undefined, subscribeLine?: string): string {
  return [aciklamaGiris?.trim(), subscribeLine?.trim()].filter(Boolean).map((p) => `${p}\n\n`).join("");
}

/** A Short has no chapters (YouTube shows none) and "#Shorts" goes into its title and hashtags (owner, 2 Nov 2026). */
export function packagePrompt(episode: Episode, shorts = false, recipe?: KategoriTarifi): string {
  const category = recipeYoutube(recipe);
  const hints = category ? category.tagHints.join(", ") : "";
  const question = packageQuestion(episode, shorts);
  const marked = chapterScenes(episode);
  const long = marked.length >= 3;
  const chapterWords = (from: number, to: number) => episode.sahneler.slice(from, to).flatMap((s) => s.satirlar.map((l) => l.metin)).join(" ").slice(0, 220);
  const scenes = long
    ? marked.map((m, i) => `${i + 1}. ${m.baslik}: ${chapterWords(m.index, marked[i + 1]?.index ?? episode.sahneler.length)}`).join("\n")
    : episode.sahneler.map((s, i) => `${i + 1}. ${s.mekan}: ${s.satirlar.map((l) => l.metin).join(" ").slice(0, 220)}`).join("\n");
  return `You publish an animated history ${shorts ? "YouTube Short (watched upright on a phone, a story told on vertical maps, about a minute)" : "video on YouTube"} for an American audience (in the style of OverSimplified).
VIDEO: "${episode.baslik}" — ${episode.konu} (${episode.donem})${question ? `\nTHE SHORT'S VISIBLE QUESTION TITLE (keep it on screen; the first spoken hook complements it without repeating it): "${question}"` : ""}
${long ? "CHAPTERS" : "SCENES"}:
${scenes}

Write, in American English:
- "basliklar": 3 video titles, each under ${shorts ? 50 : 60} characters, the main keyword (the person or event) in the first words, an emotional or curious hook, no clickbait lies.
- "kapak_basliklari": 3 thumbnail headlines, 2–4 words each, true to the video, opening a question the video answers (e.g. "POINT OF NO RETURN", "HE DID WHAT?"), never repeating the title word for word.
${long || shorts ? "" : `- "bolumler": ${episode.sahneler.length} chapter titles, one per scene in order, 2–5 words each.\n`}- "etiketler": 12 relevant search tags${question ? ` — at least 5 of them are the question as viewers type it into search, in lower case (other wordings of the same question: "why did …", "how did …", "why wasn't …"), the rest people, places, events, era${category ? ` and 3–4 of these evergreen terms of the video's category: ${hints}` : ""}` : category ? ` mixing the topic's own people, places, events and era with 4–6 of these evergreen terms of the video's category: ${hints}` : ' (people, places, events, era, "history animation")'}${category ? ". Lower case, no brand or other channel's name, never the generic \"history animation\"" : ""}.
- "hashtagler": ${category ? "1 hashtag about this video's own topic (a person, place or event) without spaces, starting with \"#\"; the category's own hashtags are added for you" : "3 hashtags without spaces, starting with \"#\""}.
- "aciklama_giris": the description's first two sentences, under 160 characters together: the first ${question ? "answers the question in short" : "states what happens (the payoff)"} with the main keyword and ends within 150 characters (YouTube cuts there); never open with "Discover", "Explore", "Join us" or "In this video".
Return ONLY JSON with exactly these keys.`;
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v.map((x) => clean(x, len)).filter(Boolean).slice(0, max) : []);

/** A package from a model answer; anything unreadable falls back to the episode's own title and words. */
export function readPackage(text: string, episode: Episode, shorts = false, options: PackageOptions = {}): YoutubePackage {
  const category = recipeYoutube(options.recipe);
  const rules = options.adRules;
  // Advertiser-friendly words (content/v3/ad-suitability.json) never go into the YouTube text when a clean alternative exists.
  const keepClean = (xs: string[]): string[] => {
    if (!rules) return xs;
    const ok = xs.filter((x) => adClean(rules, x));
    return ok.length ? ok : xs;
  };
  const v = readJsonAnswer<Record<string, unknown>>(text) ?? {};
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const headlines = keepClean(list(v.kapak_basliklari, 3, 40)).filter((h) => words(h) >= 1 && words(h) <= 4).map((h) => h.toLocaleUpperCase("en-US"));
  const fallbackHeadline = (episode.sahneler.flatMap((s) => (s.yazi_karti ?? []).filter((c) => c.stil === "kelime").map((c) => c.metin))[0] ?? episode.baslik.split(/[:—-]/)[0]!).split(/\s+/).slice(0, 4).join(" ").toLocaleUpperCase("en-US");
  const titles = keepClean(list(v.basliklar, 3, 100).filter((t) => t.length <= 70));
  const chapters = list(v.bolumler, episode.sahneler.length, 40);
  const hashtags = list(v.hashtagler, 3, 30).filter((h) => /^#\S+$/.test(h) && (!rules || adClean(rules, h)));
  const tagged = (t: string) => (shorts && !/#shorts\b/i.test(t) ? `${t} #Shorts` : t);
  // The title and the thumbnail are one unit: the best pair of the model's own options goes first (no model call).
  const pair = choosePackagePair((titles.length ? titles : [episode.baslik.slice(0, 70)]).map(tagged), headlines.length ? headlines : [fallbackHeadline])!;
  // A Short with a question goes out under the question itself (QuestionTitle), the model's titles kept as options after
  // it; its tags start with the question's own search wordings.
  const question = packageQuestion(episode, shorts);
  const asked = question ? questionVideoTitle(question) : undefined;
  const basliklar = asked ? [asked, ...pair.basliklar.filter((t) => t !== asked)].slice(0, 3) : pair.basliklar;
  const askedIssues = asked ? lintPair(asked, pair.kapakBasliklari[0] ?? "") : [];
  const denetim = asked ? { ...pair.denetim, baslik: asked, sorunlar: askedIssues, ceza: askedIssues.reduce((n, i) => n + (i.agirlik === "HARD" ? 10 : 1), 0), yenidenSiralandi: true } : pair.denetim;
  const modelTags = list(v.etiketler, 15, 100);
  const baseTags = question ? [...new Map([...questionTags(question), ...modelTags].map((t) => [t.toLowerCase(), t] as const)).values()].slice(0, 15) : list(v.etiketler, 15, 40);
  // A non-war category: the recipe's evergreen search terms always reach the tags (the model's own tags first, room kept for
  // them), and the generic "history animation" is dropped, which would mislabel an economy or space video.
  const withHints = category
    ? (() => {
        const own = baseTags.filter((t) => t.toLowerCase() !== "history animation");
        return [...new Map([...own.slice(0, 11), ...category.tagHints, ...own.slice(11)].map((t) => [t.toLowerCase(), t] as const)).values()].slice(0, 15);
      })()
    : baseTags;
  const etiketler = rules ? withHints.filter((t) => adClean(rules, t)) : withHints;
  // The category's two hashtags plus the topic's own; a Short keeps "#Shorts" first and stays at three.
  const categoryTags = category?.hashtags ?? [];
  const topicTag = hashtags.find((h) => h.toLowerCase() !== "#shorts" && !categoryTags.some((c) => c.toLowerCase() === h.toLowerCase()));
  const hashtagler = category ? (shorts ? ["#Shorts", ...categoryTags] : [...(topicTag ? [topicTag] : []), ...categoryTags]).slice(0, 3) : shorts ? ["#Shorts", ...hashtags.filter((h) => h.toLowerCase() !== "#shorts")].slice(0, 3) : hashtags;
  const lead = clean(v.aciklama_giris, 200);
  const reklam = rules ? lintPackageAds(rules, { basliklar, kapakBasliklari: pair.kapakBasliklari, etiketler, hashtagler, aciklamaGiris: lead }) : [];
  return {
    basliklar,
    kapakBasliklari: pair.kapakBasliklari,
    denetim,
    bolumler: episode.sahneler.map((s, i) => chapters[i] || s.mekan.slice(0, 40)),
    etiketler,
    hashtagler,
    aciklamaGiris: lead,
    aciklamaDenetim: lintDescriptionLead(lead, basliklar[0]!),
    ...(category ? { kategoriSatirlari: categoryDescriptionLines(options.recipe), oynatmaListesi: category.playlist } : {}),
    ...(reklam.length ? { reklamDenetim: reklam } : {}),
  };
}

export interface Chapter {
  readonly t: number;
  readonly baslik: string;
}

/**
 * YouTube chapters from the scene starts: the first at 0:00 (it takes in the opening cover), scenes shorter than 10 s
 * merged into the chapter before, and none at all when fewer than three remain (YouTube would ignore them).
 */
export function chapters(sceneStarts: readonly number[], titles: readonly string[], duration: number): Chapter[] {
  const out: Chapter[] = [];
  sceneStarts.forEach((start, i) => {
    const t = i === 0 ? 0 : start;
    const last = out[out.length - 1];
    if (last && t - last.t < 10) return;
    out.push({ t, baslik: titles[i] ?? `Part ${i + 1}` });
  });
  while (out.length > 1 && duration - out[out.length - 1]!.t < 10) out.pop();
  return out.length >= 3 ? out : [];
}

/**
 * The name of the file to upload (owner, 26 Oct 2026, renaming the Kosovo video by hand to
 * "battle-of-kosovo-1389-animated-history.mp4"): the title's main part (before its colon) without a leading article,
 * the year when the title lacks it, and what the video is, in the video's language; ASCII, lower case, hyphens.
 */
export function uploadFileName(episode: Pick<Episode, "baslik" | "donem">, dil: "tr" | "en"): string {
  const ascii = (s: string) => s.replace(/ı/g, "i").replace(/İ/g, "I").normalize("NFD").replace(/\p{M}/gu, "").replace(/[’'`]/g, "").toLowerCase();
  const main = ascii(episode.baslik.split(/[:|—–]/)[0]!).replace(/^\s*(the|a|an)\s+/, "");
  const year = ascii(episode.donem).match(/\d{2,4}(\s*(bc|ad|mo|ms))?/)?.[0];
  const words = (s: string) => s.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const tail = year && !main.includes(year.replace(/\s.*/, "")) ? words(year) : "";
  // A long title is cut at a whole word, before the year is added.
  let head = words(main);
  const room = 70 - (tail ? tail.length + 1 : 0);
  if (head.length > room) head = head.slice(0, room + 1).replace(/-[^-]*$/, "");
  const name = [head, tail].filter(Boolean).join("-");
  return `${name || "video"}-${dil === "en" ? "animated-history" : "animasyonlu-tarih"}.mp4`;
}

export function chapterText(chs: readonly Chapter[]): string {
  const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  return chs.map((c) => `${stamp(c.t)} ${c.baslik}`).join("\n");
}
