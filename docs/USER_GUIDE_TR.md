# Karera kullanıcı kılavuzu

**Sınıf prototipi · [İncelenen sürüm](https://github.com/yesdopepe/karera/commit/9be1f398165acb81bf9ab56b5a93d054d7c61ef1)**

Karera ilan bulur, başvuru yanıtlarını incelemeye hazırlar ve şirket kaynaklarından e-posta taslağı oluşturur. **İşveren formuna yazmaz, başvuru yapmaz, e-posta göndermez.** Bu kılavuzdaki düğme adları uygulamadaki İngilizce etiketlerdir. Çevrimiçi önizleme farklı bir sürümde olabilir.

## İlk ilanını bul

1. Sana verilen Karera adresinde `/sign-in` sayfasını aç. Test hesabınla **Sign in → Open career workspace** yolunu izle. Telefonda sol üstteki menüden bölümlere geçebilirsin.
2. **Conversation** bölümünde `Find remote data engineer or data analyst jobs` yaz. Asistan hangi rolü arayacağını sorarsa **Data engineer** seç. Sonuçlarda şirketi, konumu ve ilan kaynağını kontrol et. Uzaktan çalışma etiketi her ülkeden başvurabileceğin anlamına gelmez.
3. İlanı sohbette seç. Alternatif olarak **Find jobs** bölümünde rol ve konum girip **Search openings** düğmesine bas. İlan satırındaki **Preview answers** (Greenhouse) veya **Review Lever form** (Lever) ile Karera’daki incelemeyi aç. **Official posting** işverenin kendi sayfasını açar.

Eşleşme yoksa konumu kaldırıp tekrar ara. **Find jobs** sonuçlarında **Employer sources** görünüyorsa hangi şirketlerin kontrol edilebildiğine bak. Eksik sonuçlar, ilan olmadığı anlamına gelmez.

## CV’den hangi bilgiler kullanılacak?

| Amacın | İzleyeceğin yol |
| --- | --- |
| Arama tercihlerini belirlemek | [Örnek CV’yi](../evaluation/demo/synthetic-cv.pdf) indir. **Search preferences → Choose a CV file** ile dosyayı seç. Dosya tarayıcıda okunur. Geçmiş işinle aradığın rol farklıysa öneriyi düzelt. Rolü, konumu ve çalışma biçimini **Save preferences** ile kaydet. |
| Tercihleri aramaya taşımak | **Use saved preferences in Find jobs** rolü ve konumu düzenlenebilir alanlara getirir. Çalışma biçimi otomatik filtre değildir. Aramayı sen başlatırsın. |
| Başvuruda bilgi kullanmak | **Application facts** altında bilgilerini kontrol et, yeniden kullanım iznini işaretle ve **Approve and save details** seç. Proje deneyimi için **Review work facts from a CV** bağlantısını aç. Örneğin `Project: Built a sample dashboard` satırını yapıştırıp **Extract possible facts** seç. Yalnızca doğruladığın bilgileri bırak, yeniden kullanım iznini işaretle ve **Approve and save work facts** ile kaydet. |

Dosya seçimi isteğe bağlıdır. Metni seçilebilir PDF (en fazla 12 sayfa) veya DOCX için sınır 5 MiB, TXT için 64 KiB. Dosya okunmazsa **Answer manually** ile devam et. **Arama tercihlerini kaydetmek, başvuru bilgilerine onay vermez.**

## Eksik yanıtı kontrol et

Sohbetteki kartta **Full review** ile tüm incelemeyi açabilirsin. Hazır bir yanıtı kopyalamadan önce kontrol et. Bir taslak veya doğrulanamayan alan, tamamlanmış yanıt sayılmaz.

- **Greenhouse:** Desteklenen soruda **Confirm answer** ile yanıtı onayla veya **Skip for now** ile açık bırak. Sohbet kartında **confirmed** ve **skipped** sayılarını gösteren satırı aç. **Return to a skipped question** ile atladığın sorulara formdaki sırayla dönebilir, **Change answer** ile kararını değiştirebilirsin. Bu yanıtlar geçicidir. Sayfayı yenilemek veya **Recheck published questions** seçmek onları temizler.
- **Lever:** **Application checklist** bölümündeki ilk eksik zorunlu soruya git. **Requirement unverified** görürsen alanı isteğe bağlı sayma. Koşullu soruları, belge isteklerini ve uygunluk şartlarını işverenin formundan doğrula.

## Taslağı incele veya kampanya planla

**Outreach → Company and topic** altında bir ikas konusu seçip **Check sources** düğmesine bas. Kaynak iddiayı destekliyorsa alıntıları ve metni karşılaştır. Docker seçeneği yalnızca kaynak incelemesi içindir.

**Review as dry run** ile bir inceleme kaydet. **Edit draft → Save new version** ile üslubu değiştir. Yeni kaynak kontrolü istenirse **Check official sources again** ile yeniden başla. İncelemeyi **Cancel draft** ile iptal edebilir veya **Approve dry run** ile prova kaydı oluşturabilirsin. **1 saved receipt · 0 emails sent** bir gönderim makbuzu değildir.

**Campaigns** sayfasında önce **Connect Gmail** ile göndereceğin Gmail hesabını bağla. Bu adres Karera girişindekinden farklı olabilir. Karera yalnızca e-posta gönderir ve yanıtları fark etmek için başlıkları okur; e-posta metinlerini okuyamaz.

Bir taslağı açınca her alıcıya gidecek e-postaların tam metnini ve zamanını görürsün. Metni, günlük sınırı ve takipleri (kapalı veya 1–3 takip, aralarında 1–30 gün) değiştirebilirsin. **Approve and send** onayı yalnızca ekrandaki sürüm için geçerlidir. Yanıt, geri dönen e-posta veya "unsubscribe" isteği gelince bekleyen takipler iptal edilir. Kampanyayı istediğin an duraklatabilir veya iptal edebilirsin. **Not confirmed** yazan bir e-posta tekrar gönderilmez; Gmail'de Gönderilmiş klasörüne bakıp sonucu işaretle.

## Kaldığın yere dön

- **Pending reviews** bekleyen iletişim taslaklarını ve varsa incelemeye hazır kayıtlı Greenhouse görevini gösterir. Her açtığın ilan buraya eklenmez. **Application task** görünüyorsa rolünü girip **Start and save task** ile görev oluşturabilirsin. Kesinti olursa aynı bölüme dön. Ekranda **Check saved task** varsa önce durumu kontrol et. **Resume saved task** görünürse devam et.
- **Saved chat** görünüyorsa mesaj kutusunu boşaltıp **Save chat to account** ile tamamlanmış konuşmanın tek kopyasını kaydet. Kayıt onayını bekle. **Start over** bu sekmedeki sohbeti ve yazdığın taslağı temizler, kayıtlı kopyayı silmez. Boş sohbette **Your chats → Resume saved chat** ile kayıtlı kopyayı aç.
- Kaydı kaldırmak için ilgili bölümde **Remove saved preferences**, **Remove approved details**, **Remove approved work facts**, **Remove saved task** ya da **Delete saved copy** seçeneğini kullan ve istenirse onayla. Bunlar birbirinden bağımsızdır. Çıkmak için **Your account → Sign out** seç.

Sınıf gösteriminde yalnızca sentetik bilgi kullan. Sohbete parola, kişisel iletişim bilgisi veya CV metni yazma. **Message privacy** bölümünde arama sözcüklerinin nasıl işlendiğini kontrol edebilirsin.
