import type { Episode, EpisodeScene, SceneInfoCard, ScenePicture, SceneTitleCard } from "../episode/EpisodeTypes";
import { splitDirections } from "../tts/StageDirections";

/**
 * The retouch round's answer to "the narration is not shown on screen" (owner, 4 Dec 2026: "müdahale etmesi gerekirken
 * müdahale etmeyen ... beyinler artık halletsinler"). On the tulip Short (4 Dec 2026) the quality brain scored "told but
 * shown" 3.4/10 and the script brain logged six "anlatılan ekranda görünmüyor" findings with the advice "give that line
 * movement" — and nothing acted on them: the owner attached period pictures and one-word cards by hand. Here a narrator
 * line the vision judge found unshown gets a visual from a fixed menu, without a model and without a paid call:
 * - a period picture (`gorseller`): search words taken from the line's own names, numbers and longest words plus the
 *   scene's wiki article and the episode's years; `an` (what to paint when no picture is found) restates the line;
 * - for a number told in a long video, a full-screen `kelime` card with the number (a Short has no full-screen word card:
 *   Director drops it in a vertical frame, so a Short always gets the picture).
 * Caps keep the stage alive: a line that already has a picture, a card or an info card is left alone, a scene gets at most
 * MAX_PER_SCENE new visuals and always keeps one line clear, a round adds at most MAX_PER_ROUND, a photo scene (all pictures
 * already) and a scene with the validator's 8 pictures are skipped. Pure: no file, no model.
 */
export const MAX_PER_SCENE = 2;
export const MAX_PER_ROUND = 6;
/** EpisodeValidator: a scene holds at most this many `gorseller`. */
const MAX_PICTURES = 8;

/** One change the retouch round makes to the script on its own account (Turkish `neden`, for the log and the debate). */
export interface ShowFix {
  readonly sahne: string;
  readonly satir: number;
  readonly neden: string;
  /** A period picture cut in over the line. */
  readonly gorsel?: ScenePicture;
  /** A one-word card on the line (long videos only). */
  readonly kart?: SceneTitleCard;
  /** An info card that contradicts the narration, taken off the scene (matched by its kind, line, label and value). */
  readonly silKart?: { readonly tur: SceneInfoCard["tur"]; readonly satir: number; readonly etiket?: string; readonly deger?: number };
}

/** A narrator line the vision judge found unshown. */
export interface UnshownLine {
  readonly sceneIndex: number;
  readonly lineIndex: number;
}

const STOP = new Set(
  "about after again against almost along also always among another because before being below between both could does doing during each either every first from further have having here into just keep kept last later like made make many more most much never next only other over same several should since some still such than that their them then there these they this those through today under until very want were what when where which while whom will with within without would your the and for are was has had not but you all can her his its our out who".split(" "),
);

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const years = (s: string) => [...s.matchAll(/\b(1[0-9]{3}|20[0-9]{2}|\d{1,4}\s?(?:BC|BCE|AD|CE))\b/g)].map((m) => m[1]!);

/** Names (capitalised mid-sentence), years and the longest plain words of a line: what a picture search can use. */
export function lineKeywords(speech: string): { readonly names: string[]; readonly years: string[]; readonly words: string[] } {
  const tokens = speech.split(/\s+/).filter(Boolean);
  const names: string[] = [];
  const plain: string[] = [];
  tokens.forEach((raw, i) => {
    const w = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!w) return;
    const startsSentence = i === 0 || /[.!?:]["')]?$/.test(tokens[i - 1]!);
    if (/^\p{Lu}/u.test(w) && !startsSentence && w.length > 2) names.push(w);
    else if (/^\p{L}{5,}$/u.test(w) && !STOP.has(w.toLowerCase())) plain.push(w.toLowerCase());
  });
  const words = [...new Set(plain)].sort((a, b) => b.length - a.length).slice(0, 2);
  return { names: [...new Set(names)].slice(0, 3), years: [...new Set(years(speech))], words };
}

/** A number told with its unit ("10 times", "$5,000", "40 percent"), not a bare year; undefined when the line tells none. */
export function toldNumber(speech: string): string | undefined {
  for (const m of speech.matchAll(/(\$|£|€|ƒ)?\d[\d,.]*(?:\s*(?:%|percent|times|x|million|billion|thousand|years?|guilders|men|ships|soldiers|dead|killed))?/gi)) {
    const t = m[0].trim().replace(/[.,]$/, "");
    const unit = /[a-z%]/i.test(t.replace(/^[$£€ƒ]/, ""));
    if (/^\d{4}$/.test(t) || (!unit && !/^[$£€ƒ]/.test(t))) continue;
    return t;
  }
  return undefined;
}

const speechOf = (text: string) => splitDirections(text).speech;

/** What a scene already shows on a line: a picture, a title card, or an info card running over it. */
function shownOn(sc: EpisodeScene, line: number): boolean {
  if (sc.gorseller?.some((g) => g.satir === line)) return true;
  if (sc.yazi_karti?.some((c) => (c.satir ?? 0) === line)) return true;
  if (sc.ara_goruntu_satir === line) return true;
  return (sc.bilgi_kartlari ?? []).some((c) => line >= c.satir && line <= (c.bitis_satir ?? c.satir));
}

/** The picture entry for a line: search words from the line, the scene's article and the years. */
export function pictureFor(episode: Pick<Episode, "donem" | "konu">, sc: EpisodeScene, speech: string): ScenePicture | undefined {
  const k = lineKeywords(speech);
  const year = k.years[0] ?? years(episode.donem)[0];
  const topic = (sc.arka_plan_sorgusu?.wiki || sc.arka_plan_sorgusu?.en || "").trim();
  const key = [...k.names, ...k.words].slice(0, 3).join(" ");
  const base = key || topic;
  if (!base) return undefined;
  const en = clip([key, topic].filter((x, i, all) => x && all.indexOf(x) === i).join(", ") || base, 120);
  const ara = [`${base}${year ? ` ${year}` : ""} painting`, `${topic || base}${year ? ` ${year}` : ""} print`].map((q) => clip(q, 80)).filter((q, i, all) => all.indexOf(q) === i);
  const an = clip(`A period painting or engraving from ${episode.donem} showing what is told: ${speech}`, 600);
  return { satir: 0, en, ...(sc.arka_plan_sorgusu?.wiki ? { wiki: clip(sc.arka_plan_sorgusu.wiki, 120) } : {}), ara, an };
}

/**
 * The fixes for lines the vision judge found unshown. Only narrator lines count (a character's own line is acted by the
 * speaker); the first misses (in the order given) are served first.
 */
export function planShowTold(episode: Episode, misses: readonly UnshownLine[], opts: { readonly short: boolean; readonly maxPerRound?: number }): ShowFix[] {
  const narrators = new Set(episode.oyuncu_kadrosu.filter((c) => !c.gorunur).map((c) => c.id));
  const out: ShowFix[] = [];
  const perScene = new Map<string, number>();
  const taken = new Set<string>();
  for (const miss of misses) {
    if (out.length >= (opts.maxPerRound ?? MAX_PER_ROUND)) break;
    const sc = episode.sahneler[miss.sceneIndex];
    const line = sc?.satirlar[miss.lineIndex];
    if (!sc || !line || !narrators.has(line.karakter) || sc.kip === "fotograf") continue;
    const key = `${sc.id}#${miss.lineIndex}`;
    if (taken.has(key) || shownOn(sc, miss.lineIndex)) continue;
    const added = perScene.get(sc.id) ?? 0;
    if (added >= MAX_PER_SCENE || added >= Math.max(1, sc.satirlar.length - 1)) continue;
    if ((sc.gorseller?.length ?? 0) + added >= MAX_PICTURES) continue;
    const speech = speechOf(line.metin);
    if (!speech) continue;
    const number = opts.short ? undefined : toldNumber(speech);
    if (number) {
      out.push({ sahne: sc.id, satir: miss.lineIndex, neden: `anlatılan sayı ekranda yoktu: "${number}" kartı`, kart: { metin: clip(number, 24), alt_metin: clip(speech, 60), stil: "kelime", satir: miss.lineIndex } });
    } else {
      const pic = pictureFor(episode, sc, speech);
      if (!pic) continue;
      out.push({ sahne: sc.id, satir: miss.lineIndex, neden: `anlatılan ekranda yoktu: dönem görseli (${pic.en})`, gorsel: { ...pic, satir: miss.lineIndex } });
    }
    taken.add(key);
    perScene.set(sc.id, added + 1);
  }
  return out;
}

/** The earliest production step a set of fixes needs: a picture is searched in "gorsel", a card only drawn in "render". */
export const showFixStep = (fixes: readonly ShowFix[]): "gorsel" | "render" | undefined => (fixes.some((x) => x.gorsel) ? "gorsel" : fixes.length ? "render" : undefined);

/** The script with the fixes put in; each is added once (a line that has the visual already keeps its own). */
export function applyShowFixes(episode: Episode, fixes: readonly ShowFix[]): Episode {
  return {
    ...episode,
    sahneler: episode.sahneler.map((sc) => {
      const mine = fixes.filter((x) => x.sahne === sc.id);
      if (!mine.length) return sc;
      let gorseller = [...(sc.gorseller ?? [])];
      let karti = [...(sc.yazi_karti ?? [])];
      let bilgi = [...(sc.bilgi_kartlari ?? [])];
      for (const x of mine) {
        if (x.gorsel && !gorseller.some((g) => g.satir === x.gorsel!.satir) && gorseller.length < MAX_PICTURES) gorseller = [...gorseller, x.gorsel];
        if (x.kart && !karti.some((c) => (c.satir ?? 0) === (x.kart!.satir ?? 0))) karti = [...karti, x.kart];
        const gone = x.silKart;
        if (gone) bilgi = bilgi.filter((c) => !(c.tur === gone.tur && c.satir === gone.satir && c.etiket === gone.etiket && c.deger === gone.deger));
      }
      return { ...sc, ...(gorseller.length ? { gorseller } : {}), ...(karti.length ? { yazi_karti: karti } : {}), ...(sc.bilgi_kartlari ? { bilgi_kartlari: bilgi } : {}) };
    }),
  };
}

/** One fix in a line (Turkish, for the log and the retouch debate). */
export function showFixLine(x: ShowFix): string {
  return `${x.sahne}#${x.satir}: ${x.silKart ? `${x.silKart.tur} kartı kaldırıldı (${x.neden})` : x.kart ? `"${x.kart.metin}" kartı` : x.gorsel ? `dönem görseli (${x.gorsel.en})` : x.neden}`;
}
