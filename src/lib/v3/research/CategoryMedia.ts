/**
 * What a topic-category recipe (content/v3/kategoriler/<id>.json) decides about the video's pictures, cover, music and
 * scene transitions (owner plan 13, 30 Nov 2026: "her konuya kendi video sistemi"). Pure functions: recipe in, a lean
 * out. Every one of them returns undefined for a war recipe and for no recipe at all, so tarih-savas and any brief
 * without a recipe is produced exactly as the studio always did.
 */
import type { KategoriTarifi } from "./CategorySelector";
import { mapModeOf, recipeExtras } from "./CategoryRecipe";
import { TRANSITIONS } from "../episode/EpisodeTypes";
import { CARD_BACKDROPS, type V3CardBackdrop, type V3Transition } from "../render/RenderPlanTypes";

/** The recipe when it asks for category behaviour at all: not war, not absent. */
function nonWar(recipe: KategoriTarifi | undefined): KategoriTarifi | undefined {
  return recipe && mapModeOf(recipe) !== "war" ? recipe : undefined;
}

/** A picture-source group the history search runs. `general` is the Wikipedia/museum/Commons search the studio always ran. */
export type SourceGroup = "general" | "nasa" | "newspaper";

/**
 * The order the picture-source groups are searched in. Recipe tokens: nasa -> NASA Images; gazete -> newspaper pages
 * (Chronicling America); every other token (donem-foto, arsiv-foto, cizim, banknot, tasarlanan-an, esa) is served by the
 * general search. A group appears where its first token stands; the general search is always there (last when the recipe
 * does not name it). Undefined: no recipe or war, the search as it always was.
 */
export function sourceOrderOf(recipe: KategoriTarifi | undefined): readonly SourceGroup[] | undefined {
  const tokens = nonWar(recipe)?.gorsel?.kaynakOnceligi;
  if (!tokens?.length) return undefined;
  const out: SourceGroup[] = [];
  for (const t of tokens) {
    const group: SourceGroup = t === "nasa" ? "nasa" : t === "gazete" ? "newspaper" : "general";
    if (!out.includes(group)) out.push(group);
  }
  if (!out.includes("general")) out.push("general");
  // A recipe that only names the general search is the studio's own search.
  return out.length === 1 ? undefined : out;
}

/** The candidate sources that are asked for first by the recipe (their pictures keep judge slots, see reservePrioritySlots). */
export function prioritySourcesOf(recipe: KategoriTarifi | undefined): readonly ("nasa" | "chronicling")[] {
  const order = sourceOrderOf(recipe);
  if (!order || order[0] === "general") return [];
  return order[0] === "nasa" ? ["nasa"] : ["chronicling"];
}

/** Whether the picture referee must also ask "is the subject recognisable at first glance" (recipe `gorsel.taninirlik`, not war). */
export function recognisabilityAsked(recipe: KategoriTarifi | undefined): boolean {
  return nonWar(recipe)?.gorsel?.taninirlik === true;
}

/** The cover style name of a non-war recipe (`kapakStili`), or undefined. */
export function thumbnailStyleOf(recipe: KategoriTarifi | undefined): string | undefined {
  const style = nonWar(recipe)?.kapakStili;
  return typeof style === "string" && style.trim() ? style.trim() : undefined;
}

/**
 * The ground a non-war recipe gives its info cards when their scene is a drawn set (`cardBackdrop`; owner, 3 Dec 2026: what
 * is behind a card must fit the topic). Undefined for war, for no recipe and for an unknown name, so those cards keep the scene.
 */
export function cardBackdropOf(recipe: KategoriTarifi | undefined): V3CardBackdrop | undefined {
  const pick = recipeExtras(nonWar(recipe)).cardBackdrop;
  return pick && (CARD_BACKDROPS as readonly string[]).includes(pick) && pick !== ("scene" as string) ? pick : undefined;
}

/** What each music bed (recipe `muzikRuhHali`) adds to the composer's caption on top of the bed's own words. */
const MUSIC_LEAN: Readonly<Record<string, string>> = {
  calm: "spacious and awe-struck, slow evolving pads, wonder before drama",
  historical: "curious and clear, a documentary of discovery, light woodwinds and strings",
  tense: "restless and ticking, building pressure like a market about to break",
  dramatic: "serious and weighty, a turning point of history, steady build",
  comedic: "wry and light, a smirk under the music",
  epic: "grand and sweeping, a big moment",
};

/** The category's colour for every music bed of the video, or undefined (war's "savas" is no bed: nothing is added). */
export function musicLeanOf(recipe: KategoriTarifi | undefined): string | undefined {
  const bed = nonWar(recipe)?.muzikRuhHali;
  return bed ? MUSIC_LEAN[bed] : undefined;
}

/** The transitions a non-war recipe allows (`gecisler`, valid tokens only), or undefined. */
export function transitionsOf(recipe: KategoriTarifi | undefined): readonly V3Transition[] | undefined {
  const list = (nonWar(recipe)?.gecisler ?? []).filter((t): t is V3Transition => (TRANSITIONS as readonly string[]).includes(t));
  return list.length ? [...new Set(list)] : undefined;
}
