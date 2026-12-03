# Atölye V3 görsel stil rehberi (DESIGN.md biçiminde)

Bu belge V3'ün çizim dilini kodun söylediği haliyle toplar; amacı bir yazarın, beyinin veya geliştiricinin "bu görsel nasıl
görünür, hangi alan onu sürer" sorusunu tek yerden yanıtlamasıdır. Yalnız 9 bölümlük DESIGN.md fikri alınmıştır, metin
bize aittir. Her somut iddianın yanında dayandığı dosya yazılıdır (yol repo köküne göredir); emin olunmayan yerde
"doğrulanmadı" yazar. Renkler kodda sabit olduğu gibi, olduğu yerde: tek bir merkezi tema dosyası YOKTUR (doğrulandı:
`remotion-v3/src` altında renkler sahne dosyalarına dağınık sabitlerdir), bu yüzden aynı rol bazen iki dosyada iki
değerle geçer; aşağıda bu ayrımlar not edildi.

## 1. Görsel tema

- **Çizgi film tarih anlatımı** (OverSimplified benzeri, varsayılan dil Amerikan İngilizcesi): çöp adam kadro, kalın siyah
  kontur, düz renk dolgu. Kaynak: `.claude/skills/v3-gelistirici/SKILL.md` (ilk paragraf), `docs/v3/06_ANI_YASATMAK.md`.
- **Karakter**: açık krem tenli, kalın mürekkep konturlu çizim; `INK = #1d1b26`, çizgi kalınlığı `INK_W = 6`,
  ten `SKIN = #fbfaf5`, gölge `SKIN_SHADE = #e4e0d4` (`remotion-v3/src/character/rig.ts:7-10`). Baş yarıçapı 100,
  vücut ölçüleri aynı dosyada (`HEAD_R`, `HEAD_CY`...). Karakterin yüzü/saçı/kostümü bölüm JSON'undaki `oyuncu_kadrosu[].kostum`
  ile çizilir (`src/lib/v3/episode/EpisodeTypes.ts` `CastCostume`, `CastFace`); tarihi kişinin benzerliği `portre.wiki`
  ile gerçek portreden alınır (`CastEntry.portre`, aynı dosya).
- **Harita sahnenin kendisidir**: hareketli, kabartmalı (relief) harita; devlet sınırları tarihî atlastan, ordular nokta/blok
  olarak, kurallar `content/v3/owner-kurallari.json` içinde ("harita sınırları", "canlı harita anlatımı" maddeleri).
- **Şehir içi = çöp adam sahne, ülkeler arası = harita; ikisi birleştirilir** (`owner-kurallari.json`, konu "sahne türü").
- **Gerçek dönem görselleri**: fotoğraf/gravür/tablo, tek düz resim olarak yavaşça kayar (Ken Burns); derinlik bükmesi
  kapalıdır, `ATOLYE_V3_DERINLIK=1` ile denenir (`.claude/skills/v3-gelistirici/SKILL.md` son madde;
  `remotion-v3/src/scene/DepthFilter.tsx` `DEPTH_SHIFT = 0.0375`).

## 2. Renk rolleri

Dört ana kural: (a) her yazı ve her şekil koyu mürekkep konturla çevrilir, (b) harita katmanları pastel değil canlı ve
birbirinden ayrışır, (c) kağıt/parşömen tonu bütün "bilgi" öğelerinin ortak dilidir, (d) taraf renkleri yazarın verdiği
`renk` alanından gelir.

### Harita zemini (düz harita, kabartmasız)
| Rol | Hex | Kaynak |
|---|---|---|
| Okyanus / derin okyanus | `#22406a` / `#172e4f` | `remotion-v3/src/scene/MapView.tsx:23-24` |
| Kara / kara gölgesi | `#cfd9a6` / `#b9c78d` | `MapView.tsx:25-26` |
| Kıyı çizgisi | `#f6f2e4` | `MapView.tsx:27` |
| Nehir (düz harita) | `#7cc3ea` | `MapView.tsx:721` |
| Karanın denize düşen gölgesi | `#0d1b30` | `MapView.tsx:638` |
| Sığ su bantları (kabartmalı harita) | `#7fc4d8`, `#a6dcea` | `MapView.tsx:631-632` |

Kabartmalı haritada kara bir resimdir (`map.relief`, `scripts/v3/terrain_close.py` ile pişirilir; `Relief.CLOSE_RELIEF_VERSION`);
devlet renkleri onun üstüne "hard-light" ile bindirilir ki dağ-vadi görünsün, sınır her devletin kendi renginin koyu tonudur
(`MapView.tsx` ~satır 650 yorumu, owner 21 Eki 2026).

### Devlet ve taraf renkleri
- Atlastaki diğer devletlere sırayla verilen 12 canlı renk: `#3a9e9a #3fae3a #e07b24 #9a6a34 #7a64b8 #d27fb0 #a9be3a #8a9cbc #c9a227 #b85450 #4f86c6 #6fa36b`
  (`src/lib/v3/maps/MapBuilder.ts:370` `STATE_COLOURS`; komşuyla aynı renk verilmez).
- Taraf/ordu/kişi rengi yazarın verdiği `renk`tir: `birlikler[].renk`, `bolgeler[].renk`, `araclar[].renk`,
  `guc[].taraflar[].renk`, `oyuncu_kadrosu[].renk` (`EpisodeTypes.ts` ilgili arayüzler). Örnek değerler: Mehmed `#b3263a`, Osmanlı
  `#c0392b` (`src/lib/v3/maps/MapSpeakers.ts:50` yorumu). Çok açık taraf rengi (parlaklık > 0.72, örn. Roma beyazı)
  üzerinde beyaz parça okunmaz diye asker başı koyulaştırılır (`MapUnits.tsx` `isLight`).
- Yazar renk vermezse: ok `#e0283c`, "plan" oku `#3fae3a`, çizgi `#ffd166`, kuşatma hattı `#7a5230`
  (`MapBuilder.ts:2559-2560`, `2416`).
- Rota/yol kırmızısı `ROUTE_RED = #d7263d` (`MapView.tsx:34`); kaybeden hükümdarın üstüne çizilen X aynı kırmızı
  (`MapMarks.tsx` `X_RED`).

### Rozet (hükümdar/kişi madalyonu) ve etiketler
| Rol | Hex | Kaynak |
|---|---|---|
| Parşömen (rozet halkası, kart) | `#f1e0b5` | `MapView.tsx:35`, `InfoCard.tsx:19` |
| Sepya kontur (kabartmalı harita) | `#5a3d1a` | `MapView.tsx:36`, `MapMarks.tsx:20` |
| Rozet içi zemin | `#d9c9a3` | `MapView.tsx:1048` ve devamı |
| Konuşan rozet halkası (altın) | `#e8b23a` | `MapView.tsx:1006` |
| İsim kurdelesi yazısı | `#3a2410` | `MapView.tsx:1074-1076` |
| Düz haritada isim levhası: zemin / çerçeve / yazı | `#2a1f14` / `#c99a2e` / `#f6e7c1` | `MapView.tsx:1086-1087` |
| Savaş kılıçları: kın / siper / sap | `#e9edf2` / `#c99a2e` / `#6b3f1d` | `MapView.tsx:436-438` |
| Savaş parlaması | `#ffd34d` | `MapView.tsx:449` |

### Ateş, duman, sis, gece
- Alev üç kat: `#e2481f` → `#ff9d2e` → `#ffe066`, parıltı `#ff7a1a`, duman `#3d3a38`, ateş konturu INK
  (`MapMarks.tsx:36-38, 55, 58`). Teslim bayrağı sırığı `#6b4523`, vurgu parıltısı `#fff3a0` (`MapMarks.tsx:16-17`).
- Sis: beyaz-gri radyal bankalar `#eef1ee #e6ebe8 #dfe5e2` (`remotion-v3/src/scene/MapFog.tsx:46-49`).
- Gece haritası: `#06112a` %58 katman, projektör ışığı `#fff6d2` (`remotion-v3/src/scene/MapNight.tsx:17-25`).

### Sur, kuşatma, yer şekilleri
- Taş `#c2b79f`, koyu taş `#4a4237`, moloz `#c2b79f #9b907a #b0a58c #8a7f69` (`remotion-v3/src/scene/MapSiege.tsx:37-39`,
  `MapCloseGround.tsx:24-25`). Siper/hendek `#5a4328` + `#a08058`, sepet `#c4a06a` (`MapSiege.tsx:202-206`).
- Çatılar `#b5563a #a0482f #c46a45 #8e5a3a #b9a68c #a8623f` (`MapCloseGround.tsx:26`); çadır `#f1e9d6`/`#d9c7a0`, bazılarında
  kırmızı şerit `#b83a2e` (`MapCloseGround.tsx:140-141`); orman tabanı `#2d4219` (`MapCloseGround.tsx:54`).
- Yakın harita nehri: kıyı `#4f6d34`, kum `#c9bb8a`, su `#2f5a7e / #3b6b91 / #4a7ea3`, parıltı `#e4f3f7`
  (`MapView.tsx:710-716`).

### Arayüz kartları ve parşömenler (`remotion-v3/src/scene/TitleCard.tsx`, `InfoCard.tsx`, `Overlays.tsx`)
- Bölüm kartı parşömen: kağıt `#e9d3a2 → #f4e4bd → #dcc08a`, makara `#a8834f / #ecd6a6 / #9a7444`, süs ve alt başlık
  bordo `#7a1f2b`, çubuk `#6b4523` (`TitleCard.tsx:35-71`).
- Yer-tarih damgası (sol üst): `linear-gradient(#f6e6bd, #ecd49c)`, 6 px INK kenar, başlık `#7a1f2b`, alt metin `#3b2a22`
  (`TitleCard.tsx:167-185`).
- "bilgi" kutusu: `#fff6dc` zemin, 6 px INK kenar, sert gölge `8px 8px 0 rgba(29,27,38,0.85)` (`TitleCard.tsx:140-158`).
- Kapak/abone/kelime: kapak yazısı `#fffaf0` + INK kontur, alt şerit `#b8283a`; abone düğmesi `#e0262f`, çan `#ffd23f`;
  "kelime" kartı `#0d0c12` zeminde beyaz (`TitleCard.tsx:80-135`).
- Bilgi kartı sabitleri: parşömen `#f1e0b5`, sepya `#2a1f14` (haritadaki sepyadan farklı), kırmızı `#b8283a`
  (`InfoCard.tsx:19-21`); kart arkası `radial-gradient` koyu mor perde (`InfoCard.tsx:208`).
- Manşet şeridi (`serit`): kırmızı `#a51c2a → #c42a37` degrade, sol kenarda `#f3ead7` bant (`Overlays.tsx:234-235`).
- İsim etiketi: beyaz yazı INK kontur, rol `#ffe9a8`, ok `#e0283c` (`Overlays.tsx:146-152`).

### Kapak (thumbnail) paleti
Kapak ayrı bir tema değildir: `ThumbnailDesigner.designThumbnail` bölümün kendi karakter ve dekorunu aynı Remotion
oluşturucusuyla çizer ve üstüne `stil: "kucukresim"` kartı koyar: `#fffaf0` dev harfler, 24 px'e kadar `#1d1b26` kontur,
2-4 kelime, 150 px (`TitleCard.tsx:97-107`; `src/lib/v3/thumbnail/ThumbnailDesigner.ts:60-130`). Çıktı 1280x720,
2 MB altı. Canva yolu ayrıdır (`src/lib/v3/thumbnail/CanvaThumbnail.ts`, `content/v3/canva.json`): paleti doğrulanmadı.

## 3. Tipografi

Yalnız Windows'ta kurulu sistem yazıları ve tek paketli font vardır; yedek zinciri her yerde sans-serif'e düşer.
| Rol | Aile | Nerede |
|---|---|---|
| Konuşma balonu | `'Atolye Comic'` = Comic Neue Bold 700 (SIL OFL, pakette: `remotion-v3/fonts/`) | `remotion-v3/src/scene/fonts.ts`, `Overlays.tsx:89` |
| Kapak / başlık / altyazı / açılış sorusu | `'Segoe UI Black', 'Arial Black'` 900 | `TitleCard.tsx:11`, `Captions.tsx:19`, `OpeningQuestion.tsx:27` |
| Devlet adları, HUD, güç çubuğu, kelime kartı | `'Bahnschrift', 'Arial Narrow'` (dar, büyük harf) | `MapView.tsx:31`, `MapMarks.tsx:21`, `TitleCard.tsx:132` |
| Harita şehir etiketi | `'Segoe UI Black', 'Arial Black'` | `MapView.tsx:29` |
| Bilgi kartı başlığı, bölüm kartı, rozet kurdelesi (kabartmalı) | Georgia / Palatino (serif, italik) | `InfoCard.tsx:17`, `TitleCard.tsx:70`, `MapView.tsx:1074` |
| Düz haritada rozet levhası, alt metin, bilgi kutusu | `'Segoe UI'` 600-800 | `MapView.tsx:1087`, `TitleCard.tsx:122,157` |
| Efekt ("!" "?" vb.) | `Arial Black, Segoe UI Black` | `remotion-v3/src/character/Effects.tsx:16` |

Ortak desen: açık renk yazı + koyu kontur + `paintOrder: "stroke fill"` (konturlar yazının dışına taşar). Büyük-küçük harf:
etiketler `toLocaleUpperCase("en-US")`, bağırma balonları dilin kendi yerel ayarıyla büyütülür (`Overlays.tsx:44-46`).
`'Bahnschrift'` yalnız Windows'ta bulunur; Linux'ta `Arial Narrow`a düşer: bu makine dışında görünüş doğrulanmadı.

## 4. Bileşen stilleri

- **Konuşma balonu** (`Overlays.tsx` `SpeechBubble`): kutu yok; Comic Neue beyaz yazı, INK kontur (11 px, bağırışta 13 px),
  kafaya bir "tik" çizgisi (13 px INK + 5 px beyaz). Kısa ünlem bağırış sayılır: büyük harf, büyük punto. Haritada yazı
  `rgba(14,17,24,0.66)` koyu saydam plaka üstünde durur (owner 11 Kas 2026: açık zeminde ince beyaz yazı okunmuyordu;
  `Overlays.tsx:59,73`). Balon, yönetmenin yazdığı `balon` alanıdır: sözün kendi kelimelerinin kısaltması, en çok 8 kelime
  (`EpisodeTypes.ts:592-596`, `owner-kurallari.json` "balon metni").
- **İsim etiketi**: karakter ilk konuştuğunda iri harfli ad, altında rol, kırmızı ok (`Overlays.tsx:136-152`).
- **Harita rozeti**: kabartmalı haritada portre + parşömen halka + altında isim kurdelesi; konuşurken halka altına döner ve
  rozet %14'e kadar şişer (`talkSwell`, `MapView.tsx:216`). Düz haritada beyaz halkalı iğne + koyu isim levhası
  (`MapView.tsx:1062-1090`). Rozet hükümdarın "portre"siyle çizilir, ağzı sesle oynar.
- **Harita etiketleri**: devlet adı yüksek dar büyük harf; şehir `Segoe UI Black`; aynı ad iki kez yazılmaz, ordu şehrin
  üstüne konmaz, etiket karakter/rozet/başka etiketle örtüşmez (`owner-kurallari.json` "harita etiketleri", "harita",
  "gizlenen yazı"; düzen `remotion-v3/src/scene/hudLayout.ts` `labelSpot`).
- **Birim jetonları**: iki biçim. Varsayılan "nokta" (13 Kas 2026): her blok küçük daireler, 1 daire = `MEN_PER_DOT`
  (1.000) kişi, haritada tek ölçek, açıklama kutusu sol üstte (`remotion-v3/src/scene/unitCrowd.ts:203-221`,
  `hudLayout.dotLegend`; geri alma: `ATOLYE_V3_BIRLIK_STILI=blok`). Blok biçiminde birim türü beyaz işaretle ayrılır:
  piyade ✕, kılıç, mızrak, yay, tüfek, atın başı, top (`MapUnits.tsx` `KindSign`; türler `EpisodeTypes.ts:427`).
  Sembol (amblem) listesi: `UNIT_EMBLEMS`; haç 312 öncesi, orak-çekiç 1917 öncesi kullanılamaz (`UNIT_EMBLEM_FROM`).
- **Araçlar** (`gemi, kadirga, yelkenli, denizalti, suvari, fil, top, tank, ucak`): dönemine göre çizilir; yıl aralığı
  dışında kullanılamaz (`EpisodeTypes.ts` `VEHICLES`; çizim `MapVehicles.tsx`, `mapFleet.ts`).
- **Sur ve kuşatma**: kale halkası/kare/yıldız (`CASTLE_STYLES`, `halka kare yildiz`), OSM'den gerçek iz; yıkılan
  gedik, toz ve barut dumanı rüzgârla yukarı-sağa sürüklenir (`MapSiege.tsx:28-42`); sur çizgisi üstüne ya da dışına asker
  basmaz, savunma cephesi surun içinde ince bant olur (skill, "Walls and soldiers"; owner 20 Kas 2026).
- **Bilgi kartları** (`bilgi_kartlari[].tur`: `sema, liste, sayac, guc, chart, scale, orbit`): bulanık-koyu perde üstünde parşömen yazı, `guc`
  iki taraflı güç çubuğu (`InfoCard.tsx`, `EpisodeTypes.ts:507`). Ekranda kalıcı güç çubuğu ve tarih damgası köşededir
  (`MapMarks.tsx`). Kategori kartları (`CategoryCards.tsx`, yerleşim `cardLayout.ts`; giriş animasyonu ≤ 0,6 sn): `chart` 2–12 noktalı
  çizgi/çubuk grafik (`points`, `style`, `unit`, `source`), `scale` 2–4 öğeli orantılı daireler (`items`; en büyük/en küçük > 50 ise
  logaritmik, kartta yazılır), `orbit` merkez + yörüngeler + elips ya da aktarma yayı (`center`, `bodies`, `path`, `craft`).
- **Altyazı**: videoya gömülü altyazı YOKTUR (owner 2 Kas 2026, "koymasan daha iyi"; `src/lib/v3/render/Format.ts:7-9`,
  `docs/v3/11_KALITE_STANDARDI.md` E satırı); yalnız `altyazi.srt` (YouTube CC). Bileşen hazırdır
  (`Captions.tsx`: beyaz, aktif kelime `#ffd23f`, vurgulu `#ffb18a`, kontur `#15121c`) ve yalnız
  `scripts/atolye-v3.ts:1174` `--altyazi-gom` ile açılır. Ekranda yazı veren tek şey `balon` ve `serit`tir.
- **Geçişler**: `kes` ve diğer geçişler önceki çekimin üstünde çizilir; slayt, iris, çözülme; beyaz flaş tepe %88
  (`remotion-v3/src/scene/transitions.ts`; bölümde `gecis` alanı).

## 5. Yerleşim

- **Çerçeveler**: sahne her zaman 1920x1080'de düzenlenir (`STAGE_SIZE`); Short çerçevesi 1080x1920 (`SHORTS_SIZE`)
  (`src/lib/v3/render/Format.ts:34-37`). 180 sn ve altı Short, üstü 16:9 video (`SHORTS_MAX_S = 180`, aynı dosya; owner
  11 Kas 2026). Short en az hedefin %80'i kadar sürmelidir (`shortsMinS`, owner 13 Kas 2026: 2:30'un altına inmesin).
- **Short biçimleri** (`shortsLayout`, `ATOLYE_V3_SHORTS_BICIM`): `dogal` (varsayılan, 23 Kas 2026): yerel dikey; harita sahnesi
  uzun sahnede (`MAP_STAGE_TALL`, 16:9'un yüksekliğinde 9:16) çizilir ve kareyi doldurur; haritasız sahne tüm 16:9 sahneyi
  dik karenin içinde gösterir (kesilmez), üst boşluğa soru bandı gelir (`remotion-v3/src/scene/ShotView.tsx:247-265`
  `QuestionBand`). `dondur`: 16:9 üretilip dosya saat yönünde çevrilir (`rotatedShortArgs`). `dikey`: 16:9 sahne üstünde
  konuşanı izleyen dikey pencere (`remotion-v3/src/scene/verticalWindow.ts`; pencere 0,5 sn'de kayar, 1,2 sn'den uzun
  sessizlikte kahramana döner).
- **Dikey açılış sorusu**: kare 0'dan 3,6 sn, üst %10-30 bölgesinde, karenin %90 genişliğinde iri beyaz büyük harf
  (`remotion-v3/src/scene/OpeningQuestion.tsx`).
- **Shorts arayüz güvenli alanı**: önemli yazı bu bölgelere konmaz: alt %20, üst %7, sağ sütun (x ≥ %89, y %45-90)
  (`src/lib/v3/council/LayoutCheck.ts:126` `SHORTS_UI`; örtüşme payı ≥ %50 hata sayılır). Dikey karede tarih damgası üstten
  150 px, güç çubuğu 240 px (`hudLayout.ts` `dateTop`, `barTop`; yatayda 30 ve 66).
- **Ölçek birimi**: tüm HUD ve yazılar `k = min(W,H)/1080` ile ölçeklenir, yani Short'ta da 1080p'deki piksel anlamı korunur
  (`Captions.tsx:12`, `hudLayout.ts` `u`).
- **Yer-tarih damgası** sol üstte (sol 60, üst 80); bir karakter konuşuyorsa sol alta iner (`TitleCard` `low`, `ShotView.tsx:455`).

## 6. Derinlik

- **Eğik kamera (2.5D)**: her yakın haritada varsayılan, 30° (`MapBuilder.closeMapTilt`, `remotion-v3/src/scene/tilt.ts`;
  `MAX_TILT_DEG = 40`, perspektif 1,6 kare yüksekliği: uzak kenar yakınının ~%75'i). Dünya her görünümde 1,5 kat geniş
  (`TILT_WORLD_SPAN`). Kapatma: `ATOLYE_V3_EGIK_HARITA=0`; bölümde `harita.gorunus`: `dikey` (hiç), `egik` (hep), `ikisi`
  (dikey açılıp hareketle yatar) (`EpisodeTypes.ts:266` `MAP_LOOKS`). Dik duran şeyler (isim, rozet, bayrak, kılıç) zemin
  gibi yatmaz; `U(x,y,node)` ile dik katmanda çizilir.
- **Sis**: `harita.sis` ile `alan` poligonunda yumuşak bankalar; 2 sn girer, 2,5 sn'de seyrelir, yavaşça salınır
  (`MapFog.tsx` `FOG_IN_S`, `FOG_LIFT_S`; `EpisodeTypes.ts:260`). Owner 20 Kas 2026, Trasimene Short'u.
- **Kabartma**: dağ-vadi, orman, tarla, tepe, nehir kıyısı ve bulut gölgeleri boyalı zeminde (`MapCloseGround.tsx`,
  `mapNature.ts`, `GROUND_KINDS = tepe orman tarla`).
- **Gölgeler**: kara denize yumuşak gölge düşürür (`MapView.tsx:638`); rozet ve alevler `drop-shadow` ile kalkar
  (`MapView.tsx` rozet bloğu, `MapMarks.tsx`). Kare başına bulanıklık filtresi kullanılmaz (skill: hareket kareden hesaplanan
  saf fonksiyondur).
- **Karakter sahnesi**: çizilmiş dekorda ufuk çizgisi yüksekliğin %60'ında (`remotion-v3/src/scene/DrawnSet.tsx:16`);
  alt şerit hafif koyulaşır ki karakterler zeminde dursun (`ShotView.tsx:316`). Dönem fotoğrafı tek düz resim, Ken Burns
  (`ShotView.tsx:97-101`); derinlik haritası (Depth Anything) kapalı (`DepthMaps.ts`; neden: Wan 2.2 yerine ucuz çözüm,
  `DepthFilter.tsx` üst yorum).
- **Kamera**: `kamera[]` anahtarları (`zoom`, `pan`, `shake`, `cut`) monoton kübik eğriyle akar; `kes` anında çerçeveler
  (`remotion-v3/src/scene/camera.ts:30-50`).

## 7. Yapılır / Yapılmaz

Kaynak değişmeden bırakıldı; "→" sonrası biz ne yapılacağını yazdık.

**Sahne ve kadro** (`content/v3/owner-kurallari.json`)
- Hiçbir sahne (harita hariç) anlatıcıya bırakılmaz; ekranda adlı bir karakter konuşur ya da sessiz oynar, kapanışta kahraman
  abone kartı altında veda eder (konu "boş sahne"; owner 20 Eki 2026).
- Anlatılan eylem ekranda gösterilir: kovalama, yakalama, kahkaha varsa o karakterler `sahne_duzeni`nde durur ve `oyun`da
  oynar; kahraman boş sette yalnız bırakılmaz (konu "anlatılanı göster"; owner 3 Kas 2026).
- Adlı her karakter yalnız yüzle değil giysiyle de ayrışır; iki adlı karakter aynı renkte aynı giysiyi giymez; tarihçi notu
  pelerin diyorsa `pelerin` alanı ve rengi yazılır (konular "kostüm farkı", "pelerin").
- Balon, sözün kendi kelimelerinin kısaltmasıdır; yeni cümle ya da başka anlam olmaz (konu "balon metni").
- Dönemin kıyafet/bina/silahı anakronik olamaz: haç 312, orak-çekiç 1917 öncesi yok; araç yıl aralığı dışında yok
  (`EpisodeTypes.ts` `UNIT_EMBLEM_FROM`, `VEHICLES`).

**Harita** (`owner-kurallari.json`)
- Devletler tarihî atlastan gelir ("tarihi"); atlasta varken elle çizilmiş `noktalar` kutusu kullanılmaz; güçlü, ayrışan
  renk, izleyicinin bildiği ad (konu "harita sınırları"). Soluk pastel dolgu, beyaz/düz çizgi sınır, çerçeve kenarında
  kesilen devlet adı, şehri/rozeti örten ad = hata (konu "harita görünüşü").
- Her ad bir kez yazılır; ok ve ordu aynı adı taşımaz, ordu şehrin tam üstüne konmaz (konu "harita etiketleri").
- Hükümdar seferdeyse rozeti yolu boyunca gezer, fetih devleti büyütür, savaş çakar, kamera izler (konu "canlı harita
  anlatımı").
- Yakın savaş: komutan rozeti kendi birliğinin yanında ve onu anan satırda çıkar; taraflar karşılıklı iki cephe olur, her taraf
  3-5 birim, birlik türü işaretten okunur; taktik adımı anlatılan satırda `hareket` ile gösterilir; topçu piyadenin önünde
  (konular "savaş yönetimi", "savaş taktiği", "savaş anlatımı"; owner 23-26 Eki 2026). Çadır içi toplantı `manzara: "cadir_ici"`.
- Atlas yılı hikâyeden sonrasını gösteriyorsa kaybeden tarafın o günkü devleti kendi `noktalar`ıyla çizilir (konu "atlas yılı").
- Asker sur çizgisinin üstüne/dışına taşmaz (skill "Walls and soldiers"; owner 20 Kas 2026: "askerler surdan dışarı taşıyor").
  Asker/araç suya sürülmez; `onLand` ve `pullAshore` kıyıya çeker (skill, sis/kara maddesi).

**Dikey Short** (`owner-kurallari.json`, `docs/v3/11_KALITE_STANDARDI.md`)
- Kadrajın dışındaki birini işaret eden karakter, birlikte konuşan iki kişinin hiç aynı karede görünmemesi, manzara tablosunun
  ince şeride sıkışması hata (konu "dikey kadraj"; owner 3 Kas 2026).
- 1,5 dakika ve üstü Short'ta gerçek dönem görseli (fotoğraf/tablo/gravür) bulunur, hedef yaklaşık %20, harita sahnesinde bir
  görsel an olur; karakterin kendi sözü üstüne resim konmaz (konu "Short dönem görseli"; owner 11 Kas 2026).
- Önemli yazı Shorts arayüzünün altına girmez (bkz. bölüm 5).
- Videoya gömülü altyazı yok (bkz. bölüm 4).

**Kalite kapısı**: ölçüm ve eşikler `docs/v3/11_KALITE_STANDARDI.md` (27 Kas 2026).

## 8. Duyarlı davranış

| | Yatay 16:9 (uzun video) | Dikey Short (`dogal`) |
|---|---|---|
| Çerçeve | 1920x1080 | 1080x1920, harita sahnesi `MAP_STAGE_TALL` (`Format.ts:61-66`) |
| Süre | hedef ±%10 (`lengthOk`) | ≤ 180 sn ve ≥ hedefin %80'i |
| Açılış | `kapak` kartı, gerekirse yer-tarih damgası | kare 0'dan iri soru yazısı (`OpeningQuestion.tsx`) |
| Tarih damgası üstten | 30 px | 150 px; güç çubuğu 66 → 240 px (`hudLayout.ts`) |
| Haritasız sahne | sahne kadrajıyla | tüm 16:9 sahne dik karede, üst/alt boşluk uzatılmış kenar + soru bandı |
| Konuşma balonu | normal boy | rozet balonu tam boy, yatay karede karakter balonundan küçük (`ShotView.tsx:417-420`) |
| Harita ölçeği | `genislik_km` genişlikte | `genislik_km` yine genişliği belirler; kuzey-güney daha çok kara |
| Gerçek dönem görseli | isteğe bağlı | ≥ 1,5 dk ise zorunlu, ~%20 |

`k = min(W,H)/1080` ölçeği yüzünden 1080p'de ayarlanan boyutlar dikeyde de aynı anlamı korur. Kısa ve uzun için farklı
yazar reçetesi vardır (bkz. `src/lib/v3/script/ScriptPrompts.ts`); ayrıntısı bu belgede doğrulanmadı.

## 9. Ajan istem rehberi

Yazar, beyin ya da geliştirici görsel istediğinde istemin bir "his" değil, JSON alanı olduğunu bilmelidir. Şema:
`docs/v3/episode.schema.json`, tipler: `src/lib/v3/episode/EpisodeTypes.ts`, doğrulayıcı: `EpisodeValidator`.

| İstediğiniz görünüm | Sürücü alan | Not |
|---|---|---|
| Yakın savaş haritası | `harita.genislik_km` ≤ 120 (`CLOSE_MAP_MAX_KM`) | daha genişi bölge haritasıdır |
| Eğik / dik harita | `harita.gorunus`: `dikey` `egik` `ikisi` | varsayılan: yakın harita eğik |
| Gece, sis | `harita.zaman: "gece"`, `harita.sis` (`satir`, `bitis_satir`, `alan`) | sis alanı vadi poligonu |
| Devlet / sınır | `bolgeler[]` (`ulkeler` atlastan, yoksa `noktalar`) + `renk` | atlas yılı çıktıyı gösterebilir |
| Ordu | `birlikler[]`: `taraf, renk, amblem, tur, kanat, sayi, yerler[]` (`hareket`: `tut ilerle hucum kusat geri`) | tur: `piyade kilicli mizrakci okcu tufekci suvari topcu` |
| Cephe/küme/kuşatma | `birlikler[].yerler[]` formasyonu: `cephe`, `kume`, `kusatma` | `kume` daire yığınını da sürer |
| Güç çubuğu / tarih / bayrak / ateş | `guc`, `tarih`, `teslim`, `yanginlar`, `vurgular` | satır numarasıyla zamanlanır |
| Sur, kale, yapı, yerleşim, arazi | `surlar` (`kale.bicim`: `halka kare yildiz`), `yapilar` (`kale saray kilise cami kule otag`), `yerlesimler`, `arazi` (`tepe orman tarla`) | |
| Gemi/uçak/tank | `araclar[]` (`tur`, `renk`, `dizilis`, `yol`, `hedef`, `ates_satir`) | yıl aralığı denetlenir |
| Hükümdar rozeti | `rozetler[]` (`karakter`, `konum`, `yol`, `satir`) ve karakterde `portre.wiki` | |
| Kamera | `harita.kamera[]` (`satir`, `merkez`, `genislik_km`); karakter sahnesinde `kamera[]` (`tip`, `t`) | |
| Karakter sahnesi mekân | `ortam` (`zaman`, `manzara` ∈ `LANDSCAPES`, `uslup` ∈ `ARCH_STYLES`, `hava`, `isik`) | |
| Konuşma balonu | `satirlar[].balon` (≤ 8 kelime) | haritada konuşan rozetin üstünde |
| Duygu / jest / efekt | `satirlar[].duygu` (`notr mutlu kizgin saskin korkmus uzgun kararli sinsi`), `jest`, `efekt` (`ter unlem soru ofke parilti kalp`), `oyun[]` | `RenderPlanTypes.ts:10,29` |
| Manşet şeridi | `satirlar[].serit` (≤ 70 karakter) | fotoğraflı belgesel tarzı |
| Gerçek dönem resmi | `gorseller[]` (`satir`, `en`, `wiki`, `film`), `kip: "fotograf"` | yoksa `an` boyanır |
| Kart | `yazi_karti[]` `stil`: `yer_tarih bolum bilgi kelime`; `bilgi_kartlari[]` `tur`: `sema liste sayac guc chart scale orbit` | |
| Geçiş | `gecis` | |
| Kostüm | `oyuncu_kadrosu[].kostum` (`giysi`, `renkler{ana,ikincil,ic,sus}`, `bas`, `pelerin`, `sac`, `yuz`) | iki adlı kişi aynı giyemez |

**Nasıl sorulmalı**
- Yazar: "ne görünsün"ü satır numarasına bağlayın (`satir`, `bitis_satir`): her taktik adımı kendi cümlesinde ve o birimin
  `hareket`iyle (owner kuralı "savaş anlatımı").
- Beyin / geliştirici: önce `content/v3/owner-kurallari.json` ve bu belgenin 7. bölümüne bakın, sonra alanı değiştirin; yeni
  alan açılacaksa her okuyucuya (oluşturucu, Mixer, `mapActionLines`, kadraj, etiket, dikey pencere, doğrulayıcı) ulaştığını
  doğrulayın (skill: "naval-steps" uyarısı).
- Görünümü kanıtlamak için: `npx tsx scripts/v3/harita-onizleme.ts --bolum <episode.json> --sahne <id> --kare 4,10`
  (dikey için `--dikey`), karakter sahnesi için `scripts/v3/sahne-onizleme.ts`; değişiklikten önce ve sonra bakılır
  (skill, "close battle map" bölümü).
- Renk önerirken: parşömen/sepya/INK ailesine sadık kalın, taraf rengini komşudan ayırın, açık taraf rengine (Roma beyazı)
  dikkat edin (`isLight`).

## Doğrulanmadı / boşluklar
- Kapak için Canva yolunun renk paleti; `ThumbnailDesigner` kendi başına hex taşımaz.
- `Bahnschrift` ve `Segoe UI` dışı makinelerde yedek yazılarla görünüş.
- Kısa ve uzun video için yazar reçetesinin farkları (`ScriptPrompts.ts` okunmadı).
- Hangi renk sabitinin hangi çizim dalında kullanıldığına dair ayrıntı yalnız satır yakınlığına dayanır; satır numaraları
  bu belgenin yazıldığı dalın içindir ve kodla birlikte kayabilir.
