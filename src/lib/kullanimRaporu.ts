import {
  collection, doc, getDocs, limit, orderBy, query, setDoc, where
} from 'firebase/firestore';
import { db } from '../api/firebase';
import { useContent } from '../store/content';

/**
 * Kullanım raporu — panelden, canlı veriyle.
 *
 * `scripts/kullanim.mjs` ile aynı tanımları kullanır: aynı dönemde ikisi de
 * aynı sayıyı vermeli. Fark, bunun tarayıcıda, panelde açık oturumla
 * çalışması: terminale gitmek ve şifre girmek gerekmez.
 *
 * ## Hiçbir şeye yazmaz (bir istisna)
 *
 * Rapor yalnızca okur. Tek yazma, raporun **özetini** (sadece sayılar)
 * `kullanimRaporlari/{tarih}` belgesine koymaktır; bir sonraki rapor
 * "önceki rapordan bu yana ne değişti" diyebilsin diye. O belgede kişi
 * adı, kimlik ya da mağaza kırılımı yoktur.
 *
 * ## Geliştirici sayılmaz
 *
 * `users.role == 'developer'` olan hesabın bıraktığı hiçbir iz sayıma
 * girmez (scripts/kullanim.mjs ile aynı kural).
 *
 * ## Okuma maliyeti
 *
 * Spark planında günde 50.000 okuma var. Bu rapor bugünkü veriyle ~600
 * belge okur (%1,2). Bu yüzden sayfa açılışında kendiliğinden çalışmaz:
 * yalnızca düğmeye basınca.
 *
 * ## Bölümler veri biriktikçe açılır
 *
 * Her bölüm `durum` taşır. Yeterli veri yoksa `bekliyor` döner ve neyin
 * beklendiğini söyler — böylece rapor bugün yanlış bir şey iddia etmek
 * yerine neyin henüz ölçülemediğini gösterir.
 *
 * Elimizdeki verinin tamamı: docs/KULLANIM-VERISI.md
 */

/* ================= Tipler ================= */

export type Ozet = {
  tarih: string;
  gun: number;
  hareket: number;
  kisi: number;
  magaza: number;
  aktifMagaza: number;
  aktifBarista: number;
  pinli: number;
  ders: number;
  sinav: number;
  teslim: number;
  gecme: number;
  terkOrani: number;
  hata: number;
  acikGeriBildirim: number;
  acilis: number;
};

export type MagazaSatir = {
  id: string;
  ad: string;
  hareket: number;
  ders: number;
  sinav: number;
  barista: number;
  pinli: number;
  kullanan: number;
  telefonSon: number | null;
  sonHareket: number | null;
};

export type Sayim = { ad: string; n: number };

export type Mudahale = {
  id: string;
  baslik: string;
  metin: string;
  tone: 'negative' | 'caution' | 'positive';
  liste?: string[];
};

export type BolumDurum = 'hazir' | 'bekliyor';
export type Bolum = { id: string; baslik: string; durum: BolumDurum; not?: string };

export type Kayit = { tarih: string; gun: number; ozet: Ozet; olusturuldu: number };

export type Rapor = {
  ozet: Ozet;
  uretildi: number;
  magazalar: MagazaSatir[];
  ozellikler: Sayim[];
  panel: Sayim[];
  ekranlar: Sayim[];
  receteler: Sayim[];
  saatler: { saat: number; n: number }[];
  gunler: { gun: string; n: number }[];
  dersler: Sayim[];
  modulSinavlari: Sayim[];
  derslik: { toplam: number; kullanilan: number; son: number | null; mesaiSaatinde: number };
  sinavHizi: { medyanMs: number | null; teslim: number; yarim: number; soru: number };
  mudahale: Mudahale[];
  bolumler: Bolum[];
  onceki: Kayit | null;
  okuma: number;
  sayacGunu: number;
};

/* ================= Yardımcılar ================= */

const TZ = { timeZone: 'Europe/Istanbul' } as const;
const gunAdi = (ms: number) =>
  new Intl.DateTimeFormat('sv-SE', { ...TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const saatAdi = (ms: number) =>
  Number(new Intl.DateTimeFormat('tr-TR', { ...TZ, hour: '2-digit', hour12: false }).format(new Date(ms)).slice(0, 2));
const yuzde = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const medyan = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
/**
 * Zaman alanını milisaniyeye çevirir.
 *
 * Uygulamadaki zaman alanlarının çoğu `Date.now()` ile yazılır, yani sayıdır.
 * Tek istisna `clock/{uid}.at`: kural onu `request.time`'a eşit olmaya
 * zorladığı için `serverTimestamp()` ile yazılır ve okunurken **Timestamp**
 * nesnesi döner. Sayı bekleyen bir süzgeç bu belgelerin hepsini eler; o zaman
 * mağaza telefonlarının son açılışı ve derslik izleri boş görünür.
 */
const ms = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object') {
    const t = v as { toMillis?: () => number; seconds?: number };
    if (typeof t.toMillis === 'function') return t.toMillis();
    if (typeof t.seconds === 'number') return t.seconds * 1000;
  }
  return 0;
};
const enCok = (m: Map<string, number>, n: number): Sayim[] =>
  [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([ad, x]) => ({ ad, n: x }));

/** Firestore belgesini düz nesneye çevirir, kimliği `id` alanına koyar. */
type Belge = Record<string, unknown> & { id: string };

/* ================= Okuma ================= */

/** Rapor boyunca okunan belge sayısı (kota göstergesi). */
let okunan = 0;

async function hepsi(ad: string): Promise<Belge[]> {
  const snap = await getDocs(collection(db, ad));
  okunan += snap.size;
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Belge);
}

async function sonrasi(ad: string, alan: string, deger: number | string): Promise<Belge[]> {
  const snap = await getDocs(query(collection(db, ad), where(alan, '>=', deger)));
  okunan += snap.size;
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Belge);
}

/* ================= Önceki rapor ================= */

const KAYIT = 'kullanimRaporlari';

/** En son alınan raporun özeti (yoksa null). Tek belge okur. */
export async function sonKayit(): Promise<Kayit | null> {
  const snap = await getDocs(query(collection(db, KAYIT), orderBy('olusturuldu', 'desc'), limit(1)));
  const d = snap.docs[0];
  if (!d) return null;
  const x = d.data() as Partial<Kayit>;
  if (!x.ozet || typeof x.olusturuldu !== 'number') return null;
  return { tarih: String(x.tarih || d.id), gun: Number(x.gun) || 0, ozet: x.ozet as Ozet, olusturuldu: x.olusturuldu };
}

/**
 * Raporun özetini kaydeder: yalnızca sayılar. Aynı gün ikinci kez rapor
 * alınırsa o günün belgesi güncellenir, yeni belge açılmaz.
 */
export async function kaydet(r: Rapor): Promise<void> {
  await setDoc(doc(db, KAYIT, r.ozet.tarih), {
    tarih: r.ozet.tarih,
    gun: r.ozet.gun,
    ozet: r.ozet,
    olusturuldu: Date.now()
  });
}

/** Son rapordan bu yana geçen tam gün (hiç rapor yoksa null). */
export const gunGecti = (k: Kayit | null): number | null =>
  k ? Math.floor((Date.now() - k.olusturuldu) / 86400000) : null;

/* ================= Rapor ================= */

export async function raporUret(gun: number, ilerleme?: (s: string) => void): Promise<Rapor> {
  okunan = 0;
  const now = Date.now();
  const from = now - gun * 86400000;
  /* Ölü özellik avı kısa dönemde yanıltır: o ölçüler en az 30 gün ister. */
  const genisGun = Math.max(30, gun);
  const genisFrom = now - genisGun * 86400000;
  const icinde = (ms: unknown): ms is number => typeof ms === 'number' && ms >= from;

  ilerleme?.('Kayıtlar okunuyor…');
  const [users, stores, baristas, progress, requests, bulletins, clock] = await Promise.all(
    ['users', 'stores', 'baristas', 'progress', 'requests', 'bulletins', 'clock'].map(hepsi)
  );

  ilerleme?.('Sınavlar ve geri bildirim okunuyor…');
  const [sinavGenis, feedback, hatalar] = await Promise.all([
    sonrasi('attempts', 'startedAt', genisFrom),
    sonrasi('feedback', 'createdAt', genisFrom),
    sonrasi('hatalar', 'createdAt', genisFrom)
  ]);

  ilerleme?.('Mağaza sayacı okunuyor…');
  /* Sayaç belgesinin günü dizge: kullanim/{storeId}_{YYYYAAGG} */
  const sayacHepsi = await sonrasi('kullanim', 'day', gunAdi(genisFrom).replace(/-/g, ''));

  ilerleme?.('Hesaplanıyor…');

  /* --- Geliştirici hiçbir sayıma girmez --- */
  const devUids = new Set(users.filter((u) => u.role === 'developer').map((u) => u.id));
  const devDegil = (x: Belge) =>
    !devUids.has(String(x.by || x.createdBy || x.uid || '')) && x.role !== 'developer';

  /* --- Müfredat adları: uygulamanın kendi deposundan, okuma harcamaz --- */
  const icerik = useContent.getState();
  const modulAdi = (id: unknown) => icerik.modules.find((m) => m.id === id)?.title || String(id || '—');
  const dersAdi = (id: unknown) => icerik.lessons.find((l) => l.id === id)?.title || String(id || '—');

  const aktifMagazalar = stores.filter((s) => s.active !== false);
  const magazaAdi = (id: unknown): string =>
    String(aktifMagazalar.find((s) => s.id === id)?.name || id || '—');
  const aktifBaristalar = baristas.filter((b) => b.active !== false);
  const pinli = aktifBaristalar.filter((b) => !b.pinPending);
  const sonEtkinlik = new Map<string, number>(
    clock.map((c) => [c.id, ms(c.at)] as [string, number]).filter(([, at]) => at > 0)
  );
  /* Mağaza telefonu ayrı bir hesaptır: users.role == 'store'. Son açılışı
     clock belgesinden ya da hesabın kendi lastSeenAt alanından gelir. */
  const telefonlar = users.filter((u) => u.role === 'store' && u.active !== false);
  const telefonSonu = (storeId: string): number | null => {
    const mine = telefonlar.filter((u) => u.storeId === storeId);
    const en = mine.reduce(
      (m, u) => Math.max(m, sonEtkinlik.get(String(u.id)) || 0, ms(u.lastSeenAt)),
      0
    );
    return en || null;
  };

  /* --- Olay listesi: "hareket" tanımı burada --- */
  type Olay = { at: number; tur: string; kim: string; magaza: string };
  const olaylar: Olay[] = [];
  const ekle = (at: unknown, tur: string, kim: unknown, magaza: unknown) => {
    if (typeof at === 'number' && at > 0) olaylar.push({ at, tur, kim: String(kim || ''), magaza: String(magaza || '') });
  };
  for (const p of progress) {
    const bid = String(p.baristaId || p.id);
    const b = aktifBaristalar.find((x) => x.id === bid);
    const sid = p.storeId || b?.storeId;
    for (const t of Object.values((p.lessons || {}) as Record<string, number>)) ekle(t, 'Ders', bid, sid);
    for (const m of Object.values((p.modules || {}) as Record<string, { passedAt?: number }>)) ekle(m?.passedAt, 'Modül geçme', bid, sid);
    for (const q of Object.values((p.quizzes || {}) as Record<string, { passedAt?: number }>)) ekle(q?.passedAt, 'Mini sınav geçme', bid, sid);
    for (const t of Object.values((p.bulletins || {}) as Record<string, number>)) ekle(t, 'Bülten okuma', bid, sid);
  }
  for (const a of sinavGenis) {
    ekle(a.startedAt, a.lessonId ? 'Mini sınav' : 'Modül sınavı', a.baristaId, a.storeId);
    if (a.submittedAt) ekle(a.submittedAt, 'Sınav teslimi', a.baristaId, a.storeId);
  }
  for (const r of requests) {
    ekle(r.createdAt, 'Talep açma', r.createdBy, r.storeId);
    for (const n of (r.notes || []) as { side?: string; at?: number; by?: string }[]) {
      if (n?.side === 'store') ekle(n.at, 'Talep yanıtı (mağaza)', n.by, r.storeId);
    }
  }
  for (const f of feedback.filter(devDegil)) ekle(f.createdAt, 'Geri bildirim', f.by, null);

  const donem = olaylar.filter((e) => icinde(e.at));
  const sinavlar = sinavGenis.filter((a) => icinde(a.startedAt));

  /* --- Özet --- */
  const gorulenMagaza = new Set(donem.map((e) => e.magaza).filter(Boolean));
  const baristaIdleri = new Set(aktifBaristalar.map((b) => b.id));
  const gorulenKisi = new Set(donem.map((e) => e.kim).filter((k) => baristaIdleri.has(k)));
  const teslimEdilen = sinavlar.filter((a) => a.submittedAt && !a.voided);
  const yarimKalan = sinavlar.filter((a) => !a.submittedAt && !a.voided
    && (typeof a.deadline === 'number' ? now > a.deadline : now - (a.startedAt as number) > 3 * 3600000));
  const baslayan = sinavlar.filter((a) => !a.voided).length;
  const acikGeriBildirim = feedback.filter(devDegil).filter((f) => f.status !== 'cozuldu').length;

  const sayac = sayacHepsi.filter((k) => String(k.day) >= gunAdi(from).replace(/-/g, ''));
  const sayacTopla = (alan: string) => {
    const m = new Map<string, number>();
    for (const k of sayac) {
      for (const [anahtar, n] of Object.entries((k[alan] || {}) as Record<string, number>)) {
        m.set(anahtar, (m.get(anahtar) || 0) + (Number(n) || 0));
      }
    }
    return m;
  };
  const acilis = sayac.reduce((n, k) => n + (Number(k.acilis) || 0), 0);

  const ozet: Ozet = {
    tarih: gunAdi(now),
    gun,
    hareket: donem.length,
    kisi: gorulenKisi.size,
    magaza: gorulenMagaza.size,
    aktifMagaza: aktifMagazalar.length,
    aktifBarista: aktifBaristalar.length,
    pinli: pinli.length,
    ders: donem.filter((e) => e.tur === 'Ders').length,
    sinav: sinavlar.length,
    teslim: teslimEdilen.length,
    gecme: donem.filter((e) => e.tur === 'Modül geçme').length,
    terkOrani: yuzde(yarimKalan.length, baslayan),
    hata: hatalar.filter(devDegil).filter((e) => icinde(e.createdAt)).length,
    acikGeriBildirim,
    acilis
  };

  /* --- Mağaza tablosu --- */
  const magazalar: MagazaSatir[] = aktifMagazalar.map((s) => {
    const ekip = aktifBaristalar.filter((b) => b.storeId === s.id);
    const benim = donem.filter((e) => e.magaza === s.id);
    const tum = olaylar.filter((e) => e.magaza === s.id);
    return {
      id: String(s.id),
      ad: String(s.name || s.id),
      hareket: benim.length,
      ders: benim.filter((e) => e.tur === 'Ders').length,
      sinav: benim.filter((e) => e.tur.includes('sınav') || e.tur.includes('Sınav')).length,
      barista: ekip.length,
      pinli: ekip.filter((b) => !b.pinPending).length,
      kullanan: new Set(benim.map((e) => e.kim).filter((k) => baristaIdleri.has(k))).size,
      telefonSon: telefonSonu(String(s.id)),
      sonHareket: tum.reduce((m, e) => Math.max(m, e.at), 0) || null
    };
  }).sort((a, b) => b.hareket - a.hareket);

  /* --- Hangi özellikler kullanılıyor --- */
  const turler = new Map<string, number>();
  for (const e of donem) turler.set(e.tur, (turler.get(e.tur) || 0) + 1);
  const ozellikler = [...turler].sort((a, b) => b[1] - a[1]).map(([ad, n]) => ({ ad, n }));

  const panel: Sayim[] = [
    { ad: 'Bülten yayını', n: bulletins.filter((b) => icinde(b.createdAt)).filter(devDegil).length },
    {
      ad: 'Talep yanıtı',
      n: requests.reduce((n, r) => n + ((r.notes || []) as { side?: string; at?: number; by?: string }[])
        .filter((x) => x?.side === 'ops' && icinde(x.at) && !devUids.has(String(x.by))).length, 0)
    },
    { ad: 'Talep açma (mağaza)', n: donem.filter((e) => e.tur === 'Talep açma').length }
  ];

  /* --- Sayaçtan gelenler (ekran, reçete, açılış saati) --- */
  const EKRAN_ADI: Record<string, string> = {
    ders: 'Ders', bugun: 'Bugün / ana ekran', modul: 'Modül', yol: 'Eğitim yolu',
    akademi: 'Akademi', receteler: 'Reçete listesi', recete: 'Reçete', davet: 'Davet',
    sinav: 'Sınav', sonuclarim: 'Sonuçlarım', ekibim: 'Ekibim', bulten: 'Bülten',
    talepler: 'Talepler', yonetici: 'Yönetici girişi', diger: 'Diğer'
  };
  const ekranlar = [...sayacTopla('ekran')]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => ({ ad: EKRAN_ADI[k] || k, n }));
  const receteler = enCok(
    new Map([...sayacTopla('recete')].map(([k, n]) => [dersAdi(k), n])),
    10
  );

  /* --- Etkinlik saatleri: olayların kendi saatinden --- */
  const saatSay = new Array(24).fill(0) as number[];
  for (const e of donem) saatSay[saatAdi(e.at)]++;
  const saatler = saatSay.map((n, saat) => ({ saat, n }));

  /* --- Gün gün --- */
  const gunSay = new Map<string, number>();
  for (const e of donem) {
    const g = gunAdi(e.at);
    gunSay.set(g, (gunSay.get(g) || 0) + 1);
  }
  const gunler = [...gunSay].sort((a, b) => a[0].localeCompare(b[0])).map(([g, n]) => ({ gun: g, n }));

  /* --- En çok tamamlanan dersler, en çok girilen sınavlar --- */
  const dersSay = new Map<string, number>();
  for (const p of progress) {
    for (const [lid, t] of Object.entries((p.lessons || {}) as Record<string, number>)) {
      if (icinde(t)) dersSay.set(dersAdi(lid), (dersSay.get(dersAdi(lid)) || 0) + 1);
    }
  }
  const sinavSay = new Map<string, number>();
  for (const a of sinavlar) {
    if (a.lessonId) continue;
    const ad = String(a.moduleTitle || modulAdi(a.moduleId));
    sinavSay.set(ad, (sinavSay.get(ad) || 0) + 1);
  }

  /* --- Evde ders çalışma (derslik) --- */
  const derslikHesaplari = users.filter((u) => u.role === 'derslik' && u.active !== false);
  const derslikIzleri = derslikHesaplari
    .map((u) => sonEtkinlik.get(String(u.id)) || 0)
    .filter((t) => t > 0);
  const derslik = {
    toplam: derslikHesaplari.length,
    kullanilan: derslikIzleri.length,
    son: derslikIzleri.length ? Math.max(...derslikIzleri) : null,
    /* Vardiya saatinde (10:00–20:00) açılan derslik oturumu: evde ders
       çalışma değil, mağazada ikinci ekran demektir. Sınav bütünlüğü
       açısından bakılacak sayı budur. */
    mesaiSaatinde: derslikIzleri.filter((t) => saatAdi(t) >= 10 && saatAdi(t) < 20).length
  };

  /* --- Operasyondan müdahale edilebilecekler --- */
  const mudahale: Mudahale[] = [];

  const hicBaslamayan = magazalar.filter((m) => !m.telefonSon && m.hareket === 0);
  if (hicBaslamayan.length) {
    mudahale.push({
      id: 'kurulmadi',
      baslik: `${hicBaslamayan.length} mağaza uygulamayı hiç kurmadı`,
      metin: 'Telefon hiç bağlanmamış. Burada "kullanmıyorlar" değil, hiç başlamadılar.',
      tone: 'negative',
      liste: hicBaslamayan.map((m) => m.ad)
    });
  }

  const dersVarSinavYok = magazalar.filter((m) => m.ders >= 20 && m.sinav === 0);
  if (dersVarSinavYok.length) {
    mudahale.push({
      id: 'sinavyok',
      baslik: `${dersVarSinavYok.length} mağaza ders bitirmiş ama hiç sınava girmemiş`,
      metin: 'Bilgi var, onay yok. Bir sınav günü belirlemek yeterli olabilir.',
      tone: 'caution',
      liste: dersVarSinavYok.map((m) => `${m.ad} · ${m.ders} ders`)
    });
  }

  const ekipGirmemis = magazalar.filter((m) => m.pinli >= 3 && m.kullanan * 2 < m.pinli);
  if (ekipGirmemis.length) {
    mudahale.push({
      id: 'ekipyok',
      baslik: `${ekipGirmemis.length} mağazada ekibin yarısından fazlası uygulamaya girmemiş`,
      metin: 'PIN hazır ama kullanılmıyor. Sebebi veriden okunamaz; mağaza müdürüyle konuşulmalı.',
      tone: 'negative',
      liste: ekipGirmemis.map((m) => `${m.ad} · ${m.pinli} kişiden ${m.kullanan}'i kullandı`)
    });
  }

  const uyuyanTelefon = magazalar
    .filter((m) => m.telefonSon && now - m.telefonSon > 3 * 86400000)
    .sort((a, b) => (a.telefonSon || 0) - (b.telefonSon || 0));
  if (uyuyanTelefon.length) {
    mudahale.push({
      id: 'telefon',
      baslik: `${uyuyanTelefon.length} mağaza telefonu üç günden uzun süredir açılmadı`,
      metin: 'Telefon kapalıyken ne ders olur ne sınav. Vardiya başında açmak rutine girmeli.',
      tone: 'caution',
      liste: uyuyanTelefon.map((m) => `${m.ad} · ${Math.floor((now - (m.telefonSon || 0)) / 86400000)} gün`)
    });
  }

  const hicIsYapmayan = pinli.filter((b) => !donem.some((e) => e.kim === b.id));
  if (hicIsYapmayan.length) {
    const magazaya = new Map<string, number>();
    for (const b of hicIsYapmayan) {
      const ad = magazaAdi(b.storeId);
      magazaya.set(ad, (magazaya.get(ad) || 0) + 1);
    }
    mudahale.push({
      id: 'bosta',
      baslik: `${hicIsYapmayan.length} kişinin PIN'i var ama dönemde hiçbir şey yapmadı`,
      metin: 'Listede işten ayrılanlar varsa çıkarılmalı: hem liste doğru olur hem devir oranı görünür.',
      tone: 'caution',
      liste: [...magazaya].sort((a, b) => b[1] - a[1]).map(([ad, n]) => `${ad} · ${n} kişi`)
    });
  }

  /* Dersleri bitirip sınava girmeyenler: modül modül. */
  const gecilen = (bid: string, mid: string) =>
    !!((progress.find((p) => (p.baristaId || p.id) === bid)?.modules || {}) as Record<string, unknown>)[mid];
  const kayip = new Map<string, number>();
  for (const m of icerik.modules) {
    const dersleri = icerik.lessons.filter((l) => l.moduleId === m.id && l.published !== false);
    if (!dersleri.length) continue;
    let n = 0;
    for (const b of pinli) {
      const p = progress.find((x) => (x.baristaId || x.id) === b.id);
      const bitti = dersleri.every((l) => !!((p?.lessons || {}) as Record<string, number>)[l.id]);
      if (!bitti) continue;
      if (gecilen(b.id, m.id)) continue;
      if (sinavGenis.some((a) => a.baristaId === b.id && a.moduleId === m.id && !a.lessonId)) continue;
      n++;
    }
    if (n >= 3) kayip.set(m.title, n);
  }
  if (kayip.size) {
    const toplam = [...kayip.values()].reduce((a, b) => a + b, 0);
    mudahale.push({
      id: 'derssinav',
      baslik: `${toplam} kişi-modülde dersler bitti, sınava girilmedi`,
      metin: 'Tek bir hatırlatma bu kişileri onaylı baristaya çevirir.',
      tone: 'caution',
      liste: enCok(kayip, 8).map((x) => `${x.ad} · ${x.n} kişi`)
    });
  }

  const ornek = magazalar.filter((m) => m.ders > 0 && m.sinav > 0).slice(0, 2);
  if (ornek.length === 2) {
    mudahale.push({
      id: 'ornek',
      baslik: 'Örnek alınacak mağazalar',
      metin: 'Ortak noktaları telefonun her gün açılması. Yapılacak iş ödül değil, bu düzeni diğerlerine anlatmak.',
      tone: 'positive',
      liste: ornek.map((m) => `${m.ad} · ${m.ders} ders, ${m.sinav} sınav`)
    });
  }

  /* --- Bölümler: hangisi hazır, hangisi veri bekliyor --- */
  const teslimSuresi = medyan(
    teslimEdilen
      .filter((a) => (a.submittedAt as number) > (a.startedAt as number))
      .map((a) => (a.submittedAt as number) - (a.startedAt as number))
  );

  const bolumler: Bolum[] = [
    { id: 'ozet', baslik: 'Özet', durum: 'hazir' },
    { id: 'magazalar', baslik: 'Mağaza tablosu', durum: 'hazir' },
    { id: 'ozellikler', baslik: 'Hangi özellikler kullanılıyor', durum: 'hazir' },
    {
      id: 'ekranlar',
      baslik: 'Ekran ve reçete sayacı',
      durum: sayac.length ? 'hazir' : 'bekliyor',
      not: sayac.length ? undefined
        : 'Mağaza sayacı henüz kayıt üretmedi. Bu bölüm dolmadan Reçete, Bugün, Ekibim ve Sonuçlarım ekranlarının kullanımı görünmez.'
    },
    {
      id: 'gunler',
      baslik: 'Gün gün eğri',
      durum: gunler.length >= 7 ? 'hazir' : 'bekliyor',
      not: gunler.length >= 7 ? undefined
        : `Eğriyi okumak için en az 7 günlük veri gerekiyor; şu an ${gunler.length} gün var.`
    },
    {
      id: 'sinavHizi',
      baslik: 'Sınav hızı',
      durum: teslimEdilen.length >= 20 ? 'hazir' : 'bekliyor',
      not: teslimEdilen.length >= 20 ? undefined
        : `Teslim süresi ortalaması için en az 20 teslim gerekiyor; şu an ${teslimEdilen.length} var.`
    },
    {
      id: 'derslik',
      baslik: 'Evde ders çalışma',
      durum: derslik.kullanilan > 0 ? 'hazir' : 'bekliyor',
      not: derslik.kullanilan > 0 ? undefined
        : 'Hiçbir mağazanın derslik kodu henüz kullanılmadı. Kullanılmaya başlayınca burada görünür.'
    },
    {
      id: 'karsilastirma',
      baslik: 'Önceki rapora göre',
      durum: 'bekliyor',
      not: 'İlk rapor: karşılaştırılacak önceki kayıt yok. Bu rapor kaydedilirse bir sonraki karşılaştırma yapabilir.'
    }
  ];

  const onceki = await sonKayit().catch(() => null);
  if (onceki) {
    const b = bolumler.find((x) => x.id === 'karsilastirma');
    if (b) {
      b.durum = 'hazir';
      b.not = undefined;
    }
  }

  return {
    ozet,
    uretildi: now,
    magazalar,
    ozellikler,
    panel,
    ekranlar,
    receteler,
    saatler,
    gunler,
    dersler: enCok(dersSay, 8),
    modulSinavlari: enCok(sinavSay, 8),
    derslik,
    sinavHizi: {
      medyanMs: teslimSuresi,
      teslim: teslimEdilen.length,
      yarim: yarimKalan.length,
      /* Sınav uzunluğu modülde yazar; hepsi aynıysa tek sayı anlamlı. */
      soru: icerik.modules.length
        ? Math.round(icerik.modules.reduce((n, m) => n + (m.examSize || 10), 0) / icerik.modules.length)
        : 10
    },
    mudahale,
    bolumler,
    onceki,
    okuma: okunan,
    sayacGunu: sayac.length
  };
}
