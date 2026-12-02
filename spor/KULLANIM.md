# Koşu atlası

Ana sayfadaki **Koşu atlası** kartından açılır. Tema rengi Strava turuncusu `#fc4c02`.

## Şu anda çalışan özellikler

- Yakınlaştırılabilir dünya haritası; rota ve ısı katmanı, seçili rotaya odaklanma.
- Tarih, spor ve isim filtreleri; toplam mesafe, süre, yükselti, koşu temposu.
- Son 12 hafta mesafe grafiği; son 52 hafta aktivite takvimi; haftalık koşu hedefi.
- En uzun koşu, GPS örneklerinin geçtiği harita hücreleri, oryantiring özeti.
- Aktivite detayları, yükselti profili (veride varsa), ortalama nabız, not ve spor türü düzenleme.
- Çoklu GPX/TCX içe aktarma, Strava activities.csv ve JSON yedeği; tekrar eklenen kayıtları eşleştirme.
- JSON yedekleme, IndexedDB ile tarayıcıda kalıcı arşiv.
- İsteğe bağlı başlangıç/bitiş çevresinde 200 m harita gizleme. Bu, orijinal veriyi veya yedeği değiştirmez.

**Örnekle keşfet** görünümündeki tüm aktiviteler kurgusaldır; kişisel verilere kaydedilmez.
Varsayılan görünüm gerçek veri eklenene kadar boştur. Kişisel aktiviteler herkese açık Git deposuna yüklenmez.

## Dosyalarla başlamak

Garmin Connect veya Strava’dan GPX/TCX dışa aktar; **Dosya içe aktar** ile bir veya birden fazla dosya seç. Oryantiring olarak sınıflandırılmayan kayıtları içe aktarırken veya aktivite detayından etiketle. Strava arşivinin `activities.csv` dosyası istatistikleri sağlar, GPS içermez. FIT ve ZIP doğrudan desteklenmez; arşivi açıp GPX/TCX kullan.

JSON yedeği başka bir cihazda aynı düğmeden içe aktarılabilir. Tarayıcı verilerini temizlemek arşivi siler; ara sıra yedek indir. Yerel dosya (`file://`) üzerinden depolama davranışı tarayıcıya göre değişir; GitHub Pages veya aşağıdaki özel servis önerilir.

## Garmin → Strava → Atlas otomatik aktarımı

### Hazır özel panel (önerilen)

[Strava bağlantısını aç](https://kutay-kosu-atlasi.paddedchar4.chatgpt.site/setup.html).

Bu panel yalnızca sahibinin ChatGPT hesabıyla açılır. Strava API uygulamanı https://www.strava.com/settings/api adresinde oluştur:

- Application Name: **Kutay Koşu Atlası**
- Website: `https://kutay-kosu-atlasi.paddedchar4.chatgpt.site`
- Authorization Callback Domain: `kutay-kosu-atlasi.paddedchar4.chatgpt.site` (protokol veya yol olmadan)

Client ID ve Client Secret bilgilerini yalnızca özel paneldeki forma yaz. Gizli anahtar şifrelenerek sunucuda tutulur; GitHub'a veya sohbet mesajlarına ekleme. Kaydetme sonrasında Strava'nın izin sayfası açılır. Özel aktiviteleri okuma iznini de ver; hesabına yazma izni istenmez.

Strava'nın [güncel belgeleri](https://developers.strava.com/docs/getting-started/) yeni API uygulaması oluşturmak için abonelik gerektiriyor. Abonelik olmadan dosya içe aktarma kullanılabilir.

Bağlantıdan sonra özel atlas açıkken ilk geçmiş aktarımı yapılır ve yeni kayıtlar 15 dakikada bir kontrol edilir. **Bu barındırılan sürümde sayfa kapalıyken çalışan zamanlama veya webhook henüz etkin değildir.** Strava kayıtları özel sunucuda saklanır; notlar ve dosyadan içe aktarılanlar tarayıcıya özeldir. Genel GitHub sayfası kişisel Strava verilerini göstermez.

### Kendi Node.js servisini çalıştırmak (alternatif)

Garmin zaten Strava’ya eşitlendiği için ikinci bir Garmin bağlantısı gerekmez. Strava OAuth üzerinden yalnızca aktiviteleri okuruz. GitHub Pages statik barındırmadır; gizli anahtar saklayamaz veya arka planda sunucu çalıştıramaz. Bu nedenle **hesap bağlama ve otomatik eşitleme için özel servis gerekir**. Halka açık sayfadaki **Strava ile bağlan** düğmesi artık barındırılan özel paneli açar.

### Kendi bilgisayarında özel servis

1. Node.js 22 veya daha yeni sürümünü kur.
2. Strava hesabınla https://www.strava.com/settings/api adresinde kişisel uygulama oluştur. Authorization Callback Domain olarak `localhost` gir. Bu panel Strava’nın kendi ekranında hesap sahibinin tamamlayacağı bir adımdır.
3. `spor/server/env.example` dosyasını site klasörünün dışına, örneğin `~/.config/kutay-run.env` yoluna kopyala. `STRAVA_CLIENT_ID` ve `STRAVA_CLIENT_SECRET` değerlerini yalnızca bu yerel dosyaya yaz. Anahtarlarını sohbet, tarayıcı JavaScript’i veya GitHub’a koyma.
4. Depo kökünde çalıştır:

   ```sh
   node --env-file=/absolute/path/kutay-run.env spor/server/server.mjs
   ```

5. `http://localhost:8787/spor/index.html` adresini aç. **Bağlantılar → Strava ile bağlan** üzerinden aktivite okuma iznini ver. Sadece sana özel aktiviteler için `activity:read_all` gerekir; yazma izni istenmez.

İlk aktarım üç yıldan eski kayıtları da sayfalar halinde alır. Servis açıkken **15 dakikada bir** yeni kayıtları kontrol eder. Uzun geçmiş birden fazla döngüde tamamlanabilir; durum panelinde gösterilir. Sayfa açıkken arayüz dakika başına sunucudaki güncel kayıtları okur. Bilgisayar veya servis kapalıysa otomatik aktarım durur. Bu, koşu sırasında canlı GPS takibi değildir.

### Kesintisiz kullanım

Servis, Node.js çalıştırabilen bir sunucuda ve kalıcı diskle barındırılabilir. `RUN_DATA_DIR` web kökünün dışında kalıcı bir dizin olmalı. `HOST=0.0.0.0`, HTTPS kökenli `PUBLIC_URL`, en az 20 karakterli `APP_PASSWORD` ve HTTPS reverse proxy gerekir; proxy yapılandırılmış Host başlığını korumalıdır. Strava callback domain’i bu alan adına güncelle. Kullanıcı paneline özel parolayla girer. Ayrı cihazlar sunucudaki Strava arşivini okuyabilir; notlar, hedefler ve dosyadan eklenen kayıtlar her tarayıcıda yereldir. Bu servis tek kişi içindir; çok kullanıcılı uygulama değildir.

Daha hızlı güncelleme için `/api/run/webhook` yolu hazırdır. Strava’da tek webhook aboneliğini kendin yapılandır; doğrulama anahtarını ve dönen subscription ID’yi sunucu ortamına ekle. İlk aboneliğin doğrulaması için geçici subscription ID kullanılabilir; gerçek ID döndüğünde bunu değiştirip servisi yeniden başlat. Bildirimler yetkili API üzerinden yeniden doğrulanır. Abonelik kurulmasa da 15 dakikalık eşitleme çalışır. API limitinde en az 15 dakika beklenir; veriler korunur. Günlük tam tarama eski değişiklikleri ve silinen aktiviteleri uzlaştırır. Çok büyük arşivlerde tarama birkaç döngü sürebilir.

**Bağlantıyı kaldır**, Strava iznini iptal eder ve sunucudaki Strava aktivitelerini temizler. Diğer açık tarayıcılardaki daha önce indirilmiş yerel kopyalar da o tarayıcıda ayrıca kaldırılmalıdır.

## Hesaplamaların anlamı

- Ortalama koşu temposu, zaman bilgisi bulunan koşu/patika/oryantiring kayıtlarının toplam süresi / toplam mesafesi. Bisiklet vb. hariçtir.
- GPX ve TCX’de hareket süresi güvenle bilinmiyorsa kayıt/toplam lap süresi kullanılır; duraklamalar dahil olabilir ve arayüzde belirtilir. GPS yükselti farklarının toplamı sensör gürültüsünden etkilenir.
- Isı haritası, çizgi boyunca yaklaşık 60 m aralıkla örneklenir; aynı aktivite içindeki tekrar noktalar sadeleştirilir. Yoğunluk ziyaret sıklığının görsel özetidir, kesin sokak geçiş sayısı değildir.
- Harita hücresi sayısı, zoom 14 Web Mercator ızgarasında **GPS noktalarının** geçtiği hücrelerdir. Hücre fiziksel boyutu enleme göre değişir. Kesin sokak/ülke sayısı iddiası yoktur.
- Haftalık grafik tarih/spor/isim filtrelerini kullanır. Yıllık takvim son 52 haftayı, seçili spor ve isim filtresiyle gösterir. Hedef, tarih filtresinden bağımsız bu haftanın tüm koşularıdır.
- Gerçek 5K/10K rekoru hesaplamak için yüksek çözünürlüklü zaman/mesafe akışı gerekir. Ortalama aktivite temposunu yarış rekoru gibi sunmuyoruz.
- Aynı sağlayıcı ID’si güncellenir. Farklı kaynaklarda başlangıcı 30 saniye içinde, mesafesi %2 veya 50 m içinde eşleşen kayıtlar birleştirilir. Bu yaklaşık eşleme çok yakın kaydedilmiş farklı aktiviteleri birleştirebilir; yedeğini koru.

## Kaynaklar ve esinlenilen örnekler

- Strava OAuth: https://developers.strava.com/docs/authentication/
- Aktivite API ve polyline: https://developers.strava.com/docs/reference/
- Limitler: https://developers.strava.com/docs/rate-limits/
- Webhook: https://developers.strava.com/docs/webhooks/
- StatsHunters: harita ve istatistiklere ortak filtre yaklaşımı — https://www.statshunters.com/faq-5-is-it-possible-to-filter-my-activities
- Intervals.icu: antrenman takvimi ve haftalık toplamlar — https://www.intervals.icu/features/training-calendar/
- Leaflet 1.9.4: https://leafletjs.com/reference-1.9.4.html
- Leaflet.heat 0.2.0: https://github.com/Leaflet/Leaflet.heat
- Harita: OpenStreetMap (https://www.openstreetmap.org/copyright), Natural Earth 110m land (public domain, https://www.naturalearthdata.com/).

## Doğrulama

Önce `npm install --prefix spor`, sonra `npm test --prefix spor`. `jsdom` yalnızca XML ayrıştırıcısının testlerinde kullanılır; site ve servis ek paket gerektirmez.

Testler: hesaplama, segment boşlukları, gizleme, tekrar kayıtlar, tarih sınırları, GPX/TCX/CSV içe aktarma ve sunucu yetki/Origin/özel dosya sınırları. Gerçek Strava hesabında OAuth ve canlı eşitleme, uygulama anahtarları ve hesap izni olmadan doğrulanamaz.
