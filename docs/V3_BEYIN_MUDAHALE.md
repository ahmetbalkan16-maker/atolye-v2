# V3 beyinleri: görür mü, müdahale eder mi? (4 Ara 2026)

Owner emri: "müdahale etmesi gerekirken müdahale etmeyen, görmesi gerekirken görmeyen beyinler artık halletsinler".
Kaynak vaka: lale Short'u (`20261204T062352-how-did-one-tulip-cost-more-than-a-house`). Kalite beyni "anlatılanı gösterme"yi
3.4/10 verdi, kurgu beyni 6 kez "anlatılan ekranda görünmüyor" yazdı, ama hiçbir şey harekete geçmedi; dönem görsellerini ve
kelime kartlarını owner elle ekledi.

Okuma: **Görür** = ölçer/okur ve bulgu yazar. **Müdahale eder** = rötuş turu ya da kendi adımı veriyi/çıktıyı kendisi değiştirir.
**Yalnız bildirir** = bulgu (`CouncilLog.find`) yazar, kimse işlemez (en çok `tur: "kod"` ya da hafıza dersi).
Rötuş döngüsü: `scripts/atolye-v3.ts` (rötuş turu en çok `MAX_RETOUCH_ROUNDS` = 2); `planRetouch` + `withDirector` bir plan kurar,
`rotus-plani.json` yazılır, tur sonunda script'e işlenir ve üretim plandaki adımdan yeniden çalışır (yeniden çizim/render
dahil). Bulgu `tur: "veri"` ya da `"ayar"` ise "Atölye kendisi alır" demektir ama bu **yalnız metindir**: bir bulgu, aşağıdaki
menüde karşılığı yoksa hiçbir değişikliğe dönüşmez. `tur: "kod"` yalnız owner onaylı geliştirme hattına öneridir.

## Matris

| Beyin / ölçü | Görür | Müdahale eder (rötuşta) | Yalnız bildirir |
|---|---|---|---|
| **Kurgu** (`DirectorCouncil` kurgu eleştirmeni, QC satırları, `OpeningRetouch`) | kanca, yapı, tempo, diyalog oranı, süre, açılışta kamera/efekt eksikliği, anlatım-harita senkronu, yapay zekâ kalıpları, kapanış satırı sahnede adı geçenin değil (yeni) | AYAS menüsü: satır yeniden yazma, sahne oyunu (`oyun`), set değiştirme; Short açılışına kamera zoom'u ve ses efekti (`OpeningRetouch`, modelsiz); **yeni:** anlatılan ekranda görünmüyorsa dönem görseli / kelime kartı (`ShowTold`); anlatımla çelişen sayaç kartı kaldırılır | Short süre sınırı (yalnız hafızaya ders), harita sahnesi kamerası, kısa çekim (`kod`), kapanış satırı konuşan uyuşmazlığı (yeni, yalnız bulgu) |
| **Araştırma** | senaryo tarih doğrulaması (`dogrulama.json`: kaynak bankasına karşı satır düzeltmesi senaryo adımında uygulanır), kurul tarihçisi | AYAS satır düzeltmesi (`retouchGuard`: kaynaklı sayı bulanıklaştırılamaz) | doğrulama okunamadı, tavan yüzünden yerel modelle yapıldı (ayar) |
| **Mizah** | kurul mizah eleştirmeni (espri zayıf/eksik) | AYAS satır düzeltmesi (mizahı alma kuralı korunur) | yalnız kurul notları |
| **Kalite** (vision kare hakemi, `QualityGate`) | yüz/yazı/modern nesne hataları, kareye göre "anlatı" puanı, kapı satırları (kanca, tempo, ses, final…) | **yok kendi başına**; vision bulgusu yalnız kurul/AYAS menüsüne ve (yeni) `ShowTold`a girdi olur | kare sorunları, kısa çekim, yazı Shorts arayüzü altında (`kod`) |
| **Ölçüler**: `LayoutCheck`, `PixelCheck`, `MapFramingCheck` | kesik/üst üste yazı, karanlık bant, flaş, haritada etkin birlik kadraj dışı | **yok**: `blockingLayoutFaults` kapıda yayını engeller (4 Ara) ama rötuş turu düzeltmez | hepsi `kod` bulgusu |
| **Kostüm** | portre yan yana benzerlik, kıyafet çakışması, parça tasarımı | kişi yeniden tasarımı (`LIKENESS_OK` 8), plato durdurması | portre bulunamadı |
| **Ses** | ses seviyesi, uğultu, bozukluk, tık, anlatıcı/müzik dengesi, ağız senkronu | miksde otomatik: tık onarımı, fon kısma (`bedTrim`) — rötuş turu açmaz | efekt kütüphane kaydı yapılamadı, Rhubarb yedekte (`ayar`/`veri`, kimse okumaz) |
| **Ortam** | set hakemi, dönem görseli bulunamadı | set yeniden çizimi taze tohumla (`setler`), yer tarifi yeniden yazımı | dönem görseli bulunamadı → yalnız "ara/wiki alanını düzelt" bulgusu (açık boşluk) |
| **Hata onarım** | adım hataları | bilinen çare + izinli ayar beyaz listesi (`RepairBrain`) | bilinmeyen hata |
| **AYAS (şef)** | bütün bulgular | menü kararı (yukarıdaki satır/oyun/set) | `onlemler` hafızaya yazılır, `gelistirmeler` yalnız öneri |

## Bu turda kapatılan boşluklar

1. **Anlatılan ekranda görünmüyor → görsel ekle** (en önemli "görür ama müdahale etmez").
   `qualityReview` artık `unshownOut` ile her `anlati < SHOWING_BAR` anını döndürür; `atolye-v3.ts` anı ses zaman çizelgesindeki
   satıra bağlar, `ShowTold.planShowTold` bir `ShowFix` listesi çıkarır, `planRetouch({ gosterme })` rötuş turunu kendisi açar
   (adım `gorsel`; yalnız kart ise `render`), tur sonunda `applyShowFixes` `episode.json` ve `episode-siparisli.json`'a işler ve
   üretim aynı rötuş turu mekanizmasıyla yeniden render alır (`--from-step gorsel|render`, doğrulandı: kalite incelemesi render
   sonrasındadır, yeni tur yeniden render eder).
   - Modelsiz ve ücretsiz: arama sözcükleri satırdaki özel ad, yıl, sayı ve en uzun sözcüklerden + sahnenin `wiki`'sinden +
     bölümün yılından; `an` (görsel bulunamazsa çizilecek) satırı yeniden söyler.
   - Sayı anlatılıyorsa (uzun videoda) tam ekran `kelime` kartı; Short'ta daima resim (Director dikey karede `kelime` kartını atar).
   - Kısıtlar: yalnız anlatıcı satırı; zaten resmi/kartı/bilgi kartı olan satır atlanır; sahne başına en çok 2 yeni görsel ve
     en az bir satır boş kalır (karakter süresi); tur başına en çok 6; sahnede 8 resim sınırı (`EpisodeValidator`); fotoğraf
     sahnesi atlanır; çıktı `assertEpisode`'dan geçer, geçmezse dosyaya yazılmaz.
2. **Kart sayısı anlatımla çelişiyor** (`ScriptDataCheck.cardContradictions`): sayaç kartı > 0 iken sahne anlatımında "no one /
   nobody / none" ve ikisi de ticaret sözcüğü (bid, buy, sold…) → `kurgu`/`eksik` bulgu, QC satırı `Kart–anlatım tutarlılığı`
   (kapıda `senaryo/doğruluk`) ve rötuşta kart kaldırılır (doğrulayıcı sayacı 0 yazdırmaz; yanlış sayı olmasından iyidir).
3. **Aynı x'te iki karakter** (`coincidentBlocking`): `kalite`/`bilgi` bulgu (Director render'da kaydırır, ama senaryo verisi
   yanlış). **Kapanış satırı** (`closingSpeakerMismatch`): son sahne tarifi adı geçen bir karakter konuşmuyorsa `kurgu` bulgu.

## Bilinçle bırakılanlar

- Dönem görseli bulunamadı (ortam): ücretli/ağ gerektirmeden otomatik yeniden arama (`ara` çeşitleme) ayrı iş; şimdilik bulgu.
- Layout üst üste yazı: veri düzeltmesi (kart zamanını kaydırmak) renderer'ın işi; kapı artık yayını engelliyor, ama kendi başına
  onarım yok.
- Vision bulgularının güvenilirliği: `anlati` puanı bir görüş; bu yüzden en çok 6 düzeltme ve yalnız dönem resmi/kart, hiçbir
  satır metni değişmez.
- Ses beyni bulguları (`efekt kütüphane kaydı`) hiçbir hafızaya okunmuyor (`MEASURE_BRAINS` dışında).
