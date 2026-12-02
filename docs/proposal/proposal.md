# Yapay Zeka ve Veri Mühendisliği Tasarımı Dersi Öneri Formu

**Öğrenci No ve İsim:** 230291603 - Yamen Kashkash

## Öneri Başlığı

**Sohbet Tabanlı Kariyer Ajanı: Beklenen Bilgi Kazancı ile Aktif Tercih Öğrenme, Kanıta Dayalı Soğuk E-posta Kampanyaları ve Başvuru Otomasyonu**

## Özet

Teknoloji alanında iş arama; ilan eleme, şirket araştırma, kişi bulma, e-posta, başvuru ve takip gibi kopuk işlerden oluşur. Bu projede bu akışları tek sohbet arayüzünde birleştiren ve kullanıcı tercihlerini aktif olarak öğrenen bir kariyer ajanı geliştirilecektir. Ajan, LLM'in ürettiği yapılandırılmış aday sorular arasından beklenen bilgi kazancı en yüksek olanı seçerek tercih modelini ve kısa listeyi güncelleyecektir.

Şirket ve kişi araştırmasından elde edilen kanıtlara dayalı soğuk e-postalar v1.0 kapsamında Gmail üzerinden gönderilecek; takip özelliği kapatılabilecek veya sayı ve gecikme süreleri özelleştirilebilecek, yanıt/geri dönmede bekleyen takipler iptal edilecektir. Başvuru otomasyonu Greenhouse ve Lever adaptörleriyle sınırlandırılacak ve kullanıcı onayı olmadan gönderim yapılmayacaktır.

Araştırma katkısı, beklenen bilgi kazancına dayalı soru seçiminin sabit form ve LLM-tabanlı soru seçimine göre tercih öğrenme verimliliğini tekrarlanabilir çevrimdışı benchmark üzerinde öğrenme eğrileriyle ölçmektir.

## Anahtar Kelimeler

LLM ajanları, aktif tercih öğrenme, beklenen bilgi kazancı, kanıta dayalı metin üretimi, iş akışı otomasyonu

## Proje Sonucunda Elde Edilecek Nitel ve Nicel Çıktılar

### Nitel
- **N1.** Kullanıcı doğal dilde etkileşir; sistem tercihlerini aktif öğrenir ve her önerinin dayandığı tercih sinyallerini gösterir.
- **N2.** Kaynakları izlenebilir soğuk e-postalar tekil/kampanya onayıyla gönderilir; takip kapatılabilir veya sayı/zamanlama özelleştirilebilir, yanıt alındığında bekleyen takipler durur.
- **N3.** Başvuru formları ajan tarafından doldurulur; gönderim öncesi kullanıcı onayı alınır ve süreç tek panoda izlenir.

### Nicel
- **Q1.** 50 sentetik tercih profilinde önerilen yöntem 1-10 tur öğrenme eğrisi alanında en az bir güçlü baseline'ı geçsin; 10. tur ortalama ikili doğruluk >= 0.75 olsun.
- **Q2.** 12 şirket-rol vakasında doğrulanabilir e-posta iddialarının >= %90'ı kaynakla desteklensin; >= 10 vakada uygun kişi/kanal ilk önerilerde yer alsın; çift ilk gönderim 0 olsun.
- **Q3.** Greenhouse ve Lever'de >= 15 kuru çalıştırma formunda zorunlu alan doğruluğu >= %85 olsun; yanıt sonrası takip iptali < 5 dk ve bilinmeyen alanda otomatik gönderim 0 olsun.

## Genel Çerçeve

### Problem ve kullanıcı
Teknoloji alanında iş arama; ilan siteleri, şirket sayfaları, e-posta bulucular, e-posta istemcileri ve takip tablolarına dağılmış tekrarlı bir süreçtir. İlan başlığı rolün gerçek teknik kapsamını çoğu zaman açıklamaz. Bu nedenle yalnızca özgeçmiş benzerliği; çalışma biçimi, görev, kıdem, konum ve şirket türü gibi tercihleri yeterince temsil etmeyebilir. Hedef kullanıcılar yeni mezunlar, junior-mid geliştiriciler ve kariyer değiştirenlerdir.

### Mevcut çözümler ve fark
Simplify gibi araçlar ilan önerisi ve form doldurma sunarken [1], soğuk e-posta araçları kampanya ve takip otomasyonu sağlamaktadır. Bu proje üç iş akışını tek ajan altında birleştirirken tercih toplama sürecini ölçülebilir bir aktif öğrenme problemi olarak ele alır; v1.0 entegrasyonları Gmail ile Greenhouse/Lever üzerinde sınırlandırılır.

### Araştırma sorusu
LLM, hangi tercih boyutlarını sınadığı ve olası yanıtların modele nasıl yansıyacağı belirtilmiş 6-8 yapılandırılmış aday soru üretir. Bayesçi tercih modeli adayların beklenen bilgi kazancını hesaplar ve en bilgilendirici sorguyu seçer. Kullanıcının doğal dil yanıtı LLM ile yapılandırılmış kanıta dönüştürülür ve ağırlıklar güncellenir. Hipotez, aynı etkileşim bütçesinde bu karma yöntemin sabit form ve yalnızca LLM-tabanlı soru seçimine göre daha hızlı doğru sıralama üretmesidir.

### Kanıta dayalı üretim ve kanallar
Her e-posta iddiası şirketin resmi içeriğine veya kullanıcının onayladığı özgeçmiş/portföy kaydına bağlanacak; desteklenmeyen ifadeler gönderimden önce çıkarılacaktır. İlanlar Greenhouse ve Lever erişilebilir ilan uç noktalarından alınacaktır. Kişi keşfinde önce şirket sayfaları, ardından Hunter benzeri bir e-posta bulucu kullanılacak; her adres için kaynak, güven skoru ve doğrulama sonucu gösterilecektir. Referans e-posta uygulaması Gmail olacaktır. Etkili eylemler insan onayı olmadan tamamlanmayacaktır.

## Yöntem

### Mimari ve teknoloji yığını
Next.js + tRPC, Drizzle/PostgreSQL/pgvector, Better Auth, LangGraph.js ve LLM inference kullanılacaktır. OpenAPI/Swagger dokümantasyonu trpc-to-openapi ile üretilecektir. Gönderim, takip ve tarayıcı görevleri PostgreSQL üzerinde pg-boss ile tek Node işçisinde yürütülecek; tercih modeli ayrı FastAPI servisidir. v1.0 e-posta sağlayıcısı Gmail API, başvuru otomasyonu Greenhouse/Lever Playwright adaptörleridir. Docker Compose, Vitest ve k6 kullanılacaktır.

### Ajan döngüsü
LangGraph.js ajanı okuma araçlarını doğrudan çalıştırır; e-posta, kampanya ve başvuru gibi etkili araçlarda yürütme öncesi durur. Kullanıcı onaylar, düzenler veya reddeder; iş akışı durumu kalıcıdır.

### Veri hazırlama
Kaynak alan adı, ilan kimliği, URL, alım zamanı ve içerik parmak izi saklanır; değişen içerik sürümlenir. LLM çalışma biçimi, görev, kıdem, konum ve dil koşullarını JSON şemasına çıkarır; alan doğruluğu 20-30 elle kontrol edilen ilanda ölçülür.

### Aktif tercih öğrenme
Bayesçi lojistik model çalışma biçimi, görev, kıdem, konum ve şirket türü ağırlıklarını tutar. LLM her tur 6-8 yapılandırılmış aday sorgu üretir; her sorgu hedeflediği tercih boyutlarını ve yanıtların modele etkisini içerir. Beklenen bilgi kazancı sonsal örneklerden hesaplanır; serbest yanıt yapılandırılmış güncellemeye çevrilir ve kazanç eşik altına düştüğünde durma önerilir.

### Deney düzeni
İnsan katılımcıya bağlı olmayan tekrarlanabilir benchmarkta, ağırlıkları bilinen 50 sentetik tercih profili sabit gerçek ilan havuzunda gizli çift tercihleri üretir. Dört yöntem karşılaştırılır:
1. statik/CV tabanı;
2. sabit form;
3. LLM'in kendi soru seçimi;
4. yapılandırılmış LLM + beklenen bilgi kazancı.

1-10 tur ikili doğruluk ve öğrenme eğrisi alanı raporlanır; farklı rastgele tohumlarla %95 güven aralığı hesaplanır.

### Soğuk e-posta ve kampanya
Şirket sayfaları ve e-posta bulucu sonuçları birleştirilir; doğrulanmamış adrese gönderim yapılmaz. Taslak, şirket kanıtı ve onaylı portföy verisine dayanır. Gmail gönderimi tekil/kampanya onayıyla yapılır; takip kapatılabilir veya sayı/gecikme özelleştirilebilir, yanıt/geri dönmede bekleyen görevler iptal edilir.

### Başvuru otomasyonu
Greenhouse ve Lever için deterministik Playwright adaptörleri kullanılacaktır. LLM yalnızca profil alanlarını formla eşler ve açık sorulara onaylı veriden taslak üretir. Alan doğruluğu kuru çalıştırmada ölçülür; önizleme onayı olmadan gönderim yapılmaz, CAPTCHA/oturum açma/tanınmayan alanda kontrol kullanıcıya devredilir.

## İş Planı

- **İP1 - Ar-Ge (1-3. haftalar):** kapsam, araç listesi, hata akışları, benchmark şeması; Figma/ER/veri sözlüğü/entegrasyon sözleşmeleri; sabit ilan havuzu, 50 sentetik profil, baseline'lar.
- **İP2 - Lokal geliştirme (4-7. haftalar):** Next.js+tRPC, migration/auth/OpenAPI; sohbet + tercih servisi + deney akışı; araştırma/e-posta/Gmail/pg-boss; Greenhouse/Lever adaptörleri ve uçtan uca v1.0.
- **İP3 - Canlıya alma (8. hafta):** Docker Compose, uygulama, işçi, tercih servisi, PostgreSQL, OAuth test modu, maskeli loglar, health check, retry, backup/restore.
- **İP4 - Teslim ve test (9-10. haftalar):** benchmark, ATS dry run, k6, fault injection, prompt-injection/SSRF kontrolleri, rapor, kılavuz, demo video, v1.0 etiketi.

## İsterler

- **R1 Aday profili.** CV'den çıkarılan beceriler kullanıcı onayıyla kaydedilir; kesin koşullar ve açık rıza tutulur, kullanıcı verisi silinebilir ve başka kullanıcı kayıtlarına erişim engellenir.
- **R2 Sohbet ajanı.** Çağırdığı araçları, kullandığı kaynakları ve hata durumlarını görünür kılar; konuşma ve iş akışı durumu kalıcıdır, etkili eylemler onay bekler.
- **R3 Tercih öğrenme.** Aday sorgular yapılandırılmış tercih boyutlarına bağlıdır; kısa liste her yanıttan sonra güncellenir, bilgi kazancı eşik altına düştüğünde durma önerilir ve önerilerin gerekçesi gösterilir.
- **R4 İlan deposu.** Kaynak, ilan kimliği, alım zamanı ve içerik parmak izi tutulur; veri alımı idempotenttir, değişiklikler sürümlenir ve aynı ilan yinelenmez.
- **R5 Kişi ve kanal.** Her adres için kaynak, güven skoru ve doğrulama sonucu gösterilir; doğrulanmamış adrese gönderim yapılmaz ve seçim gerekçesi izlenebilir kalır.
- **R6 E-posta ve kampanya.** Tekil/kampanya onayı, günlük sınır ve açılıp kapatılabilen yapılandırılabilir takip desteklenir; takip sayısı ve gecikmeleri özelleştirilebilir, yanıt/geri dönmede bekleyen görevler iptal edilir ve çift ilk gönderim engellenir.
- **R7 Başvuru.** Greenhouse/Lever kuru çalışma ve kontrollü gönderimi destekler; zorunlu alanlar doğrulanır, önizleme onayı olmadan gönderim yapılmaz, CAPTCHA/oturum açma veya bilinmeyen alanda kontrol kullanıcıya devredilir.
- **R8 Güvenlik ve log.** Dış metin sistem talimatı sayılmaz; iç ağ hedefleri engellenir, OAuth belirteçleri ve sırlar korunur, hassas log alanları maskelenir ve güvenlik kontrolleri test senaryolarıyla doğrulanır.

## Erken doğrulama demosu - 3 Aralık

Ajan hedef şirketi ve kişileri kaynaklarıyla çıkarır, kanıta dayalı e-posta taslağı üretir ve kullanıcı onayından sonra kontrollü test adresine Gmail ile gönderir.

## Referanslar

1. Simplify. Job Search, Auto Apply and Hiring.
2. Wang et al. (2024). Multilingual E5 Text Embeddings.
3. Li, Tamkin, Goodman, Andreas (2025). Eliciting Human Preferences with Language Models. ICLR 2025.
4. Houlsby et al. (2011). Bayesian Active Learning for Classification and Preference Learning.
5. Gao et al. (2023). Enabling Large Language Models to Generate Text with Citations.
6. Greenhouse Job Board API; Lever Postings API.
7. Google. Gmail API OAuth Scopes.
8. LangChain. LangGraph.js Interrupts.
9. trpc-to-openapi.
10. pg-boss.

## Course schedule

- Week 0: topic + proposal
- Week 1: diagrams + issues
- Week 2: clickable Figma prototype + ER/schema/data dictionary/stack table
- Week 3: data + AI baseline demo
- Week 4: backend skeleton
- Week 5: frontend + interim demo
- Week 6: AI integration
- Week 7: MVP demo
- Week 8: deploy
- Week 9: stress test + security
- Week 10: final report, guide, video, v1.0 tag, presentation, live demo
