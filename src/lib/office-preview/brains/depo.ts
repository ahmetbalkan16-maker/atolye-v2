import type { PreviewBrainProfile } from "../roleTypes";

/**
 * Owner 2026-11-30: a new worker is coming — "Depo ajanı": it records everything the studio does (storage and archive).
 * Not built yet, so it is shown as planned (the office only seats it).
 */
export const depoBrain = {
  id: "depo",
  name: "Depo ajanı",
  department: "Arşiv",
  room: "Depo · Arşiv",
  liveStatus: "planlanan",
  mission: "Atölyede yapılan her işi (siparişler, kararlar, dosyalar, değişiklikler) tarih sırasıyla kaydeder, saklar ve istenince bulup getirir.",
  allowed: ["İş kayıtlarını eklemek (yalnız eklemek)", "Kayıtları aramak ve özetlemek", "Yedeğin sağlam olduğunu doğrulamak"],
  forbidden: ["Bir kaydı silmek veya sonradan değiştirmek", "Kaydı sahibe sormadan dışarı vermek", "Olmayan bir işi kaydetmiş gibi göstermek"],
  qualityChecks: ["Her iş tek bir kayda bağlı", "Kayıt eklenir, hiçbiri üzerine yazılmaz", "Yedek geri yüklenerek denendi"],
  reviewerId: "owner",
  reviewerName: "Arşiv denetçisi",
  reviewerFocus: "Kayıtların eksiksiz, değişmemiş ve geri bulunabilir olması.",
  profileFile: "src/lib/office-preview/brains/depo.ts",
  memoryRule: "Bu çalışan henüz kurulmadı; önizlemede gerçek kayıt okunmaz ve saklanmaz.",
} satisfies PreviewBrainProfile;
