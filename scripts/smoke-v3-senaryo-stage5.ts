/**
 * V3 smoke: Stage 5 — her kategoriden 2 konu, kategori seçici akışı (0 $, model çağrısı yok).
 * Doğrular: secKategori her konuyu plan'daki 6 kategoriden birine cozer,
 * güven eşiğinin üstünde olur, ve brief.kategori atanabilir.
 * Run: npx tsx scripts/smoke-v3-senaryo-stage5.ts
 */
import assert from "node:assert/strict";
import { resolveV3Paths } from "../src/lib/v3/V3Paths";
import { secKategori, KATEGORI_GUVEN_ESIGI } from "../src/lib/v3/research/CategorySelector";
import type { ScriptBrief } from "../src/lib/v3/script/ScriptPrompts";

const paths = resolveV3Paths();
let scenarios = 0;
let passed = 0;

async function scenario(name: string, fn: () => Promise<void>): Promise<void> {
  scenarios += 1;
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (e) {
    console.error(`FAIL: ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const konular: ReadonlyArray<{ kategori: string; konu: string; donem: string }> = [
  { kategori: "tarih-savas", konu: "Cannae", donem: "216 BC" },
  { kategori: "tarih-savas", konu: "Stalingrad", donem: "1942–1943" },
  { kategori: "tarih-olay", konu: "Eyfel satısı", donem: "1911" },
  { kategori: "tarih-olay", konu: "Taranto Baskını", donem: "1940" },
  { kategori: "ekonomi", konu: "Lale çılgınlığı", donem: "1637" },
  { kategori: "ekonomi", konu: "1923 enflasyonu", donem: "1923" },
  { kategori: "siyaset", konu: "Berlin Duvarı", donem: "1989" },
  { kategori: "siyaset", konu: "darbe", donem: "1960" },
  { kategori: "bilim", konu: "penisilin", donem: "1928" },
  { kategori: "bilim", konu: "Çernobil", donem: "1986" },
  { kategori: "uzay", konu: "Apollo 13", donem: "1970" },
  { kategori: "uzay", konu: "Voyager", donem: "1977" },
  { kategori: "icatlar", konu: "Ampulün icadı", donem: "1879" },
  { kategori: "icatlar", konu: "Matbaa", donem: "1450" },
];

async function main(): Promise<void> {
  for (const { kategori, konu, donem } of konular) {
    await scenario(`Stage 5: ${konu} → ${kategori} (mock, 0 $)`, async () => {
      // 1. Kategori seçici doğru kategoriyi cozmelidir.
      const secim = secKategori(konu, donem, undefined, paths.contentRoot);
      assert.strictEqual(secim.kategori, kategori, `beklenen ${kategori}, gelen ${secim.kategori}`);
      assert(secim.guven >= KATEGORI_GUVEN_ESIGI, `guven çok düşük: ${secim.guven}`);
      assert(secim.gerekce.length > 0, "gerekce bos");

      // 2. brief.kategori atanabilir (senaryo-yaz.ts bu alanı writeScript'e gonderir).
      const brief: ScriptBrief = {
        konu,
        donem,
        hedefSureSn: 90,
        ton: "mizahi",
        dil: "en",
        kategori: secim.kategori,
      };
      assert(brief.kategori === kategori, `brief.kategori = ${brief.kategori}`);
    });
  }

  console.log(`\nPASS (${passed}/${scenarios} scenarios)`);
  if (passed !== scenarios) process.exit(1);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
