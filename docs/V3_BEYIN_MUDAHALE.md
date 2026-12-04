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
| **Ölçüler**: `LayoutCheck`, `PixelCheck`, `MapFramingCheck` | kesik/üst üste yazı, karanlık bant, flaş, haritada etkin birlik kadraj dışı | **yeni (2. tur):** üst üste yazı → `LayoutRepair`: iki kutu episode öğesine bağlanır, sonra başlayan kart sonraki satıra alınır ya da (aynı yazıyı basıyorsa / sahnede satır kalmadıysa) kaldırılır, `render`dan yeniden; `blockingLayoutFaults` kapıda yine yayını engeller | kesik kenar, karanlık bant, flaş, harita kadrajı (`kod`); veriye bağlanamayan üst üste yazı (balon, ad etiketi, harita yazısı, açılış sorusu, bir kartın kendi iki yazısı) |
| **Kostüm** | portre yan yana benzerlik, kıyafet çakışması, parça tasarımı | kişi yeniden tasarımı (`LIKENESS_OK` 8), plato durdurması | portre bulunamadı |
| **Ses** | ses seviyesi, uğultu, bozukluk, tık, anlatıcı/müzik dengesi, ağız senkronu | miksde otomatik: tık onarımı, fon kısma (`bedTrim`); **yeni (2. tur):** rötuş turu `SoundRepair` ile — tık kalan ya da takılı sinyal içeren satır yeni kayıtla yeniden seslendirilir (`ses`ten), anlatıcı hâlâ fonun üstünde değilse fon daha derin kısılır, ses seviyesi −14 ±1 dışındaysa miks hedefi kaymayla düzeltilir (`miks`ten) | miksde sabit tiz vızıltı, satır dışında takılı sinyal (efekt/fon), efekt kütüphane kaydı yapılamadı, Rhubarb yedekte, özgün müzik yapılamadı (`ayar`/`veri`/`kod`: güvenli otomatik çare yok) |
| **Ortam** | set hakemi, dönem görseli bulunamadı | set yeniden çizimi taze tohumla (`setler`), yer tarifi yeniden yazımı; **yeni (2. tur):** dönem görseli bulunamadı → `PictureWiden` aramayı genişletir (sahnenin makalesi, makale + yüzyıl, bölümün ana makalesi + yıl, yer + yüzyıl), `gorsel`den yeniden; yine bulunmazsa `an` (tasarlanan resim) eskisi gibi | genişletilmiş arama da boş dönerse son durum bulgu + tasarlanan resim |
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

## İkinci tur (4 Ara 2026, `claude/beyin-mudahale-2`): üç "yalnız bildirir" boşluğu

Her biri birincisiyle aynı kalıpta: planlama girdisi (`planRetouch({ yerlesim | genisletme | ses })`) → tur sonunda `episode.json` ve
`episode-siparisli.json`'a `assertEpisode` ile işlenir (ses için `ses-rotus.json`) → mevcut rötuş yeniden çalıştırması en erken adımdan. Tur sayısı
yine `MAX_RETOUCH_ROUNDS`; tur başına sınırlar aşağıda. Kanıt: `scripts/smoke-v3-brain-intervention-2.ts`.

4. **Üst üste yazı: kartı kaydır / kaldır** (`council/LayoutRepair.ts`). `layoutFaults` artık `ustuste` kusurunda iki kutunun `tur` + `ad`
   bilgisini (`kutular`) taşır. `planLayoutFixes`: kusurun anı sahneye ve satıra bağlanır (zaman çizelgesi); kutu `yazi_karti` (kapak/baslik kutuları,
   `metin` + `alt_metin` ile eşleşir; kutunun adı kartın metnidir, `kelime` büyük harfle) ya da `bilgi_kartlari` (kart kutuları: kusur anında satır
   aralığı üstünde olan kart) öğesine bağlanır. Balon, ad etiketi, harita yazısı/etiket/rozet/HUD ve açılış sorusu **veri kartı değildir**: asla taşınmaz,
   öteki kutu çekilir. Sonra başlayan kart (eşitse başlık kartı) ilk uygun sonraki satıra alınır (başlangıcı kusurun bittiği andan sonra olan, başka
   başlık kartı taşımayan satır); bilgi kartında satır aralığı ve satırlı maddeleri birlikte kayar, başka bilgi kartıyla çakışmaz. Kart ötekinin yazısını
   bir kez daha basıyorsa (tulip Short'un sorusu iki kez) ya da sahnede ona satır kalmadıysa başlık kartı kaldırılır; bilgi kartı asla kaldırılmaz.
   Adım `render`. Tur başına en çok `MAX_LAYOUT_FIXES` (6), bir öğe bir kez. Bağlanamayan kusur (iki kutu da renderer'ın; bir kartın kendi iki yazısı,
   ör. "SEMPER AUGUSTUS, 1637" ile "10,000 guilders"; açılış kapağı) `acik` olarak günlüğe düşer ve kapıda yayını engellemeye devam eder.
5. **Dönem görseli bulunamadı: aramayı genişlet** (`council/PictureWiden.ts`). Kaynak: `visuals` (`gorseller-v2.json`): `donemGorseli`
   "bulunamadi" ya da "tasarlandi" olan sahnenin kendi görseli ve bulunamayan ya da yalnız tasarlanan `gorseller` anları. `ara` listesinin başına daha
   geniş sözcükler konur (arama ilk üçünü okur; doğrulayıcı sınırı 3 × 80 karakter): sahnenin kendi makale adı düz arama olarak, makale + yüzyıl
   ("17th century"), bölümün ana makalesi (en çok sahnenin ilk aradığı makale, yoksa `konu`) + yıl, yer + yüzyıl, ana makale, `en`in çekirdeği +
   "engraving"; sahnenin makalesi sonuç vermediyse `wiki` bölümün ana makalesine döner (eskisi `ara`ya girer). `en` (hakemin konusu) ve `an`
   dokunulmaz: genişletilmiş arama da boşsa tasarlanan resim eskisi gibi çizilir. Kaynaklar aynı (Wikipedia, Commons, Wikidata, müze API'leri),
   ücretsiz. Adım `gorsel`; tur başına en çok 4; ikinci turda yalnız yeni sözcükler denenir. Sahnede `dosya` verilmişse aranmaz; yazar `an` yazmadıysa
   eklenmez (karakter sahnesinin kendi görseli yalnız yazar anı tarif ettiyse çizilir kuralı korunur).
6. **Ses bulguları** (`council/SoundRepair.ts`, `mix/Mixer.ts`, `tts/Tts.ts`). Karar `birlestir`de miks ölçülerinden verilir:
   - tık kalan satır (`MixDeclick.kalan`) ve satırın içine düşen takılı sinyal (`measureBroken`, penceresinin ≥ %60'ı bir satırda) → o satır
     `TtsLineRequest.retake` ile yeni tohumlu kayıtla yeniden seslendirilir (önbellek anahtarı yalnız `retake > 0` iken değişir, eski kayıtlar bozulmaz);
     yeni kayıt başka uzunluk demektir: adım `ses`. Bir satıra en çok 2 yeni kayıt, tur başına en çok 6 satır.
   - anlatıcı fonun üstünde değil (`voiceOverBed`: fark < 8 LU ya da yakın an > %15) ve mikserin kendi 6 dB'lik kısması yetmediyse → fon en az
     `kisDb` kısılır (`MixInput.bedTrimFloorDb`, üst sınır 10 dB); adım `miks`.
   - nihai ses −14 ±1 LUFS dışında ya da gerçek tepe > −1 dBTP → miks hedefi ölçülen kayma kadar oynatılır (`MixInput.targetLufs`, −17..−11 LUFS);
     adım `miks`.
   Durum `ses-rotus.json`'da (tur tur birikir); `ses` ve `miks` adımları okur. Güvenli otomatik çaresi **olmayanlar** bulgu olarak kalır: miksde sabit tiz
   vızıltı (kaynağı müzik/efekt üreticisinin izi, aynı dosyayla yeniden miks aynısını verir), satırın içinde olmayan takılı sinyal (efekt mi fon mu belli
   değil), özgün müzik / dönem efekti / savaş sesi yapılamadı (kütüphane ya da kurulum), Rhubarb yedekte (ortam ayarı), borazan gibi tutan ton (zaten
   miksten çıkarılıyor). Piper motoru tohumsuzdur: yeni kayıt aynı sesi verir (kazandırmaz, tur sınırlıdır).

## Bilinçle bırakılanlar

- Dönem görseli bulunamadı ve üst üste yazı artık rötuşta işlenir (yukarıda 4–5); veriye bağlanamayan üst üste yazı ve genişletilmiş aramanın da boş
  kaldığı görsel hâlâ bulgudur.
- Vision bulgularının güvenilirliği: `anlati` puanı bir görüş; bu yüzden en çok 6 düzeltme ve yalnız dönem resmi/kart, hiçbir
  satır metni değişmez.
- Ses beyni bulguları (`efekt kütüphane kaydı`) hiçbir hafızaya okunmuyor (`MEASURE_BRAINS` dışında); yukarıdaki üçü dışında ses bulgusunun güvenli otomatik çaresi yok.
- Taşınan/kaldırılan kartın yerini ShowTold'un aynı turda eklediği kelime kartı bilmez (iki kart aynı satıra düşebilir); sonraki tur ölçer.
