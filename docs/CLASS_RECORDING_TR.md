# Karera: sınıf provası ve demo kaydı

Kayda başlamadan önce [prova matrisini](CLASS_REHEARSAL_MATRIX_TR.md), seçilen demo ortamını ve [çevrimdışı alternatifi](CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable) hazır tut. Sentetik hesapla oturum açmayı kayıt dışında tamamla. Gerçek CV, parola, anahtar, oturum bilgisi, kayıt kimliği ve gerçek kişilerin iletişim bilgilerini gösterme. Bu metin çekim akışıdır; video kaydı değildir. [`7c0b4c5` üzerindeki geçmiş prova](RELEASE_EVIDENCE.md#integrated-classroom-release-gate) yalnızca o sürümün kanıtıdır. Aday onayı ve sohbet içi Greenhouse incelemesini, seçilen sürümde ayrıca sınamadan canlı özellik olarak sunma.

## Üç dakikalık sınıf provası

Bu kısa akış, önerideki 10–15 dakikalık final sunumunun ve canlı gösterimin yerine geçmez. Önce `git rev-parse HEAD` ile kullanacağın sürümü kaydet. [`ad65021`](https://github.com/yesdopepe/karera/commit/ad6502123c818c83e8f23c87b2db2ed9601c9027) temiz checkout'ında sabit bağımlılıklar yerel önbellekten kuruldu; [çevrimdışı komutlar](CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable) 33 + 1 test geçti. Bu sonuç barındırılan ya da oturumlu tarayıcı provası değil. Vercel kotası nedeniyle korunan Preview doğrulanmadıysa, canlı diye sunma.

Yalnızca seçilen sürüm, hesap ve ilanla önceden sınadığın adımları göster. Sentetik bir CV ile **Attach CV → izin verilen metin parçasını incele → desteklenen bilgiyi onayla → seçilen ilanı incele** akışını prova et. CV yükleme veya model adımı çalışmazsa [çevrimdışı tekrar](CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable) ya da [yayımlanan pilot sonucu](APPLICATION_AGENT.md) göster ve ekranda hangisi olduğunu belirt.

| Süre | Ekranda yap | Söyle |
| --- | --- | --- |
| 0:00–0:15 | Asistanı aç. Ekrana **Yerel demo · sentetik veri · seçilen SHA** yaz (SHA yerine yukarıda kaydettiğin sürümü koy). | “Karera iş aramayı ve başvuru hazırlığını bir araya getiriyor. Son karar adayda; bu demoda dışarıya hiçbir başvuru veya e-posta göndermiyorum.” |
| 0:15–1:05 | Asistanın yazma alanında **Attach CV** ile sentetik dosyayı seç. Bu sürümde sınandıysa, işlenecek metin parçasını ve onayladığın bir profil bilgisini göster. | “Karera seçtiğim metinden profil bilgisi öneriyor. Başvuru taslağına geçmeden önce hangi bilginin kullanılacağını ben seçiyorum.” |
| 1:05–1:55 | Provası yapılmış ilanı incele; taslak iznini ve dayanağını göster. Aynı sürümde sınandıysa bir desteklenen yanıtı ve yanıtsız bırakılan bir soruyu göster. Aksi hâlde pilot tablosuna dön. | “Model, dayanağı bulunan yanıtı hazırlıyor. Bilgi eksikse Karera adaydan yanıt istiyor. İşveren formuna hiçbir şey yazılmıyor veya gönderilmiyor.” |
| 1:55–2:25 | **İsteğe bağlı:** Provası hazırsa ikas kaynak parçasını, taslağı ve **Approve dry run** sonrası **1 saved receipt · 0 emails sent** satırını göster. Hazır değilse başvuru incelemesi ekranında kal. | “Burada kaynağa dayanan taslağı inceliyorum. Bu yalnızca bir kuru çalışma kaydı; doğrulanmış alıcı veya gerçek e-posta teslimi değil.” |
| 2:25–3:00 | [Canlı model pilotunu](APPLICATION_AGENT.md) göster. | “Tek bir sentetik adayla, üç model yaklaşımı da kanıtlı dört soruyu doğru yanıtladı ve kanıtsız dört soruyu boş bıraktı. Bu pilot, Karera’nın doğrulukta üstün olduğunu ya da işveren formunu tamamladığını göstermiyor. Gösterdiğimiz fark, yanıtın hangi onaylı bilgiye dayandığını görebilmek.” |

Sentetik dosya okunmazsa **Answer manually** ile devam et ve dosya adımını **Koşulmadı** olarak işaretle. Prova sonunda yalnızca bu oturumda oluşturduğun sentetik tercihleri **Remove saved preferences** ile kaldır.

## On dakikalık ayrıntılı kayıt

| Süre | Ekran ve anlatım |
| --- | --- |
| 0:00–0:50 | **Problem.** “Bir kariyer asistanı, kaynağı olmayan bir yanıtı doldurduğunda zaman kazandırmak yerine yeni risk oluşturur. Karera’nın amacı, hazırlığı otomatikleştirip son kararı kullanıcıya bırakmak.” |
| 0:50–2:30 | **Sohbet.** Bir kez `Find remote data engineer or data analyst jobs` yaz. İki seçenek görünürse **Data engineer** seç ve uzaktan çalışma filtresini göster. Yanıta göre “Erişilen kaynaklarda eşleşme yok” ile “İlanlar kontrol edilemedi” ayrımını yap. Bazı kaynaklara erişilemediyse bunu da belirt. Model etiketi yalnızca gerçekten görünüyorsa bu adımda model desteğinden söz et. |
| 2:30–4:20 | **Başvuru incelemesi.** **Applications** sayfasına açık bir Greenhouse veya Lever ilanının bağlantısını yapıştır ve **Prepare application** seç. Doldurulan yanıtları, kaynaklarını, eksik zorunlu soruları ve formun resmini göster. “Karera tahmin etmek yerine adaya soruyor. Onay olmadan hiçbir şey gönderilmiyor.” Kayıtta gerçek bir başvuru gönderme. İlan açılmıyorsa [çevrimdışı replay](CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable) göster. |
| 4:20–5:00 | **Kaynak → taslak.** Korunan Karera çalışma alanında **Outreach** bölümünden ikas için resmî kaynak incelemesini aç. Kaynağı ve desteklenen taslağı göster. Docker seçilirse yalnızca kaynak ve kariyer bağlantısını göster; bu akış taslak oluşturmaz. Kaynak erişilemezse [çevrimdışı testi](../apps/web/server/outreach/research.test.ts) göster. Bu adımda e-posta gönderilmez. |
| 5:00–6:00 | **Taslak incelemesi.** Kaynak kontrolünden sonra bir taslağı incelemeye kaydet ve kanıt parçalarını aç. Hazır değilse [çevrimdışı onay testini](https://github.com/yesdopepe/karera/blob/8d871f5/evaluation/outreach/pilot.integration.test.ts) göster. Canlı e-posta teslimi ve kampanyalar bağlı değil. |
| 6:00–8:40 | **Sonuçlar.** [Rapor tablosunu](CLASS_REPORT_TR.md#3-değerlendirme-yöntemi-ve-bulgular) ve [canlı pilotu](APPLICATION_AGENT.md) aç. Q1 ve Q2’yi ayrı pilotlar olarak özetle. Q3’ün model pilotunda üç yaklaşım da dört kanıtlı soruda doğru sonuç verdi ve dört kanıtsız soruyu yanıtlamadı. Arşivlenmiş zorunlu alan tekrarı ayrı bir ölçümdür; model doğruluğu veya canlı form tamamlama sonucu değildir. |
| 8:40–10:00 | **Kapanış.** “Çalışan sonuç bir hazırlık ve inceleme prototipi. Bir sonraki ölçüm dinamik formları, daha geniş kaynak testini ve kontrollü teslimi ayrı ayrı sınayacak.” Gerekirse [yeniden üretim komutunu](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence) ekranda bırak. |

Çekimden sonra kaydın başında hangi sürümün kullanıldığını, canlı gösterim yerine nerede çevrimdışı replay kullanıldığını ve görünen sayıları kontrol et. Sonucu beklenen değerle değiştirme; varsa farklılığı sözlü olarak açıklayıp kanıt dosyasına not düş.
