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
- `kartlar`: izinli/öne çıkan bilgi kartları (`sayac`, `liste`, `sema`, `guc`, + yeni `grafik`, `olcek`)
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

## Sahibe açık sorular (başlamadan)

1. İlk kategori seti yukarıdaki 6'sı mı, eklenecek/çıkarılacak var mı?
2. Kategori güveni düşükse AYAS sana sorsun mu, yoksa en yakın kategoriyle devam mı etsin?
3. Kanalın tonu her kategoride mizahi mi kalsın (Crowns & Doodles), yoksa bilim/uzayda daha ciddi mi?
