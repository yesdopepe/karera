# Karera: Onay kontrollü kariyer asistanı

**Ders raporu taslağı · 15 Aralık 2026 · Çalışan prototip**
**Teslim kapsamı:** [Proje önerisi](proposal/230291603_YamenKASHKASH.docx) · [Doğrulama kaydı](RELEASE_EVIDENCE.md) · [Sunum akışı](CLASS_RECORDING_TR.md)

## 1. Problem ve amaç

İş aramada ilanları ayıklamak, benzer başvuru alanlarını tekrar doldurmak ve şirket hakkında doğrulanmış bilgi toplamak zaman alıyor. Bu işlemleri tek bir arayüzde birleştirmek mümkün; asıl sorun asistanın bulamadığı bir deneyimi aday adına yazması veya kullanıcı fark etmeden bir işlemi dış sisteme göndermesi. Karera’nın tasarım hedefi, tekrar eden hazırlık işlerini azaltırken kaynağı, eksik bilgiyi ve onay adımını görünür tutmaktır.

Prototip üç adımı kapsar: sohbetle ilan arama, Greenhouse veya Lever başvurusunun uygulama içi inceleme kopyasını hazırlama ve kaynaklı iletişim taslağını kuru çalıştırmada onaya sunma. İşverene başvuru, e-posta teslimi ve zamanlanmış takip bu sürümde gösterilmemiştir.

## 2. Sistem tasarımı

Next.js arayüzü, tRPC uygulama katmanı ve PostgreSQL veri katmanı oturum, kullanıcıya ait profil, görüşme ve iş akışı durumunu yönetir. LangGraph tabanlı başvuru görevi, tamamlanan okuma adımlarını kaydederek görevin kaldığı yerden sürdürülmesini destekler. Tercih öğrenme deneyleri ürün demosundan ayrı değerlendirilmiştir.

| Aşama | Karera’nın yaptığı | Sınır |
| --- | --- | --- |
| İlan arama | Rol ve konumu netleştirir, desteklenen ilan kaynaklarını okur ve seçenekleri sunar. | Yapılandırılmış model yalnızca son mesajdaki tanınan arama sözcüklerini işler. Ham sohbet, CV veya profil dış sağlayıcıya gönderilmez. Model sonucu kullanılamıyorsa bilinen seçenekler yerel kurallarla gösterilir. |
| Başvuru hazırlama | Zorunlu, isteğe bağlı ve doğrulanamayan alanları ayırır. Onaylı profil bilgisini yalnızca uygun alana taşır. | Belirsiz alanlar boş kalır. Uzun proje yanıtı, dayanağı gösterilen bir inceleme taslağıdır. #75 desteklenen iki Greenhouse soru türünde adaya tek tek sorar; yanıtlar yalnızca o sayfada kalır. İşveren formuna yazılmaz. |
| Kampanya inceleme | Desteklenen şirket iddiasını kaynağa bağlar ve taslağı incelemeye alır. | Onaylanan kuru çalıştırma bir kayıt oluşturur; e-posta veya zamanlanmış iş oluşturmaz. |

## 3. Değerlendirme yöntemi ve bulgular

Sonuçlar farklı deneylerden gelir. Sürüm, örneklem ve ölçü birimleri ayrı raporlanır.

| Soru | Yöntem ve sonuç | Yorum |
| --- | --- | --- |
| **Q1: İlk sorular sıralamayı iyileştiriyor mu?** | 150 sentetik profil ve 22 kısmen etiketli ilan üzerinde üç profil tohumu × üç çift tohumu kullanıldı. Ortalama öğrenme eğrisi alanı sabit sorularda **0,8957**, deterministik bilgi kazancında **0,8398** oldu. Bilgi kazancı eksi sabit yöntem farkı **−0,0559**, koşullu %95 aralık **[−0,0633; −0,0483]**. 27.000 çift gözleminin 11.037’si eşitlik nedeniyle skor dışı kaldı. | Bu deneyde sabit başlangıç daha iyi. Etiket sayısını kullanan kontrolün tercih görmeden **%67,67** elde etmesi, etiket kapsamının sonuca etki ettiğini gösterir. Dört yöntemli kıyas ve teklif edilen üstünlük gösterilmedi. Öğrenme eğrisi alanı ile 10. tur doğruluğu aynı ölçü değildir. |
| **Q2: İletişim iddiası kaynağa dayanıyor mu?** | ikas için iki resmî kaynak konusu desteklendi; dayanaksız bir işe alım iddiası üretilmedi. Sentetik kampanya onayı sıfır gönderimle kayıt tuttu. Cloudflare ve GitLab vakaları bağımsız kaynak etiketleridir. | Bu etiketler çalışan tahmin sonuçları değildir. 12 vakanın değerlendirmesi, %90 destek ve en az 10 vakada uygun kanal hedefleri henüz ölçülmedi. Kuru çalıştırma, gerçek e-postada tekrar gönderim olmadığını kanıtlamaz. |
| **Q3: Zorunlu alanların kaçı doğru hazırlandı?** | Dondurulmuş 8 Greenhouse ve 7 Lever formunda başlangıçta doğrulanmış **130** zorunlu alan grubu tespit edildi. **55/130** grup için tam eşleşen onaylı değer hazırlandı (**%42,31**): Greenhouse **30/76**, Lever **25/54**. **75** grup kullanıcı incelemesine kaldı. Altı doğrulanamayan Lever koşulu paydaya alınmadı. | %85 hedefi sağlanmadı. Zorunlu alanı tespit etmek ile doğru yanıt hazırlamak farklı ölçülerdir. Ayrı proje taslağı deneyi üç taslak üretti ama bunlar 55 hazır yanıta eklenmez. Statik replay, tarayıcıya form yazma veya gönderim testi değildir. |

[Q3 boş alan denetimi](../evaluation/q3/REAL_FORMS.md) 75 grubun 11’inin özgeçmiş, 15’inin sözleşme kısıtı veya vize sponsorluğu beyanı olduğunu gösterir. Bunlar açık aday onayı veya belge gerektirebilen alanlardır. Soru etiketlerine dayanan bu ayrım, kaç alanın ek veriyle doğru doldurulabileceğini ölçmez.

**Entegre gösterim.** [Korunan önizlemede](https://karera-auth-staging-igi5hlpsn-phishbusts-projects.vercel.app/account/assistant) sentetik hesapla oturum açıldı. İki rol seçeneği sunuldu; seçilen rol için uzaktan çalışma filtresi korundu ve ilgisiz veritabanı ilanları yerine sonuç bulunamadığı bildirildi. Ayrı bir canlı Greenhouse ilanının soruları uygulama içinde açıldı. Sentetik kampanya onaylandıktan sonra sayfa yenilemesinde aynı kayıt görüldü: sıfır e-posta ve sıfır zamanlanmış iş. İşverene başvuru gönderilmedi.

**Ayrı yerel doğrulama.** [#75](https://github.com/yesdopepe/karera/pull/75) sentetik Greenhouse formunda vize sponsorluğu ve birincil programlama dili sorularını tek tek gösterdi. Mobil tarayıcıda yanıt onaylandı, soru atlanıp yeniden açıldı ve yenilemede yanıtlar silindi. Bu, adayın yanıtını incelemeye eklediğini gösterir; otomatik doldurma skorunu değiştirmez. Özellik yukarıdaki korunan önizleme sürümünde yer almıyor.

**Güvenilirlik kontrolleri.** Entegre sürümde yerel tek kullanımlık PostgreSQL ile 294 web testi, oturumlu HTTP akışı ve mobil tarayıcı kontrolü geçti; dış servisler bu yerel testlerde taklit edildi. Kampanya testinde kesilen yanıt sonrası yeniden deneme ikinci bir iptal kaydı oluşturmadı. Yerel k6 denemesinde üç sanal kullanıcıyla 45/45 kontrol geçti; toplam HTTP p95 **255,51 ms** idi. Bu değer üretim kapasitesi, ağ gecikmesi veya model yanıt süresi değildir.

## 4. Sonuç ve sonraki adımlar

Prototip, ilan arama ile onaylı başvuru ve kampanya incelemesini tek bir oturumda birleştiriyor. Başvuru deneyinde elde edilen %42,31 oran, bir üretim otomasyonu iddiası için yeterli değildir. Ayrıca CV dosyası, çalışma izni ve sözleşme seçimi gibi alanlarda eksik bilgiyi modelin tahmin etmesi doğru bir iyileştirme sayılmaz.

Sonraki değerlendirme, daha kapsamlı bağımsız ilan etiketleriyle dört Q1 yöntemini aynı protokolde karşılaştırmayı, 12 Q2 vakasını tahminlerden önce dondurmayı ve Q3’te onaylanabilir profil alanlarını kullanıcı kararı gerektiren alanlardan ayrı ölçmeyi hedefler. Kontrollü gerçek e-posta teslimi, sağlayıcı geri bildirimi, beş dakika içinde takip iptali ve dinamik form doğrulama ayrı kabul testleri gerektirir. Bunlar gösterilmeden üretim etiketi kullanılmamalıdır.

## 5. Yeniden üretim

[Doğrulama kaydındaki komut](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence) sabit Q1 sonuçlarını, Q2 kontrollerini ve Q3 statik tekrarını ayrı dosyalara çıkarır. Çıktılarda kaynak revizyonu ve SHA-256 manifesti bulunur. Bu koşu dış model, işveren formu, e-posta veya barındırılan veritabanına çağrı yapmaz.
