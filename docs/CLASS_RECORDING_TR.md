# Karera: 10 dakikalık demo kaydı

Kayda başlamadan önce [denenmiş korunan önizlemeyi](https://karera-auth-staging-igi5hlpsn-phishbusts-projects.vercel.app/account/assistant) ve [çevrimdışı alternatifi](CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable) açık tut. Sentetik hesapla oturum açmayı kayıt dışında tamamla. Kişisel CV, parola, anahtar, test oturumu, kayıt kimliği ve gerçek kişilerin iletişim bilgilerini gösterme. Bu metin çekim akışıdır; video henüz kaydedilmedi.

| Süre | Ekran ve anlatım |
| --- | --- |
| 0:00–0:50 | **Problem.** “Bir kariyer asistanı, kaynağı olmayan bir yanıtı doldurduğunda zaman kazandırmak yerine yeni risk oluşturur. Karera’nın amacı, hazırlığı otomatikleştirip son kararı kullanıcıya bırakmak.” |
| 0:50–2:30 | **Sohbet.** Bir kez `Find remote data engineer or data analyst jobs` yaz. İki seçim görünürse Data Engineer’ı seç ve remote filtresini göster. İş ilanı gelmezse “Arama dar; uygulama ilgisiz bir ilanı eşleşme diye göstermedi” de. Model etiketi yalnızca gerçekten görünüyorsa bu adımda model desteğinden söz et. |
| 2:30–4:20 | **Başvuru incelemesi.** Denenmiş canlı ilan erişilebiliyorsa `Prepare application for Greenhouse job 8770702002` komutuyla incelemeyi aç. Zorunlu alan ve boş bırakılan yanıtı göster. Açılmıyorsa [çevrimdışı replay](CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable) göster. “Bu, işveren formunun Karera içindeki inceleme kopyası; başvuru gönderilmiyor.” |
| 4:20–6:00 | **Kampanya.** Kampanya kuru çalıştırmasında yalnızca hazır sentetik alıcıyı seç, kaynak ve taslağı göster, bir kez onayla ve yenile. “Aynı kayıt korundu; gösterildiği gibi e-posta ve zamanlanmış iş sayısı sıfır.” Sorun olursa çevrimdışı sonucu, canlı olmayan bir test olarak göster. |
| 6:00–8:40 | **Sonuçlar.** [Rapor tablosunu](CLASS_REPORT_TR.md#3-değerlendirme-yöntemi-ve-bulgular) aç. Q1: sabit sorular bu deneyde daha iyi; dört yöntem tamamlanmadı. Q2: iki desteklenen konu; 12 vaka henüz değerlendirilmedi. Q3: **130 tespit → 55 tam eşleşme → 75 inceleme**. %42,31’i %85 hedefiyle kıyasla. |
| 8:40–10:00 | **Kapanış.** “Çalışan sonuç bir hazırlık ve inceleme prototipi. Bir sonraki ölçüm dinamik formları, daha geniş kaynak testini ve kontrollü teslimi ayrı ayrı sınayacak.” Gerekirse [yeniden üretim komutunu](RELEASE_EVIDENCE.md#reproduce-the-offline-evidence) ekranda bırak. |

Çekimden sonra kaydın başında hangi sürümün kullanıldığını, canlı gösterim yerine nerede çevrimdışı replay kullanıldığını ve görünen sayıları kontrol et. Sonucu beklenen değerle değiştirme; varsa farklılığı sözlü olarak açıklayıp kanıt dosyasına not düş.
