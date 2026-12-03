import type { KategoriTarifi } from "../research/CategorySelector";
import { mapModeOf } from "../research/CategoryRecipe";
import { splitDirections } from "../tts/StageDirections";

/**
 * The quality gate's "first turn" row per category (owner plan 30 Nov 2026, docs/v3/13: "kalite kapısı kategoriye göre").
 * The Eiffel Short (30 Nov) was asked for a war's first move — two sides, a charge — and a hotel-room swindle failed it.
 * War keeps its first-move rows (ShortOpening.openingScreenChecks, byte for byte); every other category states its own
 * first turn in `kaliteOlcutleri.firstTurn` (the money crashing, the discovery moment, the launch…) and is checked here from
 * what the episode plan and the voice timeline already say, in the first `maxSeconds`: a narration line with one of the
 * category's cue words, an info card of its kinds, or (when the recipe says so) a real picture on screen.
 * Pure: no file, no model, no network.
 */

interface TurnLine { readonly metin?: string }
interface TurnCard { readonly tur?: string; readonly satir?: number }
interface TurnScene { readonly satirlar?: readonly TurnLine[]; readonly bilgi_kartlari?: readonly TurnCard[] }
export interface TurnEpisode { readonly sahneler?: readonly TurnScene[] }

export interface TurnEvidence {
  /** What shows the turn: "cue", "card" or "picture". */
  readonly via: "cue" | "card" | "picture";
  readonly detail: string;
  readonly atS: number;
}

const fold = (text: string) => text.replace(/ı/g, "i").replace(/İ/g, "I").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A cue is a folded word stem that begins a word ("collaps" in "collapsed"; never in the middle of one). */
export function cueRegex(cue: string): RegExp {
  return new RegExp(`(^|[^a-z0-9])${escape(fold(cue).trim())}`);
}

/**
 * Whether a category's first turn shows within `kaliteOlcutleri.firstTurn.maxSeconds` — the earliest evidence, or none.
 * `lineStart(scene, line)` gives a line's start in seconds on the voice timeline (undefined: not on it); `pictures` are the
 * real pictures' windows in absolute seconds. Undefined for a recipe that has no firstTurn (war, or no recipe).
 */
export function firstTurnEvidence(
  episode: TurnEpisode,
  recipe: KategoriTarifi | undefined,
  lineStart: (scene: number, line: number) => number | undefined,
  pictures: readonly { readonly start: number; readonly end: number }[],
): { readonly maxSeconds: number; readonly kind: string; readonly found?: TurnEvidence } | undefined {
  const turn = recipe?.kaliteOlcutleri?.firstTurn;
  if (!recipe || !turn || mapModeOf(recipe) === "war") return undefined;
  const cues = turn.cues.map((c) => ({ cue: c, re: cueRegex(c) }));
  const found: TurnEvidence[] = [];
  for (const [si, scene] of (episode.sahneler ?? []).entries()) {
    for (const [li, line] of (scene.satirlar ?? []).entries()) {
      const at = lineStart(si, li);
      if (at === undefined || at > turn.maxSeconds) continue;
      const speech = fold(splitDirections(typeof line.metin === "string" ? line.metin : "").speech);
      const hit = cues.find((c) => c.re.test(speech));
      if (hit) found.push({ via: "cue", detail: `"${hit.cue}" in ${si + 1}. scene line ${li + 1}`, atS: at });
      const card = (scene.bilgi_kartlari ?? []).find((k) => k.satir === li && typeof k.tur === "string" && turn.cardKinds.includes(k.tur));
      if (card) found.push({ via: "card", detail: `${card.tur} card in ${si + 1}. scene line ${li + 1}`, atS: at });
    }
  }
  if (turn.pictureCounts) for (const p of pictures) if (p.start <= turn.maxSeconds) found.push({ via: "picture", detail: "a real picture", atS: Math.max(0, p.start) });
  const first = found.sort((a, b) => a.atS - b.atS)[0];
  return { maxSeconds: turn.maxSeconds, kind: turn.kind, ...(first ? { found: first } : {}) };
}

/**
 * The gate row for a category's first turn (Shorts), `Açılışta ilk dönüş: …`; none for war or a recipe without one. The
 * row names what the recipe calls the turn (`ilkDonus`) so the owner reads the same words as the recipe.
 */
export function firstTurnCheck(
  episode: TurnEpisode,
  recipe: KategoriTarifi | undefined,
  lineStart: (scene: number, line: number) => number | undefined,
  pictures: readonly { readonly start: number; readonly end: number }[],
): { readonly ok: boolean; readonly text: string } | undefined {
  const r = firstTurnEvidence(episode, recipe, lineStart, pictures);
  if (!r) return undefined;
  const label = recipe!.kaliteOlcutleri?.ilkDonus ?? r.kind;
  const f = r.found;
  return {
    ok: f !== undefined,
    text: `Açılışta ilk dönüş (${label}): ${f ? `${f.atS.toFixed(1)} sn'de (${f.detail}${f.via === "picture" ? "" : `, ${f.via === "cue" ? "anlatım" : "kart"}`})` : `ilk ${r.maxSeconds} sn içinde GÖRÜNMÜYOR`} (hedef ≤ ${r.maxSeconds} sn: bu kategorinin ilk dönüşü; harita hamlesi ve iki taraf aranmaz)`,
  };
}

/**
 * The longest stretch without a picture event this category allows (`kaliteOlcutleri.tempo.maxEventGapS`), else `fallback`
 * (war and every recipe without the key keep the gate's own number).
 */
export function maxEventGapOf(recipe: KategoriTarifi | undefined, fallback: number): number {
  const gap = recipe?.kaliteOlcutleri?.tempo?.maxEventGapS;
  return typeof gap === "number" && gap > 0 && mapModeOf(recipe) !== "war" ? gap : fallback;
}
