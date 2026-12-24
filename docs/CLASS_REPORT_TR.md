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
| **Q1: Hangi sorular tercihleri daha hızlı öğretiyor?** | [Protokol sonuçlardan önce donduruldu](../evaluation/q1/benchmark/PROTOCOL.md). 250 kurgusal kişi (5 tohum × 50 profil), ayrı tutulan 97 gerçek ilanın çiftlerini en çok 10 soruyla sıraladı. Önerilen yöntemde 10. tur ikili doğruluğu **0,978** (%95 GA 0,974–0,980), eğri altında kalan alan **0,887** (0,884–0,891) oldu. | İki hedef de sağlandı: 10. turda en az 0,75 doğruluk ve güçlü bir temel yöntemden büyük alan. Ancak sabit forma göre fark yalnızca 0,004’tür. Aynı kural dil modeli olmadan biraz daha iyi sonuç verdi. |
| **Q2: Şirket hakkındaki iddialar kaynağa dayanıyor mu?** | [Ürünün kendi araştırma kodu 12 gerçek şirket ve rolle çalıştırıldı](../evaluation/outreach/product/README.md). Saklanan sayfada alıntısı bulunan bilgi: **156/156**. İkinci bir modele göre desteklenen: araştırmada **147/156 (%94,2)**, taslaklarda **21/21**. Etiketli kariyer sayfası ilk üç öneride: **6/10**. | **Q2 henüz yanıtlanmadı.** Hedefler insan değerlendirmesi gerektirir ve insan tarafından incelenen iddia sayısı **0**’dır. Kalan 4 vakada aynı şirketin başka bir kariyer sayfası önerildi. |
| **Q3: Zorunlu alanlar doğru yanıtlanıyor mu?** | [Ürünün form kodu, kaydedilmiş 20 gerçek formda](../evaluation/q3/product/README.md) (10 Greenhouse, 10 Lever) yerel olarak çalıştırıldı. Doğru işlenen zorunlu alan: **193/215 (%89,8)**; yalnızca adayın yanıtlayabileceği bir alanı boş bırakmak da doğru sayılır. Yanıtı bilinen alanlardan doldurulan: **99/121 (%81,8)**. | %85 hedefi ilk ölçüte göre aşıldı, yanıtı bilinen alanlara göre aşılmadı. 16 alan atlandı, 6 alan yanlış yanıtlandı. Eksik 19 formun hiçbiri gönderime açılmadı; gönderim sayısı **0**. Beklenen yanıtları bir model hazırladı, insan incelemedi. |

**Q1’in ayrıntıları.** Bütün yöntemler aynı ilan çiftlerinde sınandı. Soru soranlar aynı soru türlerini ve aynı öğrenme modelini kullandı; yalnızca sıradaki sorunun seçimi farklıydı. Dil modeli çağrıları gerçektir (GLM-5.3-Flash).

| Yöntem | 10. tur doğruluğu (%95 GA) | Eğri altında kalan alan (%95 GA) |
| --- | --- | --- |
| Statik, kurgusal CV’ye göre | 0,635 (0,621–0,648) | 0,635 |
| Sabit form | 0,977 (0,973–0,980) | 0,884 (0,880–0,887) |
| Soruyu model kendisi seçiyor | 0,978 (0,975–0,981) | 0,845 (0,842–0,849) |
| **Önerilen:** model aday üretiyor, beklenen kazanç seçiyor | 0,978 (0,974–0,980) | 0,887 (0,884–0,891) |
| Beklenen kazanç, hazır soru listesi, dil modeli yok | 0,984 (0,981–0,986) | 0,889 (0,886–0,893) |

![Dört yöntemin öğrenme eğrileri ve %95 güven aralıkları](../evaluation/q1/benchmark/results/learning-curves.svg)

Önerilen yöntem, soruyu kendisi seçen modeli açık farkla geçti (alan farkı 0,042; %95 GA 0,038–0,046). Soru soran üç yöntem 10. turda eşitlendi; fark ilk sorularda oluştu. Kazancı sağlayan, önce tercih edilen değerleri, sonra bunların önemini sormaktır. Dil modelinin ürettiği adaylar bu deneyde katkı sağlamadı (hazır listeye göre fark −0,002; %95 GA −0,004 ile −0,001). Yanıtlara hata eklendiğinde 10. tur doğruluğu soru soran üç yöntemde 0,88–0,89’a indi.

**Q1’in sınırları.** Kişiler kurgusaldır ve öğrenme modelinin varsaydığına benzer bir kurala göre yanıt verir. Güven aralıkları başka kurgusal kişileri kapsar, başka ilanları kapsamaz. 250 kişinin 108’inde önerilen yöntem sabit formdan daha düşük alan verdi. İlan etiketleri iki modelin anlaşmasına dayanır; [insan denetimi](../evaluation/q1/benchmark/audit-sheet.csv) yapılmadı. Öneride geçen E5 gömmeleri kullanılamadı; statik yöntem CV bilgilerini doğrudan okur. Etiketleme, geliştirme ve puanlanan çalışma için model harcaması yaklaşık **4,17 ABD doları** oldu. [Önceki 22 ilanlık pilot](../evaluation/q1/README.md#earlier-pilot-synthetic-preferences-and-partial-public-job-labels) dört yöntemi karşılaştırmıyordu ve bu sonuçların yerine kullanılmamalıdır.

**Q3’te bulunan ve düzeltilen ürün hataları.** Greenhouse formlarında CV hazırlık sırasında yüklenmiş sayılmıyordu ve seçilen telefon ülke kodu tanınmıyordu. İki hata düzeltildikten sonra aynı formlarda sonuç 209/215 (%97,2) ve 115/121 (%95,0) oldu. Düzeltmeler bu formlardan öğrenildiği için bu ikinci sonuç bağımsız bir ölçüm değildir; tablodaki sayılar ilk çalışmaya aittir. 20 formun tümünde CAPTCHA vardır; Karera bunu aşmaya çalışmaz ve formu kullanıcıya bırakır. Ölçüm kayıtlı sayfalarda yapıldı, hiçbir işverenin formuna yazılmadı. Daha eski çalışmalar: [sekiz soruluk yanıt pilotu](Q3_DRAFT_PILOT.md) ve [form arşivi ölçümü](../evaluation/q3/REAL_FORMS.md).

**14 Aralık 2026 tarihli çevrimiçi prova.** [Korunan önizlemenin `7c0b4c5` sürümünde](RELEASE_EVIDENCE.md#integrated-classroom-release-gate) sentetik hesapla oturum açıldı. İki rol seçeneği sunuldu; seçilen rol için uzaktan çalışma filtresi korundu ve eşleşme bulunmadı. Ayrı bir canlı Greenhouse ilanının soruları uygulama içinde açıldı. O sürümdeki sentetik kampanya onayından sonra sayfa yenilendiğinde aynı kayıt görüldü: sıfır e-posta ve sıfır zamanlanmış iş. İşverene başvuru gönderilmedi. Bu prova, güncel kampanya planlayıcısının veya `45aff65` sürümünün çevrimiçi doğrulaması değildir.

**Yerel inceleme testleri.** [İlk mobil provada](RELEASE_EVIDENCE.md#local-applicant-confirmation) sentetik Greenhouse sorularına verilen geçici yanıtlar sayfa yenilenince silindi. [Sonraki tarayıcı testi](https://github.com/yesdopepe/karera/blob/45aff65/evaluation/ui/review-handoff.py) atlanan üç sorudan ilki yeniden ertelendiğinde sıradaki soruya geçilebildiğini denetler. [Lever testleri](../apps/web/server/leads/lever-form.test.ts) iç içe alanlardaki zorunluluk işaretlerini ve yinelenen telefon sorularında kopyalama önerisinin engellendiğini denetler. `45aff65` sürümünde [sürekli entegrasyon](https://github.com/yesdopepe/karera/actions/runs/49765021741) ve [yerel sistem kontrolü](https://github.com/yesdopepe/karera/actions/runs/49765021763) geçti. Bu kontroller dondurulmuş Q3 skorunu değiştirmez.

**Güvenilirlik kontrolleri.** [Oturumlu yerel ikas testinde](https://github.com/yesdopepe/karera/blob/8d871f5/evaluation/outreach/http-fixture.v1.json) sentetik kaynakla hazırlanan aynı taslağın iki sürümü kontrol edildi. Tekrarlanan deneme onayları ve yeniden yükleme sonunda tek onay kaydı oluştu; e-posta gönderilmedi. [Kampanya hata enjeksiyonunda](../evaluation/campaign/README.md) yanıtı kaybolan, çöken ve yinelenen gönderimler yerel bir Google sunucusuna karşı denendi; ikinci ilk e-posta oluşmadı. [`55d6b02` sürümündeki yerel k6 denemesinde](../evaluation/load/README.md) üç sanal kullanıcıyla oturumsuz 45/45 kontrol geçti; HTTP yanıt süresinin 95. yüzdelik değeri **255,51 ms** idi. Bu değer güncel sürümün üretim kapasitesi veya model yanıt süresi değildir.

## 4. Sonuç ve sonraki adımlar

Prototip ilan aramayı, başvuru hazırlığını ve kaynaklı taslak incelemesini tek oturumda birleştiriyor. Q1 deneyinde önerilen yöntem hedefleri karşıladı, ancak iyi sıralanmış sabit bir forma göre üstünlüğü ihmal edilebilir düzeydedir. Form ölçümü kayıtlı sayfalara dayanır; canlı işveren sitelerindeki tamamlama oranı doğrulanmadı.

Sıradaki adım insan incelemesidir: Q1 ilan etiketleri, 12 Q2 vakasındaki iddialar ve öneriler ile Q3’ün beklenen yanıtları incelenmelidir. Ardından sorular gerçek adaylarla denenmelidir. Oturum açma, ilan arama, tercih sorusu ve kampanya listesi için [yük senaryosu](../evaluation/load/README.md) hazırdır, ancak üretim derlemesinde ölçülmedi. Bunlar tamamlanmadan üretim etiketi kullanılmamalıdır.

## 5. Yeniden üretim

Dört yöntemli Q1 karşılaştırmasının bütün sayıları, saklanan model yanıtlarından anahtar ve internet olmadan yaklaşık 10 dakikada yeniden hesaplanır (numpy gerekir):

```sh
python evaluation/q1/benchmark/run_benchmark.py --check
```

[Yeniden üretim komutu](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence), önceki Q1 pilotunu yeniden hesaplar, Q2’de sentetik senaryoları sınar ve Q3’te **arşivlenmiş yanıtları** yeniden puanlar. Güncel form okuyucusunu işveren sitelerinde çalıştırmaz. `45aff65` sürümünün temiz çalışma kopyasında Node.js 22.22.0 ve Python 3.13.5 ile üretilen 21 dosyanın SHA-256 özetleri doğrulandı. Sürüm `checkout-revision.txt`, dosyaların değişiklik durumu `worktree-status.txt` ve özetler `SHA256SUMS` içinde yer alır. Bu komut, oturumlu HTTP denemesini veya k6 ölçümünü tekrarlamaz.
