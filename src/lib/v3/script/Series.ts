import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { Episode, EpisodeTone } from "../episode/EpisodeTypes";
import { invitesToSubscribe } from "./ClosingLine";

/**
 * Series (owner, 23 Oct 2026, after DFT Tarih's "Fatih 01…06"): a story told over several episodes. Each finished script
 * is recorded in the series' file (`<workRoot>/_kutuphane/diziler/<slug>.json`), so the next episode's writer knows what
 * was already told and the cover shows "<series> 06".
 */
export interface SeriesEpisode {
  readonly no: number;
  readonly konu: string;
  readonly baslik: string;
  /** What the episode told: its chapters (or scenes) in order, for the next episode's writer. */
  readonly ozet: string;
  readonly cikti?: string;
  /** Comic callbacks / running gags introduced or echoed in this episode (Mizah brain, 8 Dec 2026). */
  readonly sakalar?: readonly string[];
}

export interface SeriesRecord {
  readonly ad: string;
  readonly bolumler: readonly SeriesEpisode[];
}

/** What the writer is told about the series it writes an episode of. */
export interface SeriesBrief {
  readonly ad: string;
  readonly no: number;
  readonly onceki: readonly Pick<SeriesEpisode, "no" | "baslik" | "ozet" | "sakalar">[];
  /** Next episode when already recorded/planned (remakes or pre-planned arcs), for the Envelope Test ending hand-off. */
  readonly sonraki?: Pick<SeriesEpisode, "no" | "baslik" | "ozet">;
}

/** One entry on the series running-gag timeline: the gag text and the episodes where it appeared, in order. */
export interface RunningGagEntry {
  readonly gag: string;
  readonly bolumler: readonly { readonly no: number; readonly baslik: string }[];
}

const MAX_EPISODE_GAGS = 4;

/**
 * Extracts a comic episode's signature gags for the series timeline (Mizah brain proposal, 20261208T100351-mizah-209):
 * repeated speech-bubble punchlines first, then punchlines in "komik" scenes (subscribe invitations excluded). Serious
 * and epic scripts record none.
 */
export function episodeRunningGags(episode: Pick<Episode, "ton" | "oyuncu_kadrosu" | "sahneler">): string[] {
  if (episode.ton !== "mizahi") return [];
  const names = new Map(episode.oyuncu_kadrosu.filter((c) => c.gorunur).map((c) => [c.id, c.ad] as const));
  const seen = new Map<string, { label: string; count: number; comic: boolean }>();
  for (const scene of episode.sahneler) {
    const comic = scene.duygu === "komik";
    for (const line of scene.satirlar) {
      const speaker = names.get(line.karakter);
      const bubble = line.balon?.trim();
      if (!speaker || !bubble || invitesToSubscribe(line.metin) || invitesToSubscribe(bubble)) continue;
      const key = bubble.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      if (key.length < 3) continue;
      const hit = seen.get(key);
      if (hit) {
        hit.count++;
        hit.comic = hit.comic || comic;
      } else {
        seen.set(key, { label: `${speaker}: "${bubble.replace(/\s+/g, " ").slice(0, 70)}"`, count: 1, comic });
      }
    }
  }
  return [...seen.values()]
    .filter((x) => x.count >= 2 || x.comic)
    .sort((a, b) => b.count - a.count || Number(b.comic) - Number(a.comic))
    .slice(0, MAX_EPISODE_GAGS)
    .map((x) => x.label);
}

/** Builds an ordered timeline of running gags across episodes before `beforeNo` (all episodes when omitted). */
export function runningGagTimeline(episodes: readonly Pick<SeriesEpisode, "no" | "baslik" | "sakalar">[], beforeNo = Infinity): RunningGagEntry[] {
  const byKey = new Map<string, { gag: string; bolumler: { no: number; baslik: string }[] }>();
  for (const ep of [...episodes].filter((b) => b.no < beforeNo).sort((a, b) => a.no - b.no)) {
    for (const raw of ep.sakalar ?? []) {
      const gag = raw.trim();
      if (!gag) continue;
      const key = gag.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const hit = byKey.get(key);
      if (hit) {
        if (!hit.bolumler.some((b) => b.no === ep.no)) hit.bolumler.push({ no: ep.no, baslik: ep.baslik });
      } else {
        byKey.set(key, { gag, bolumler: [{ no: ep.no, baslik: ep.baslik }] });
      }
    }
  }
  return [...byKey.values()];
}

function seriesSlug(text: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
  return text.toLocaleLowerCase("tr-TR").replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "dizi";
}

export function seriesFile(workRoot: string, ad: string): string {
  return path.join(workRoot, "_kutuphane", "diziler", `${seriesSlug(ad)}.json`);
}

export async function loadSeries(workRoot: string, ad: string): Promise<SeriesRecord> {
  const file = seriesFile(workRoot, ad);
  return existsSync(file) ? (JSON.parse(await fs.readFile(file, "utf8")) as SeriesRecord) : { ad, bolumler: [] };
}

/** The writer's brief for episode `no`: the series' earlier episodes in order, plus `sonraki` when episode `no + 1` exists. */
export function seriesBrief(record: SeriesRecord, no: number): SeriesBrief {
  const onceki = [...record.bolumler]
    .filter((b) => b.no < no)
    .sort((a, b) => a.no - b.no)
    .map(({ no: n, baslik, ozet, sakalar }) => ({ no: n, baslik, ozet, ...(sakalar?.length ? { sakalar } : {}) }));
  const next = record.bolumler.find((b) => b.no === no + 1);
  return { ad: record.ad, no, onceki, ...(next ? { sonraki: { no: next.no, baslik: next.baslik, ozet: next.ozet } } : {}) };
}

/** An episode's summary for the series: its chapter cards in order, else its places, at most ~500 characters. */
export function episodeSummary(episode: Pick<Episode, "konu" | "sahneler">): string {
  const chapters = episode.sahneler.flatMap((s) => (s.yazi_karti ?? []).filter((k) => k.stil === "bolum").map((k) => k.metin));
  const parts = chapters.length ? chapters : [...new Set(episode.sahneler.map((s) => s.mekan))];
  return `${episode.konu}: ${parts.join(" → ")}`.slice(0, 500);
}

/** Records (or replaces) an episode in its series' file. Append-only in spirit: other episodes are never touched. */
export async function recordEpisode(workRoot: string, ad: string, entry: SeriesEpisode): Promise<void> {
  const record = await loadSeries(workRoot, ad);
  const prev = record.bolumler.find((b) => b.no === entry.no);
  const kept: SeriesEpisode = entry.sakalar === undefined && prev?.sakalar?.length ? { ...entry, sakalar: prev.sakalar } : entry;
  const bolumler = [...record.bolumler.filter((b) => b.no !== entry.no), kept].sort((a, b) => a.no - b.no);
  const file = seriesFile(workRoot, ad);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify({ ad: record.ad, bolumler }, null, 2)}\n`);
  await fs.rename(tmp, file);
}

/** The series' cover line: "Fatih 06". */
export function seriesLabel(dizi: { readonly ad: string; readonly no: number }): string {
  return `${dizi.ad} ${String(dizi.no).padStart(2, "0")}`;
}

/** The writer's series block, with the Envelope Test for endings (Kurgu brain, 7 Dec 2026) and the running-gag timeline. */
export function seriesText(dizi: SeriesBrief | undefined, ton: EpisodeTone = "mizahi"): string {
  if (!dizi) return "";
  const before = dizi.onceki.length ? `\nALREADY TOLD in the earlier episodes (do not retell them; refer back in a line at most):\n${dizi.onceki.map((b) => `- Episode ${b.no} "${b.baslik}": ${b.ozet}`).join("\n")}` : "\nThis is the series' first episode: introduce its world and people.";
  const envelope = dizi.sonraki
    ? `\nENVELOPE TEST FOR THE ENDING: Episode ${dizi.sonraki.no} ("${dizi.sonraki.baslik}": ${dizi.sonraki.ozet}) comes next — look ahead at that opening when choosing your ending so the final narrator bridge hands straight into its first line without a vague wrap-up.`
    : `\nENVELOPE TEST FOR THE ENDING: when choosing between plausible endings, look ahead at what episode ${dizi.no + 1}'s first line will be and pick the ending whose final narrator bridge hands straight into that concrete opening beat — never a vague wrap-up.`;
  const gags = ton === "mizahi" ? runningGagTimeline(dizi.onceki) : [];
  const gagBlock = gags.length
    ? `\nRUNNING GAGS TIMELINE (keep recurring jokes consistent across the series; call one back naturally where it fits, never force them all):\n${gags.map((g) => `- ${g.bolumler.map((b) => `Ep ${b.no}`).join(" → ")} — ${g.gag}`).join("\n")}`
    : "";
  return `

SERIES — this is episode ${dizi.no} of the series "${dizi.ad}". Open with a 2–3 line recap of where the story stands, tell
this episode's own turn of the story, and end on a cliffhanger that leads to episode ${dizi.no + 1}.${envelope}${before}${gagBlock}`;
}
