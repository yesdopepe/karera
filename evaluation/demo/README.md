# Ders demosu: sürüm ve kanıt kaydı (#15)

Bu çevrimdışı kontrol, [ders provası tablosuna](../../docs/CLASS_REHEARSAL_MATRIX_TR.md)
hangi gösterim biçiminin yazılabileceğini belirler. Bir sürümü test etmez,
dağıtmaz veya v1.0 olarak onaylamaz. Sonuç, aşağıdaki gözlemleri yapan
kişinin tuttuğu kaydın tutarlılığıdır.

## Gösterimden önce

1. **Sürümü sabitleyin.** Seçilen kodun tam commit SHA'sını alın.
   `mainCi.pass` yalnızca aynı SHA için başarılı main CI gözlemi varsa yazılır.
   CI sonucu, korunan Preview'da oturum açıldığının veya Supabase'e
   migration uygulandığının kanıtı değildir.
2. **Canlı ve çevrimdışı kanıtı ayırın.** `previewBuild` için Vercel'de
   SHA, dağıtım kimliği, durum ve hedefi kontrol edin. Kota beklemesini
   `quota-blocked` veya gözlem yoksa `null` ile kaydedin; eski bir
   `READY` dağıtımın SHA'sını yeni sürüm diye yazmayın.
   `previewSession.pass` için [korunan Preview provasında](../../docs/PREVIEW_REHEARSAL.md)
   aynı dağıtımda sentetik hesapla giriş, asistan, yenileme, çıkış ve
   yeniden giriş yönlendirmesini gözlemleyin. `stableAliasConfirmed`
   ancak korunan dal adresinin prova öncesi ve sonrası aynı dağıtıma
   işaret ettiği doğrulanırsa `true` olur.
3. **Yedeği hazırlayın.** [Çevrimdışı tekrar](../../docs/CLASS_DEMO_RUNBOOK.md#if-preview-or-the-posting-is-unavailable)
   seçilen SHA'da geçtiyse `offlineReplay.pass` yazın. Yalnız test çıktısı
   gösteriyorsanız bunu çevrimdışı tekrar olarak etiketleyin; tarayıcı,
   canlı ilan veya model kanıtı saymayın. Bütün gösterim senaryosu gerçek
   e-posta ve işveren başvurusu göndermiyorsa `reviewOnly` değerini
   `true` yapın. Prova bu sınırı aşarsa durun; rapora başarı yazmayın.

Her gözlemin UTC saatini ve redakte edilmiş bağlantısını/çıktısını prova
tablosuna ayrıca kaydedin. Bu JSON'a profil, CV, e-posta adresi, anahtar,
çerez, ham günlük veya ölçüm eklemeyin. Gözlemi olmayan alanlar `null`
kalabilir; `mainCi`, `previewSession` ve `offlineReplay` için bildirilen
durumlar `pass`, `fail` ve `not-run` olabilir.

## Çalıştırma (Node 22, kurulum gerekmez)

```sh
node --test evaluation/demo/rehearsal-check.test.mjs
node evaluation/demo/rehearsal-check.mjs evaluation/demo/specimen.json aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
```

`specimen.json` sentetiktir; hiçbir CI, dağıtım veya gerçek prova sonucu
içermez. Bir kopyasındaki verileri gözlemlerle değiştirin ve ikinci argüman
olarak JSON'dan değil, incelenen checkout'tan aldığınız tam SHA'yı verin.
Sonuç saklanabilir: `protected-preview` ve `offline-replay-only` çıkış
kodu 0, `hold` 1, geçersiz/sürümü eşleşmeyen kayıt 2 verir. `hold`
durumunda yeni koşu olmadan canlı veya çevrimdışı prova başarıyla
tamamlandı demeyin.

## Teslim kapsamı

Bu kontrol Q1–Q3 skorlarını, teslim ve takip iptal sürelerini veya
güvenlik/k6 kapsamını hesaplamaz. Onları sadece
[doğrulama kaydındaki](../../docs/RELEASE_EVIDENCE.md#evaluation-readout)
deney ve sürümleriyle raporlayın. Özellikle Q1 eğri alanını 10. tur
doğruluğu, Q2 kuru çalışmasını teslim başarısı, Q3 **55/130** statik
sonucunu **%85** hedefi yerine yazmayın. Kayıt, rapor taslağını nihai
rapora ya da video çekim planını kaydedilmiş videoya dönüştürmez.
[Prova tablosundaki teslim kontrolünü](../../docs/CLASS_REHEARSAL_MATRIX_TR.md#4-teslim-kontrolü)
ayrıca doldurun; #15 ve v1.0 kararı için o kanıtlar hâlâ gerekir.
