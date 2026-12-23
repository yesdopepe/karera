# Karera: Onay kontrollü kariyer asistanı

**Ders raporu taslağı · 16 Aralık 2026 · [İncelenen prototip: `45aff65`](https://github.com/yesdopepe/karera/commit/45aff65f53f2adca44dceb64407e341f4fdb2ecd)**
**Teslim kapsamı:** [Proje önerisi](proposal/230291603_YamenKASHKASH.docx) · [Doğrulama kaydı](RELEASE_EVIDENCE.md) · [Kullanıcı kılavuzu](USER_GUIDE_TR.md) · [Sunum akışı](CLASS_RECORDING_TR.md)

## 1. Problem ve amaç

İş aramada ilanları ayıklamak, benzer başvuru alanlarını tekrar doldurmak ve şirket hakkında doğrulanmış bilgi toplamak zaman alıyor. Bu işlemleri tek bir arayüzde birleştirmek mümkün; asıl sorun asistanın bulamadığı bir deneyimi aday adına yazması veya kullanıcı fark etmeden bir işlemi dış sisteme göndermesi. Karera’nın tasarım hedefi, tekrar eden hazırlık işlerini azaltırken kaynağı, eksik bilgiyi ve onay adımını görünür tutmaktır.

Prototip üç adımı kapsar: sohbetle ilan arama, Greenhouse veya Lever başvurusunun uygulama içi inceleme kopyasını hazırlama ve kaynaklı iletişim taslağını kuru çalıştırmada onaya sunma. İşverene başvuru, e-posta teslimi ve zamanlanmış takip bu sürümde gösterilmemiştir.

## 2. Sistem tasarımı

Next.js arayüzü, tRPC uygulama katmanı ve PostgreSQL veri katmanı oturum, kullanıcıya ait profil, görüşme ve iş akışı durumunu yönetir. LangGraph tabanlı başvuru görevi, tamamlanan okuma adımlarını kaydederek görevin kaldığı yerden sürdürülmesini destekler. Tercih öğrenme deneyleri ürün demosundan ayrı değerlendirilmiştir.

| Aşama | Karera’nın yaptığı | Sınır |
| --- | --- | --- |
| İlan arama | Rol ve konumu netleştirir, desteklenen ilan kaynaklarını okur ve seçenekleri sunar. | Yapılandırılmış model yalnızca son mesajdaki tanınan arama sözcüklerini işler. Ham sohbet, CV veya profil dış sağlayıcıya gönderilmez. Model sonucu kullanılamıyorsa bilinen seçenekler yerel kurallarla gösterilir. |
| Başvuru hazırlama | Zorunlu, isteğe bağlı ve doğrulanamayan alanları ayırır. Onaylı profil bilgisini yalnızca uygun alana taşır. | Belirsiz alanlar boş kalır. Proje deneyimi için hazırlanan metin, dayanağı gösterilen bir taslaktır. Desteklenen Greenhouse sorularında adayın verdiği yanıtlar yalnızca inceleme sırasında kullanılır. İşveren formuna yazılmaz. |
| İletişim taslağı ve kampanya | Şirket hakkındaki iddiayı kaynağa bağlar. Onaylanan e-postaları kullanıcının kendi Gmail hesabından gönderir ve takipleri zamanlar ([ayrıntılar](CAMPAIGNS.md)). | Tek onay; gönderen, alıcılar, her metin, takvim ve günlük sınırı kapsar. Yanıt veya geri dönmede takipler iptal edilir. Sonucu doğrulanamayan e-posta tekrar gönderilmez. |

## 3. Değerlendirme yöntemi ve bulgular

Sonuçlar farklı deneylerden gelir. Sürüm, örneklem ve ölçü birimleri ayrı raporlanır.

| Soru | Yöntem ve sonuç | Yorum |
| --- | --- | --- |
| **Q1: İlk sorular sıralamayı iyileştiriyor mu?** | [Çevrimdışı deneyde](../evaluation/q1/multiseed.v1.json) 22 kısmen etiketli ilan için her biri 50 sentetik profil içeren üç küme (toplam 150 profil), üç farklı ilan çifti örneklemiyle sınandı. İlk 10 turdaki normalleştirilmiş eğri alanı sabit sorularda **0,8957**, deterministik bilgi kazancında **0,8398** oldu. 10. tur ikili doğruluğu sırasıyla **%94,28** ve **%93,67** idi. | İki yöntem de pilotta %75 eşiğini geçti. Ancak sabit sorular eğri alanında öndeydi. Önerilen dört yöntem birlikte sınanmadı. Deney, dil modeliyle üretilen soruları bilgi kazancına göre seçmenin üstünlüğünü göstermiyor. |
| **Q2: İletişim iddiası kaynağa dayanıyor mu?** | [Sentetik ikas testinde](../evaluation/outreach/README.md) iki ürün iddiası da örnek kaynak metinleriyle eşleşti. Dayanaksız işe alım iddiası engellendi. [Asıl değerlendirme için hazırlanan 12 vaka](../evaluation/outreach/evidence-status.v1.json) henüz dondurulmadı. Uygulama çıktısı toplanan vaka sayısı **0/12**. | Bu 12 vaka için kaynak desteği (hedef ≥%90) ve ilk önerilerde uygun kişi veya kanal (hedef ≥10 vaka) ölçülmedi. Gerçek ilk gönderimin yinelenmediği de doğrulanmadı. |
| **Q3: Hangi yanıtlar kanıta dayanıyor?** | [Together AI ile yapılan pilotta](APPLICATION_AGENT.md) bir sentetik adayın sekiz sorusu sınandı. Ham CV, yapılandırılmış profil ve Karera’nın planlama ve kanıt seçimi yaklaşımı, dayanağı olan dört soruyu doğru yanıtladı ve diğer dördünü boş bıraktı. | Üç model yaklaşımı bu örnekte eşit sonuç verdi. Bu pilot canlı form tamamlamayı, gönderimi veya %85’lik ürün hedefini ölçmedi. |

**Q3 arşiv ölçümü.** [Dondurulmuş form tekrarında (`1947a40`)](../evaluation/q3/REAL_FORMS.md#both-adapters-replayed-on-digest-checked-responses) 130 zorunlu alan grubundan 55’inde onaylı değer tam eşleşti; 75’i kullanıcı incelemesine kaldı. Bu sayı model yanıt kalitesi değil, o arşivde statik eşlemenin kapsamıdır.

**Q1’in yorumu.** [Deney defterinde](../evaluation/q1/eda.ipynb) görüldüğü gibi, 27.000 profil–ilan çifti gözleminin 11.037’sinde iki ilan eşit puan aldığı için tur başına 15.963 gözlem değerlendirildi. Eğri alanı farkı (bilgi kazancı eksi sabit sorular) **−0,0559**, bu örnekleme koşullu %95 bootstrap aralığı **[−0,0633; −0,0483]** oldu. Kullanıcı tercihlerini görmeden daha çok etiketi olan ilanı öne çıkaran [kontrol yöntemi](../evaluation/q1/label-audit.v1.json) bile **%67,67** ikili doğruluk elde etti. Bu nedenle pilot sonuçları yeni ilanlara genellenemez.

[Q3 boş alan denetimi](../evaluation/q3/REAL_FORMS.md#why-the-required-groups-stayed-manual) 75 grubun 11’inin özgeçmiş, 15’inin sözleşme kısıtı veya vize sponsorluğu beyanı olduğunu gösterir. Bunlar açık aday onayı veya belge gerektirebilen alanlardır. Soru etiketlerine dayanan bu ayrım, kaç alanın ek veriyle doğru doldurulabileceğini ölçmez.

**14 Aralık 2026 tarihli çevrimiçi prova.** [Korunan önizlemenin `7c0b4c5` sürümünde](RELEASE_EVIDENCE.md#integrated-classroom-release-gate) sentetik hesapla oturum açıldı. İki rol seçeneği sunuldu; seçilen rol için uzaktan çalışma filtresi korundu ve eşleşme bulunmadı. Ayrı bir canlı Greenhouse ilanının soruları uygulama içinde açıldı. O sürümdeki sentetik kampanya onayından sonra sayfa yenilendiğinde aynı kayıt görüldü: sıfır e-posta ve sıfır zamanlanmış iş. İşverene başvuru gönderilmedi. Bu prova, güncel kampanya planlayıcısının veya `45aff65` sürümünün çevrimiçi doğrulaması değildir.

**Yerel inceleme testleri.** [İlk mobil provada](RELEASE_EVIDENCE.md#local-applicant-confirmation) sentetik Greenhouse sorularına verilen geçici yanıtlar sayfa yenilenince silindi. [Sonraki tarayıcı testi](../evaluation/ui/review-handoff.py) atlanan üç sorudan ilki yeniden ertelendiğinde sıradaki soruya geçilebildiğini denetler. [Lever testleri](../apps/web/server/leads/lever-form.test.ts) iç içe alanlardaki zorunluluk işaretlerini ve yinelenen telefon sorularında kopyalama önerisinin engellendiğini denetler. `45aff65` sürümünde [sürekli entegrasyon](https://github.com/yesdopepe/karera/actions/runs/49765021741) ve [yerel sistem kontrolü](https://github.com/yesdopepe/karera/actions/runs/49765021763) geçti. Bu kontroller dondurulmuş Q3 skorunu değiştirmez.

**Güvenilirlik kontrolleri.** [Oturumlu yerel ikas testinde](https://github.com/yesdopepe/karera/blob/8d871f5/evaluation/outreach/http-fixture.v1.json) sentetik kaynakla hazırlanan aynı taslağın iki sürümü kontrol edildi. Tekrarlanan deneme onayları ve yeniden yükleme sonunda tek onay kaydı oluştu; e-posta gönderilmedi. [Kampanya hata enjeksiyonunda](../evaluation/campaign/README.md) yanıtı kaybolan, çöken ve yinelenen gönderimler yerel bir Google sunucusuna karşı denendi; ikinci ilk e-posta oluşmadı. [`55d6b02` sürümündeki yerel k6 denemesinde](../evaluation/load/README.md) üç sanal kullanıcıyla oturumsuz 45/45 kontrol geçti; HTTP yanıt süresinin 95. yüzdelik değeri **255,51 ms** idi. Bu değer güncel sürümün üretim kapasitesi veya model yanıt süresi değildir.

## 4. Sonuç ve sonraki adımlar

Prototip ilan aramayı, başvuru hazırlığını ve kaynaklı taslak incelemesini tek oturumda birleştiriyor. Canlı model pilotu, desteklenen bir yanıtın dayanağını göstermeyi ve eksik bilgide durmayı örnekliyor; üretimde form tamamlama oranı henüz doğrulanmadı.

Sonraki değerlendirme, daha kapsamlı bağımsız ilan etiketleriyle dört Q1 yöntemini aynı protokolde karşılaştırmayı, 12 Q2 vakasını tahminlerden önce dondurmayı ve Q3’te onaylanabilir profil alanlarını kullanıcı kararı gerektiren alanlardan ayrı ölçmeyi hedefler. Kontrollü e-posta teslimi, yanıt geldikten sonra takibin beş dakikadan kısa sürede iptali ve dinamik form doğrulaması ayrı kabul testleri gerektirir. Bilinmeyen alan bulunan formlarda otomatik gönderim sayısının sıfır olması da ayrıca sınanmalıdır. Bunlar gösterilmeden üretim etiketi kullanılmamalıdır.

## 5. Yeniden üretim

[Yeniden üretim komutu](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence), Q1 ölçümlerini yeniden hesaplar, Q2’de sentetik senaryoları sınar ve Q3’te **arşivlenmiş yanıtları** yeniden puanlar. Güncel form okuyucusunu işveren sitelerinde çalıştırmaz. `45aff65` sürümünün temiz çalışma kopyasında Node.js 22.22.0 ve Python 3.13.5 ile üretilen 21 dosyanın SHA-256 özetleri doğrulandı. Sürüm `checkout-revision.txt`, dosyaların değişiklik durumu `worktree-status.txt` ve özetler `SHA256SUMS` içinde yer alır. Bu komut, oturumlu HTTP denemesini veya k6 ölçümünü tekrarlamaz.
