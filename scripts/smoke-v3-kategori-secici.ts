/**
 * V3 smoke: KategoriSecici + content/v3/kategoriler/*.json tariff recipes.
 * Deterministic, no network, no spend, no model calls. Run: npx tsx scripts/smoke-v3-kategori-secici.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolveV3Paths } from "../src/lib/v3/V3Paths";
import { KATEGORI_GUVEN_ESIGI, secKategori, kategoriYukle, kategoriListesi } from "../src/lib/v3/research/CategorySelector";

const paths = resolveV3Paths();
const dir = `${paths.contentRoot}/kategoriler`;
let scenarios = 0;
let passed = 0;

function scenario(name: string, fn: () => void): void {
  scenarios += 1;
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (e) {
    console.error(`FAIL: ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// --- Tariff files exist and validate --------------------------------------------

scenario("content/v3/kategoriler/ directory exists", () => {
  assert(existsSync(dir), "kategoriler dizini yok");
});

scenario("tarih-savas tariff exists and matches the plan's schema shape", () => {
  const dosya = `${dir}/tarih-savas.json`;
  assert(existsSync(dosya), "tarih-savas.json yok");
  const t = JSON.parse(readFileSync(dosya, "utf8"));
  assert.strictEqual(t.id, "tarih-savas");
  assert.strictEqual(typeof t.tanim, "string");
  assert(t.tanim.length > 0);
  assert(Array.isArray(t.ornekKonular) && t.ornekKonular.length > 0);
  assert(Array.isArray(t.tanimaIpuclari) && t.tanimaIpuclari.length > 0);
  assert.strictEqual(t.acilis.tur, "harita");
  assert(t.acilis.ilkSatirMin! >= 2);
  assert.strictEqual(t.harita.kullan, "her-zaman");
  assert.strictEqual(t.harita.birliklerZorunlu, true);
  assert.strictEqual(t.harita.ilkHamleMaxSn, 8);
  assert(Array.isArray(t.kartlar) && t.kartlar.includes("guc"));
  assert.strictEqual(t.kaliteOlcutleri.ilkDonus, "ilk hamle");
  assert.strictEqual(t.kaliteOlcutleri.savasKontrolleri, true);
});

scenario("kategoriListesi returns tarih-savas", () => {
  const liste = kategoriListesi(paths.contentRoot);
  assert(liste.includes("tarih-savas"), `beklenen tarih-savas, gelen: ${liste.join(",")}`);
});

scenario("kategoriYukle returns typed tariff for tarih-savas", () => {
  const t = kategoriYukle(paths.contentRoot, "tarih-savas");
  assert.strictEqual(t.id, "tarih-savas");
  assert.strictEqual(t.harita.kullan, "her-zaman");
});

// --- KategoriSecici: deterministic, 0 $ -----------------------------------------

scenario("secKategori honors --kategori directly (guven 1.0)", () => {
  const s = secKategori("herhangi bir konu", undefined, "ekonomi", paths.contentRoot);
  assert.strictEqual(s.kategori, "ekonomi");
  assert.strictEqual(s.guven, 1.0);
  assert.strictEqual(s.onerilenKategori, undefined);
});

scenario("secKategori maps Stalingrad to tarih-savas with high confidence", () => {
  const s = secKategori("Stalingrad savaşı", "1942–1943", undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "tarih-savas");
  assert(s.guven >= KATEGORI_GUVEN_ESIGI, `guven çok düşük: ${s.guven}`);
  assert(s.gerekce.length > 0, "gerekce bos");
});

scenario("secKategori maps Cannae to tarih-savas", () => {
  const s = secKategori("Cannae muharebesi", "216 BC", undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "tarih-savas");
  assert(s.guven >= KATEGORI_GUVEN_ESIGI);
});

scenario("secKategori maps Eyfel satisi to tarih-olay with high confidence", () => {
  const s = secKategori("Eyfel satisi", "19. yy", undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "tarih-olay");
  assert(s.guven >= KATEGORI_GUVEN_ESIGI, `guven çok düşük: ${s.guven}`);
});

scenario("secKategori maps Tulip mania to ekonomi with high confidence", () => {
  const s = secKategori("Lale çılgınlığı", "1637", undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "ekonomi");
  assert(s.guven >= KATEGORI_GUVEN_ESIGI, `guven çok düşük: ${s.guven}`);
});

scenario("secKategori maps Berlin Duvarı to siyaset with high confidence", () => {
  const s = secKategori("Berlin Duvarı", "1989", undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "siyaset");
  assert(s.guven >= KATEGORI_GUVEN_ESIGI, `guven çok düşük: ${s.guven}`);
});

scenario("secKategori maps Çernobil to bilim with high confidence", () => {
  const s = secKategori("Çernobil", "1986", undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "bilim");
  assert(s.guven >= KATEGORI_GUVEN_ESIGI, `guven çok düşük: ${s.guven}`);
});

scenario("secKategori maps Apollo 13 to uzay with high confidence", () => {
  const s = secKategori("Apollo 13", "1970", undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "uzay");
  assert(s.guven >= KATEGORI_GUVEN_ESIGI, `guven çok düşük: ${s.guven}`);
});

scenario("secKategori falls back to tarih-savas with low confidence for unknown topic", () => {
  const s = secKategori("köpekler sevimli memeliler", undefined, undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, "tarih-savas");
  assert(s.guven < KATEGORI_GUVEN_ESIGI, `guven eşiğin altında olmalı: ${s.guven}`);
  assert.strictEqual(s.onerilenKategori, "tarih-savas");
});

console.log(`\nPASS (${passed}/${scenarios} scenarios)`);
if (passed !== scenarios) process.exit(1);
