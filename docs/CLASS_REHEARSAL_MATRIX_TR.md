# Karera: Ders provası ve kabul ölçütleri

**Teslim kapsamı: çalışan prototip.** Bu form, dersten önce seçilen sürümün nasıl sınandığını kaydeder. Aşağıdaki satırlar beklenen davranışları tanımlar; yeni bir prova sonucu olarak okunmamalıdır. Geçmiş bulgular [doğrulama kaydında](RELEASE_EVIDENCE.md), tam kapsam [proje önerisinde](proposal/230291603_YamenKASHKASH.docx) bulunur.

## 1. Gösterimden önce

- [ ] Tam commit SHA, ortam (korunan Preview veya yerel), tarih/saat ve test türü kaydedildi. Preview kullanılıyorsa Vercel dağıtım kimliği ve dağıtıma özel URL de kaydedildi. `READY` durumu veya önceki bir Preview sonucu bu sürümde oturumlu prova yerine geçmez.
- [ ] Yalnızca yetkili sentetik test hesabı ve aday bilgileri kullanılıyor. Hesap bilgileri, gizli değerler ve profil verisi kayda alınmıyor.
- [ ] E-posta ve işveren başvurusu gönderilmeyecek. Sağlayıcı veya ilan erişilemezse [çevrimdışı senaryo](CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable) hazır.
- [ ] [On dakikalık sunum akışı](CLASS_RECORDING_TR.md) ile [dört dakikalık başvuru provası](CLASS_DEMO_RUNBOOK.md#four-minutes-when-should-karera-leave-an-answer-blank) birbirinden ayrıldı.

## 2. Canlı veya yerel prova kaydı

Her satıra **Geçti**, **Kaldı** veya **Koşulmadı** yazın. Kayda ekran/çıktı ve sürüm bilgisi ekleyin. Yerel taklit servisle geçen bir kontrolü barındırılan ve gerçek sağlayıcılı bir test diye sunmayın.

| Kontrol | Geçme koşulu | Kaldıysa veya koşulmadıysa |
| --- | --- | --- |
| Oturum | Sentetik hesapla oturum açılır, korunan asistan açılır ve çıkış yapınca tekrar giriş istenir. | Canlı akışı bırakıp yerel/çevrimdışı senaryoya geçin. Dağıtımın hazır olması oturumun sınandığını göstermez. |
| Sohbetle arama | Rol ve konum netleştikten sonra ikisi de arama özetinde kalır; ilgisiz bir sonuç, uygun sonuç diye sunulmaz. | Gerçekten sıfır sonuç gelmesi tek başına hata değildir. Model kullanımı yalnızca ekranda açıkça belirtilmişse o adıma atfedilir. |
| Sürpriz girdi | Kullanıcı rolü belirtmeden `Find remote jobs` derse asistan eksik bilgiyi sorar veya arama sınırını açıkça belirtir; olmayan bir ilan ya da aday bilgisi uydurmaz. | Başka bir yanıt gelirse aynen kaydedin; önceden seçilmiş komutu sürpriz girdi başarısı diye sunmayın. |
| Tam ilanı açma | Seçilen sağlayıcı ve ilan aynı kalır; desteklenen sorular uygulama içi incelemede görünür. İşverene veri gitmez. | İlan kaldırılmışsa veya form değişmişse o koşu kanıt sayılmaz; donmuş örneği **çevrimdışı tekrar** olarak gösterin. |
| Bilgi yok, bilgi onaylı, onay kaldırıldı | Aynı soruda sırasıyla boş alan, dayanağı görünen inceleme taslağı ve yeniden boş alan görülür. Taslak, hazır zorunlu alan olarak sayılmaz. | Uyuşmazlığı not edin ve kaydı durdurun. Yalnızca provada eklenen sentetik bilgiyi kaldırın. |
| Zorunlu soru için aday kararı (desteklenen örnek) | Atlamak soruyu açık bırakır; onaylanan yanıt ayrı görünür; yeni incelemede önceki geçici değer kullanılmaz. | Desteklenen soru yoksa önceki [yerel doğrulamayı](RELEASE_EVIDENCE.md#local-applicant-confirmation) tarih/sürümüyle gösterin; bu koşuyu **Koşulmadı** olarak kaydedin. |
| Kaynaklı iletişim taslağı | İddianın kaynakla ilişkisi incelenebilir, desteklenmeyen iddia eklenmez ve taslak gönderilmez. Docker örneği yalnızca kaynak ve gezilebilir kariyer bağlantısı içindir; taslak için ikas akışını kullanın. | [Pilot deney](../evaluation/outreach/README.md) veya [kuru çalışma testini](OUTREACH_CAMPAIGN_DRY_RUN.md) doğru etiketiyle gösterin. Uygulamada örnek kampanya arayüzü artık yok. |
| Son sınır | İşveren portalında gönderim yapılmadı ve e-posta gönderilmedi. | Bir dış işlem görülürse gösterimi durdurun ve ayrı olay olarak kaydedin. |

Sürüm ve sonuç kaydı: `SHA | ortam | tarih/saat | adım | sonuç | redakte edilmiş kanıt`. Kayda gerçek profil, adres, oturum bilgisi veya sağlayıcı anahtarı eklemeyin.

## 3. Raporda kullanılacak kabul tablosu

Bu metrikler [proje önerisinden](proposal/230291603_YamenKASHKASH.docx) alınmıştır. Kısmi ölçümler ile öneri hedeflerini aynı sütunda birleştirmeyin.

| Öneri ölçütü | Şu an raporlanabilir | Tam kabul için gereken |
| --- | --- | --- |
| **Q1:** 50 sentetik profil, 1–10 tur eğri alanında en az bir güçlü temel yöntemi geçme, 10. turda ≥0,75 ortalama ikili doğruluk | [Ayrı çevrimdışı deneyler](../evaluation/q1/README.md) sabit soruların deterministik bilgi kazancı karşısında daha iyi olduğunu gösteriyor. | Önerilen dört yöntemi aynı donmuş veri ve ölçüm protokolünde karşılaştırın. Eğri alanını 10. tur doğruluğunun yerine kullanmayın. |
| **Q2:** 12 şirket–rol vakası, doğrulanabilir iddialarda ≥%90 kaynak desteği, ≥10 vakada uygun ilk aday/kanal, çift ilk gönderim 0 | [Kaynak pilotu ve aday etiketleri](../evaluation/outreach/README.md) desteklenen ve reddedilen iddiaları ayırıyor. Kuru çalışma gerçek teslimi ölçmüyor. | Hazırlanan 12 aday etiketini bağımsız gözden geçirip dondurun; sonra aynı vakalarda gerçek uygulama çıktısını ayrı ayrı puanlayın. Kaynağı olan adres ile doğrulanmış posta kutusunu ayırın. Çift gönderim için ayrıca kontrollü teslim testi gerekir. |
| **Q3:** Greenhouse/Lever’de ≥15 kuru çalışma, zorunlu alan doğruluğu ≥%85, yanıt sonrası takip iptali <5 dakika, bilinmeyen alanda otomatik gönderim 0 | [Donmuş statik tekrar](../evaluation/q3/REAL_FORMS.md): 15 formda **55/130 (%42,31)**; %85 hedefi karşılanmadı. | Dinamik form doğrulamasını ve iptal süresini ayrı ölçün. Sahte/yerel senaryolarda dış çağrı olmaması, kontrollü gerçek gönderim veya takip zamanlaması sonucu değildir. |

[Ders raporu taslağı](CLASS_REPORT_TR.md) anlatım metnini, [doğrulama kaydı](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence) çevrimdışı yeniden üretim komutunu içerir. Sonuç tablosunu doldururken her metriğin yanında kaynak sürümünü ve ölçüm türünü belirtin.

## 4. Teslim kontrolü

Önerinin final satırı rapor, kullanıcı kılavuzu, video, 10–15 dakikalık sunum, canlı demo ve v1.0 etiketi ister. Aşağıdaki kayıt prototip teslimini belgeler; v1.0 kabulü değildir.

- [ ] Son rapora yukarıdaki Q1–Q3 tablosu, ölçüm türleri ve gerçekleşmeyen hedefler eklendi. [Çevrimdışı kanıt paketinin](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence) revizyonu ve SHA-256 manifesti raporla eşleşiyor.
- [ ] [Kullanıcı kılavuzu](USER_GUIDE_TR.md), [sunum akışı](CLASS_RECORDING_TR.md) ve gerçekten kaydedilmiş demo videosunun erişilebilir bağlantıları teslim kaydında. Çekim akışı tek başına video sayılmaz.
- [ ] Canlı provadaki her adımın durumu ve çevrimdışı yedeğe dönülen yerler yukarıda işaretli. Yalnızca kullanılan sürüme ait kanıt gösteriliyor.
- [ ] Sağlanmayan teslimler açıkça yazıldı. [Kalan kabul koşulları](RELEASE_EVIDENCE.md#remaining-proposal-gates) karşılanmadıkça v1.0 etiketi kullanılmadı.
