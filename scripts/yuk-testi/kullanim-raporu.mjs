/**
 * Panel kullanım raporu denetimi (src/lib/kullanimRaporu.ts).
 *
 *   node --experimental-transform-types --no-warnings --import ./lib/kayit.mjs kullanim-raporu.mjs
 *
 * Emülatör + tohum gerekir (zsh scripts/yuk-testi/sifirla.sh).
 * Uygulamanın gerçek modülünü çalıştırır; panelde çalışan kod budur.
 *
 * Beklenen:
 *   1. Rapor üretiliyor ve geliştirici hesabıyla bütün koleksiyonlar okunuyor.
 *   2. "Hareket" toplamı, türlerin toplamına eşit (tanım tutarlı).
 *   3. Mağaza satırlarındaki hareket toplamı, genel toplamı aşmıyor.
 *   4. Özet kaydedilebiliyor (firestore.rules → kullanimRaporlari).
 *   5. Kaydedilen özet geri okunuyor ve ikinci rapor onu "önceki" diye görüyor.
 *   6. Geliştiricinin kendi izi sayıma girmiyor.
 *   7. Veri yetersiz bölümler "bekliyor" diyor, uydurmuyor.
 */
import { readFileSync } from 'node:fs';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

const H = JSON.parse(readFileSync(new URL('./out/hesaplar.json', import.meta.url), 'utf8'));
const CUR = JSON.parse(readFileSync(new URL('../../src/generated/curriculum.json', import.meta.url), 'utf8'));

const SONUC = [];
const kontrol = (ad, beklenen, gercek) => {
  const ok = beklenen === gercek;
  SONUC.push({ ad, ok });
  console.log(`${ok ? 'GEÇTİ' : 'KALDI'} | ${ad} | beklenen=${beklenen} gerçek=${gercek}`);
};

const tag = 'rapor';
const fb = await import(`./lib/istemci-firebase.mjs?c=${tag}`);
const m = (p) => import(`../../src/${p}?c=${tag}`);
const rapor = await m('lib/kullanimRaporu.ts');
const content = (await m('store/content.ts')).useContent;

content.setState({ tracks: CUR.tracks, modules: CUR.modules, lessons: CUR.lessons });

/* --- Geliştirici olarak gir: rapor yalnızca ona açık --- */
const dev = H.staff.find((s) => s.role === 'developer');
const { signInWithEmailAndPassword } = await import('firebase/auth');
await signInWithEmailAndPassword(fb.auth, dev.email, dev.password);
console.log(`Geliştirici: ${dev.name} (${dev.uid})\n`);

/* --- Zaman alanı tuzağı için kurgu ---------------------------------------
 *
 * clock/{uid}.at `serverTimestamp()` ile yazılır: okunurken sayı değil
 * Timestamp nesnesi döner. Sayı bekleyen bir süzgeç bu belgelerin hepsini
 * eler ve rapor "hiçbir mağaza telefonu açılmamış, derslik kodu hiç
 * kullanılmamış" der. Bu kurgu tam olarak o durumu üretir.
 */
const { initializeApp, getApps } = await import('firebase-admin/app');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
if (!getApps().length) initializeApp({ projectId: 'demo-playbook' });
const adb = getFirestore();

const birMagaza = (await adb.collection('stores').limit(1).get()).docs[0];
const telefonHesabi = (await adb.collection('users').where('role', '==', 'store').limit(1).get()).docs[0];
const KURGU = ['t-derslik-deneme'];
await adb.doc('users/t-derslik-deneme').set({
  role: 'derslik', storeId: birMagaza.id, active: true, label: 'Derslik girişi (deneme)', createdAt: Date.now()
});
/* Gerçek Timestamp: serverTimestamp() okunduğunda bu tipte gelir. */
await adb.doc('clock/t-derslik-deneme').set({ at: Timestamp.now() });
if (telefonHesabi) await adb.doc(`clock/${telefonHesabi.id}`).set({ at: Timestamp.now() });

/* --- 1. Rapor üretimi --- */
const adimlar = [];
const r = await rapor.raporUret(30, (s) => adimlar.push(s));
console.log(`Rapor üretildi · ${r.okuma} belge okundu · ${adimlar.length} adım\n`);
kontrol('rapor üretildi', true, !!r && typeof r.ozet.hareket === 'number');
kontrol('belge okundu', true, r.okuma > 0);

/* --- 2. Hareket tanımı tutarlı --- */
const turToplam = r.ozellikler.reduce((n, x) => n + x.n, 0);
kontrol('hareket = türlerin toplamı', r.ozet.hareket, turToplam);

/* --- 3. Mağaza kırılımı toplamı aşmıyor --- */
const magazaToplam = r.magazalar.reduce((n, x) => n + x.hareket, 0);
kontrol('mağaza toplamı genel toplamı aşmıyor', true, magazaToplam <= r.ozet.hareket);

/* --- 6. Geliştirici ve hayalet kişi sayılmıyor --- */
// Rapor kimseyi fazladan saymamalı: iz bırakan kişi sayısı, aktif barista
// sayısını aşamaz. (PIN'li sayısıyla karşılaştırılmaz: PIN'i beklemede olan
// bir baristanın geçmiş kaydı olabilir, o da iz sayılır.)
kontrol('kullanan kişi aktif barista sayısını aşmıyor', true, r.ozet.kisi <= r.ozet.aktifBarista);
const magazaKisi = r.magazalar.reduce((n, x) => n + x.kullanan, 0);
kontrol('mağaza kırılımındaki kişi toplamı tutarlı', true, magazaKisi <= r.ozet.aktifBarista);

/* --- 6b. Timestamp alanları okunuyor mu (gerileme denetimi) --- */
kontrol('derslik hesabı sayıldı', true, r.derslik.toplam >= 1);
kontrol('derslik izi görüldü (Timestamp okunuyor)', true, r.derslik.kullanilan >= 1);
kontrol('derslik son girişi zaman veriyor', 'number', typeof r.derslik.son);
if (telefonHesabi) {
  const telefonlu = r.magazalar.filter((x) => x.telefonSon !== null);
  kontrol('mağaza telefonunun son açılışı okunuyor', true, telefonlu.length >= 1);
}

/* --- 7. Bölüm durumları --- */
const bilinmeyen = r.bolumler.filter((b) => b.durum !== 'hazir' && b.durum !== 'bekliyor');
kontrol('her bölümün durumu belli', 0, bilinmeyen.length);
const notsuz = r.bolumler.filter((b) => b.durum === 'bekliyor' && !b.not);
kontrol('bekleyen bölüm neyi beklediğini söylüyor', 0, notsuz.length);

/* --- 4-5. Kaydet ve geri oku --- */
let yazdi = true;
try {
  await rapor.kaydet(r);
} catch (e) {
  yazdi = false;
  console.log(`  yazma hatası: ${e.message}`);
}
kontrol('özet kaydedilebiliyor (kurallar)', true, yazdi);

const geri = await rapor.sonKayit();
kontrol('kaydedilen özet geri okunuyor', r.ozet.hareket, geri?.ozet?.hareket);
kontrol('kayıt tarihi raporun tarihi', r.ozet.tarih, geri?.tarih);

const ikinci = await rapor.raporUret(30);
kontrol('ikinci rapor öncekini görüyor', true, !!ikinci.onceki);
kontrol('karşılaştırma bölümü açıldı', 'hazir',
  ikinci.bolumler.find((b) => b.id === 'karsilastirma')?.durum);

/* --- 8. Geliştirici olmayan ne okuyabilmeli ne yazabilmeli --- */
{
  const { doc, getDoc, setDoc, collection, getDocs } = await import(`./lib/sayac.mjs?c=${tag}`);
  const baska = await import(`./lib/istemci-firebase.mjs?c=${tag}-barista`);
  const backend = (await import(`../../src/api/backend.ts?c=${tag}-barista`)).backend;
  const b = H.baristas.find((x) => x.pin && !x.pinPending) || H.baristas[0];
  await backend.baristaSignIn({ id: b.id, authEmail: b.email }, b.pin);

  let okudu = true;
  try {
    await getDocs(collection(baska.db, 'kullanimRaporlari'));
  } catch { okudu = false; }
  kontrol('barista rapor özetini okuyamıyor', false, okudu);

  let yazdiBarista = true;
  try {
    await setDoc(doc(baska.db, 'kullanimRaporlari', '2020-01-01'), {
      tarih: '2020-01-01', gun: 7, ozet: {}, olusturuldu: Date.now()
    });
  } catch { yazdiBarista = false; }
  kontrol('barista rapor özeti yazamıyor', false, yazdiBarista);

  // Geliştirici de olsa alan dışı anahtar yazılamaz (kural kilitli).
  let fazlaAlan = true;
  try {
    await setDoc(doc(fb.db, 'kullanimRaporlari', '2020-01-02'), {
      tarih: '2020-01-02', gun: 7, ozet: {}, olusturuldu: Date.now(), notlar: 'olmaz'
    });
  } catch { fazlaAlan = false; }
  kontrol('fazladan alan reddediliyor', false, fazlaAlan);

  // Eski zaman damgası reddedilmeli (nearNow).
  let eskiZaman = true;
  try {
    await setDoc(doc(fb.db, 'kullanimRaporlari', '2020-01-03'), {
      tarih: '2020-01-03', gun: 7, ozet: {}, olusturuldu: Date.now() - 3 * 86400000
    });
  } catch { eskiZaman = false; }
  kontrol('eski zaman damgası reddediliyor', false, eskiZaman);

  await getDoc(doc(fb.db, 'kullanimRaporlari', r.ozet.tarih)); // okuma hâlâ çalışıyor mu
}

/* --- Özet çıktısı (gözle bakmak için) --- */
console.log('\n--- Rapor özeti ---');
console.log(`  hareket ${r.ozet.hareket} · kişi ${r.ozet.kisi} · mağaza ${r.ozet.magaza}/${r.ozet.aktifMagaza}`);
console.log(`  ders ${r.ozet.ders} · sınav ${r.ozet.sinav} · teslim ${r.ozet.teslim} · geçme ${r.ozet.gecme}`);
console.log(`  terk %${r.ozet.terkOrani} · hata ${r.ozet.hata} · açık geri bildirim ${r.ozet.acikGeriBildirim}`);
console.log(`  müdahale maddesi: ${r.mudahale.length} · hazır bölüm: ${r.bolumler.filter((b) => b.durum === 'hazir').length}/${r.bolumler.length}`);
for (const b of r.bolumler.filter((x) => x.durum === 'bekliyor')) console.log(`    bekliyor: ${b.baslik} — ${b.not}`);
for (const x of r.mudahale) console.log(`    müdahale: ${x.baslik}`);

/* --- Kurguyu topla --- */
for (const id of KURGU) {
  await adb.doc(`users/${id}`).delete().catch(() => {});
  await adb.doc(`clock/${id}`).delete().catch(() => {});
}

const kaldi = SONUC.filter((x) => !x.ok).length;
console.log(`\n${SONUC.length} denetim · geçti ${SONUC.length - kaldi} · kaldı ${kaldi}`);
process.exit(kaldi ? 1 : 0);
