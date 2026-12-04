/**
 * V3 smoke: KategoriSecici + content/v3/kategoriler/*.json tariff recipes.
 * Deterministic, no network, no spend, no model calls. Run: npx tsx scripts/smoke-v3-kategori-secici.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolveV3Paths } from "../src/lib/v3/V3Paths";
import { CATEGORY_UNKNOWN, KATEGORI_GUVEN_ESIGI, secKategori, kategoriYukle, kategoriListesi } from "../src/lib/v3/research/CategorySelector";
import { writingPrompt } from "../src/lib/v3/script/ScriptPrompts";
import { recipeExtras } from "../src/lib/v3/research/CategoryRecipe";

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

scenario("all seven category opening recipes reach long-video and Shorts writer prompts", () => {
  const ids = kategoriListesi(paths.contentRoot);
  assert.strictEqual(ids.length, 7, `yedi kategori bekleniyordu: ${ids.join(", ")}`);
  for (const id of ids) {
    const tariff = kategoriYukle(paths.contentRoot, id);
    assert(tariff.acilis.video?.trim(), `${id}: uzun video açılışı yok`);
    assert(tariff.acilis.shorts?.trim(), `${id}: Shorts açılışı yok`);
    const base = { konu: "örnek konu", donem: "2026", ton: "ciddi" as const, dil: "tr" as const, kategori: id, kategoriTarifi: tariff };
    const shortPrompt = writingPrompt({ ...base, hedefSureSn: 90 }, []);
    const longPrompt = writingPrompt({ ...base, hedefSureSn: 600 }, []);
    assert(shortPrompt.includes(tariff.acilis.shorts!), `${id}: Shorts yönergesi prompta girmedi`);
    assert(longPrompt.includes(tariff.acilis.video!), `${id}: video yönergesi prompta girmedi`);
    assert(shortPrompt.includes("EN İLK satır, anlatıcının bu soruyu kelimesi kelimesine söylemesidir") && shortPrompt.includes("videonun başlığı da budur"), `${id}: Shorts açılışında anlatıcı soru başlığını okumuyor`);
    assert(shortPrompt.includes("İlk anlamlı görsel olay ilk 3 sn içinde") && shortPrompt.includes("Gerçek olay/çatışma ise ilk 8 sn içinde"), `${id}: erken görsel hareket/hamle kuralı yok`);
    assert(longPrompt.includes("başlık ilk cümlede tekrar edilmez"), `${id}: uzun video açılışında başlık tekrarı engellenmiyor`);
    if (tariff.acilis.tur !== "harita") assert(!shortPrompt.includes("İlk sahne bir HARİTA sahnesidir"), `${id}: açılış gereksiz yere harita istiyor`);
    const englishBase = { ...base, dil: "en" as const };
    const englishShort = writingPrompt({ ...englishBase, hedefSureSn: 90 }, []);
    const englishLong = writingPrompt({ ...englishBase, hedefSureSn: 600 }, []);
    // An English prompt reads the recipe's English twin (owner, 30 Nov 2026: no Turkish recipe text in English prompts); the war recipe has none and keeps its text.
    const twin = recipeExtras(tariff).en?.opening;
    assert(englishShort.includes(twin?.shorts ?? tariff.acilis.shorts!), `${id}: English Shorts yönergesi prompta girmedi`);
    assert(englishLong.includes(twin?.video ?? tariff.acilis.video!), `${id}: English video yönergesi prompta girmedi`);
    if (twin) assert(!englishShort.includes(tariff.acilis.shorts!) && !englishLong.includes(tariff.acilis.video!), `${id}: English prompta Türkçe tarif metni var`);
    assert(englishShort.includes("The VERY FIRST line is the narrator saying exactly that question") && englishShort.includes("first meaningful visual event appears within 3 s"), `${id}: English Shorts question-title rule missing`);
    assert(englishLong.includes("do not repeat the title as the first line"), `${id}: English long-video title-repeat rule missing`);
  }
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

scenario("secKategori puts inventions in icatlar and keeps pure science in bilim and missions in uzay (both directions)", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["The Invention of the Printing Press", "icatlar"],
    ["Who invented the telephone?", "icatlar"],
    ["Edison and the light bulb", "icatlar"],
    ["How the steam engine was invented", "icatlar"],
    ["Telefonun icadı", "icatlar"],
    ["Ampulün icadı", "icatlar"],
    ["Wright brothers first flight", "icatlar"],
    ["The discovery of the structure of DNA", "bilim"],
    ["Darwin and evolution", "bilim"],
    ["Newton and the law of gravity", "bilim"],
    ["Çernobil reaktör kazası", "bilim"],
    ["Apollo 11 moon landing", "uzay"],
    ["Sputnik and the space race", "uzay"],
    ["Mars rover mission", "uzay"],
    ["Cannae savaşı", "tarih-savas"],
    ["Büyük Buhran", "ekonomi"],
  ];
  for (const [topic, expected] of cases) {
    const s = secKategori(topic, undefined, undefined, paths.contentRoot);
    assert.strictEqual(s.kategori, expected, `${topic}: expected ${expected}, got ${s.kategori} (${s.gerekce})`);
    assert.strictEqual(s.ask, false, `${topic}: the selector asked the owner (${s.gerekce})`);
  }
  // "inventory" and "invention" share letters, not a word: a stock topic is no invention.
  assert.notStrictEqual(secKategori("Inventory management in a crisis", undefined, undefined, paths.contentRoot).kategori, "icatlar");
  // The owner's own example topics are near-certain.
  assert(secKategori("matbaa", undefined, undefined, paths.contentRoot).guven >= 0.9);
});

scenario("secKategori never falls back to war: an unmatched topic is unknown, guven 0, and must be asked", () => {
  const s = secKategori("köpekler sevimli memeliler", undefined, undefined, paths.contentRoot);
  assert.strictEqual(s.kategori, CATEGORY_UNKNOWN);
  assert.strictEqual(s.guven, 0);
  assert.strictEqual(s.ask, true);
  assert.strictEqual(s.onerilenKategori, undefined);
});

scenario("kategoriListesi leaves out the schema file", () => {
  assert(!kategoriListesi(paths.contentRoot).includes("tarif.schema"), "şema dosyası kategori sayıldı");
});

console.log(`\nPASS (${passed}/${scenarios} scenarios)`);
if (passed !== scenarios) process.exit(1);
