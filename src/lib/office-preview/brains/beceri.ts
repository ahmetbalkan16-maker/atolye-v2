import type { PreviewBrainProfile } from "../roleTypes";

/**
 * Owner 2026-11-30: "Beceri ajanı" — learns new skills from the system's own experience and applies them to every unit.
 * Built the same day (src/lib/v3/skills/, scripts/v3/beceri.ts): drafts come from recurring cases in the case library by a
 * free template, the owner approves each one on its "AYAS ÖNERİYOR · Beceri ajanı" card, and an active skill is measured
 * for 14 days and rolled back by itself if it does not help.
 */
export const beceriBrain = {
  id: "beceri",
  name: "Beceri ajanı",
  department: "Öğrenme",
  room: "Beceri",
  liveStatus: "mevcut",
  mission: "Vaka kitaplığında tekrar eden sorunlardan (en az 3 vaka, 2 commit, 2 gün) yeni beceri taslakları çıkarır; sahip onaylayınca V3 beyinlerinin derslerine ve geliştirme işlerine bağlar, 14 gün ölçer.",
  allowed: ["Kendi vaka kitaplığımızı okumak (web metni asla)", "Taslağı ücretsiz şablonla yazıp Gelişim Merkezi'ne AYAS ÖNERİYOR kartı açmak", "Onaylanan beceriyi beyinlere ve geliştirme işlerine eklemek, işe yaramazsa geri almak"],
  forbidden: ["Bir beceriyi sahibin onayı olmadan etkinleştirmek", "Kod, ayar ya da .claude/skills dosyası değiştirmek", "Reddedilen bir konuyu yeniden önermek"],
  qualityChecks: ["Taslak doğrulayıcıdan geçti (bağlantı, komut, onay sözcüğü yok)", "Kaynak vakalar gerçekten var", "Etkin beceri 14 günde ölçüldü"],
  reviewerId: "denetci",
  reviewerName: "Beceri denetçisi",
  reviewerFocus: "Becerinin gerçek deneyimden gelmesi ve hiçbir birimi bozmaması.",
  profileFile: "src/lib/office-preview/brains/beceri.ts",
  memoryRule: "Beceriler <çalışma kökü>/_kutuphane/beceri/ altında; etkin olanlar beyin hafızasına 'beceri:<id>' bölümüyle yazılır ve geri alınınca silinir.",
} satisfies PreviewBrainProfile;
