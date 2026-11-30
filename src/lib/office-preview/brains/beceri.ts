import type { PreviewBrainProfile } from "../roleTypes";

/**
 * Owner 2026-11-30: a new worker is coming — "Beceri ajanı": it learns new skills from the system's own experience and
 * applies them, and it is linked to every unit. Not built yet, so it is shown as planned (the office only seats it).
 */
export const beceriBrain = {
  id: "beceri",
  name: "Beceri ajanı",
  department: "Öğrenme",
  room: "Beceri",
  liveStatus: "planlanan",
  mission: "Sistemin yaşadığı deneyimlerden (hatalar, çözümler, geçen ve geri dönen işler) yeni beceriler çıkarır, her birime bağlar ve uygular.",
  allowed: ["Geçmiş vakaları ve ders kayıtlarını okumak", "Yeni beceriyi taslak olarak yazıp ayrı kopyada denemek", "Becerinin hangi birimlere bağlanacağını önermek"],
  forbidden: ["Bir birimin kuralını sahibe sormadan değiştirmek", "Denenmemiş beceriyi canlıya almak", "Deneyimi olmayan bir konuda beceri uydurmak"],
  qualityChecks: ["Beceri gerçek bir vakaya dayanıyor", "Ayrı kopyada denendi, eski işleri bozmadı", "Bağlandığı birimler yazıldı"],
  reviewerId: "denetci",
  reviewerName: "Beceri denetçisi",
  reviewerFocus: "Becerinin gerçek deneyimden gelmesi ve hiçbir birimi bozmaması.",
  profileFile: "src/lib/office-preview/brains/beceri.ts",
  memoryRule: "Bu çalışan henüz kurulmadı; önizlemede yalnız odası ve yeri görünür, hafızaya yazılmaz.",
} satisfies PreviewBrainProfile;
