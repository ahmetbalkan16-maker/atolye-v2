# 2 Aralık 2026 — Açılış tutma, harita, kamera ve anlatım

## İstenen iş

Tüm kategori türlerinde uzun video ve Shorts açılışlarını izleyiciyi tutacak biçimde iyileştir. Haritayı uzak ve yakın planda netleştir. Kaliteyi yükseltiyorsa kamera, birlik hareketi ve anlatımı da iyileştir. Video üretme; yapılanları kaydet ve Claude'un devam edebileceği bir checkpoint bırak.

## Uygulanan değişiklikler

- Altı kategori tarifinin (`bilim`, `ekonomi`, `siyaset`, `tarih-olay`, `tarih-savas`, `uzay`) video ve Shorts açılışları senaryo üretimine bağlandı. Önceki tarifler JSON'da vardı, ancak prompta ulaşmıyordu.
- Soru başlığı hem YouTube başlığı hem anlatıcının ilk sesli satırıdır: anlatıcı soruyu kelimesi kelimesine okur (owner kuralı, 23 Kasım 2026). Hemen sonraki sesli cümle kaynaklarla desteklenen bir sonuç, çelişki veya risk kurar. Bilim deney/keşif, ekonomi gerçek karar ve sonucu, siyaset güç değişimi, tarih-olay dönüm anı, savaş taktik hareketi, uzay ise gözlenebilir keşif/ölçek üzerinden açılıyor. 2 Aralık'taki "soru ekranda kalır, ses onu okumaz" düzeltmesi 4 Aralık'ta geri alındı; harita, relief ve kategori kancaları korundu.
- İlk saniyelerde ilgili hareket/görüntü isteniyor; Shorts için anlamlı görsel eylem en geç 3 saniyede başlamalı, gerçek konu hamlesi en geç 8 saniyede görünmeli. Savaş haritalarında kamera başlangıç çerçevesi tarafları ve önemli araziyi okunur tutmalı; birlik hareketi anlatılan eylemle ve kamera yönüyle eşleşmeli.
- QC, sesli açılışın gecikmesini ve ilk sesli satırın başlıktaki soru olup olmadığını yakalıyor: ilk satır soru değilse `ilk-satir-degil` hatası verilir ve `questionFirst` soruyu ilk satır olarak anlatıcıya ekler. Shorts başlık kelime bütçesi 23 Kasım kuralındaki gibi kaldı.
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

Bu örnekte ivme yaklaşık 12–15 saat arasında azalıp durmuş; ilk 8 saatte durmuş değil. İncelenen açılışta başlıktaki soru ilk sesli satırda aynen okunuyor; bu, 23 Kasım sahibi kuralına uygundur ve tek başına kusur sayılmaz. İlk 5 saniye harita ağırlıklı, belirgin birlik hareketi yaklaşık 8. saniyede başlıyor; açılışın iyileştirilebilecek parçası budur. Bu, dağıtımın durmasının kanıtlanmış nedeni değildir. Kanal geçmişi tek bir evrensel durma kalıbı göstermiyor; başka Shorts'larda ilk haftaya yayılan yeni izlenme dalgaları görülüyor.

Retention eğrisi, gösterim kaynağı, “izlemeyi seçti/kaydırdı” oranı ve bu yaşta karşılaştırmalı kanal dağılımı alınamadı. vidIQ/Studio uzantı bağlantısı yoktu ve retention çağrısı boş döndü. Bu Short, yeni kategori açılışları kodlanmadan önce yayımlandığından değişiklik sonrası performans ölçümü sayılmaz. Net nedensellik için uzantı bağlantısı ve yeni açılışla üretilen bir videonun aynı yaşta verisi gerekir.

## Doğrulama

- `npx.cmd --no-install tsc --noEmit` ve Remotion TypeScript: PASS.
- Smoke: kategori seçici 14/14, script 72, YouTube paketi 11, harita relief 7, hareket 32, kanal hedefleri 21: PASS.
- Değişen kök TS ve Remotion dosyalarında ESLint: PASS.
- Tam `eslint .`, mevcut `node_modules/es-abstract/eslint.config.mjs` yüklenirken bulunamayan `@ljharb/eslint-config` nedeniyle çalışmıyor. Bağımlılık ağacını değiştirmedim.
- `git diff --check`: PASS.
- Video üretilmedi, kanal videosu/başlığı değiştirilmedi ve yayın yapılmadı.

## Harita still QA (video üretilmeden)

İki üretim-yolu PNG karesi 1920×1080 olarak render edilip incelendi:

- `visual-qa/2026-12-02/nicopolis-wide-1s.png`: 1396 Nicopolis örneğinin geniş haritası. Plan bir yüksek çözünürlüklü Terrarium relief yaması taşıdı; relief, kıyı çizgisi, sınırlar, şehir etiketleri ve rota okunaklı.
- `visual-qa/2026-12-02/constantinople-close-14s.png`: 1453 kuşatma örneğinin yakın haritası. Plan üç Terrarium relief yaması taşıdı; surlar, gedik, topçu, birlik dizilişi ve yer işaretleri görünür. Yerel OSM sur kaynağı 109 noktalı duvar izini sağladı.
- Yalnız `--kare` ile still render çalıştırıldı; `--video` kullanılmadı. Asset kopyası, terrain cache, work ve çıktı kökleri `D:\URETIM\private\temp` altındaydı; kurulu üretim cache'ine yazılmadı.
- Yakın örnekte Overpass kıyı/nehir istekleri 502 ve timeout aldı; mevcut Natural Earth fallback'i çalıştı. Bu iki fixture'da harita katmanları doğrulandı; altı kategori açılışlarının her biri için görsel örnek ve canlı videoda performans ölçümü yapılmadı.

## Claude için devam notu

Checkpoint'in en üstündeki 2 Aralık açılış kaydı güncel oturum özetidir. Görsel örnekler `visual-qa/2026-12-02/` altındadır. Sonraki kalite incelemesinde altı kategoriden örnek yeni açılışların kaynak, görüntü ve kamera/konuşma eşleşmesini gözden geçir; video üretme. Retention verisi için yalnız sahibi bağlı vidIQ/Studio okuyucusunu tekrar dene.

Bu iki örnek tüm içeriklerin görsel kabulü veya kullanıcı onayı anlamına gelmez. Exact HEAD Graphify ve Git oturum kapanışı checkpoint'teki makbuza ayrıca yazılır.

## 2 Aralık takip işi — referans harita, yakın kıyı ve saatlik kategori kanıtı

Owner'ın paylaştığı [Knowledgia Roma videosu](https://www.youtube.com/watch?v=LKXf5kXLewU) yaklaşık 0:47, 52:52, 1:07:55 ve 4:05:13–4:05:29 noktalarında gözle incelendi. Görsel dil: yüksek çözünürlüklü relief, renkli siyasi bölgeler, büyük rota oku, zaman/yıl işareti, şehir adları ve aynı hikâyedeki liderlerin isimli portre rozetleri; kamera olay anlatılırken bölgeler arasında yumuşakça kayıyor ve yaklaşıyor. Atölye harita renderer'ı bu sınıfları zaten `map.camera`, `territories`, `arrows`, `armies/units/vehicles`, `badges` üzerinden çizebiliyor. Üretim sistemi bu hareketleri veri/olay koordinatlarından üretir; örnek kanaldan varlık veya sahne kopyalamaz.

Yakın kıyı doğrulamasında Overpass kıyı/nehir verisi olmadığında kullanılan Natural Earth kıyısı, şehir merkezi çevresinde yapıların deniz tarafında görünmesine yol açabiliyordu. `cityLandFallback` şehir alanını kesin kıyı iddiası olmadan geçici kara olarak kullanır; `MapBuilder` son kara maskesinde suya düşen yapıları çizmez. Full çözünürlük 1453 yakın-kare preview'ında Hagia Sophia kara üzerinde, Galata ve zincir kıyı/su katmanlarıyla hizalıdır. Karakter rozeti, ayrı bir görsel kimlik yerine kanonik, tarihçi notu ve varsa portre kaynağıyla tasarlanan cast yüzünü kullanır; küçük rozet boyutunda saç, sakal, yüz ve dönem başlığı ayırt edilebilir tutulur.

Yeni QA still'leri:

- `visual-qa/2026-12-02/nicopolis-campaign-wide-15s.png`: geniş kabartma harita, sefer oku, şehirler ve Bayezid I/Manuel II rozetleri.
- `visual-qa/2026-12-02/constantinople-close-14s.png`: yakın kuşatma haritası; Theodosian surları, birlikler, topçu, Galata, Hagia Sophia ve kıyı geometrisi.

Kategori öğrenmesi, YouTube arama sorgusunu sınıflandırma kanıtı saymaz. Sistem önce başlık/açıklama ve özgün dil altyazısını alır; açıklama, en az 100 altyazı kelimesi, en az 45 saniye, en az 0,85 model güveni ve videonun erken/orta/geç bölümlerinden zamanlarıyla eşleşen üç birebir altyazı alıntısı olmadan kare indirme/analiz veya hafızaya yazma yapmaz. `mixed`, `unclear`, yanlış kategori, bozuk sınıflandırma veya kanıtsız alıntılar reddedilir. En çok 12 aday denenir; doğrulanmış kategoride ders çıkarılan video olmadan saatlik sıra ilerlemez. Kararlar `_kutuphane/gelisim/category-study-audit.jsonl`, altı kategorinin sırası ve saat bilgisi `_kutuphane/gelisim/category-study.json` dosyasına kaydedilir. Bu eşikler makine sınıflandırmasını izlenebilir ve fail-closed yapar; modelin kendisi mutlak hakikat kanıtı değildir.

Uzun videoda kategoriye uygun gerçek görüntü/eylem 8 saniyeye kadar ilk kanca satırıyla eşleşmek zorunda; tarih ve kronoloji arka planı önceye alınamaz. Bu kural `ScriptEngine` onarımına ve üretim QC kapısına bağlıdır. Savaş haritası açılışı savaş dışı kategorilere yayılmaz; Shorts'un mevcut açılış kontrolleri ayrıca smoke ile sabit tutulur.

Doğrulama: root+Remotion TypeScript PASS; kıyı 8, relief 7, hareket 32, likeness 31, kategori referansı 14, saat çizelgesi 12, uzun açılış 50, script 72 ve channel-goals 21 senaryo PASS; `git diff --check` PASS. İki still PNG üretildi/incelendi. MP4/video üretimi, YouTube metadata değişikliği ve yayın yapılmadı.

Saatlik çalışma `scripts/v3/yapim.ts izle` izleyicisi içinde, öğrenme açıkken ve üretim sırası boşken tetiklenir. Bu oturumda görünür Node izleyicisi yoktu; genel üretim izleyicisini başlatmadım. Canlı saatlik çalışmanın başlaması mevcut üretim izleyicisinin normal çalışma ortamında başlatılmasına bağlıdır. Son yükleme incelemesinde bir Short yaklaşık 12–15 saatte yavaşladı; retention, gösterim ve “izlemeyi seçti/kaydırdı” verisi olmadan durmanın tek nedeni çıkarılamaz.
