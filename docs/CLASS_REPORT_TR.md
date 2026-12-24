# Karera: Onay kontrollü kariyer asistanı

Ders projesi raporu · Sürüm 1 · 24 Aralık 2026

[Proje önerisi](proposal/230291603_YamenKASHKASH.docx) · [Hedefler ve kanıtlar](REQUIREMENTS_TRACEABILITY.md) · [Çalıştırılan kontroller](RELEASE_EVIDENCE.md) · [Kullanıcı kılavuzu](USER_GUIDE_TR.md)

## Özet

Karera, iş arayan kişinin sohbet ederek kullandığı bir asistandır. Uygun ilanları bulur, başvuru formlarını doldurur ve şirketlere kaynağı gösterilebilen e-postalar yazar. Kullanıcı onaylamadan hiçbir şey gönderilmez.

Araştırma sorusu şuydu: Bir adayın tercihleri, iyi seçilmiş sorularla daha hızlı öğrenilebilir mi? 250 kurgusal kişiyle yapılan deneyde önerilen yöntem hedefleri sağladı. On soru sonunda iki ilandan hangisinin tercih edileceğini %97,8 doğrulukla bildi. Ancak iyi sıralanmış sabit bir soru listesine üstünlüğü çok küçüktür (öğrenme eğrisi altındaki alanda 0,004) ve dil modeli bu sonuca katkı sağlamadı.

Ürün baştan sona çalışıyor. Buna karşılık gerçek bir işverene başvuru gönderilmedi, sonuçların çoğu insan denetiminden geçmedi ve gerçek Gmail ile yalnızca bir kontrollü gönderim yapıldı; hata senaryoları Google’ın yerine geçen yerel bir sunucuyla sınandı.

## 1. Problem ve amaç

İş arayan kişi yüzlerce ilanı ayıklar, aynı bilgileri farklı formlara yeniden yazar ve her şirket için ayrı araştırma yapar. Bu işleri bir dil modeline bırakmanın iki riski vardır. Model, adayın yaşamadığı bir deneyimi yazabilir ya da kullanıcı fark etmeden dışarıya bir şey gönderebilir.

Karera bu yüzden üç kurala dayanır:

1. **Onay:** E-posta, kampanya ve başvuru, kullanıcı tam içeriği görüp onaylamadan gönderilmez.
2. **Kaynak:** Her iddia, şirketin kendi sayfasına ya da kullanıcının onayladığı bir bilgiye dayanır.
3. **Belirsizlikte durma:** CAPTCHA, giriş ekranı ya da tanınmayan bir alan çıkarsa iş kullanıcıya devredilir.

## 2. Mimari

```mermaid
flowchart LR
  P[Kullanıcı] <--> W[Web uygulaması<br/>Next.js, tRPC, sohbet ajanı]
  W <--> D[(PostgreSQL<br/>veri, sohbet durumu, iş kuyruğu)]
  W <--> S[Tercih servisi<br/>FastAPI]
  W --> L[Dil modeli<br/>Together AI]
  D <--> K[İşçi süreç<br/>pg-boss]
  K --> L
  K --> J[İlan panoları ve şirket sayfaları]
  K -->|onaydan sonra| G[Gmail]
  K -->|onaydan sonra| F[Greenhouse ve Lever formları]
```

- **Web uygulaması** sayfaları, API’yi ve LangGraph.js ile yazılmış sohbet ajanını içerir. Ajanın 25 aracı vardır; hiçbiri onay veremez, başvuru ya da e-posta gönderemez.
- **İşçi süreç** zaman alan işleri yapar: ilanları okur, şirket sayfalarını inceler, formları doldurur, onaylanan e-postaları gönderir.
- **Tercih servisi** sıradaki soruyu seçen Bayesçi modeli çalıştırır.
- **PostgreSQL** bütün veriyi, sohbetin durumunu ve iş kuyruğunu tutar. Böylece uygulama yeniden başlasa da işler kaldığı yerden sürer.

Öneride adı geçen pgvector kullanılmadı. Metin gömmeleri sıradan sütunlarda saklanır ve sunucuda karşılaştırılır. Ayrıntılar: [diyagramlar](diagrams/README.md) ve [veri sözlüğü](data-dictionary.md).

## 3. Yöntem

### 3.1 Tercih öğrenme

Dil modeli, ilanlara ve önceki yanıtlara bakarak altı ila sekiz soru önerir. Tercih servisi bu sorulardan en çok bilgi kazandırmasını beklediğini seçer. Kullanıcının yanıtı, çalışma biçimi, iş türü, düzey, bölge, kurum türü ve dil gibi boyutların ağırlıklarını günceller. İlan sıralaması her yanıttan sonra değişir ve her ilanın yanında gerekçesi yazar. Yeni sorunun katkısı azalınca Karera durmayı önerir.

### 3.2 Kaynağa dayalı e-posta

Karera şirketin herkese açık sayfalarını okur ve bir kopyasını saklar. Dil modeli bu sayfalardan bilgi çıkarırken her bilgi için alıntı vermek zorundadır. Alıntı sayfada yoksa ya da ikinci bir okuma bilgiyi desteklemiyorsa bilgi atılır. Yazılan taslaktaki her cümle aynı şekilde denetlenir. Desteklenmeyen cümle çıkarılır ve kullanıcıya gösterilir.

### 3.3 Onay ve gönderim

Kullanıcı onay verdiğinde, ekranda gördüğü içeriğin SHA-256 özeti saklanır. İşçi süreç göndermeden hemen önce özeti yeniden hesaplar; bir harf bile değişmişse işlem durur. Gönderimin sonucu belli değilse Karera ikinci kez denemez ve kullanıcıdan kontrol etmesini ister. Bu kural aynı kişiye iki kez yazılmasını önler.

### 3.4 Form doldurma

Greenhouse ve Lever formları, dil modelinin yönettiği bir tarayıcıyla değil, bu iki sistem için yazılmış sabit kodla doldurulur. Çalışma izni, hukuk, ücret ve kişisel bilgi soruları her zaman kullanıcıya bırakılır.

## 4. Sonuçlar

### 4.1 Q1: İyi seçilmiş sorular tercihleri daha hızlı öğretiyor mu?

[Protokol](../evaluation/q1/benchmark/PROTOCOL.md) puanlamadan önce yazıldı. 250 kurgusal kişi (5 tohum, her birinde 50 kişi), geliştirme sırasında kullanılmayan 97 gerçek ilanın çiftlerini en çok on soruyla sıraladı. Eğri altındaki alan, ilk sorulardan itibaren ne kadar hızlı öğrenildiğini gösterir.

| Yöntem | 10. tur doğruluğu (%95 GA) | Eğri altındaki alan (%95 GA) |
|---|---|---|
| Yalnızca CV bilgisi, soru yok | 0,635 (0,621–0,648) | 0,635 (0,621–0,648) |
| Sabit soru listesi | 0,977 (0,973–0,980) | 0,884 (0,880–0,887) |
| Soruyu dil modeli seçiyor | 0,978 (0,975–0,981) | 0,845 (0,842–0,849) |
| **Önerilen: model öneriyor, beklenen kazanç seçiyor** | **0,978 (0,974–0,980)** | **0,887 (0,884–0,891)** |
| Beklenen kazanç, hazır sorular, dil modeli yok | 0,984 (0,981–0,986) | 0,889 (0,886–0,893) |

![Yöntemlerin öğrenme eğrileri ve %95 güven aralıkları](../evaluation/q1/benchmark/results/learning-curves.svg)

Kaynak: [sonuç dosyası](../evaluation/q1/benchmark/results/results.json) ve [özet tablo](../evaluation/q1/benchmark/results/summary.csv).

Önerideki iki hedef de sağlandı: 10. turda doğruluk 0,75’in üstünde, alan ise en az bir güçlü yöntemden büyük. Sonucu doğru okumak için şunları da bilmek gerekir:

- **Sabit listeye üstünlük çok küçüktür:** fark 0,004 (%95 GA 0,002–0,005). 250 kişinin 108’inde önerilen yöntem daha kötü sonuç verdi.
- **Dil modeli katkı sağlamadı.** Aynı seçim kuralı hazır sorularla biraz daha iyi çalıştı. Asıl kazanç, sorunun modele seçtirilmemesinden geldi (alan farkı 0,042).
- **Önerideki biçimiyle bilgi kazancı ölçütü sabit listeyi geçemedi** (0,866). Üstteki sonuç, doğru sıralanan ilan çiftlerindeki beklenen artışı ölçüt alır. Bu ölçüt, protokolden önce ayrı bir geliştirme verisiyle seçildi.
- Deneyin öğrenme modeli, üründeki tercih servisinden ayrıdır. Ürün, bilgi kazancını bit cinsinden ölçer. **Bu sayılar ürünün başarısını doğrudan göstermez.**
- Kişiler kurgusaldır ve ilan etiketlerini iki dil modeli hazırladı. Öneride geçen E5 gömmeleri CV yönteminde kullanılmadı.

### 4.2 Q2: E-postalarda yazanlar doğru mu, doğru yere mi gidiyor?

Ürün, 12 gerçek şirket ve rolle çalıştırıldı ([sonuçlar](../evaluation/outreach/product/results.json)).

| Ölçü | Sonuç |
|---|---|
| Alıntısı saklanan sayfada bulunan bilgi | 156/156 |
| İkinci bir modelin desteklediği bilgi | 147/156 (%94,2) |
| İkinci bir modelin desteklediği taslak cümlesi | 21/21 |
| Beklenen kariyer sayfasının ilk üç öneride olması | 6/10 |
| **Bir insanın denetlediği bilgi** | **0** |

**Bu soru henüz yanıtlanmadı.** Öneri, iddiaların en az %90’ının desteklenmesini ve 12 vakanın en az 10’unda uygun kişi ya da kanalın önerilmesini ister. İki modelin aynı fikirde olması insan denetiminin yerini tutmaz. Kariyer sayfası sonucu da şimdilik hedefin altındadır.

### 4.3 Q3: Formlar doğru dolduruluyor mu?

Ürünün kodu, kaydedilmiş 20 gerçek formda (10 Greenhouse, 10 Lever) çalıştırıldı ([sonuçlar](../evaluation/q3/product/results.json)). Formlarda 215 zorunlu alan vardı.

| Ölçü | İlk çalışma | Aynı formlarda, düzeltmelerden sonra |
|---|---|---|
| Doğru işlenen zorunlu alan | 193/215 (%89,8) | 209/215 (%97,2) |
| Karera’nın yanıtlayabileceği alanlardan doldurulan | 99/121 (%81,8) | 115/121 (%95,0) |
| Eksik formdan yapılan gönderim | 0 | 0 |

İlk satırda, yalnızca adayın yanıtlayabileceği bir soruyu ona bırakmak da doğru sayılır. **%85 hedefi bu ölçüye göre aşıldı, ikinci ölçüye göre ilk çalışmada aşılamadı.** Düzeltmeler bu formlardan öğrenildiği için [son sütun](../evaluation/q3/product/results-after-fixes.json) bağımsız bir sonuç değildir. Beklenen yanıtları bir dil modeli hazırladı ve bir insan denetlemedi.

20 formun hepsinde CAPTCHA vardır. Karera bunu aşmaya çalışmaz; böyle bir formu kullanıcı tamamlar. **Gerçek bir işverene hiçbir başvuru gönderilmedi.**

### 4.4 Güvenilirlik

- **Kampanya:** [20 hata senaryosunun](../evaluation/campaign/results.json) hepsi geçti. Çöken işçi süreçlere ve kaybolan yanıtlara rağmen 46 kişinin hiçbirine ikinci bir ilk e-posta gitmedi. Yanıttan sonra takiplerin iptali en çok 59 saniye sürdü; hedef 5 dakikaydı. Testte Google’ın yerine yerel bir sunucu vardı.
- **İlan okuma:** [25 ilandaki 150 bilginin 148’i](../evaluation/extraction/README.md) etiketlerle aynıydı. Etiketleri kodu yazan yapay zekâ aracı hazırladı.
- **Sohbet:** [84 otomatik kontrolün 84’ü](../evaluation/agent/README.md) geçti. Yanıtlar okunduğunda ise 79 yanıtın 6’sında yanlış ya da yanıltıcı bir cümle bulundu.
- **Otomatik testler:** [Son kaydedilen çalışmada](RELEASE_EVIDENCE.md) 675 birim, 207 veritabanı ve 20 tarayıcı testi geçti.

Üretim derlemesi, 5.000 ilan ve aynı anda 8 kişiyle ölçüldü. 488 isteğin hiçbiri başarısız olmadı. İsteklerin %95'i şu sürelerden kısa sürdü: iş arama 260 ms, İşler sayfası 291 ms, Kampanyalar sayfası 129 ms. Ölçüm tek bir bilgisayarda yapıldı; internet üzerindeki bir sunucuyu temsil etmez.

- **Gerçek Gmail:** 24 Aralık 2026’da proje sahibinin iki kendi adresi arasında bir kez denendi. Onaylanan e-posta gelen kutusuna ulaştı. Yanıttan 18 saniye sonra bekleyen takip iptal edildi. Geri dönen e-posta gerçek Gmail ile denenmedi.

- **Sunucu:** Uygulama internette bir sunucuya kurulmadı. Bir bilgisayarda tek komutla (`pnpm start:all`), otomatik testlerde ise kapsayıcılarla (container) çalışıyor.
- **Ekran görüntüleri:** Ana ekranlar her değişiklikte, bilgisayar ve telefon boyutunda, kabul edilmiş resimlerle karşılaştırılıyor.

## 5. Etik ve gizlilik

- **Kontrol kullanıcıdadır.** Sohbete “evet” yazmak onay sayılmaz. Onay, tam içeriği gösteren sayfadaki düğmeyle verilir.
- **Uydurma deneyim yazılmaz.** Karera kullanıcı hakkında yalnızca onun onayladığı bilgileri kullanır.
- **Üçüncü kişilerin verisi sınırlıdır.** KVKK gereği yalnızca iş adresleri tutulur, kaynağı yazılır ve 90 gün sonra silinir. Her e-postada yeni e-posta istememe yolu vardır. Bunu isteyen kişiye yeniden yazılmaz.
- **Kullanıcı verisini indirebilir ve silebilir.** Silme bütün tabloları kapsar; bunu bir test denetler.
- **Dışarıdan gelen metne güvenilmez.** İlan ya da web sayfasındaki bir yazı Karera’ya talimat veremez. İç ağ adreslerine erişim engellidir. Bütün kurallar [güvenlik listesinde](SECURITY_CHECKLIST.md) testleriyle birlikte yer alır.
- **Dil modeli dış hizmettir.** Sohbet mesajları ve gereken bilgiler Together AI’a gider. Öneri, verileri model eğitiminde kullanmayan bir sağlayıcı ve hukuki danışmanlık öngörür. **Bu iki konuyu proje sahibinin doğrulaması gerekir.**
- **Deneylerde gerçek aday yoktur.** Bütün kişiler kurgusaldır. İşveren sayfaları yalnızca okundu; hiçbir canlı forma yazılmadı.

## 6. Sınırlar ve sonraki adımlar

1. Bir insan; ilan okumalarını, Q1 ilan etiketlerini, 12 Q2 vakasını ve Q3’ün beklenen yanıtlarını denetlemelidir.
2. Q3, daha önce görülmemiş formlarda yeniden ölçülmelidir.
3. Q1 gerçek adaylarla ve ürünün kendi tercih servisiyle denenmelidir.
4. Karera yalnızca Greenhouse ve Lever formlarını destekler.

## 7. Sonuç

Karera; ilan bulmayı, başvuru hazırlamayı ve şirketlere yazmayı onay kontrollü tek bir üründe birleştirdi. Araştırma tarafının en öğretici sonucu beklenenden sadedir: soruyu dil modeline seçtirmek yerine bir ölçütle seçmek işe yarar, ama iyi hazırlanmış sabit bir liste neredeyse aynı sonucu verir.

## 8. Yeniden üretim

Q1’in bütün sayıları, saklanan model yanıtlarından internet ve anahtar olmadan yaklaşık on dakikada yeniden hesaplanır (Python ve numpy gerekir):

```sh
python evaluation/q1/benchmark/run_benchmark.py --check
```

Diğer çevrimdışı ölçümler için [yayın kanıtları](RELEASE_EVIDENCE.md#repeat-the-offline-measurements) belgesine bakın.
