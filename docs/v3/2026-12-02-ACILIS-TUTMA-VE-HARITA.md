# 2 Aralık 2026 — Açılış tutma, harita, kamera ve anlatım

## İstenen iş

Tüm kategori türlerinde uzun video ve Shorts açılışlarını izleyiciyi tutacak biçimde iyileştir. Haritayı uzak ve yakın planda netleştir. Kaliteyi yükseltiyorsa kamera, birlik hareketi ve anlatımı da iyileştir. Video üretme; yapılanları kaydet ve Claude'un devam edebileceği bir checkpoint bırak.

## Uygulanan değişiklikler

- Altı kategori tarifinin (`bilim`, `ekonomi`, `siyaset`, `tarih-olay`, `tarih-savas`, `uzay`) video ve Shorts açılışları senaryo üretimine bağlandı. Önceki tarifler JSON'da vardı, ancak prompta ulaşmıyordu.
- Soru başlığı ekranda kalıyor; ilk sesli cümle aynı soruyu okumak yerine kaynaklarla desteklenen bir sonuç, çelişki veya risk kuruyor. Bilim deney/keşif, ekonomi gerçek karar ve sonucu, siyaset güç değişimi, tarih-olay dönüm anı, savaş taktik hareketi, uzay ise gözlenebilir keşif/ölçek üzerinden açılıyor.
- İlk saniyelerde ilgili hareket/görüntü isteniyor; Shorts için anlamlı görsel eylem en geç 3 saniyede başlamalı, gerçek konu hamlesi en geç 8 saniyede görünmeli. Savaş haritalarında kamera başlangıç çerçevesi tarafları ve önemli araziyi okunur tutmalı; birlik hareketi anlatılan eylemle ve kamera yönüyle eşleşmeli.
- QC, sesli açılışın gecikmesini ve ekrandaki soru başlığının aynen seslendirilmesini yakalıyor. Shorts başlık kelime bütçesi, soru ekranda kalacağı için yeniden ayarlandı.
- Haritada geniş Natural Earth relief korunuyor. Kamera 2.000 km veya daha yakına indiği durağa, cache'lenen Terrarium yükseklik verisinden en fazla üç daha keskin arazi kırpımı ekleniyor. Katmanlar yumuşak kenarlarla karışıyor; veri yoksa mevcut zemin çizimi çalışmayı sürdürüyor. Harita adları, ülke işaretleri ve birlik simgeleri korunuyor.

## YouTube gözlemi ve sınırlar

İncelenen son yükleme, Short `frcyPUbflsg` (“How did Alexander the Great beat Darius III at Gaugamela? #shorts”), 1 Aralık 2026 13:00 TRT'de yayımlandı. Erişilen görüntülenme kayıtları:

| Yayından sonra | Görüntülenme |
| --- | ---: |
| 2 sa 21 dk | 80 |
| 3 sa 26 dk | 116 |
| 9 sa 11 dk | 246 |
| 11 sa 58 dk | 310 |
| 13 sa 14 dk | 312 |
| yaklaşık 29 sa | 313 |

Bu örnekte ivme yaklaşık 12–15 saat arasında azalıp durmuş; ilk 8 saatte durmuş değil. İncelenen açılışta başlıktaki soru ilk sesli satırda aynen tekrar ediliyor. İlk 5 saniye harita ağırlıklı, belirgin birlik hareketi yaklaşık 8. saniyede başlıyor. Bu, açılışın iyileştirilebilecek bir parçası olduğuna işaret eder; tek başına dağıtımın durmasının kanıtlanmış nedeni değildir. Kanal geçmişi tek bir evrensel durma kalıbı göstermiyor; başka Shorts'larda ilk haftaya yayılan yeni izlenme dalgaları görülüyor.

Retention eğrisi, gösterim kaynağı, “izlemeyi seçti/kaydırdı” oranı ve bu yaşta karşılaştırmalı kanal dağılımı alınamadı. vidIQ/Studio uzantı bağlantısı yoktu ve retention çağrısı boş döndü. Bu Short, yeni kategori açılışları kodlanmadan önce yayımlandığından değişiklik sonrası performans ölçümü sayılmaz. Net nedensellik için uzantı bağlantısı ve yeni açılışla üretilen bir videonun aynı yaşta verisi gerekir.

## Doğrulama

- `npx.cmd --no-install tsc --noEmit` ve Remotion TypeScript: PASS.
- Smoke: kategori seçici 14/14, script 72, YouTube paketi 11, harita relief 7, hareket 32, kanal hedefleri 21: PASS.
- Değişen kök TS ve Remotion dosyalarında ESLint: PASS.
- Tam `eslint .`, mevcut `node_modules/es-abstract/eslint.config.mjs` yüklenirken bulunamayan `@ljharb/eslint-config` nedeniyle çalışmıyor. Bağımlılık ağacını değiştirmedim.
- `git diff --check`: PASS.
- Video üretilmedi, kanal videosu/başlığı değiştirilmedi ve yayın yapılmadı.

## Claude için devam notu

Checkpoint'in en üstündeki 2 Aralık açılış kaydı güncel oturum özetidir. Sonraki kalite incelemesinde, video üretmeden, harita için yalnız still kare önizlemesi istenirse mevcut `scripts/v3/harita-onizleme.ts --bolum <episode.json> --sahne <id> --kare <saniye>` yolunu kullan; `--video` ekleme. Çıktı konumunu kullanıcının D üretim yolu kurallarına ve geçerli filesystem iznine göre seç. Yeni relief'in keskinliği, kenar geçişi, kara maskesi ve birlik işaretlerinin okunabilirliği karede doğrulanmalıdır. İkinci olarak her kategoriden gerçek kaynaklı senaryoda başlığın tekrarlanmadığını ve ilk hamlenin anlatımla eşleştiğini incele. Retention verisi için yalnız sahibi bağlı vidIQ/Studio okuyucusunu tekrar dene.

Bu belge kod değişikliklerinin kullanıcı tarafından görsel kabul edildiği anlamına gelmez. Exact HEAD Graphify ve Git oturum kapanışı checkpoint'e ayrıca yazılmalıdır.
