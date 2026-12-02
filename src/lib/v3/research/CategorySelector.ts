import { readFileSync, existsSync } from "fs";
import { readdirSync } from "fs";
import { join } from "path";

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

export interface KategoriKaliteOlcutleri {
  readonly ilkDonus?: string;
  readonly tempo?: Record<string, unknown>;
  readonly savasKontrolleri?: boolean;
  readonly acilisHaritaZorunlu?: boolean;
}

export interface KategoriTarifi {
  readonly id: string;
  readonly tanim: string;
  readonly ornekKonular: readonly string[];
  readonly tanimaIpuclari: readonly string[];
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

/** Result of category selection. `guven` is a deterministic 0–1 score. */
export interface KategoriSecimi {
  readonly kategori: string;
  readonly guven: number;
  readonly gerekce: string;
  /** Filled when confidence is below the threshold; AYAS asks the owner before starting. */
  readonly onerilenKategori?: string;
}

/** Threshold below which AYAS must ask the owner before starting production. */
export const KATEGORI_GUVEN_ESIGI = 0.6;

const KATEGORI_DIZINI = "kategoriler";

function turkceFold(s: string): string {
  return s
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** 1 when at least one keyword (3+ chars) is contained in the text, else 0. */
function keywordScore(metin: string, anahtarlar: readonly string[]): number {
  const fold = turkceFold(metin);
  for (const a of anahtarlar) {
    const key = turkceFold(a);
    if (key && key.length >= 3 && fold.includes(key)) return 1;
  }
  return 0;
}

/** content/v3/kategoriler/<id>.json yolu. */
export function kategoriDosyaYolu(contentRoot: string, kategoriId: string): string {
  return join(contentRoot, KATEGORI_DIZINI, `${kategoriId}.json`);
}

/** Tüm kategori tarif dosyalarını listeler (dosya yoksa boş dizin). */
export function kategoriListesi(contentRoot: string): readonly string[] {
  const dir = join(contentRoot, KATEGORI_DIZINI);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
}

/** Tek bir kategori tarifini yükler. Yoksa hata fırlatır. */
export function kategoriYukle(contentRoot: string, kategoriId: string): KategoriTarifi {
  const dosya = kategoriDosyaYolu(contentRoot, kategoriId);
  if (!existsSync(dosya)) {
    throw new Error(`Kategori tarifi bulunamadı: ${dosya}`);
  }
  const raw = readJsonSync<Record<string, unknown>>(dosya);
  const t = raw as Partial<KategoriTarifi>;
  if (!t.id || !t.tanim || !Array.isArray(t.ornekKonular) || !t.acilis || !t.harita) {
    throw new Error(`Geçersiz kategori tarifi: ${dosya}`);
  }
  return t as KategoriTarifi;
}

/**
 * Konuyu bir kategoriyle eşleştirir. Deterministik, model yok, para yoktur.
 * - `verilenKategori` (sahibenin --kategori ile verdiği) doğrudan kullanılır (guven 1.0).
 * - Aksi halde `ornekKonular` ve `tanimaIpuclari` ile kelime eşleştirmesi yapılır;
 *   en yüksek puan kazanan kategori seçilir. Güven eşiğinin altında kalınca
 *   `guven: "dusuk"` ve `onerilenKategori` döner; üretime başlamadan önce sorulur.
 */
export function secKategori(
  konu: string,
  donem: string | undefined,
  verilenKategori: string | undefined,
  contentRoot: string,
): KategoriSecimi {
  if (verilenKategori) {
    return { kategori: verilenKategori, guven: 1.0, gerekce: "Sahibenin --kategori ile verdiği kategori." };
  }

  const kategoriler = kategoriListesi(contentRoot);
  let enIyi: { id: string; puan: number; gerekce: string } | undefined;

  for (const id of kategoriler) {
    let tarifi: KategoriTarifi;
    try {
      tarifi = kategoriYukle(contentRoot, id);
    } catch {
      continue;
    }
    const konuPuan = keywordScore(konu, tarifi.tanimaIpuclari);
    const ornekPuan = keywordScore(konu, tarifi.ornekKonular);
    let puan = 0;
    if (ornekPuan === 1) puan = Math.max(puan, 0.9);   // örnek konu doğrudan geçti
    if (konuPuan === 1) puan = Math.max(puan, 0.5);   // ipucu eşleşmesi
    if (ornekPuan === 1 && konuPuan === 1) puan = 0.95;
    if (puan > 0 && (!enIyi || puan > enIyi.puan)) {
      enIyi = { id, puan, gerekce: `"${konu}" konusu "${tarifi.tanim}" tarifiyle eşleşti (puan ${puan.toFixed(2)}).` };
    }
  }

  if (!enIyi) {
    return {
      kategori: "tarih-savas",
      guven: 0,
      gerekce: "Hiç kategori tarifi eşleşmedi; varsayılan tarih-savas kullanıldı.",
      onerilenKategori: "tarih-savas",
    };
  }

  const guven = enIyi.puan;
  if (guven < KATEGORI_GUVEN_ESIGI) {
    return { kategori: enIyi.id, guven, gerekce: enIyi.gerekce, onerilenKategori: enIyi.id };
  }
  return { kategori: enIyi.id, guven, gerekce: enIyi.gerekce };
}
