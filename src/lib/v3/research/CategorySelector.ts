import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { findHint, type HintMatch, wordsOf } from "./TopicWords";

function readJsonSync<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

/**
 * A topic-category recipe: pure data, no code. One JSON per category under
 * content/v3/kategoriler/<id>.json. The production line never forks on category;
 * it only reads this recipe and branches on its fields.
 */
export interface KategoriAcilis {
  readonly tur: "harita" | "ikon-resim" | "sahne" | "sayac";
  readonly ilkSatirMin?: number;
  readonly aciklama?: string;
  readonly video?: string;
  readonly shorts?: string;
}

export interface KategoriHarita {
  readonly kullan: "her-zaman" | "cografya-gerekirse" | "hayir";
  readonly birliklerZorunlu?: boolean;
  readonly ilkHamleMaxSn?: number;
}

export interface KategoriGorsel {
  readonly kaynakOnceligi?: readonly string[];
  readonly taninirlik?: boolean;
  readonly gorselKaynakNotu?: string;
}

/**
 * What a category's "first turn" is, checkably (owner plan 30 Nov 2026: "ilk dönüş" per category — war: the first move;
 * economy: the money crashing or spiking; science: the discovery moment; space: the launch or arrival). The quality gate
 * (council/FirstTurn) finds it in the Short's first `maxSeconds` from the narration words (`cues`, folded stems), an info
 * card of `cardKinds` or, when `pictureCounts`, a real picture on screen. English keys: new data is English.
 */
export interface KategoriFirstTurn {
  readonly kind: string;
  readonly maxSeconds: number;
  readonly cardKinds: readonly string[];
  readonly pictureCounts: boolean;
  readonly cues: readonly string[];
}

export interface KategoriKaliteOlcutleri {
  readonly ilkDonus?: string;
  /** Tempo targets; `maxEventGapS` (optional) replaces the gate's "longest gap without an event" ceiling for this category. */
  readonly tempo?: Record<string, unknown> & { readonly maxEventGapS?: number };
  readonly savasKontrolleri?: boolean;
  readonly acilisHaritaZorunlu?: boolean;
  /** Required of every recipe that is not war (CategoryRecipe.validateRecipe). */
  readonly firstTurn?: KategoriFirstTurn;
}

export interface KategoriTarifi {
  readonly id: string;
  readonly tanim: string;
  readonly ornekKonular: readonly string[];
  /** Turkish selector hints (whole words; a word of 5+ letters or ending in `*` also matches its endings). */
  readonly tanimaIpuclari: readonly string[];
  /** English selector hints, matched the same way (orders default to English; 3 Dec 2026 audit). */
  readonly keywordsEn?: readonly string[];
  /** The recipe's own advertiser-friendliness; the topic's words (orders/AdRisk) decide for the single order. */
  readonly adRisk?: { readonly default: "safe" | "limited"; readonly caution?: string };
  readonly acilis: KategoriAcilis;
  readonly sahneTarifi?: string;
  readonly harita: KategoriHarita;
  readonly gorsel?: KategoriGorsel;
  readonly kartlar?: readonly string[];
  readonly gecisler?: readonly string[];
  readonly muzikRuhHali?: string;
  readonly kapakStili?: string;
  readonly kaliteOlcutleri?: KategoriKaliteOlcutleri;
}

/**
 * Result of category selection. `guven` is a deterministic 0–1 score.
 * When nothing matched, `kategori` is CATEGORY_UNKNOWN (never a silent war recipe, 3 Dec 2026 audit).
 */
export interface KategoriSecimi {
  /** A recipe id, or CATEGORY_UNKNOWN when no recipe matched at all. */
  readonly kategori: string;
  readonly guven: number;
  readonly gerekce: string;
  /** True when the production must stop and the owner be asked (confidence under the threshold). */
  readonly ask: boolean;
  /** Filled when confidence is below the threshold: the best candidate, if there is one. */
  readonly onerilenKategori?: string;
  /** The runner-up recipe, told to the owner beside the suggestion. */
  readonly runnerUp?: string;
}

/** Threshold below which AYAS must ask the owner before starting production. */
export const KATEGORI_GUVEN_ESIGI = 0.6;

/** The category of a topic nothing matched: the production waits for the owner's answer. */
export const CATEGORY_UNKNOWN = "unknown";

/** Thrown when a production must stop and ask the owner for the category (the selector was unsure). */
export class CategoryUnsure extends Error {
  readonly selection: KategoriSecimi;
  constructor(selection: KategoriSecimi) {
    super(`V3_CATEGORY_UNSURE: ${selection.gerekce} Öneri: ${selection.onerilenKategori ?? "yok"}${selection.runnerUp ? `, ikinci aday: ${selection.runnerUp}` : ""}. --kategori <ad> ile ver ya da sipariş için "yapim.ts category <sipariş id> <kategori>" de.`);
    this.name = "CategoryUnsure";
    this.selection = selection;
  }
}

const KATEGORI_DIZINI = "kategoriler";

/** content/v3/kategoriler/<id>.json yolu. */
export function kategoriDosyaYolu(contentRoot: string, kategoriId: string): string {
  return join(contentRoot, KATEGORI_DIZINI, `${kategoriId}.json`);
}

/** Tüm kategori tarif dosyalarını listeler (şema dosyası hariç; dosya yoksa boş dizin). */
export function kategoriListesi(contentRoot: string): readonly string[] {
  const dir = join(contentRoot, KATEGORI_DIZINI);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.endsWith(".schema.json"))
    .map((f) => f.slice(0, -5))
    .sort();
}

/** Tek bir kategori tarifini yükler. Yoksa hata fırlatır. */
export function kategoriYukle(contentRoot: string, kategoriId: string): KategoriTarifi {
  const dosya = kategoriDosyaYolu(contentRoot, kategoriId);
  if (!existsSync(dosya)) {
    throw new Error(`Kategori tarifi bulunamadı: ${dosya}`);
  }
  const raw = readJsonSync<Record<string, unknown>>(dosya);
  const t = raw as Partial<KategoriTarifi>;
  if (!t.id || !t.tanim || !Array.isArray(t.ornekKonular) || !Array.isArray(t.tanimaIpuclari) || !t.acilis || !t.harita) {
    throw new Error(`Geçersiz kategori tarifi: ${dosya}`);
  }
  if (t.keywordsEn !== undefined && !Array.isArray(t.keywordsEn)) throw new Error(`Geçersiz kategori tarifi (keywordsEn dizi olmalı): ${dosya}`);
  return t as KategoriTarifi;
}

export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}

/**
 * The owner's own `--kategori` value must name a recipe. Until 3 Dec 2026 any text came back with confidence 1
 * ("ekonmi" started a production under a recipe that does not exist).
 */
export function validateCategory(contentRoot: string, given: string): string {
  const list = kategoriListesi(contentRoot);
  if (list.includes(given)) return given;
  const near = list.find((id) => editDistance(id, given.trim().toLowerCase()) <= 2);
  throw new Error(`V3_CATEGORY_UNKNOWN: "${given}" diye bir kategori yok${near ? ` (${near} mi demek istedin?)` : ""}; geçerli olanlar: ${list.join(", ")}`);
}

interface Match extends HintMatch {
  readonly category: string;
  readonly example: boolean;
}

/** Matches of every recipe's example topics and hints in `words`; a match inside a longer match ("war" in "cold war") is dropped. */
function matchesOf(words: readonly string[], recipes: readonly KategoriTarifi[], withExamples: boolean): readonly Match[] {
  const all: Match[] = [];
  for (const t of recipes) {
    if (withExamples) for (const o of t.ornekKonular) for (const m of findHint(words, o)) all.push({ ...m, category: t.id, example: true });
    for (const h of [...t.tanimaIpuclari, ...(t.keywordsEn ?? [])]) for (const m of findHint(words, h)) all.push({ ...m, category: t.id, example: false });
  }
  const length = (m: HintMatch) => m.end - m.start;
  return all.filter((m) => !all.some((n) => n !== m && n.start <= m.start && m.end <= n.end && length(n) > length(m)));
}

/** One hint hit is the least a recipe can be chosen on; two or three raise it; an example topic is near-certain. */
function confidenceOf(example: boolean, hints: number): number {
  if (example) return hints > 0 ? 0.95 : 0.9;
  if (hints >= 3) return 0.9;
  if (hints >= 2) return 0.8;
  if (hints >= 1) return 0.65;
  if (hints >= 0.5) return 0.5;
  return 0;
}

/** Two recipes this close are an honest tie: the owner decides. */
const TIE_MARGIN = 0.15;
/** The research text alone never makes a choice surer than this (an extract talks about many things). */
const RESEARCH_CAP = 0.75;

interface Score {
  readonly id: string;
  readonly definition: string;
  readonly confidence: number;
  readonly matched: readonly string[];
}

function scoreRecipes(words: readonly string[], recipes: readonly KategoriTarifi[], fromResearch: boolean): readonly Score[] {
  const found = matchesOf(words, recipes, !fromResearch);
  return recipes
    .map((t): Score => {
      const mine = found.filter((m) => m.category === t.id);
      const example = mine.some((m) => m.example);
      const hints = [...new Set(mine.filter((m) => !m.example).map((m) => m.hint))];
      const matched = [...new Set(mine.map((m) => m.hint))];
      const confidence = fromResearch ? Math.min(RESEARCH_CAP, confidenceOf(false, hints.length * 0.5)) : confidenceOf(example, hints.length);
      return { id: t.id, definition: t.tanim, confidence, matched };
    })
    .filter((p) => p.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id));
}

/**
 * Konuyu bir kategoriyle eşleştirir. Deterministik, model yok, para yoktur.
 * - `verilenKategori` (sahibin --kategori ile verdiği) bir tarif adı olmalı, yoksa hata fırlatır; geçerliyse guven 1.0.
 * - Aksi halde konunun kelimeleri (tam kelime, Türkçe katlama) her tarifin `ornekKonular`, `tanimaIpuclari` ve
 *   `keywordsEn` listesiyle eşleştirilir. `researchText` (konu çözümünün makale başlıkları ve özetleri) yalnız konunun
 *   kendi kelimeleri hiçbir tarifle eşleşmediğinde kanıt olur.
 * - Eşleşme yoksa `kategori: "unknown"`, guven 0; güven eşiğin altındaysa ya da iki tarif başa baş ise `ask: true` ve
 *   `onerilenKategori`/`runnerUp` dolar: üretim senaryodan önce durur, sahibe sorulur (plan 13, sahip kararı 2).
 */
export function secKategori(
  konu: string,
  _donem: string | undefined,
  verilenKategori: string | undefined,
  contentRoot: string,
  researchText?: string,
): KategoriSecimi {
  if (verilenKategori) {
    const id = validateCategory(contentRoot, verilenKategori);
    return { kategori: id, guven: 1.0, gerekce: "Sahibin --kategori ile verdiği kategori.", ask: false };
  }

  const recipes = kategoriListesi(contentRoot).map((id) => kategoriYukle(contentRoot, id));
  let scores = scoreRecipes(wordsOf(konu), recipes, false);
  let source = "konu kelimeleri";
  if (!scores.length && researchText?.trim()) {
    scores = scoreRecipes(wordsOf(researchText), recipes, true);
    source = "araştırma metni";
  }

  const best = scores[0];
  if (!best) {
    return { kategori: CATEGORY_UNKNOWN, guven: 0, gerekce: `"${konu}" konusu hiçbir kategori tarifiyle eşleşmedi; sahibe sorulacak.`, ask: true };
  }
  const second = scores[1];
  const tie = second !== undefined && best.confidence - second.confidence < TIE_MARGIN;
  const guven = tie ? Math.min(best.confidence, KATEGORI_GUVEN_ESIGI - 0.05) : best.confidence;
  const ask = guven < KATEGORI_GUVEN_ESIGI;
  const gerekce = `"${konu}" konusu "${best.definition}" tarifiyle eşleşti (puan ${best.confidence.toFixed(2)}, ${source}: ${best.matched.join(", ")})${tie ? `; ${second!.id} da yakın (${second!.confidence.toFixed(2)})` : ""}.`;
  return {
    kategori: best.id,
    guven,
    gerekce,
    ask,
    ...(ask ? { onerilenKategori: best.id } : {}),
    ...(second && ask ? { runnerUp: second.id } : {}),
  };
}
