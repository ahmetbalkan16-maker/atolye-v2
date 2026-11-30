/**
 * The Beceri agent's command line (owner-approved design, 30 Nov 2026): skills the studio writes for itself out of its own
 * recurring cases. Drafts are written by a free template (no model), and every skill is switched on only by the owner —
 * here (`onayla`) or with ONAYLA on the "AYAS ÖNERİYOR · Beceri ajanı" card in Gelişim Merkezi (carried out by `uygula`
 * and by every idle cycle). Both end in the same state. Files live under `<workRoot>/_kutuphane/beceri`, never in the repo.
 *
 *   npx tsx scripts/v3/beceri.ts liste
 *   npx tsx scripts/v3/beceri.ts goster <id>
 *   npx tsx scripts/v3/beceri.ts onayla <id>                    (validates, hashes, starts the 14-day trial, teaches the brains)
 *   npx tsx scripts/v3/beceri.ts reddet <id> [--neden "…"]      (the topic is never drafted again)
 *   npx tsx scripts/v3/beceri.ts geri-al <id> [--neden "…"]     (takes the lessons out of every brain)
 *   npx tsx scripts/v3/beceri.ts uygula                         (carries out the owner's decisions on the cards)
 *   npx tsx scripts/v3/beceri.ts calistir [--kuru]              (settles trials, looks for a draft; --kuru writes nothing)
 */
import { existsSync } from "node:fs";
import { approveSkill, rejectSkill, rollbackActiveSkill, runSkillCycle, syncSkillDecisions } from "../../src/lib/v3/skills/SkillCycle";
import { listDrafts, readActive, readLog, readStored, skillDir, skillStates, type SkillKlasor } from "../../src/lib/v3/skills/SkillStore";
import { loadV3Settings, resolveV3Paths } from "../../src/lib/v3/V3Paths";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  loadV3Settings();
  const paths = resolveV3Paths();
  const { workRoot } = paths;
  const cmd = process.argv[2];
  const id = process.argv[3]?.startsWith("--") ? undefined : process.argv[3];
  if (cmd === "liste") {
    const states = skillStates(await readLog(workRoot));
    const { taslaklar, bozuk } = await listDrafts(workRoot);
    const { aktif, atlanan } = await readActive(workRoot);
    if (!states.size) console.log("henüz beceri yok");
    for (const [sid, st] of states) {
      const meta = [...taslaklar, ...aktif].find((s) => s.id === sid)?.meta;
      const konu = meta?.konu ?? st.taslak?.konu ?? "";
      console.log(`${st.durum.padEnd(10)} ${sid}  ${konu}${st.son.neden ? ` — ${st.son.neden}` : ""}`);
    }
    for (const a of atlanan) console.log(`ATLANDI    ${a.id}: ${a.neden}`);
    for (const b of bozuk) console.log(`BOZUK      ${b}`);
    return;
  }
  if (cmd === "goster") {
    if (!id) throw new Error("Kullanım: beceri.ts goster <id>");
    for (const klasor of ["taslak", "aktif", "emekli"] as SkillKlasor[]) {
      if (!existsSync(skillDir(workRoot, klasor, id))) continue;
      const s = await readStored(workRoot, klasor, id);
      if (!s) continue;
      console.log(`# ${klasor}/${id}  (özet ${s.hash.slice(0, 12)})\n${s.skillMd}`);
      console.log(`beyinler: ${s.meta.beyinler.join(", ")} · tetikler: ${s.meta.tetikler.join(" ")} · ${s.meta.kaynaklar.length} kaynak vaka`);
      return;
    }
    throw new Error(`${id}: böyle bir beceri yok (beceri.ts liste)`);
  }
  if (cmd === "onayla") {
    if (!id) throw new Error("Kullanım: beceri.ts onayla <id>");
    const r = await approveSkill(workRoot, id);
    console.log(`etkinleştirildi: ${id} — ${r.dersler} ders ${r.meta.beyinler.join(", ")} beyinlerinin hafızasına yazıldı; geliştirme işleri tetik sözcüklerine göre alır. 14 günlük deneme başladı.`);
    return;
  }
  if (cmd === "reddet") {
    if (!id) throw new Error('Kullanım: beceri.ts reddet <id> [--neden "…"]');
    await rejectSkill(workRoot, id, arg("--neden"));
    console.log(`reddedildi: ${id} — bu konu bir daha taslak olmaz`);
    return;
  }
  if (cmd === "geri-al") {
    if (!id) throw new Error('Kullanım: beceri.ts geri-al <id> [--neden "…"]');
    const n = await rollbackActiveSkill(workRoot, id, arg("--neden"));
    console.log(`geri alındı: ${id} — ${n} ders beyinlerin hafızasından çıkarıldı; beceri emekli`);
    return;
  }
  if (cmd === "uygula") {
    const lines = await syncSkillDecisions(workRoot);
    console.log(lines.length ? lines.join("\n") : "işlenecek karar yok");
    return;
  }
  if (cmd === "calistir") {
    const kuru = process.argv.includes("--kuru");
    const r = await runSkillCycle({ workRoot, repoRoot: paths.repoRoot, kuru });
    console.log(r.satirlar.join("\n"));
    console.log(kuru ? "(kuru çalıştırma: hiçbir şey yazılmadı)" : r.degisti ? "değişiklik yapıldı" : "yazılacak bir şey yok");
    return;
  }
  throw new Error("Kullanım: beceri.ts liste | goster <id> | onayla <id> | reddet <id> [--neden …] | geri-al <id> [--neden …] | uygula | calistir [--kuru]");
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
