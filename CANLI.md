# 1401 Campus: canlı sistem, tek sayfa

| | |
|---|---|
| **Canlı adres** | https://1401-campus.web.app (eski `playbook-1401.web.app` de aynı yayını açar) |
| **Kurulum yönergesi** | https://1401-campus.web.app/indir/ |
| **Kullanım raporu** | https://1401-campus.web.app/#/copsreport (ya da `/copsreport/`). Kahve Operasyonu'na gönderilen statik rapor sayfası; `public/copsreport/index.html`. Giriş istemez — **adresi bilen herkes açar.** Yeni rapor için bu dosya değiştirilip canlıya dağıtılır. |
| **Android uygulaması** | `apk/1401-campus-1.2.apk`: mesajla gönder. Canlı adresi açar. Herkese açık son sürüm: github.com/ksoybil-sketch/1401-campus-indir (releases/latest). |
| **iPhone** | Telefonu kabloyla bağla, `npm run iphone`. Ücretsiz Apple hesabında 7 günde bir yenilenir. |
| **Demo (deneme alanı)** | https://playbook-demo-1401.web.app |

## Her şey yerinde mi? Tek komut

```bash
npm run durum
```

Dört satırın hepsi ✓ ise canlı, demo, GitHub ve bu bilgisayar aynı koddadır.
Yayından sonra ya da içinin rahat etmesi gerektiğinde çalıştır.

## Neyin nerede durduğu

- **Kod ve içerik** (dersler, reçeteler, sorular, ekranlar, kurallar): GitHub'daki `master`. Demo ve canlı buradan dağıtılır. İkisi aynı kodu çalıştırır.
- **Kayıtlar** (mağazalar, baristalar, sınav sonuçları, bültenler, rozet ayarları): her ortamın kendi veritabanında. **Demoya girilen kayıt canlıya geçmez**, demo deneme alanıdır.
- Buradan iki kural çıkar:
  - Ders, reçete ya da soru değişecekse Claude'a söyle. Kodda değişir, iki ortama da aynı gider.
  - Gerçek mağaza, ekip, barista ya da bülten **yalnızca canlı panelde** girilir.

## Bir değişiklik canlıya nasıl çıkar

1. Claude'a ne istediğini söyle.
2. Değişiklik önce demoya gider. Orada dene.
3. "Canlıya al" de. Claude şu işleri yapar:
   - değişikliği `master`'a birleştirir;
   - canlıya dağıtır;
   - içerik değiştiyse canlı panelde **Akademi → Müfredatı güncelle**'yi çalıştırır.
4. `npm run durum` ile dört ✓'yi gör.

## Ekibe yeni yönetici eklemek

Panel → Genel bakış → Kahve Operasyonu ekibi → **Ekle**. Uygulama geçici bir şifre üretir ve e-posta göndermez.
Çıkan pencerede adres, e-posta ve geçici şifre bir kez gösterilir: **Kopyala** deyip kişiye WhatsApp'tan ilet.
Kişi ilk girişte kendi şifresini belirlemeden panele geçemez. Herkes şifresini sonra panelde anahtar simgesinden değiştirebilir.

Geçici şifre önceden kararlaştırıldıysa komutla da eklenir (şifreler sorulur, ekranda görünmez):

```bash
npm run yonetici-ekle -- --email ornek@1401coffee.com --ad "Ad Soyad" --rol director
```

Roller: `director` · `opsmanager` · `regional` · `marketing` · `board`. Betik önce ne yapacağını yazar ve onay ister.

**Pazarlama & Kreatif (`marketing`)** — 24.11.2026'da eklendi. Bülteni, mağaza taleplerini ve akademiyi
**okur**, hiçbirini değiştiremez (öneri de açamaz). Mağazaların **tabela / dış cephe**, **menü panosu /
görsel** ve **baskı / kampanya malzemesi** taleplerini görür, yanıtlar ve kapatır; arıza, servis, ekipman
ve personel talepleri bu birime düşmez. Hangi birimin hangi konuları göreceği panelde
**Yetkiler → Talep konuları**'ndan değiştirilir.

## Yedek

Spark planında otomatik yedek yok. **Haftada bir** al: panelde sol altta **Yedek al** (yalnızca geliştiricide görünür) dosyayı İndirilenler klasörüne indirir. Aynısı komutla da alınır (şifreni sorar, şifre ekranda görünmez):

```bash
npm run yedek
```

Dosya `yedekler/` klasörüne tarihli yazılır. Ayda bir OneDrive → `1401 Playbook Yedek` klasörüne kopyala.
Bir kayıt bozulursa Claude'a "şu kaydı yedekten geri getir" de: önce neyin değişeceğini gösterir, onayla yazar.

## İlerlemeyi sıfırlama

Kural değişince ya da deneme kullanımından sonra herkes sıfırdan başlasın istersen:
yeni APK gerekmez, ilerleme telefonda değil veritabanında durur. Komut önce ne
olacağını yazar, `--uygula` demeden hiçbir şey yazmaz:

```bash
npm run sifirla -- --canli
```

`--kapsam sinav` dersleri bırakır (yalnızca geçilen modüller ve sınav geçmişi gider),
`--sube` / `--barista` / `--atla` daraltır, `--acik-koru` o anda süren sınavı silmez.
Uygulanırken etkilenen her kayıt `yedekler/` içine yazılır; geri dönüş `npm run yedek
-- --geri-yukle <dosya> --koleksiyon progress --uygula`. Sınav geçmişi silinince o
haftanın sınav hakkı da yenilenir.

## Kullanım nasıl gidiyor?

**En kolay yol: panelde Kullanım raporu.** Sol menüde, yalnızca sende görünür.
Dönemi seç (7 / 14 / 30 / 90 gün), **Rapor al** de. Terminal ve şifre gerekmez.
Sayfa açılışında rapor üretilmez; düğmeye basınca canlı veriden çıkar ve ~600 belge
okur (günlük kotanın ~%1'i). Her rapordan sonra **kişi içermeyen özeti** kaydedilir;
bir sonraki rapor "önceki rapora göre" sütununu buradan doldurur ve 14 gün geçmişse
sayfa bunu hatırlatır. Veri yetersiz bölümler uydurmaz, neyi beklediklerini söyler.

Aynı raporun terminal sürümü (şifreni sorar, şifre ekranda görünmez):

```bash
npm run kullanim -- --gun 7
```

İki ek kip giriş istemez, yerel dosyaları okur:

```bash
npm run kullanim -- --trend
```

```bash
npm run kullanim -- --yedek-farki yedekler/<eski>.json yedekler/<yeni>.json
```

Rapor `kullanim-raporlari/` klasörüne tarihli yazılır. Claude'a "durum nedir?" de;
komutu terminal sekmesinde başlatır ve raporu özetler. Hangi sorunun bugünkü
veriyle yanıtlanabildiği: [docs/KULLANIM-VERISI.md](docs/KULLANIM-VERISI.md).
Neler yapılabileceği: [docs/KULLANIM-ONERILER.md](docs/KULLANIM-ONERILER.md).

## Hata ve öneriler

- Uygulamadaki geri bildirimler ve otomatik hata kayıtları panelde **Geri bildirim** ekranında. Hatalar sekmesini yalnızca sen görürsün.
- Günlük ya da haftalık rapor için:

```bash
npm run geri-bildirim -- --gun 1
```

Raporu Claude'a ver: "bu raporun açık hatalarını düzelt".

## İki hafta veri topluyoruz (17.11 → 1.12.2026)

Kullanım ölçümleri hazır ama **canlıya alınmadı**: önce iki hafta gerçek veri
biriksin. Bu sürede haftada bir `npm run kullanim -- --gun 7` (ya da Claude'a
"durum nedir?"). Raporlar birikince `npm run kullanim -- --trend` gidişatı
gösterir.

17.11.2026'da 1.5.0 canlıya çıktı; **ekran/reçete sayacı ve hız ölçümü de
artık veri topluyor.** Ayrıntı: [docs/KULLANIM-ONERILER.md](docs/KULLANIM-ONERILER.md).

## İlk hafta (16-23.11.2026)

- [ ] Her gün `npm run geri-bildirim -- --gun 1` raporunu Claude'a ver.
- [ ] Hafta ortasında ve sonunda Claude'a "durum nedir?" de (`npm run kullanim`).
- [ ] Günlük okuma kotasına bak (`npm run durum` çıktısının sonundaki bağlantı). 50.000'in yarısını geçerse Claude'a söyle.
- [ ] Haftanın sonunda ilk `npm run yedek`.

## Açık kalanlar (16.11.2026)

- [ ] **Beyaz liste:** Şirket postası Firebase'in e-postalarını düşürüyor. Bilgi işlem / barındırma firmasından `noreply@playbook-1401.firebaseapp.com` adresini beyaz listeye almasını iste. Sonra kendi şirket adresinle giriş ekranında "Şifremi unuttum" de; e-posta gelirse işaretle. O zamana kadar "Şifremi unuttum" şirket adreslerinde çalışmayabilir; şifresini unutan yönetici olursa Claude'a söyle.

- [ ] **Yapay zekâ anahtarı:** API masrafı için önce Yönetim Kurulu onayı alınacak. Onaydan sonra canlı panelde Akademi → Yapay zekâ; anahtarı yalnızca sen girersin. O zamana kadar "Dosyadan ders" yapay zekâsız okur.
- [ ] **Gerçek mağazalar ve ekip:** liste hazır olunca canlı panelden eklenecek. Şu an canlıda yalnızca Moda Cadde ve 1 barista var.
- [ ] **Telefonla son kontrol:** gerçek mağaza telefonunda eşleştirme, barista PIN'i, bir ders, bir sınav.
- [ ] **E-posta konusu ve gönderen adı:** Firebase bu projede şablon düzenlemeyi kapatmış; e-postalardaki ad proje adından ("1401 Campus") gelir.

Ayrıntılı tarihçe: [YAYIN-GUNU.md](docs/YAYIN-GUNU.md).
