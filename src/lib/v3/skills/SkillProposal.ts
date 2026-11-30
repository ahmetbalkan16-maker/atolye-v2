import type { BrainId } from "../council/Council";
import type { DevProposal } from "../council/SelfImprovement";
import type { SkillMeta } from "./SkillValidator";

/**
 * A skill draft as a card in Gelişim Merkezi (owner, 30 Nov 2026: "oradaki beceri ve skill onayı da AYAS öneriyor'a
 * düşsün"): "AYAS ÖNERİYOR · Beceri ajanı", the same record the security watch and the channel analyst file. Pure and
 * type-only imports, so DevQueue (which the live server reads) may use `isSkillProposal` without reaching the brains'
 * memory. The owner's ONAYLA click only marks the card `onaylandi`; the idle cycle (SkillCycle.syncSkillDecisions) then
 * activates the draft — a card is never a development job (DevQueue.nextJob and DevResearch.researchQueue skip it).
 */
export const SKILL_KEY_PREFIX = "beceri:";
export const SKILL_SOURCE = "Beceri ajanı";

/** The draft id a proposal stands for, when it is a skill card. */
export const skillIdOf = (p: Pick<DevProposal, "kaynaklar">): string | undefined => p.kaynaklar.find((k) => k.startsWith(SKILL_KEY_PREFIX))?.slice(SKILL_KEY_PREFIX.length);

/** Whether a proposal is a skill card (never built by the developer, whatever its state). */
export const isSkillProposal = (p: Pick<DevProposal, "kaynaklar" | "ayasOneriyor">): boolean => skillIdOf(p) !== undefined || p.ayasOneriyor?.kaynak === SKILL_SOURCE;

/** The card for a draft. `otomatikOnay` is always "kapalı": every skill is activated by the owner's own click (owner decision, 30 Nov 2026). */
export function skillProposal(meta: SkillMeta, id: string, now: Date, brain: BrainId = "sef"): DevProposal {
  const commits = new Set(meta.kaynaklar.map((s) => s.commit).filter(Boolean)).size;
  const days = new Set(meta.kaynaklar.map((s) => s.tarih.slice(0, 10))).size;
  const basis = `${meta.kaynaklar.length} vaka, ${commits} commit, ${days} günde`;
  return {
    id,
    tarih: now.toISOString(),
    beyin: brain,
    baslik: `Yeni beceri: ${meta.konu}`.slice(0, 200),
    neden: `Kendi vakalarımızda aynı sorun tekrar tekrar çıktı (${basis}): "${meta.konu}". Taslak ${meta.kurallar.length} kısa kural içeriyor; tamamı: beceri.ts goster ${meta.id}`.slice(0, 1800),
    kaynaklar: [`${SKILL_KEY_PREFIX}${meta.id}`, ...meta.kaynaklar.map((s) => s.id)].slice(0, 10),
    sayi: 1,
    kaynakTuru: "olcum",
    kapsam: "v3",
    durum: "bekliyor",
    ayasOneriyor: {
      kaynak: SKILL_SOURCE,
      yarar: `Öğretir: ${meta.kurallar.join(" | ")} Giden yerler: ${meta.beyinler.join(", ")} beyinlerinin dersleri ve geliştirme işleri. Dayanak: ${basis}.`.slice(0, 900),
      zarar: "Kod değişmez; yalnız tavsiye metni beyinlerin derslerine ve geliştirme işlerine eklenir. 14 gün ölçülür, işe yaramazsa kendiliğinden geri alınır.",
      otomatikOnay: "kapalı",
    },
  };
}
