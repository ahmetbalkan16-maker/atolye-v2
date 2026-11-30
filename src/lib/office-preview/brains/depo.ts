import type { PreviewBrainProfile } from "../roleTypes";

/**
 * Owner 2026-11-30: "Depo ajanı" — records everything the studio does (storage and archive). Built the same day
 * (src/lib/v3/depo/, scripts/v3/depo.ts): an append-only record of commits, cases, sessions, reports, videos, uploads,
 * research, go-lives and monthly costs, filled after every idle-cycle "ogren" task, searchable from the CLI and shown
 * read-only in Gelişim Merkezi.
 */
export const depoBrain = {
  id: "depo",
  name: "Depo ajanı",
  department: "Arşiv",
  room: "Depo · Arşiv",
  liveStatus: "mevcut",
  mission: "Atölyede yapılan her işi (commitler, vakalar, oturumlar, videolar, yayınlar, canlıya almalar, aylık giderler) kısa özet ve işaretçiyle kaydeder; istenince bulup getirir.",
  allowed: ["Kayıt eklemek (yalnız eklemek, aynı iş iki kez yazılmaz)", "Kayıtları aramak ve özetlemek", "Gelişim Merkezi'nde salt-okunur göstermek"],
  forbidden: ["Bir kaydı silmek veya sonradan değiştirmek", "Ham metin, .env, anahtar ya da kişisel veri almak", "Olmayan bir işi kaydetmiş gibi göstermek"],
  qualityChecks: ["Her iş tek bir kayda bağlı", "Kayıt eklenir, hiçbiri üzerine yazılmaz", "Gider toplamı gider tablosuyla aynı"],
  reviewerId: "owner",
  reviewerName: "Arşiv denetçisi",
  reviewerFocus: "Kayıtların eksiksiz, değişmemiş ve geri bulunabilir olması.",
  profileFile: "src/lib/office-preview/brains/depo.ts",
  memoryRule: "Kayıtlar <çalışma kökü>/_kutuphane/depo/kayit-<yıl>.jsonl dosyasında; yalnız eklenir.",
} satisfies PreviewBrainProfile;
