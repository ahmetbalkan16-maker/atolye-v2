# 13 — Konu kategorileri: her konuya kendi video sistemi (PLAN)

**Durum:** plan — kod yok. Sahip onayıyla yazıldı (30 Kas 2026). Başlama: Claude haftalık kullanımı **Perşembe 3 Ara
2026 17:00**'de yenilenince, sahip "planlanan sistemi kur" dediğinde.

## Sahibin isteği (30 Kas 2026)

> "Sistemi dar tutmak istemiyorum. Bilim, tarih, siyaset, ekonomi, uzay — her türlü video kendini geliştirme
> aşamalarına dahil olmalı. Sistemi para harcamadan her konu için ayrı bir hazırlık yapmamız gerekiyor. Tarih ve savaş
> yapılacaksa şimdiki sistem çalışacak; ekonomi konulu bir şeyse ona uygun görseller, geçişler, gerçek fotolar ya da
> bizim çizdiğimiz resimler olacak; siyaset, bilim, uzay hepsinin kendine özgü video oluşturma sistemi olmalı. AYAS'a
> konuyu söyleyeceğiz, o araştıracak, hangi kategori olduğunu bulacak ve oraya kurduğumuz sisteme göre videoyu
> hazırlayacak."

## Neden: Eyfel Short'unda görülenler (30 Kas 2026, sipariş `20261130T104051`)

Sistemin sesi, çizimi, kostümü, dönem resmi araması, mizahı ve bilgi kartları konudan bağımsız çalıştı. Takılan her yer
savaş Short'larına göre ayarlanmış kurallardı:

| Gözlem | Kaynak |
|---|---|
| Otel odasında geçen bir dolandırıcılıkta 4 sahnenin 3'ü harita oldu; onarım turu boş `harita.birlikler[].taraf/renk` ile senaryoyu bozdu | yazar tarifi, `script/MapRules.ts` |
| Açılışın ilk 2 satırı haritada kalır (`OPENING_PICTURE_FLOOR`, Gaugamela kuralı); yeşil Fransa haritası konuyu göstermedi, Eyfel elle kondu | `MapRules.keepOpeningOnMap`, `director/Director.ts` (mapWindow ≥ 1.5 sn) |
| Kalite kapısı "ilk hamle ≤ 8 sn: iki taraf, hücum, ok" aradı → gereksiz rötuş turu | QC listesi, kalite kapısı |
| Hakem 1889 tarihli bir teras fotoğrafına 10/10 verdi; izleyici Eyfel'i tanımaz | görsel hakem |

Sonuç: sorun "sistem başka konu yapamıyor" değil, **kuralların türü bilmemesi**.

## Hedef akış

```
Sahip → AYAS: "Tulip mania videosu yap"
  1. Konu çözümü (bugünkü adım) + KATEGORİ: araştırma makalelerinden tür + gerekçe + güven
     (düşük güven → AYAS sahibe tek soru sorar; sahip elle de verebilir: --kategori ekonomi)
  2. Kategori tarifi yüklenir: content/v3/kategoriler/<kategori>.json  (veri, kod değil)
  3. Mevcut adımlar aynı sırayla, tarife bakarak çalışır:
     senaryo → gardırop → ses → senkron → görsel → render → kapak → miks → birleştir → kalite kapısı
  4. Ölçüm ve dersler kategori etiketiyle saklanır; beyinler kategoriye göre öğrenir
```

İkinci bir orkestratör, ikinci bir yönlendirici ya da ayrı bir üretim hattı **yok**. Tek hat, tarif verisiyle dallanır.

## Kategoriler (ilk set)

| Kategori | Örnek | Açılış | Sahne karışımı | Görsel kaynak | Kartlar / geçiş |
|---|---|---|---|---|---|
| `tarih-savas` | Cannae, Stalingrad | **Bugünkü sistem aynen** (harita, iki ordu, ilk hamle) | harita + sahne | dönem eseri, harita | güç barı, ok |
| `tarih-olay` (kişi, soygun, dolandırıcılık, keşif) | Eyfel satışı, Caesar korsanlar | konunun tanınır görüntüsü ya da sahnedeki an | sahne ağırlıklı, harita yalnız yolculukta | dönem fotoğrafı, tasarlanmış an | sayaç, kesme |
| `ekonomi` | Lale çılgınlığı, 1923 enflasyonu | rakam şoku (sayaç) ya da ikon (borsa, banknot) | sahne + grafik + belge | dönem fotoğrafı, banknot, gazete manşeti | sayaç, çizgi grafik, önce/sonra |
| `siyaset` | Berlin Duvarı, darbe | anın fotoğrafı / manşet | sahne + harita (sınır) + belge | arşiv foto, gazete | şema (kim kime), zaman çizelgesi |
| `bilim` | penisilin, Çernobil | sonuç görüntüsü + soru | sahne (laboratuvar) + şema | dönem fotoğrafı, çizilen şema | süreç şeması, ölçek, büyütme |
| `uzay` | Apollo 13, Voyager | gerçek uzay görüntüsü | görüntü + ölçek + sahne | **NASA (kamu malı)**, ESA (CC BY-SA IGO, atıf) | ölçek karşılaştırma, yörünge çizimi |

Liste veriyle büyür: yeni kategori = yeni JSON + smoke senaryosu; kod değişmez. (Aday: `doga-felaket`, `icat`.)

## Tarif dosyası (taslak şema)

`content/v3/kategoriler/<id>.json` — ölçülen sayılar kodda değil burada (`kanal-hedefleri.json` gibi):

- `tanim`, `ornekKonular`, `tanimaIpuclari` (kategori seçiciye)
- `acilis`: `tur` (`harita` | `ikon-resim` | `sahne` | `sayac`), resmin hangi satırda olabileceği (savaş: ≥ 2; diğerleri: 0–1)
- `sahneTarifi`: yazar için sahne sırası + JSON örneği (bkz. hafıza: yazar tarifsiz yapı değiştirmez)
- `harita`: `kullan` (`her-zaman` | `cografya-gerekirse` | `hayir`), `birlikler` zorunlu mu
- `gorsel`: kaynak öncelikleri (`donem-foto`, `nasa`, `gazete`, `tasarlanan-an`, `cizim`), hakem ek ölçütü
  (`taninirlik`: açılış resminde konu ilk bakışta tanınır mı)
- `kartlar`: izinli/öne çıkan bilgi kartları (`sayac`, `liste`, `sema`, `guc`, `chart`, `scale`, `orbit`; planın `grafik`/`olcek` adları İngilizce alan adlarıyla çizildi, 3 Dec 2026)
- `gecisler`, `muzikRuhHali`, `kapakStili`
- `kaliteOlcutleri`: "ilk dönüş" tanımı (savaş: ilk hamle; ekonomi: paranın batışı/fırlaması; bilim: keşif anı…),
  tempo hedefleri; savaş kontrolleri başka kategoriye uygulanmaz

## Kendini geliştirme kategoriye göre

- **Ders etiketleri:** kurgu / araştırma / mizah / kalite / kostüm beyinlerinin dersleri `kategori` alır; yazar yalnız
  kendi kategorisinin + genel dersleri okur (savaş dersi ekonomi videosunu bozmaz).
- **Kanal ölçümü:** `VideoPerformanceStore` kaydına `kategori`; rapor kategori bazında (organik akış, izlemeyi seçen,
  ort. izlenme oranı). Hangi kategorinin kanala iyi geldiği veriden görülür.
- **Referans çalışması / boşta döngü:** her kategoriye referans kanallar ve kendi araştırma soruları (kopya değil,
  ölçü: tempo, açılış, kart kullanımı).
- **Kalite sınavı:** `kalite-sinavi.ts` soruları kategoriye göre de seçilir.
- **Vaka kütüphanesi:** vakalar kategori etiketiyle; yeni sorunda aynı kategorinin vakaları önce gelir.

## Para harcamadan hazırlık (her kategori için)

1. **Tarif JSON** + **smoke senaryosu** (0 $; `node:assert`, deterministik).
2. **Ücretsiz görsel kaynakları:** NASA Images API (anahtarsız, kamu malı), Commons/Wikidata (bugünkü), Library of
   Congress (bilinen: Cloudflare engeli), Chronicling America gazete manşetleri — `OTHER_ENTRIES` güvenlik duvarına
   eklenerek. Kaynak başına önbellek (`_onbellek`).
3. **Kodla çizilen parçalar** (PartFamilies gibi, ücretsiz): grafik, banknot, laboratuvar eşyası, roket/gezegen,
   kürsü/meclis; kategori başına küçük bir set.
4. **Deneme senaryoları yerel modelle:** `senaryo-yaz.ts --saglayici ollama` ile her kategoriden 2 konu (0 $).
5. **GPU'suz ön izleme:** `acilis-onizleme.ts`, `sahne-onizleme.ts` ile açılış ve sahne kareleri — tam üretim yok.
6. **Tam video:** yalnız tarif oturunca, kategori başına **bir** deneme, sahibin seçtiği konuyla (bugün bir Short
   ≈ 0,42 $).

## Uygulama aşamaları (Perşembe'den sonra)

| Aşama | İş | Kanıt | Para |
|---|---|---|---|
| 0 | Kodu oku: konu çözümü, `ScriptBrief`, yazar istemi, `MapRules`, `Director` açılış, QC, kalite kapısı, hakem | — | 0 |
| 1 | `KategoriSecici` (konu çözümünde) + tarif formatı + `tarih-savas.json` = bugünkü davranış | tüm savaş smoke'ları birebir PASS | 0 |
| 2 | Yazar tarifi, harita ve açılış kuralları tarife bağlanır (`keepOpeningOnMap` yalnız `tarih-savas`) | yeni smoke + Eyfel planıyla açılış ön izlemesi | 0 |
| 3 | Görsel: kaynak öncelikleri, NASA kaynağı, hakeme `taninirlik` | önbellekli arama smoke'u | 0 |
| 4 | QC + kalite kapısı kategoriye göre; ders/ölçüm etiketleri | smoke | 0 |
| 5 | 5 kategori × 2 konu yerel senaryo + açılış ön izlemesi; sahibe karşılaştırma | kareler | 0 |
| 6 | Sahibin seçtiği kategorilerde birer gerçek Short | yayın sonrası ölçüm | ≈ 0,4 $/video |

Her aşama ayrı commit (Ders + Vaka satırlarıyla), feature dalında; canlıya toplu alma kuralı geçerli.
Token az kalırsa aşama 1–2 ilk oturumun işi; 3–6 sonraki oturumlar ya da geliştirici kuyruğu.

## Para kazanma güvenliği (YouTube politikaları, 30 Kas 2026'da okundu)

Kaynak: YouTube reklamverene uygun içerik yönergeleri (support.google.com/youtube/answer/6162278) ve YPP para kazanma
politikaları (answer/1311392). Kategori seçici her konuya bir `reklamRiski` verir; riskli konuda sahibe sorar.

- **Tam reklam (güvenli):** eğitsel/belgesel çerçevede savaş (grafik değilse), suç belgeselleri (soygun,
  dolandırıcılık), uyuşturucu ticareti tarihi, felaketlerin istismarsız anlatımı, bilim, uzay, icat, ekonomi tarihi.
- **Sınırlı reklam:** yaralı/parçalanmış ceset görüntüsü (tarih kanalında bile), grafik trajedi betimi, intihar/
  istismar gibi konular ana konu olunca, grafik kapak.
- **Reklam yok — bağlam ne olursa olsun:** **infaz ve işkence** görüntüsü (tarihî infazlar dahil: kazığa oturtma,
  giyotin anı vb. gösterilmez, anlatılır), grafik ölüm/yara içeren savaş görüntüsü, olayın trafik için istismarı
  (Ukrayna savaşı açıkça), trajedi inkârı, seçim/sağlık/iklim yanlış bilgisi.
- **Kanal düzeyinde en büyük risk konu değil, "inauthentic content" (Temmuz 2025):** birbirinin kopyası şablon
  videolar, aynı hikâye kalıbı, az anlatılı resim slaytı, "seri üretim izlenimi veren" AI içerik, sağlık/hukuk/finans/
  siyasette uzman kılığında AI persona. **Kabul edilen:** AI/otomasyonun yaratıcı vizyona yardımcı olması, kendi
  çizdiğimiz özgün karakterler, her videonun kendi odağı, aynı intro/outro. → Kategori tarifleri yapıyı videodan
  videoya değiştirmeli (aynı 4 sahne kalıbı her konuda tekrar etmemeli); anlatıcı finans/sağlık tavsiyesi vermez.

## Sahibin kesin kuralları (30 Kas 2026) — Perşembe işine eklendi

> "Para kazanmayı engelleyecek paylaşımlar yapılmayacak; ben söylersem bile AYAS bunu açıkça bana bildirecek ve başka
> konu isteyecek. Shorts hazırlarken buradaki kurallara mutlaka uyulacak, YouTube her zaman kontrol edilecek. Depoda
> yapılan iş tekrar yapılmayacak, kayıtlar tutulacak."

**Bugün yapılan (veri, kod değil):** `content/v3/owner-kurallari.json`'a iki kural — `arastirma` (para kazandırmayan
konu sahip istese de alınmaz; sebebi söylenir, iki güvenli konu önerilir) ve `kalite` (reklamverene uygun olmayan
Short başarısız sayılır). Her üretimin başında beyinlerin hafızasına yazılır; toplu canlıya almadan sonra etkili olur.

**Perşembe kurulacak (kod):**

| İş | Nerede | Kanıt |
|---|---|---|
| **Para kazanma kapısı:** sipariş alınırken (AYAS sohbeti + `yapim.ts siparis`) konu `reklamRiski` ile ölçülür; `yasak` → sipariş **açılmaz**, AYAS sahibe açıkça sebebini yazar ve iki güvenli konu önerir; sahibin ısrarı kapıyı açmaz | `orders/` sipariş girişi, AYAS V3 sipariş eylemi | smoke: Ukrayna savaşı / infaz konusu reddedilir, Eyfel kabul edilir |
| **Short uyum denetimi:** kalite kapısına reklamverene uygunluk satırı (infaz/işkence/kan görüntüsü, kanlı kapak, kurban esprisi, tavsiye) ve "son N videoyla aynı yapı" ölçüsü; başarısızsa YouTube onayı engellenir | kalite kapısı + `PublishApproval` | smoke |
| **YouTube her zaman kontrol:** (a) yükleme öncesi ve sonrası API ile durum, kısıt, telif/yaş sınırı ve `madeForKids` okunur; (b) politika sayfaları (answer/6162278, /1311392, Shorts kuralları) boşta döngüde haftada bir okunur, değişiklik varsa sahibe bildirilir ve kurallar güncellenir | `publish/YoutubeAnalytics` + araştırma döngüsü | smoke (ağsız sahte cevap) |
| **Depoda olan iş tekrar yapılmaz:** sipariş ve her adım başlamadan `depo` + `_kutuphane` sorgulanır — aynı konu daha önce yapıldıysa sahibe söylenir; bulunmuş dönem görseli, araştırma, harita, kostüm parçası yeniden aranmaz, kaydı yeniden kullanılır; her yeniden kullanım ve her yeni iş depoya kayıt düşer | `scripts/v3/depo.ts`, `depo/`, konu çözümü + görsel adımı | smoke: ikinci aynı sorgu ağa çıkmaz |

**Short uyum denetimi ve YouTube kontrolü — yapıldı (1 Ara 2026, dal claude/kat-para):**
- Kalite kapısına "Reklam uygunluğu" satırları (`council/AdSuitability.ts`, sözcük listeleri `content/v3/ad-suitability.json`, İngilizce + Türkçe): infaz/işkence ekranda (anlatılabilir, gösterilemez), kan/yaralı beden ekranda, kanlı kapak ya da başlık, gerçek kurbana şaka (mizah satırı kurban sözcüğünün yanında), anlatıcının finans/sağlık/hukuk tavsiyesi. Her bulgu `REKLAM:` önekli bir YAYINI DURDURAN hatadır; `PublishApproval` bunu sahibin "yine de yükle"si ile bile geçirmez (`YOUTUBE_MONETIZATION_BLOCKED`), `PublishOrder` yükleme anında da yeniden bakar. Kural dosyası okunamazsa kapı engel koyar (sessiz geçmez).
- "Son 5 videoyla aynı yapı" (`council/StructureSimilarity.ts`): sahne türü sırası (harita/sahne/kart/görsel) aynı türden son 5 teslim edilmiş videoyla karşılaştırılır; ortalama benzerlik ≥ %80 ise uyarı satırı (hikâye alanında −2, engel değil).
- YouTube durumu (`publish/YoutubeVideoStatus.ts`): yüklemeden sonra ve işlenirken `videos.list` ile uploadStatus, privacyStatus, lisans, madeForKids, yaş/bölge kısıtı, red nedeni okunur; `_kutuphane/kanal/youtube-status/<videoId>.json`'a yazılır, kısıt siparişin `yayin.uyari`sına ve AYAS gelen kutusuna düşer. Reklam uygunluğu ("sarı simge") Data API'de yoktur; okuma bunu söyler, tahmin etmez.
- Haftalık politika okuması (`council/PolicyWatch.ts`, boşta döngüde `policyWatch` görevi, 168 sa): üç YouTube yardım sayfası güvenli fetch ile okunur, normalleştirilmiş metnin özeti saklanır; değişirse araştırma beyni için ölçülmüş bir öneri (AYAS ÖNERİYOR) yazılır.
- Kategori etiketi: `VideoPerformanceRecord.category` ve `Lesson.category`; `recall` kategori verilince o kategorinin ve etiketsiz derslerin okur.

## Sahibin kararları (30 Kas 2026)

1. **Kategori seti açık:** "Kanalımızı bozmayacak, onu viral bir kanal hâline getirecek her konu olabilir." İlk 6
   kategori başlangıçtır; seçici bunların dışında kalan konuyu reddetmez, en yakın tarifi önerir ve yeni kategori
   adayı olarak kaydeder. Ölçüt kanal uyumu + viral potansiyel: bir soru ("How did…?"), tek bir inanılmaz an, çizimle
   anlatılabilirlik.
2. **Emin olamazsa sahibe sorar:** kategori güveni eşiğin altındaysa AYAS üretime başlamadan önce sahibe tek soru
   sorar (önerdiği kategori + gerekçe + 2. aday); cevap gelmeden sipariş beklemede kalır.
3. **Ton kararı Claude'a bırakıldı** ("izleyen sıkılmasın, bilgili bir şekilde eğlenebilsin"). Karar:
   - Her kategoride varsayılan **eğlenceli bilgi**: mizah karakterlerden, durumdan ve ironiden gelir; olgular asla
     şakaya kurban edilmez, rakamlar ve tarihler kaynaklı kalır.
   - Tarifte `mizahDozu`: `tarih-olay`, `ekonomi`, `siyaset` (tarihî) → yüksek; `bilim`, `uzay` → orta (merak ve
     hayranlık + karakter esprisi; "wow" anı şakadan önce gelir); `tarih-savas` → bugünkü gibi.
   - **Kırmızı çizgi:** gerçek kurbanlarla (ölüler, felaket mağdurları, soykırım) şaka yapılmaz; mizah failin
     kibrine ya da durumun absürtlüğüne yönelir. Süren savaşlar ve güncel siyaset: ton ciddi, dağıtım riski uyarısı
     (bkz. Iran Short).

## Durum notu — kategori seçici ve sipariş kapısı (3 Ara 2026)

Yapıldı (`claude/kat-secici`): seçici tam kelime, Türkçe + İngilizce eşleşir (`tanimaIpuclari` + `keywordsEn`), eşleşme yoksa
`unknown` (savaşa düşmez), geçersiz `--kategori` hata verir, güven eşiğin altındaysa üretim senaryodan önce çıkış koduyla
(3) durur ve sipariş `category-pending` bekler (`yapim.ts category <id> <kategori>` ile cevaplanır). Para kazanma kapısı:
`src/lib/v3/orders/AdRisk.ts` + `content/v3/ad-risk.json`; `forbidden` konu sipariş olarak açılmaz (geçersiz kılma yok),
`limited` açılır ve sahibe söylenir. Kanıt: `scripts/smoke-v3-kategori-siparis.ts`. Kalan: Short uyum denetimi, YouTube
kontrolü ve depo tekrarını önleme (yukarıdaki tablonun diğer satırları).

## Durum notu — kalite kategoriye göre, vakalar, depo tekrarı (3 Ara 2026, dal claude/kat-kalite)

- **Kalite kapısı:** tarif `kaliteOlcutleri.firstTurn` (İngilizce anahtarlar: `kind`, `maxSeconds`, `cardKinds`, `pictureCounts`, `cues`) "ilk dönüş"ü ölçülebilir tanımlar (ekonomi: paranın batışı/fırlaması ≤ 10 sn; bilim: keşif anı; uzay: fırlatma/varış; siyaset: anın fotoğrafı; tarih-olay: tanınır an). Shorts'ta `Açılışta ilk dönüş (<ilkDonus>): …` satırı `council/FirstTurn.ts` ile ilk saniyelerin anlatım sözcüklerinden, kartlarından ya da gerçek resim penceresinden ölçülür; savaş kendi "ilk hamle" satırlarını aynen korur (savasKontrolleri yalnız savaşta). `tempo.maxEventGapS` (isteğe bağlı) "en uzun olaysız aralık" tavanını kategoriye göre değiştirir; savaş her zaman 6 sn. Her savaş-dışı tarif `firstTurn` taşımak zorunda (`validateRecipe`).
- **Kalite sınavı:** soru `kategori` taşıyabilir; `kalite-sinavi.ts calistir --kategori <tarif>` o kategorinin ve kategorisiz karelerini sınar (bayraksız: eskisi gibi hepsi); `ekle` yeni soruyu üretimin `kategori-cozumu.json`'undan kategoriyle kaydeder; `ogret` dersi kategoriyle öğretir.
- **Vaka kitaplığı:** `DevCase.category` (`Vaka-kategori:` satırı ya da `vaka.ts ekle --kategori`); `similarCases`/`brainCases`/`criticBriefing`/`factCheckBriefing` kategori verilince önce aynı kategorinin, sonra kategorisiz vakaları getirir, başka kategorininkileri getirmez.
- **Depo tekrarı:** `placeOrder` aynı konuyu (katlanmış sözcük örtüşmesi ≥ %60, ≥ 2 sözcük) teslim edilmiş/yapılan/bekleyen siparişlerde ve depo `video`/`yayin` kayıtlarında arar → siparişte `previouslyMade` (engellemez); `PreviousWork.previousWorkLine` sahibe söylenecek cümle (`yapim.ts siparis` ve üretim başlangıcı yazar). Kaynak bankası (`research/ResearchReuse`) konu+dönem+dil+derinlik anahtarıyla `_kutuphane/arastirma-bankasi/` altında saklanır: aynı konunun ikinci araştırması ağa ve modele çıkmaz; her yeni banka ve her yeniden kullanım depoya `arastirma` kaydı düşer. Dönem görseli aramaları `_onbellek/commons` önbelleğinden okunur (JSON 24 sa, önizleme ve indirilenler adresle kalıcı); tekrarlayan arama depoya `picture-reuse` kaydı düşer (`depo/DepoReuse`).
- **Açık:** AYAS'ın sipariş cevabı (`src/lib/ayas/AyasVideoOrder.ts`) henüz `previousWorkLine(order.previouslyMade)` cümlesini eklemiyor (o klasör bu işin dışındaydı) — tek satırlık sonraki iş.
