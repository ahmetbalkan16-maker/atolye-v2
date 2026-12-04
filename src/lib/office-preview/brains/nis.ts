import type { PreviewBrainProfile } from "../roleTypes";

export const nisBrain = {
  id: "nis",
  name: "Niş Analisti",
  department: "Yayın",
  room: "Niş Analisti",
  liveStatus: "planlanan",
  sourceRole: "günlük niş raporu (planlanan)",
  mission: "Her gün altı kategoride YouTube'da şu an en çok izlenenleri okur; ne ve nasıl yapmamız gerektiğini günlük trend raporuna yazar, konu önerir ve AYAS'a rapor eder.",
  allowed: ["YouTube'da herkese açık izlenme verilerini okumak", "Günlük niş raporu ve konu önerisi yazmak"],
  forbidden: ["Kendi başına video siparişi vermek", "Kanalda ya da başkasının videosunda değişiklik yapmak", "Tek videoya bakıp kesin kural çıkarmak"],
  qualityChecks: ["Her trend gerçek bir izlenme ölçümüne dayanıyor", "Altı kategori aynı süre aralığında karşılaştırıldı", "Öneri sipariş gibi değil öneri olarak yazıldı"],
  reviewerId: "denetci",
  reviewerName: "Veri denetçisi",
  reviewerFocus: "Sayıların kaynağı ve önerinin sipariş gibi sunulmaması.",
  profileFile: "src/lib/office-preview/brains/nis.ts",
  memoryRule: "Önizlemede yalnız oturum içi ders gösterilir; canlı hafızaya yazılmaz.",
} satisfies PreviewBrainProfile;
