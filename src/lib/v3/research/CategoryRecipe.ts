/**
 * What the topic-category recipes (content/v3/kategoriler/<id>.json) carry beyond CategorySelector's base shape, and the
 * pure helpers that turn a recipe into production decisions (owner plan 13, 30 Nov 2026: "her konuya kendi video sistemi").
 * Everything here is data in, text or a decision out: no model, no network, no process. The loader in CategorySelector
 * stays as it is; `loadRecipe` below adds the validation it lacks (id equals the file name, required fields, tokens).
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { KategoriTarifi } from "./CategorySelector";
import { INFO_CARD_KINDS, TRANSITIONS } from "../episode/EpisodeTypes";
import { CARD_BACKDROPS, type V3CardBackdrop } from "../render/RenderPlanTypes";

/**
 * How a category treats maps (owner, 30 Nov 2026, after the Eiffel Short: war machinery ran on a hotel-room swindle).
 * - war: the studio as it always was (map first, two armies, first move by 8 s). Also what a brief with no recipe gets.
 * - geo: a map scene is allowed where the story travels or a border is the point, never required.
 * - none: no map scene at all.
 */
export type MapMode = "war" | "geo" | "none";

/**
 * The humour dose a category writes with (plan 13, owner decision 3: Claude decides the tone). "today" is war, whose
 * tone stays exactly as the studio always wrote it.
 */
export type HumorDose = "high" | "medium" | "today";

/** The recipe's English twin of its Turkish prose: what an English writer prompt reads (never the Turkish text). */
export interface RecipeEn {
  readonly opening: { readonly summary: string; readonly video: string; readonly shorts: string };
  readonly sceneRecipe: string;
  readonly imageSourceNote: string;
  readonly toneNote: string;
}

/** One way to build a video of the category: its scene order in words (both languages) and a compact scene skeleton. */
export interface SceneStructure {
  readonly name: string;
  readonly tr: string;
  readonly en: string;
  /** A compact, language-neutral list of scene skeletons (real episode fields) the writer imitates. */
  readonly example: readonly Record<string, unknown>[];
}

/**
 * What the YouTube package says for a category (owner, 3 Dec 2026: "YouTube'daki açıklamaları, etiketleri, düzeltilmesi
 * gereken ne varsa düzelt"): the package prompt was history-and-war only, so an economy or space video got "history animation"
 * tags and a history hashtag. All English, because the channel's text is. `playlist` is the channel playlist's title exactly as
 * docs/v3/08_YOUTUBE_KANALI.md lists it.
 */
export interface RecipeYoutube {
  /** 6–10 evergreen search terms mixed into the topic's own tags. */
  readonly tagHints: readonly string[];
  /** Exactly two hashtags of the category; a third (the topic's own) is added per video. */
  readonly hashtags: readonly string[];
  /** One sentence about what this kind of episode is, placed in the description before the credits. */
  readonly descriptionLine: string;
  readonly playlist: string;
}

/** One language of a recipe's documentary rules: the order of the video, how evidence is told, what the cast re-enacts. */
export interface RecipeDocumentaryText {
  /** 4 to 7 beats in order: cold open on the real moment, context, turning points with dates, consequence, closing question. */
  readonly structure: readonly string[];
  /** How the real period pictures, footage, headlines and sources carry the "evidence" lines, and how a number or quote is sourced. */
  readonly evidenceLines: string;
  /** What the drawn cast acts out between the evidence, and the rule that invented dialogue is never passed off as a quote. */
  readonly reenactment: string;
}

/**
 * How a category video is told like a documentary in the studio's own way (owner, 3 Dec 2026: "her kategori videosu belgesel
 * gibi olsun ama bizim sisteme uygun"). The text of the recipe's own language sits at the top, the English twin in `en`
 * (what an English writer prompt reads), as everywhere in a recipe.
 */
export interface RecipeDocumentary extends RecipeDocumentaryText {
  readonly en: RecipeDocumentaryText;
}

/** The recipe fields the base interface does not know (all optional there; `youtube` is required for every recipe, the rest for a non-war one). */
export interface RecipeExtras {
  readonly youtube?: RecipeYoutube;
  readonly documentary?: RecipeDocumentary;
  /** The ground an info card gets when its scene is a drawn set (see Director.cardBackdropFor); never "scene". */
  readonly cardBackdrop?: Exclude<V3CardBackdrop, "scene">;
  readonly humorDose?: HumorDose;
  readonly en?: RecipeEn;
  readonly structures?: readonly SceneStructure[];
}

/**
 * Card kinds a recipe may list (plan 13 §Tarif dosyası): the four old ones and the category cards `chart`, `scale` and
 * `orbit` (the planned `grafik`/`olcek` took their English names when the renderer got them). Each must also be in
 * INFO_CARD_KINDS, which validateRecipe checks.
 */
export const RECIPE_CARD_TOKENS = ["sayac", "liste", "sema", "guc", "chart", "scale", "orbit"] as const;
/** Picture sources a recipe may list, best first (plan 13: donem-foto, nasa, gazete, tasarlanan-an, cizim + the ones the tables name). */
export const RECIPE_SOURCE_TOKENS = ["donem-foto", "arsiv-foto", "nasa", "esa", "gazete", "banknot", "tasarlanan-an", "cizim"] as const;
/** The six music beds (audio/music/MusicLibrary.MUSIC_MOODS): a recipe's `muzikRuhHali` leans toward one of them. */
const MUSIC_BEDS = ["epic", "dramatic", "tense", "calm", "historical", "comedic"] as const;
const OPENING_KINDS = ["harita", "ikon-resim", "sahne", "sayac"] as const;
const MAP_USES = ["her-zaman", "cografya-gerekirse", "hayir"] as const;
const DOSES = ["high", "medium", "today"] as const;

/** The recipe with its extra fields typed (CategorySelector's loader returns the raw object cast to the base type). */
export function recipeExtras(recipe: KategoriTarifi | undefined): RecipeExtras {
  return (recipe ?? {}) as RecipeExtras;
}

/**
 * The map mode a recipe asks for. `her-zaman` or `kaliteOlcutleri.savasKontrolleri` true is war (tarih-savas), and so is
 * no recipe at all: the old behaviour stays the default. `cografya-gerekirse` is geo, `hayir` is none.
 */
export function mapModeOf(recipe: KategoriTarifi | undefined): MapMode {
  if (!recipe) return "war";
  if (recipe.kaliteOlcutleri?.savasKontrolleri === true || recipe.harita?.kullan === "her-zaman") return "war";
  if (recipe.harita?.kullan === "cografya-gerekirse") return "geo";
  if (recipe.harita?.kullan === "hayir") return "none";
  // An unreadable value keeps the studio's old behaviour rather than silently dropping its checks.
  return "war";
}

const fold = (s: string): string => s.replace(/ı/g, "i").replace(/İ/g, "I").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** FNV-1a (32 bit) of a string: the deterministic choice that keeps two runs of one topic on one structure. */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The scene structure a video of this category is built on (owner plan 13: the same four-scene pattern in every video is
 * what YouTube's "inauthentic content" policy flags). Chosen by a hash of the topic, so the same topic always gets the
 * same one and consecutive videos on different topics usually differ. Undefined when the recipe lists none.
 */
export function pickStructure(recipe: KategoriTarifi | undefined, topic: string): { readonly index: number; readonly total: number; readonly structure: SceneStructure } | undefined {
  const list = recipeExtras(recipe).structures;
  if (!list?.length) return undefined;
  const index = fnv1a(fold(topic).replace(/\s+/g, " ").trim()) % list.length;
  return { index, total: list.length, structure: list[index]! };
}

/**
 * The YouTube package fields of a recipe, undefined only when there is no recipe (a recipe-less production's package stays
 * as the studio always wrote it, byte for byte). Every recipe carries them since the owner gave war its block too
 * (4 Dec 2026: "Battles & Empires — Animated War History"); validateRecipe checks their shape.
 */
export function recipeYoutube(recipe: KategoriTarifi | undefined): RecipeYoutube | undefined {
  return recipe ? recipeExtras(recipe).youtube : undefined;
}

/**
 * The documentary rules of a recipe, undefined for war and for no recipe (their writer prompt stays as the studio always
 * wrote it, byte for byte). Only a non-war recipe carries them; validateRecipe checks their shape.
 */
export function recipeDocumentary(recipe: KategoriTarifi | undefined): RecipeDocumentary | undefined {
  if (!recipe || mapModeOf(recipe) === "war") return undefined;
  return recipeExtras(recipe).documentary;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** A non-war recipe says what its first turn is, checkably (kaliteOlcutleri.firstTurn, read by council/FirstTurn). */
function firstTurnProblems(fileId: string, quality: Record<string, unknown> | undefined): string[] {
  const t = quality?.firstTurn;
  if (!isRecord(t)) return [`${fileId}: kaliteOlcutleri.firstTurn is required for a category that is not war`];
  const out: string[] = [];
  if (!nonEmpty(t.kind)) out.push(`${fileId}: firstTurn.kind missing`);
  if (typeof t.maxSeconds !== "number" || !(t.maxSeconds > 0 && t.maxSeconds <= 30)) out.push(`${fileId}: firstTurn.maxSeconds must be a number of seconds, above 0 and at most 30`);
  if (!Array.isArray(t.cardKinds) || !t.cardKinds.every((k) => (INFO_CARD_KINDS as readonly unknown[]).includes(k))) out.push(`${fileId}: firstTurn.cardKinds must be a list of info card kinds (${INFO_CARD_KINDS.join("|")})`);
  if (typeof t.pictureCounts !== "boolean") out.push(`${fileId}: firstTurn.pictureCounts must be true or false`);
  if (!Array.isArray(t.cues) || !t.cues.every(nonEmpty)) out.push(`${fileId}: firstTurn.cues must be a list of words`);
  else if (!t.cues.length && !(Array.isArray(t.cardKinds) && t.cardKinds.length) && t.pictureCounts !== true) out.push(`${fileId}: firstTurn has no way to be seen (no cues, no cards, no pictures)`);
  const tempo = quality?.tempo;
  const gap = isRecord(tempo) ? tempo.maxEventGapS : undefined;
  if (gap !== undefined && !(typeof gap === "number" && gap >= 2 && gap <= 20)) out.push(`${fileId}: tempo.maxEventGapS must be 2 to 20 seconds`);
  return out;
}

/**
 * The problems of a recipe's `youtube` block (shape only). Every recipe carries one, war included since the owner's
 * 4 Dec 2026 decision; the playlist names are the owner's, kept in docs/v3/08_YOUTUBE_KANALI.md.
 */
function youtubeProblems(fileId: string, y: unknown): string[] {
  if (y === undefined) return [`${fileId}: "youtube" (tagHints, hashtags, descriptionLine, playlist) is required for every category`];
  if (!isRecord(y)) return [`${fileId}: "youtube" must be an object`];
  const out: string[] = [];
  const hints = y.tagHints;
  if (!Array.isArray(hints) || hints.length < 6 || hints.length > 10 || !hints.every((h) => nonEmpty(h) && h.length <= 40 && !/[#,"<>]/.test(h))) out.push(`${fileId}: youtube.tagHints must be 6 to 10 search terms (at most 40 characters, no #, comma or quote)`);
  else if (new Set(hints.map((h: string) => h.trim().toLowerCase())).size !== hints.length) out.push(`${fileId}: youtube.tagHints repeats a term`);
  const tags = y.hashtags;
  if (!Array.isArray(tags) || tags.length !== 2 || !tags.every((h) => typeof h === "string" && /^#[A-Za-z0-9]{2,29}$/.test(h)) || String(tags[0]).toLowerCase() === String(tags[1]).toLowerCase()) out.push(`${fileId}: youtube.hashtags must be exactly two different hashtags without spaces (like "#Economics")`);
  if (!nonEmpty(y.descriptionLine) || y.descriptionLine.length > 200 || /[\r\n]/.test(y.descriptionLine)) out.push(`${fileId}: youtube.descriptionLine must be one sentence of at most 200 characters`);
  if (!nonEmpty(y.playlist) || y.playlist.length > 100 || /[\r\n<>]/.test(y.playlist)) out.push(`${fileId}: youtube.playlist must be the channel playlist title (at most 100 characters)`);
  return out;
}

/** One language of a recipe's `documentary` block (the order of beats and the two rules, each a bounded sentence or two). */
function documentaryTextProblems(where: string, d: unknown): string[] {
  if (!isRecord(d)) return [`${where} must be an object (structure, evidenceLines, reenactment)`];
  const out: string[] = [];
  const beats = d.structure;
  if (!Array.isArray(beats) || beats.length < 4 || beats.length > 7 || !beats.every((b) => nonEmpty(b) && b.length <= 320 && !/[\r\n]/.test(b))) out.push(`${where}.structure must be 4 to 7 beats, each one line of at most 320 characters`);
  for (const key of ["evidenceLines", "reenactment"] as const) {
    const v = d[key];
    if (!nonEmpty(v) || v.length > 700 || /[\r\n]/.test(v)) out.push(`${where}.${key} must be one line of at most 700 characters`);
  }
  return out;
}

/** The problems of a recipe's documentary rules and card backdrop (both required for a category that is not war, forbidden for war). */
function documentaryProblems(fileId: string, r: Record<string, unknown>, war: boolean): string[] {
  if (war) {
    const extra = ["documentary", "cardBackdrop"].filter((k) => r[k] !== undefined);
    return extra.map((k) => `${fileId}: a war recipe must not carry "${k}" (its prompt and its cards stay as the studio always made them)`);
  }
  const out: string[] = [];
  const d = r.documentary;
  if (d === undefined) out.push(`${fileId}: "documentary" (structure, evidenceLines, reenactment and its en twin) is required for a category that is not war`);
  else if (!isRecord(d)) out.push(`${fileId}: "documentary" must be an object`);
  else {
    out.push(...documentaryTextProblems(`${fileId}: documentary`, d), ...documentaryTextProblems(`${fileId}: documentary.en`, d.en));
    if (Array.isArray(d.structure) && isRecord(d.en) && Array.isArray(d.en.structure) && d.structure.length !== d.en.structure.length) out.push(`${fileId}: documentary.en.structure must have as many beats as documentary.structure`);
  }
  const pick = r.cardBackdrop;
  if (!(CARD_BACKDROPS as readonly unknown[]).includes(pick) || pick === "scene") out.push(`${fileId}: "cardBackdrop" is required for a category that is not war: one of ${CARD_BACKDROPS.filter((b) => b !== "scene").join("|")}`);
  return out;
}

/**
 * The problems of a recipe as raw JSON, empty when it is sound. Checked: the id equals the file's name; the base fields
 * the selector needs; the enums (opening kind, map use, humour dose); card, picture-source and transition tokens; the
 * YouTube package fields every recipe carries; and, for every recipe that is not war, the pieces the writer prompt reads
 * (the English twin, a humour dose, at least two scene structures, the documentary rules and the card backdrop). `fileId`
 * is the name of the file without ".json".
 */
export function validateRecipe(raw: unknown, fileId: string): string[] {
  const out: string[] = [];
  if (!isRecord(raw)) return [`${fileId}: not a JSON object`];
  const r = raw;
  if (r.id !== fileId) out.push(`${fileId}: "id" is ${JSON.stringify(r.id)}, must equal the file name`);
  if (!nonEmpty(r.tanim)) out.push(`${fileId}: "tanim" missing`);
  for (const key of ["ornekKonular", "tanimaIpuclari"] as const) {
    if (!Array.isArray(r[key]) || !r[key].length || !r[key].every(nonEmpty)) out.push(`${fileId}: "${key}" must be a non-empty list of strings`);
  }
  const acilis = r.acilis;
  if (!isRecord(acilis)) out.push(`${fileId}: "acilis" missing`);
  else {
    if (!(OPENING_KINDS as readonly unknown[]).includes(acilis.tur)) out.push(`${fileId}: acilis.tur ${JSON.stringify(acilis.tur)} is not one of ${OPENING_KINDS.join("|")}`);
    for (const key of ["aciklama", "video", "shorts"] as const) if (!nonEmpty(acilis[key])) out.push(`${fileId}: acilis.${key} missing`);
  }
  const harita = r.harita;
  if (!isRecord(harita)) out.push(`${fileId}: "harita" missing`);
  else if (!(MAP_USES as readonly unknown[]).includes(harita.kullan)) out.push(`${fileId}: harita.kullan ${JSON.stringify(harita.kullan)} is not one of ${MAP_USES.join("|")}`);
  if (!nonEmpty(r.sahneTarifi)) out.push(`${fileId}: "sahneTarifi" missing`);
  const kartlar = r.kartlar;
  if (!Array.isArray(kartlar) || !kartlar.length) out.push(`${fileId}: "kartlar" must be a non-empty list`);
  else for (const k of kartlar) if (!(RECIPE_CARD_TOKENS as readonly unknown[]).includes(k)) out.push(`${fileId}: kartlar token ${JSON.stringify(k)} is not one of ${RECIPE_CARD_TOKENS.join("|")}`);
  const gecisler = r.gecisler;
  if (!Array.isArray(gecisler) || !gecisler.length) out.push(`${fileId}: "gecisler" must be a non-empty list`);
  else for (const g of gecisler) if (!(TRANSITIONS as readonly unknown[]).includes(g)) out.push(`${fileId}: gecisler token ${JSON.stringify(g)} is not one of ${TRANSITIONS.join("|")}`);
  if (!nonEmpty(r.muzikRuhHali)) out.push(`${fileId}: "muzikRuhHali" missing`);
  if (!nonEmpty(r.kapakStili)) out.push(`${fileId}: "kapakStili" missing`);
  const gorsel = r.gorsel;
  if (!isRecord(gorsel)) out.push(`${fileId}: "gorsel" missing`);
  else {
    const sources = gorsel.kaynakOnceligi;
    if (!Array.isArray(sources) || !sources.length) out.push(`${fileId}: gorsel.kaynakOnceligi must be a non-empty list`);
    else for (const s of sources) if (!(RECIPE_SOURCE_TOKENS as readonly unknown[]).includes(s)) out.push(`${fileId}: gorsel.kaynakOnceligi token ${JSON.stringify(s)} is not one of ${RECIPE_SOURCE_TOKENS.join("|")}`);
    if (!nonEmpty(gorsel.gorselKaynakNotu)) out.push(`${fileId}: gorsel.gorselKaynakNotu missing`);
  }
  if (!isRecord(r.kaliteOlcutleri)) out.push(`${fileId}: "kaliteOlcutleri" missing`);
  else if (typeof r.kaliteOlcutleri.savasKontrolleri !== "boolean") out.push(`${fileId}: kaliteOlcutleri.savasKontrolleri must be true or false`);
  if (r.humorDose !== undefined && !(DOSES as readonly unknown[]).includes(r.humorDose)) out.push(`${fileId}: humorDose ${JSON.stringify(r.humorDose)} is not one of ${DOSES.join("|")}`);
  const mode = mapModeOf(r as unknown as KategoriTarifi);
  out.push(...youtubeProblems(fileId, r.youtube));
  out.push(...documentaryProblems(fileId, r, mode === "war"));
  if (mode === "war") {
    if (r.humorDose !== "today") out.push(`${fileId}: a war recipe must say "humorDose": "today" (its tone is the studio's own)`);
  } else {
    if (r.humorDose !== "high" && r.humorDose !== "medium") out.push(`${fileId}: "humorDose" (high|medium) is required for a category that is not war`);
    if (typeof r.muzikRuhHali === "string" && !(MUSIC_BEDS as readonly string[]).includes(r.muzikRuhHali)) out.push(`${fileId}: muzikRuhHali ${JSON.stringify(r.muzikRuhHali)} must be one of the music beds ${MUSIC_BEDS.join("|")}`);
    const en = r.en;
    if (!isRecord(en)) out.push(`${fileId}: "en" (the English twin) is required for a category that is not war`);
    else {
      const eo = en.opening;
      if (!isRecord(eo) || !nonEmpty(eo.summary) || !nonEmpty(eo.video) || !nonEmpty(eo.shorts)) out.push(`${fileId}: en.opening needs summary, video and shorts`);
      for (const key of ["sceneRecipe", "imageSourceNote", "toneNote"] as const) if (!nonEmpty(en[key])) out.push(`${fileId}: en.${key} missing`);
    }
    out.push(...firstTurnProblems(fileId, isRecord(r.kaliteOlcutleri) ? r.kaliteOlcutleri : undefined));
    const list = r.structures;
    if (!Array.isArray(list) || list.length < 2) out.push(`${fileId}: "structures" needs at least two structures`);
    else {
      const names = new Set<string>();
      list.forEach((s: unknown, i: number) => {
        if (!isRecord(s) || !nonEmpty(s.name) || !nonEmpty(s.tr) || !nonEmpty(s.en) || !Array.isArray(s.example) || !s.example.length) out.push(`${fileId}: structures[${i}] needs name, tr, en and a non-empty example`);
        else {
          if (names.has(s.name)) out.push(`${fileId}: structures[${i}] repeats the name ${JSON.stringify(s.name)}`);
          names.add(s.name);
        }
      });
    }
    // A card the renderer cannot draw yet must not be asked of the writer.
    if (Array.isArray(kartlar)) for (const k of kartlar) if ((RECIPE_CARD_TOKENS as readonly unknown[]).includes(k) && !(INFO_CARD_KINDS as readonly unknown[]).includes(k)) out.push(`${fileId}: kartlar lists "${String(k)}", which the renderer does not draw yet (INFO_CARD_KINDS: ${INFO_CARD_KINDS.join("|")})`);
  }
  return out;
}

/** Every recipe file's name (without ".json") under content/v3/kategoriler, the schema file left out. */
export function recipeIds(contentRoot: string): string[] {
  const dir = join(contentRoot, "kategoriler");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "tarif.schema.json").map((f) => f.slice(0, -5)).sort();
}

/**
 * Loads one recipe and refuses an unsound one with every problem named (CategorySelector.kategoriYukle only checks five
 * fields). Missing file: throws. The returned object is the recipe as written, extra fields included.
 */
export function loadRecipe(contentRoot: string, id: string): KategoriTarifi {
  const file = join(contentRoot, "kategoriler", `${id}.json`);
  if (!existsSync(file)) throw new Error(`Kategori tarifi bulunamadı: ${file}`);
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  const problems = validateRecipe(raw, id);
  if (problems.length) throw new Error(`Geçersiz kategori tarifi ${file}: ${problems.join("; ")}`);
  return raw as KategoriTarifi;
}

/** The recipe named by `id`, or undefined for an id with no file (the studio's old behaviour: no recipe). Unsound: throws. */
export function loadRecipeIfAny(contentRoot: string, id: string | undefined): KategoriTarifi | undefined {
  if (!id || !recipeIds(contentRoot).includes(id)) return undefined;
  return loadRecipe(contentRoot, id);
}
