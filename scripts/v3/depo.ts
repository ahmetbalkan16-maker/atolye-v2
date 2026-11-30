/**
 * Depo ajanı: "bu yaptıklarımızı kayıt altına alan depo" (owner, 30 Nov 2026). What the studio did — commits, cases,
 * sessions, hand-over reports, videos, uploads, research, go-lives, monthly spend — as short records with a pointer, in
 * `<çalışma kökü>/_kutuphane/depo/kayit-<yıl>.jsonl`. Free, no model; nothing is ever deleted.
 *
 *   npx tsx scripts/v3/depo.ts al [--tumu] [--gun 30] [--ayas-veri <data klasörü>] [--el-raporlari <klasör>] [--ana-dal <dal>]
 *   npx tsx scripts/v3/depo.ts ara "<metin>" [--tur commit] [--n 10]
 *   npx tsx scripts/v3/depo.ts son [--tur video] [--n 10]
 *   npx tsx scripts/v3/depo.ts ozet
 *   npx tsx scripts/v3/depo.ts ekle --tur oturum --baslik "<başlık>" --ozet "<≤300 karakter>" [--isaretci <yol/sha>] [--tarih <ISO>]
 */
import { ingestDepo } from "../../src/lib/v3/depo/DepoIngest";
import { appendDepo, DEPO_TUR_AD, DEPO_TURLER, depoLine, lastDepo, searchDepo, summarizeDepo, type DepoTur } from "../../src/lib/v3/depo/DepoStore";
import { loadV3Settings, resolveV3Paths } from "../../src/lib/v3/V3Paths";

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

function turArg(): DepoTur | undefined {
  const t = arg("--tur");
  if (t === undefined) return undefined;
  if (!(DEPO_TURLER as readonly string[]).includes(t)) throw new Error(`bilinmeyen tür: ${t} (olanlar: ${DEPO_TURLER.join(", ")})`);
  return t as DepoTur;
}

async function main() {
  loadV3Settings();
  const paths = resolveV3Paths();
  const { workRoot, repoRoot } = paths;
  const cmd = process.argv[2];
  const n = Math.max(1, Number(arg("--n")) || 10);

  if (cmd === "al") {
    const report = await ingestDepo({
      repoRoot,
      workRoot,
      contentRoot: paths.contentRoot,
      ...(arg("--ayas-veri") ? { ayasData: arg("--ayas-veri")! } : {}),
      ...(arg("--ana-dal") ? { anaDal: arg("--ana-dal")! } : {}),
      ...(arg("--el-raporlari") ? { handoverRoot: arg("--el-raporlari")! } : {}),
      ...(process.argv.includes("--tumu") ? { tumu: true } : {}),
      ...(arg("--gun") ? { gun: Math.max(1, Number(arg("--gun")) || 30) } : {}),
      log: (s) => console.log(s),
    });
    console.log(`depo alımı ${process.argv.includes("--tumu") ? "(bütün geçmiş)" : "(son günler)"}:`);
    for (const p of report.parcalar) console.log(`  ${DEPO_TUR_AD[p.tur].padEnd(14)} okunan ${String(p.okunan).padStart(5)}  yeni ${String(p.eklenen).padStart(5)}  zaten var ${String(p.atlanan).padStart(5)}${p.gecilen ? `  geçilen ${p.gecilen}` : ""}${p.reddedilen ? `  reddedilen ${p.reddedilen}` : ""}`);
    for (const h of report.hatalar) console.log(`  OKUNAMADI — ${h}`);
    console.log(report.ozet);
    if (report.hatalar.length) process.exitCode = 1;
    return;
  }
  if (cmd === "ara") {
    const q = process.argv[3];
    if (!q || q.startsWith("--")) throw new Error('ara "<metin>" gerekli');
    const tur = turArg();
    const found = await searchDepo(workRoot, q, { ...(tur ? { tur } : {}), n });
    console.log(`"${q}" için ${found.length} kayıt${found.length ? ":" : " bulunamadı"}`);
    for (const r of found) console.log(`${depoLine(r)}  (puan ${r.puan})`);
    return;
  }
  if (cmd === "son") {
    const tur = turArg();
    const list = await lastDepo(workRoot, { ...(tur ? { tur } : {}), n });
    console.log(`son ${list.length} kayıt${tur ? ` (${DEPO_TUR_AD[tur]})` : ""}:`);
    for (const r of list) console.log(depoLine(r));
    return;
  }
  if (cmd === "ozet") {
    const s = await summarizeDepo(workRoot);
    console.log(`depo: ${s.toplam} kayıt${s.bozuk ? `, ${s.bozuk} bozuk satır atlandı` : ""}`);
    for (const t of s.turler) console.log(`  ${DEPO_TUR_AD[t.tur].padEnd(14)} ${String(t.adet).padStart(5)}   ${t.ilk.slice(0, 10)} → ${t.son.slice(0, 10)}`);
    if (s.aylar.length) {
      console.log("aylık gerçekleşen gider (USD ve TL ayrı, çevrilmedi):");
      for (const a of s.aylar) console.log(`  ${a.ay}  ${a.paraBirimi === "TRY" ? "₺" : "$"}${a.tutar.toFixed(a.paraBirimi === "TRY" ? 2 : 4)}  ${a.paraBirimi}`);
    }
    return;
  }
  if (cmd === "ekle") {
    const tur = turArg();
    const baslik = arg("--baslik")?.trim();
    const ozet = arg("--ozet")?.trim();
    if (!tur || !baslik || !ozet) throw new Error("--tur, --baslik ve --ozet gerekli");
    const tarih = arg("--tarih") ?? new Date().toISOString();
    const r = await appendDepo(workRoot, [{ tur, anahtar: `el|${tarih}|${baslik}`, tarih, baslik, ozet, isaretci: arg("--isaretci") ?? "el", kaynak: "el" }]);
    if (r.reddedilen.length) throw new Error(`kayıt reddedildi: ${r.reddedilen[0]!.neden}`);
    console.log(r.eklenen ? `kaydedildi:\n${depoLine(r.eklenenler[0]!)}` : "bu kayıt zaten var");
    return;
  }
  console.log("kullanım: depo.ts al [--tumu] | ara \"<metin>\" [--tur t] [--n 10] | son [--tur t] [--n 10] | ozet | ekle --tur t --baslik … --ozet …");
  process.exitCode = 1;
}

main().catch((e: Error) => {
  console.error(`HATA: ${e.message}`);
  process.exit(1);
});
