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
| İletişim taslağı ve kampanya planı | Şirket hakkındaki iddiayı kaynağa bağlar. [Kampanya planını](../apps/web/app/account/assistant/campaign-planner.tsx) hedef kitle ve isteğe bağlı takip günleriyle ayrı kaydeder. | Tek bir e-posta taslağının deneme onayı, kampanyayı başlatmaz. Plan kaydedildiğinde alıcı aranmaz, e-posta gönderilmez ve takip işi zamanlanmaz. |

## 3. Değerlendirme yöntemi ve bulgular

Sonuçlar farklı deneylerden gelir. Sürüm, örneklem ve ölçü birimleri ayrı raporlanır.

| Soru | Yöntem ve sonuç | Yorum |
| --- | --- | --- |
| **Q1: İlk sorular sıralamayı iyileştiriyor mu?** | [Çevrimdışı deneyde](../evaluation/q1/multiseed.v1.json) 22 kısmen etiketli ilan için her biri 50 sentetik profil içeren üç küme (toplam 150 profil), üç farklı ilan çifti örneklemiyle sınandı. İlk 10 turdaki normalleştirilmiş eğri alanı sabit sorularda **0,8957**, deterministik bilgi kazancında **0,8398** oldu. 10. tur ikili doğruluğu sırasıyla **%94,28** ve **%93,67** idi. | İki yöntem de pilotta %75 eşiğini geçti. Ancak sabit sorular eğri alanında öndeydi. Önerilen dört yöntem birlikte sınanmadı. Deney, dil modeliyle üretilen soruları bilgi kazancına göre seçmenin üstünlüğünü göstermiyor. |
| **Q2: İletişim iddiası kaynağa dayanıyor mu?** | [Sentetik ikas testinde](../evaluation/outreach/README.md#offline-matrix-and-results) iki ürün iddiası da örnek kaynak metinleriyle eşleşti. Dayanaksız işe alım iddiası engellendi. [Asıl değerlendirme için hazırlanan 12 vaka](../evaluation/outreach/evidence-status.v1.json) henüz dondurulmadı. Uygulama çıktısı toplanan vaka sayısı **0/12**. | Bu 12 vaka için kaynak desteği (hedef ≥%90) ve ilk önerilerde uygun kişi veya kanal (hedef ≥10 vaka) ölçülmedi. Gerçek ilk gönderimin yinelenmediği de doğrulanmadı. |
| **Q3: Zorunlu alanların kaçı doğru hazırlandı?** | [Dondurulmuş form deneyinde (`1947a40`)](../evaluation/q3/REAL_FORMS.md#both-adapters-replayed-on-digest-checked-responses) 8 Greenhouse ve 7 Lever formunda başlangıçta doğrulanmış **130/130** zorunlu alan grubu tespit edildi. **55/130** grupta onaylı değer tam eşleşti (**%42,31**): Greenhouse **30/76**, Lever **25/54**. **75** grup kullanıcı incelemesine kaldı. Altı koşullu Lever grubu paydanın dışında tutuldu. | %85 hedefi karşılanmadı. En az 111 doğru yanıt gerekirken sentetik profilde yalnızca 55 grup için onaylı değer vardı. [Ayrı deneydeki üç proje taslağı](../evaluation/q3/draft-replay.test.ts) bu sayıya eklenmedi. Statik değerlendirme işveren formuna yazmayı veya gönderimi sınamaz. |

**Q1’in yorumu.** [Deney defterinde](../evaluation/q1/eda.ipynb) görüldüğü gibi, 27.000 profil–ilan çifti gözleminin 11.037’sinde iki ilan eşit puan aldığı için tur başına 15.963 gözlem değerlendirildi. Eğri alanı farkı (bilgi kazancı eksi sabit sorular) **−0,0559**, bu örnekleme koşullu %95 bootstrap aralığı **[−0,0633; −0,0483]** oldu. Kullanıcı tercihlerini görmeden daha çok etiketi olan ilanı öne çıkaran [kontrol yöntemi](../evaluation/q1/label-audit.v1.json) bile **%67,67** ikili doğruluk elde etti. Bu nedenle pilot sonuçları yeni ilanlara genellenemez.

[Q3 boş alan denetimi](../evaluation/q3/REAL_FORMS.md#why-the-required-groups-stayed-manual) 75 grubun 11’inin özgeçmiş, 15’inin sözleşme kısıtı veya vize sponsorluğu beyanı olduğunu gösterir. Bunlar açık aday onayı veya belge gerektirebilen alanlardır. Soru etiketlerine dayanan bu ayrım, kaç alanın ek veriyle doğru doldurulabileceğini ölçmez.

**14 Aralık 2026 tarihli çevrimiçi prova.** [Korunan önizlemenin `7c0b4c5` sürümünde](RELEASE_EVIDENCE.md#integrated-classroom-release-gate) sentetik hesapla oturum açıldı. İki rol seçeneği sunuldu; seçilen rol için uzaktan çalışma filtresi korundu ve eşleşme bulunmadı. Ayrı bir canlı Greenhouse ilanının soruları uygulama içinde açıldı. O sürümdeki sentetik kampanya onayından sonra sayfa yenilendiğinde aynı kayıt görüldü: sıfır e-posta ve sıfır zamanlanmış iş. İşverene başvuru gönderilmedi. Bu prova, güncel kampanya planlayıcısının veya `45aff65` sürümünün çevrimiçi doğrulaması değildir.

**Yerel inceleme testleri.** [İlk mobil provada](RELEASE_EVIDENCE.md#local-applicant-confirmation) sentetik Greenhouse sorularına verilen geçici yanıtlar sayfa yenilenince silindi. [Sonraki tarayıcı testi](../evaluation/ui/review-handoff.py) atlanan üç sorudan ilki yeniden ertelendiğinde sıradaki soruya geçilebildiğini denetler. [Lever testleri](../apps/web/server/leads/lever-form.test.ts) iç içe alanlardaki zorunluluk işaretlerini ve yinelenen telefon sorularında kopyalama önerisinin engellendiğini denetler. `45aff65` sürümünde [sürekli entegrasyon](https://github.com/yesdopepe/karera/actions/runs/49765021741) ve [yerel sistem kontrolü](https://github.com/yesdopepe/karera/actions/runs/49765021763) geçti. Bu kontroller dondurulmuş Q3 skorunu değiştirmez.

**Güvenilirlik kontrolleri.** [Oturumlu yerel ikas testinde](../evaluation/outreach/http-fixture.v1.json) sentetik kaynakla hazırlanan aynı taslağın iki sürümü kontrol edildi. Tekrarlanan deneme onayları ve yeniden yükleme sonunda tek onay kaydı oluştu; e-posta gönderilmedi. [Ayrı iptal testinde](OUTREACH_CAMPAIGN_DRY_RUN.md#failure-boundary-response-lost-after-commit) işlem kaydedildikten sonra yanıt kaybolduğunda yeniden deneme ikinci bir iptal kaydı oluşturmadı. [`55d6b02` sürümündeki yerel k6 denemesinde](../evaluation/load/README.md) üç sanal kullanıcıyla oturumsuz 45/45 kontrol geçti; HTTP yanıt süresinin 95. yüzdelik değeri **255,51 ms** idi. Bu değer güncel sürümün üretim kapasitesi veya model yanıt süresi değildir.

## 4. Sonuç ve sonraki adımlar

Prototip ilan aramayı, başvuru hazırlığını ve kaynaklı taslak incelemesini tek oturumda birleştiriyor. Başvuru deneyinde elde edilen %42,31 oran, bir üretim otomasyonu iddiası için yeterli değildir. Ayrıca CV dosyası, çalışma izni ve sözleşme seçimi gibi alanlarda eksik bilgiyi modelin tahmin etmesi doğru bir iyileştirme sayılmaz.

Sonraki değerlendirme, daha kapsamlı bağımsız ilan etiketleriyle dört Q1 yöntemini aynı protokolde karşılaştırmayı, 12 Q2 vakasını tahminlerden önce dondurmayı ve Q3’te onaylanabilir profil alanlarını kullanıcı kararı gerektiren alanlardan ayrı ölçmeyi hedefler. Kontrollü e-posta teslimi, yanıt geldikten sonra takibin beş dakikadan kısa sürede iptali ve dinamik form doğrulaması ayrı kabul testleri gerektirir. Bilinmeyen alan bulunan formlarda otomatik gönderim sayısının sıfır olması da ayrıca sınanmalıdır. Bunlar gösterilmeden üretim etiketi kullanılmamalıdır.

## 5. Yeniden üretim

[Yeniden üretim komutu](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence), Q1 ölçümlerini yeniden hesaplar, Q2’de sentetik senaryoları sınar ve Q3’te **arşivlenmiş yanıtları** yeniden puanlar. Güncel form okuyucusunu işveren sitelerinde çalıştırmaz. `45aff65` sürümünün temiz çalışma kopyasında Node.js 22.22.0 ve Python 3.13.5 ile üretilen 21 dosyanın SHA-256 özetleri doğrulandı. Sürüm `checkout-revision.txt`, dosyaların değişiklik durumu `worktree-status.txt` ve özetler `SHA256SUMS` içinde yer alır. Bu komut, oturumlu HTTP denemesini veya k6 ölçümünü tekrarlamaz.
