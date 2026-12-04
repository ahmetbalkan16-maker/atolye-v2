# V3 — YouTube kanalı: bağlantı, onaylı yükleme, kanal ayarları

Owner kararları (2 Kasım 2026): kanal **Geschichte entschlüsselt** (`@Geschichteentschlüsselt`,
`UC3u0Kx_T49g9qdLFOagsN8A`) AYAS'a bağlanır; başlangıçta **haftada 2 Short + 1 uzun video** (yeni PC'de artar);
ilk videolarda **owner onayı olmadan yükleme yok**; Fiverr'de insan döngüde kalır, soğuk toplu mesaj yok.

> **3 Kasım 2026 owner kararı: yüklemeleri owner elle yapar; YouTube API bağlantısı kurulmadı.** Google, test
> modundan çıkış için ana sayfa + gizlilik politikası + kullanım şartları bağlantısı istiyor; test modunda izin 7 günde
> düşüyor. `client.json` sırlar klasöründe duruyor ama `token.json` yok; AYAS'a "yükle" denirse sipariş "YouTube bağlantısı
> bekleniyor" diye bekler, hiçbir şey yüklenmez. Owner AYAS'ın teslim paketindeki başlık, açıklama, etiket ve kapağı
> Studio'ya kendisi koyar. Bağlantı istenirse aşağıdaki adımlar geçerlidir (önce test kullanıcısı ya da yayınlanmış uygulama).

> **3 Kasım 2026 (akşam):** owner kanalın adını **Crowns & Doodles** (`@CrownsAndDoodles`) yaptı (aşağıdaki 1. bulgu
> kapandı; kanal kimliği aynı) ve Sezar Short'unu elle yükledi: `q8JW_i5Gt0M` (küçük q; büyük harfli yazım yok, 5 Kasım'da yt-dlp ile doğrulandı) "Never Kidnap a Future Emperor"; sipariş
> `elle: true` işaretli, AYAS onu bir daha yüklemez.

> **19 Kasım 2026 owner kararı: "AYAS'ı ve sistemi YouTube hesabıma bağlamak istiyorum; performansları incelesin, ona
> göre önlem alsın, kendini geliştirsin."** Yüklemeler yine elle; AYAS kanalın sayılarını YouTube Analytics API'den
> günde bir kez okur ve beyinlere ders yazar. Bağlantı adımları ve ne okunduğu: aşağıda **Kanal performansı**.

## Nasıl çalışır

1. AYAS siparişi üretir, kalite beyni teslim eder (değişmedi).
2. Sen videoyu izlersin. Uygunsa AYAS'a yazarsın: **"Kosova videosunu yükle"**, **"son videoyu yükle"**,
   **"videoyu hemen yayınla"** ya da **"yüklemeyi onaylıyorum"**. "Yüklendi mi?" bir durum sorusudur, onay değildir.
   Birden çok video bekliyorsa AYAS hangisi olduğunu sorar, tahmin etmez.
3. Onay siparişe yazılır; videoyu canlı sunucu değil, sipariş izleyicisi (`scripts/v3/yapim.ts izle`) yükler.
4. Yayın takvimi: **uzun video Perşembe, Short'lar Salı, Perşembe ve Cumartesi (23 Kas 2026'dan beri haftada 3), New York saatiyle 15:00** (Türkiye'de 23:00,
   ABD yaz saatinde 22:00). Video o saate kadar kanalda **özel** durur (yalnız sen görürsün); YouTube Studio'da son
   bir kez bakabilir, saati değiştirebilir ya da silebilirsin. Bir haftaya fazla video onaylarsan sonraki haftalara
   kayar. "Hemen yayınla" takvimi atlar.
5. Uzun videonun kapağı da yüklenir (Short'larda kapak yok). Kapak reddedilirse video yine yüklenir, AYAS uyarır.

Her yüklemede giden ayarlar: kategori **Eğitim**, başlık/açıklama dili **İngilizce**, ses dili **İngilizce (ABD)**,
**çocuklara özel değil**, **gerçekçi yapay içerik yok** (V3 her şeyi çizer; tasarlanmış resimler fotogerçekçi değildir
ve ekranda "tasarlanmış" yazar), lisans standart YouTube, yerleştirmeye açık. Başlık paketin ilk başlığı; açıklama
`aciklama.txt` (kanca, bölümler, kaynaklar, jenerik, hashtag'ler; 5000 bayta sığdırılır, bölümler hiç kesilmez);
etiketler 500 karakter sınırına sığdırılır.

Güvenlik: izin yalnız **yükleme + okuma**dır (silme/düzenleme yetkisi yok); başka bir kanala verilen izin reddedilir;
kanalda aynı başlıkta video varsa yükleme durur (iki kez yüklenmez); bağlantı koparsa yükleme YouTube'un aldığı son
bayttan devam eder. İzin ve anahtarlar git dışındaki `D:\ÜRETİM\private\AtolyeSecrets\AYAS-SECRETS\youtube\` klasöründe.

## Bir kerelik bağlantı (owner, ~10 dakika)

Google hesabına yalnız sen girebilirsin; bu adımları sen yaparsın.

1. <https://console.cloud.google.com/projectcreate> → proje adı **AYAS YouTube** → Oluştur.
2. <https://console.cloud.google.com/apis/library/youtube.googleapis.com> → **YouTube Data API v3** → **Etkinleştir**.
3. <https://console.cloud.google.com/auth/overview> → **Başlayın**: uygulama adı **AYAS**, destek e-postası (kendi
   adresin), kitle **Harici (External)**, iletişim e-postası → Oluştur.
4. **Kitle (Audience)** sekmesi → **Uygulamayı yayınla (Publish app)** → "Üretimde" olmalı. *Test* modunda izin 7 günde
   düşer. Google doğrulaması gerekmez (uygulamayı yalnız sen kullanıyorsun).
5. **İstemciler (Clients)** → **İstemci oluştur** → uygulama türü **Masaüstü uygulaması (Desktop app)**, ad **AYAS** →
   Oluştur → **JSON'u indir** (gizli anahtar yalnız bu ekranda indirilebilir).
6. İnen `client_secret_….json` dosyasını şu adla kaydet:
   `D:\ÜRETİM\private\AtolyeSecrets\AYAS-SECRETS\youtube\client.json`
7. Bana "bağla" de, ya da kendin çalıştır: `npx tsx scripts/v3/youtube.ts baglan`. Tarayıcı açılır:
   **Crowns & Doodles** kanalını seç → "Google bu uygulamayı doğrulamadı" ekranında **Gelişmiş → AYAS'a git**
   → izinleri onayla. Komut kanalı doğrular ve ayarlarını denetler (`youtube.ts durum` ile sonra da bakılır).

YouTube kotası: günde 100 yükleme (Aralık 2025'ten beri ayrı kova); haftada 3 video sorun değil. Güncel API belgesine
göre doğrulanmamış projelerin yüklemeleri artık "özel"e kilitlenmiyor (2 Kasım 2026'da `videos.insert` sayfasından
doğrulandı).

## Kanal ayarları — doğru izleyici için (2 Kasım 2026 incelemesi)

Herkese açık verilerden görülenler: 2 abone, 4 uzun video + 3 Short; kanal açıklaması İngilizce ("Welcome to History
Decoded…"), anahtar kelimeler İngilizce, videoların dili en-US ve kategorisi Eğitim.

| # | Bulgu | Öneri | Nerede |
|---|---|---|---|
| 1 | Kanal adı Almanca ("Geschichte entschlüsselt"), tanıtıcı `ü` içeriyor; içerik Amerikan İngilizcesi | Adı **History Decoded** yap; tanıtıcıyı ASCII bir adla değiştir (ör. `@HistoryDecoded…`, müsait olanı). 2 aboneyle değiştirmenin bedeli yok. İzleyici aramada da önerilerde de adı okur. | Studio → Özelleştirme → Temel bilgiler |
| 2 | Kanal açıklaması "cinematic documentaries" diyor; V3 çizgi film animasyon anlatımı | Açıklamayı gerçekte yapılana uydur (aşağıda taslak). Beklentisi karşılanmayan izleyici hemen çıkar, bu da öneriyi düşürür. | Studio → Özelleştirme → Temel bilgiler |
| 3 | Almanca 17 dk video (`1LaN5cVKZRo`), dili en-US işaretli, 4:3 | **Liste dışı** yap (bağlantısı çalışır, kanal akışından çıkar) ya da en azından dilini Almanca'ya düzelt. İki dilli kanal, sistemin izleyici modelini karıştırır. | Studio → İçerik → video → Görünürlük |
| 4 | "Aliens and Ancient Egypt" Short'u, etiketsiz ve sözde tarih | Liste dışı yapmayı düşün: "kaynaklı gerçek tarih" kimliğiyle çelişiyor. | Studio → İçerik |
| 5 | Kitle ayarı herkese açık görünmüyor | Kanal varsayılanı **"Hayır, çocuklara özel değil"** olmalı. Çizgi film görünümü YouTube'un çocuk içeriği sınıflandırmasını tetikleyebilir; "çocuklara özel" olursa yorumlar, bildirimler ve öneriler kısılır. Yükleyici her videoda "değil" gönderiyor; `youtube.ts durum` kanalın ayarını da gösterir. | Studio → Ayarlar → Kanal → Gelişmiş ayarlar |
| 6 | Ülke görünmüyor | **Türkiye** (ikamet ettiğin ülke) — gelir, vergi ve YPP buna bağlı; izleyici hedeflemesini belirlemez, doğrusunu yaz. | Studio → Ayarlar → Kanal → Temel bilgiler |
| 7 | — | Yükleme varsayılanları: kategori Eğitim, video dili İngilizce (ABD), başlık/açıklama dili İngilizce. (Elle yüklemeler için; AYAS'ınkiler zaten böyle.) | Studio → Ayarlar → Yükleme varsayılanları |
| 8 | — | Uzun bölümler 20–30 dk: 15 dakikadan uzun video için telefon doğrulaması gerekir (17 dk'lık video yüklendiğine göre muhtemelen açık; `youtube.ts durum` kesin söyler). Özel kapak için de gerekir. | youtube.com/verify |
| 9 | — | Haftanın 2 Short'unu haftanın uzun videosunun konusundan yap; Short'un "İlgili video" alanına o uzun videoyu bağla (bu alan API'de yok, Studio'dan elle). Short izleyicisi uzun videoya akar ve kanal tek bir izleyici kitlesi biriktirir. | Studio → Short → Ayrıntılar → İlgili video |
| 10 | Başlık üslupları karışık (🔥, "|", Almanca) | V3 paketi sabit bir üslup veriyor (ana anahtar kelime başta, ≤60 karakter); eski başlıklara dokunmak gerekmez. | — |

Kanal açıklaması taslağı (İngilizce, değiştirebilirsin):

> History Decoded tells the world's great stories as animated history — emperors, battles and turning points, from
> Rome and the Ottomans to the Mongols and World War II. Every episode is researched from real sources, drawn by hand
> in our own cartoon style and told with a sense of humor. A new long episode every week, Shorts in between.
> Subscribe and see how history really happened.

Kanal anahtar kelimeleri önerisi: `history, animated history, history animation, world history, Ottoman Empire, Roman
Empire, medieval history, military history, battles, empires, history explained`.

Gelir notu: YouTube'un "özgün olmayan / seri üretim içerik" kuralı (Temmuz 2025) aynı kalıptan çıkan, emek görünmeyen
videoları para kazanmadan çıkarır. Owner onayı, kaynaklı araştırma, her bölüme özgü çizim ve haftada 3 videoluk tempo
bu riski düşürür; tempoyu kaliteden önce artırma.

## Çok kategorili kanal — Studio'ya girilecekler (3 Aralık 2026)

Kanal artık yedi kategoride video yapıyor (savaş tarihi, tarihî olaylar, ekonomi, siyaset, bilim, uzay, icatlar —
icatlar 4 Aralık 2026'da eklendi). Aşağıdakiler
**Studio'da elle** girilir (YouTube API bağlantısı yalnız yükleme + okuma; kanal ayarlarını değiştirme izni yok). Yukarıdaki
2 Kasım tablosundaki açıklama taslağı ve anahtar kelimeler **bunlarla değişti**.

**Kanal açıklaması** (Studio → Özelleştirme → Temel bilgiler → Açıklama):

> Crowns & Doodles turns the big stories of the world into hand-drawn animated documentaries. Emperors and battles,
> famous heists and hoaxes, market crashes and money manias, revolutions and cold-war standoffs, the discoveries and inventions that
> changed science and daily life, and the race to space — all told by our own stick-figure cast, with real maps, archive pictures and
> sources for every fact.
>
> New Shorts every Tuesday, Thursday and Saturday, and a longer documentary every week.
> Every episode is researched from real sources (listed in the description) and told with a sense of humor — never at the
> expense of real victims.
>
> Subscribe and see how history, money, science and space really happened.

**Kanal anahtar kelimeleri** (Studio → Ayarlar → Kanal → Anahtar kelimeler; virgülle):
`animated documentary, animated history, history explained, stick figure animation, world history, military history,
economic history, financial history, political history, cold war, history of science, history of inventions, inventors, space history, space race,
famous heists, history shorts, Crowns and Doodles`

**Oynatma listeleri** (Studio → İçerik → Oynatma listeleri → Yeni; görünürlük Herkese açık; her video kategorisinin
listesine eklenir — AYAS paketi açıklamaya "Playlist:" satırını yazar):

| Kategori | Liste adı | Liste açıklaması |
|---|---|---|
| tarih-savas | Battles & Empires — Animated War History | The battles, sieges and generals that decided empires, told with maps and our stick-figure armies. |
| tarih-olay | Heists, Hoaxes & Turning Points | Unbelievable true events: cons, heists, expeditions and the moments that changed everything. |
| ekonomi | Money & Markets — Animated Economic History | How money, markets, bubbles and crashes shaped the world. |
| siyaset | Power & Politics — Animated Political History | Revolutions, coups, treaties and standoffs: who wanted what, and how it played out. |
| bilim | Discoveries — Animated History of Science | The experiments, accidents and rivalries behind the discoveries that changed our lives. |
| uzay | Space Race & Beyond — Animated Space History | Rockets, missions and close calls on the road to the Moon and beyond. |
| icatlar | Inventions That Changed the World — Animated History | How the printing press, the telephone, the light bulb and more came to be: the failed attempts, the rivals and the breakthrough. |

**Kanal sayfası düzeni** (Studio → Özelleştirme → Düzen → Bölüm ekle): en üstte "Short videolar", sonra her oynatma listesi
ayrı bir bölüm (önce en çok izlenen kategori). Abone olmayanlar için tanıtım videosu: en iyi performanslı Short.

**Görseller** (Studio → Özelleştirme → Marka): banner 2560×1440 (önemli her şey ortadaki 1546×423 alanda) ve profil
resmi 800×800; ikisi de kendi çöp adam karakterlerimizle çizilir (`scripts/v3/kanal-gorselleri.ts`, owner 3 Ara 2026:
"ana konumuz çöp adam, bize özgü tasarım"). Video filigranı: profil resmi, "Videonun sonunda".

**Eski videolar:** başlık/açıklama değiştirilmez (izlenme geçmişi korunur); yalnız her biri kendi kategorisinin oynatma
listesine eklenir.

## Kanal performansı — YouTube Analytics (19 Kasım 2026)

### Bağlantı (owner, bir kez; Google hesabına yalnız sen girebilirsin)

1. <https://console.cloud.google.com/> → üstteki proje seçicide **`ayas-youtube`** projesini seç (yoksa aynı adla
   oluştur; `client.json` bu projenin istemcisi olmalı).
2. **API'ler ve Hizmetler → Kitaplık**: **YouTube Analytics API** → **Etkinleştir**; **YouTube Data API v3** de
   etkin olmalı (değilse onu da etkinleştir).
3. **Google Auth Platform / OAuth izin ekranı → Kitle (Audience) → Test kullanıcıları (Test users) → Kullanıcı ekle**:
   Crowns & Doodles kanalının sahibi olan Google hesabının e-postasını ekle → Kaydet.
4. İstemci yoksa: **İstemciler (Clients) → İstemci oluştur → Masaüstü uygulaması** → JSON'u indir →
   `D:\ÜRETİM\private\AtolyeSecrets\AYAS-SECRETS\youtube\client.json` olarak kaydet.
5. `npx tsx scripts/v3/youtube.ts baglan` → tarayıcıda o Google hesabıyla gir → hesap/kanal seçiminde **Crowns &
   Doodles** (marka hesabı) → "Google bu uygulamayı doğrulamadı" ekranında **Gelişmiş → AYAS'a git** → **bütün
   kutuları** işaretle (yükleme, YouTube hesabını görüntüleme, **YouTube Analytics raporlarını görüntüleme**) → izin ver.
   Analytics kutusu boş kalırsa komut uyarır; yeniden bağlan.
6. Kontrol: `npx tsx scripts/v3/youtube.ts durum` — "Analytics izni: var", bağlantı tarihi ve iznin ne zaman düşeceği.
   İlk okuma: `npx tsx scripts/v3/kanal.ts cek`.

**7 gün kuralı:** uygulama Google'da **Testing** durumundaysa yenileme izni **7 günde düşer** (`invalid_grant`). Düştüğünde
AYAS günde en çok bir kez haber verir — "YouTube bağlantısının süresi doldu — `npx tsx scripts/v3/youtube.ts baglan`" —
ve 5. adım tekrarlanır. Kalıcı çözüm uygulamayı yayınlamak (**Kitle → Uygulamayı yayınla / In production**); Google bunun
için ana sayfa, gizlilik politikası ve kullanım şartları bağlantısı ister. Kapsamlar salt-okumadır (yükleme izni hariç);
silme/düzenleme yoktur.

### Ne okunur, nasıl kaydedilir

Günde bir kez sipariş izleyicisinin boş döngüsünde (`gelisim.ts`, mevcut **karsilastir** görevi içinde; yeni görev
eklenmedi), yalnız `token.json` varsa — yoksa sessizce atlanır. Son **60 günde** yayınlanmış videolar için, geçmiş
ve henüz okunmamış her ölçüm anı (`content/v3/kanal-hedefleri.json` → `olcumAnlari`: **48s, 7g, 28g**) okunur; bir an
yayından o kadar süre + **72 saat** (Analytics verisinin oturması) sonra okunur ve bir daha okunmaz. Pencere: yayın günü
… yayın + an. Ücretsiz (yalnız API kotası: kanal 1 + yükleme listesi 1 + video ayrıntısı 1 birim; her video/an için 3
Analytics raporu).

| Kayıttaki alan | API'den | Not |
|---|---|---|
| goruntuleme | `views` | |
| aktifIzlenme | `engagedViews` | Studio'nun "etkileşimli görüntüleme"si |
| ortIzlemeSn | `averageViewDuration` | |
| ortGoruntulenenYuzde | `averageViewPercentage` / 100 | döngü (loop) trafiği hariç |
| izlenmeSaat | `estimatedMinutesWatched` / 60 | |
| aboneKazanimi | `subscribersGained` | video filtresinde yalnız izleme sayfasından |
| begeni / yorum / paylasim | `likes` / `comments` / `shares` | `paylasim` 19 Kasım'da eklendi |
| trafik | `views` × `insightTrafficSourceType` | SHORTS → shortsAkisi, YT_SEARCH → youtubeArama, … (pay 0..1) |
| tutma | `audienceWatchRatio`, `relativeRetentionPerformance` × `elapsedVideoTimeRatio` | 100 nokta, video başına bir çağrı |
| **izlemeyiSecenler, kaydiranlar** | — | Studio'nun "izlemeyi seçenler / kaydıranlar"ı API'de **yok** → `null` (ölçülmedi) |
| **benzersizIzleyici** | — | API'de yok → `null`; gösterim (impression) ve tıklama oranı da API'de yok |

Kayıt: `<workRoot>/_kutuphane/kanal/performans/<videoId>-<an>-<pencere sonu>.json`, `kaynak: "youtube-analytics-api"`.
Owner'ın Studio okuması (`kanal.ts kaydet`) aynı yere yazılır; "izlemeyi seçenler"i yalnız o verir.

### Önlem: beyinlere giden dersler (modelsiz, deterministik)

- **Hedef değerlendirmesi** `kaydet` ile aynı fonksiyon (`ChannelLearning.judgeAndTeach`). API "izlemeyi seçenler"i
  vermediği için sonuç `VERI_EKSIK` olur; yine de ölçülen ortalama izlenme oranı hedefe göre kurgu beynine ders olur
  ("chose-to-view not measured" diye yazılır).
- **İzleyici tutma**: ilk 3 saniyedeki kayıp (YouTube'un göreli tutması 0,5'in altındaysa "benzer videolardan kötü") →
  kurgu; sonraki en dik iki düşüş (açılıştan sonra, son %5 hariç, eğrinin ortanca düşüşünün en az 2 katı ve izleyicinin
  en az %2'si) videonun yapımına bağlanırsa sahnesine ve o an söylenen satıra eşlenir: komik sahne → **mizah**, harita
  sahnesi → **kalite**, diğer → **kurgu**. Yapım bağlantısı: AYAS'ın yüklediği video kimliği, yüklenen dosya adı
  (`youtube.json` → `dosya`, ör. `1638-animated-history.mp4`) ya da paket başlığı; bağlanamazsa düşüş yalnız zamanıyla
  raporlanır, ders yazılmaz. Videonun bir sonraki okuması eski dersin yerini alır (`tutma <videoId>`).
- **Kanal özeti** (`kanal.ts rapor`): en iyi / en zayıf video (ortalama izlenme oranı), hedef sonuçlarının dağılımı,
  görüntülemeye göre trafik payları.

## Komutlar

- `npx tsx scripts/v3/youtube.ts baglan | durum` — bağlantı ve kanal denetimi; `durum` Analytics iznini ve iznin yaşını da
  gösterir.
- `npx tsx scripts/v3/kanal.ts cek [--video <id>]` — Analytics'i şimdi oku, kaydet, beyinlere ders yaz (`--video` yaş
  sınırına bakmaz); `kanal.ts rapor` — Studio ve API kayıtları, tutma düşüşleri, trafik, kanal özeti.
- `npx tsx scripts/v3/yapim.ts onayla <sipariş id> [--hemen]` — AYAS'sız onay; `yapim.ts yayinla` tek yükleme turu;
  `yapim.ts durum` siparişlerin YouTube durumunu da gösterir.
- Kod: `src/lib/v3/publish/` — `YoutubeAuth` (izin), `YoutubeUpload` (meta + parçalı yükleme), `PublishCalendar`
  (takvim, ağsız), `PublishApproval` (onay, ağsız; canlı sunucu yalnız bunlara ulaşır), `PublishOrder` (izleyicinin
  yükleme turu), `YoutubeAnalytics` (Analytics okuyucu ve günlük tur; ağ yalnız enjekte edilen fetcher, canlı sunucu
  içe aktarmaz), `ChannelAnalyticsMap` (eşleme, tutma analizi, kanal özeti; ağsız), `ChannelLearning` (hedef dersi ve
  tutma dersleri, yapım bağlantısı). Test: `scripts/smoke-v3-youtube-yukleme.ts`, `scripts/smoke-v3-channel-goals.ts`
  (J–P, sahte fetcher).
