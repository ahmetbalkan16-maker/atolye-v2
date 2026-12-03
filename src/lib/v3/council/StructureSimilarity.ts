import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import type { Episode } from "../episode/EpisodeTypes";
import { listOrders } from "../orders/ProductionOrders";
import { isDelivered } from "../publish/PublishApproval";
import { videoKind, type VideoKind } from "../publish/PublishCalendar";
import type { GateCheck } from "./QualityGate";

/**
 * "The same structure as the last videos" (owner, 30 Nov 2026, the monetisation rules: YouTube demonetises mass-produced,
 * repetitive channels as "inauthentic content"). A video's structure is the order of its scene kinds — a map, a
 * character scene, an info card, a photo/picture scene — taken from the episode plan itself. This video's order is
 * compared with that of each of the last delivered videos of the same kind (Short with Short); the mean similarity at or
 * above SAME_STRUCTURE is a warning row in the gate (never a blocker: a recipe repeats on purpose, but not scene for
 * scene). Reads only: the orders and their episode.json, nothing is written.
 */

export type SceneShape = "map" | "scene" | "card" | "picture";

/** How many earlier delivered videos of the same kind are compared. */
export const STRUCTURE_LAST_N = 5;
/** Mean similarity (0..1) from which the structure counts as the same. */
export const SAME_STRUCTURE = 0.8;
/** Fewer earlier videos than this say nothing about a pattern: the row is not measured. */
export const STRUCTURE_MIN_VIDEOS = 3;

/** One scene's shape: a map, a photo scene, an info-card scene, else a character scene. */
export function sceneShape(scene: Pick<Episode["sahneler"][number], "harita" | "kip" | "bilgi_kartlari">): SceneShape {
  if (scene.harita) return "map";
  if (scene.kip === "fotograf") return "picture";
  if (scene.bilgi_kartlari?.length) return "card";
  return "scene";
}

export const sceneShapes = (episode: Pick<Episode, "sahneler">): SceneShape[] => episode.sahneler.map(sceneShape);

/** 1 − (edit distance ÷ longer length) of two shape sequences: 1 is the same order, 0 nothing in common. */
export function sequenceSimilarity(a: readonly string[], b: readonly string[]): number {
  const n = Math.max(a.length, b.length);
  if (n === 0) return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    prev = row;
  }
  return Math.round((1 - prev[b.length]! / n) * 1000) / 1000;
}

export interface StructureComparison {
  /** The mean similarity to the compared videos; undefined with fewer than STRUCTURE_MIN_VIDEOS of them. */
  readonly mean?: number;
  readonly highest?: number;
  readonly compared: number;
}

export function compareStructure(mine: readonly string[], earlier: readonly (readonly string[])[]): StructureComparison {
  if (earlier.length < STRUCTURE_MIN_VIDEOS) return { compared: earlier.length };
  const sims = earlier.map((e) => sequenceSimilarity(mine, e));
  return { mean: Math.round((sims.reduce((s, x) => s + x, 0) / sims.length) * 1000) / 1000, highest: Math.max(...sims), compared: sims.length };
}

/**
 * The shape sequences of the last `n` delivered videos of `kind` (newest first by delivery), read from each order's
 * episode.json. `exceptDir` is the production being checked (its own order is not its own predecessor). An order whose
 * episode cannot be read is skipped and counted in `unreadable`, never silently.
 */
export async function recentStructures(workRoot: string, kind: VideoKind, opts: { readonly exceptDir?: string; readonly n?: number } = {}): Promise<{ readonly sequences: SceneShape[][]; readonly unreadable: number }> {
  const same = (a: string | undefined, b: string) => a !== undefined && path.resolve(a) === path.resolve(b);
  const delivered = (await listOrders(workRoot))
    .map((x) => x.order)
    .filter((o) => isDelivered(o) && videoKind(o.sure) === kind && o.cikti && !(opts.exceptDir && same(o.cikti, opts.exceptDir)))
    .sort((a, b) => (b.bitis ?? b.olusturuldu).localeCompare(a.bitis ?? a.olusturuldu))
    .slice(0, opts.n ?? STRUCTURE_LAST_N);
  const sequences: SceneShape[][] = [];
  let unreadable = 0;
  for (const o of delivered) {
    const file = path.join(o.cikti!, "episode.json");
    try {
      if (!existsSync(file)) throw new Error("episode.json yok");
      const episode = JSON.parse(await fs.readFile(file, "utf8")) as Pick<Episode, "sahneler">;
      if (!Array.isArray(episode.sahneler)) throw new Error("sahneler yok");
      sequences.push(sceneShapes(episode));
    } catch {
      unreadable++;
    }
  }
  return { sequences, unreadable };
}

/**
 * The gate row: a warning in the story area (weight 2, never a blocker) when this video's scene order is as good as the
 * last videos'. Unmeasured while too few earlier videos exist.
 */
export function structureCheck(mine: readonly string[], earlier: readonly (readonly string[])[], unreadable = 0): GateCheck {
  const c = compareStructure(mine, earlier);
  if (c.mean === undefined) return { stage: "sahneler", area: "hikaye", ok: true, unmeasured: true, text: `Yapı tekrarı: ölçülmedi (aynı türden ${c.compared} teslim edilmiş video var, en az ${STRUCTURE_MIN_VIDEOS} gerekir${unreadable ? `; ${unreadable} videonun bölüm dosyası okunamadı` : ""})` };
  const same = c.mean >= SAME_STRUCTURE;
  return {
    stage: "sahneler",
    area: "hikaye",
    ok: !same,
    weight: 2,
    text: `Yapı tekrarı: sahne sırası (harita/sahne/kart/görsel) son ${c.compared} videoyla ${same ? "AYNI" : "farklı"} — benzerlik ortalama %${Math.round(c.mean * 100)}, en yüksek %${Math.round(c.highest! * 100)} (uyarı eşiği %${Math.round(SAME_STRUCTURE * 100)}; kanal özgün olmayan, tekrarlayan içerik sayılmasın)`,
  };
}
