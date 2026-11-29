import React, { useEffect, useState } from 'react';
import { Page, PageTitle, Section, Stat, Empty, Spinner, toast } from '../../ui/kit';
import { Icon } from '../../ui/Icon';
import * as t from '../../ui/tokens';
import type { Kayit, Rapor, Sayim } from '../../lib/kullanimRaporu';

/**
 * Kullanım raporu (yalnızca uygulama geliştiricisi).
 *
 * `npm run kullanim` ile aynı soruyu yanıtlar — kim kullanıyor, nerede
 * takılıyor, neyi sadeleştirelim — ama terminal ve şifre istemeden.
 *
 * Sayfa açılınca **rapor üretmez**: yalnızca en son kaydın tarihini okur
 * (tek belge). Rapor düğmeye basınca çalışır, çünkü ~600 belge okur.
 *
 * Her rapordan sonra özeti (sadece sayılar) kaydedilir; bir sonraki rapor
 * "önceki rapora göre" sütununu buradan doldurur. On dört gün geçmişse
 * sayfa bunu hatırlatır.
 *
 * Hesaplama src/lib/kullanimRaporu.ts içinde ve tembel yüklenir: panelin
 * geri kalanını açan kimse bu kodu indirmez.
 */

const ARALIK = [
  { gun: 7, label: '7 gün' },
  { gun: 14, label: '14 gün' },
  { gun: 30, label: '30 gün' },
  { gun: 90, label: '90 gün' }
] as const;

/** İki rapor arasını "14 günde bir" ritmine bağlayan eşik. */
const RITIM = 14;

const nf = new Intl.NumberFormat('tr-TR');
const sayi = (n: number) => nf.format(n);
const once = (ms: number | null): string => {
  if (!ms) return 'hiç';
  const saat = Math.floor((Date.now() - ms) / 3600000);
  if (saat < 1) return 'az önce';
  if (saat < 24) return `${saat} saat önce`;
  return `${Math.floor(saat / 24)} gün önce`;
};
const sure = (ms: number | null): string => {
  if (ms === null) return '—';
  const dk = Math.round(ms / 60000);
  return dk < 1 ? '1 dakikadan az' : `${dk} dakika`;
};
const fark = (yeni: number, eski: number): string => {
  const d = yeni - eski;
  return d === 0 ? '—' : `${d > 0 ? '+' : ''}${sayi(d)}`;
};

const Bar: React.FC<{ value: number; max: number; tone?: string }> = ({ value, max, tone = 'bg-crema' }) => (
  <div className="h-2 rounded-full bg-panel-3 overflow-hidden flex-1 min-w-16">
    <div className={`h-full rounded-full ${tone}`} style={{ width: `${max ? Math.max(3, (value / max) * 100) : 0}%` }} />
  </div>
);

const BarListe: React.FC<{ rows: Sayim[]; tone?: string; birim?: string }> = ({ rows, tone, birim }) => {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className={`${t.card} ${t.cardPad} flex flex-col gap-2.5`}>
      {rows.map((r) => (
        <div key={r.ad} className="flex items-center gap-3 text-[13px]">
          <span className="w-36 shrink-0 text-fg-2 truncate" title={r.ad}>{r.ad}</span>
          <Bar value={r.n} max={max} tone={tone} />
          <span className="w-14 text-right tnum font-semibold">{sayi(r.n)}{birim || ''}</span>
        </div>
      ))}
    </div>
  );
};

export const UsagePage: React.FC = () => {
  const [gun, setGun] = useState<number>(RITIM);
  const [calisiyor, setCalisiyor] = useState<string | null>(null);
  const [rapor, setRapor] = useState<Rapor | null>(null);
  const [son, setSon] = useState<Kayit | null | undefined>(undefined);

  /* Sayfa açılışı: yalnızca son kaydın tarihi (tek belge okur). */
  useEffect(() => {
    void import('../../lib/kullanimRaporu')
      .then((m) => m.sonKayit())
      .then(setSon)
      .catch(() => setSon(null));
  }, []);

  const uret = async () => {
    setCalisiyor('Başlıyor…');
    try {
      const m = await import('../../lib/kullanimRaporu');
      const r = await m.raporUret(gun, (s) => setCalisiyor(s));
      setRapor(r);
      /* Özet kaydedilir ki bir sonraki rapor farkı gösterebilsin. */
      try {
        await m.kaydet(r);
        setSon({ tarih: r.ozet.tarih, gun: r.ozet.gun, ozet: r.ozet, olusturuldu: Date.now() });
      } catch {
        toast('Rapor çıktı ama özeti kaydedilemedi; karşılaştırma bir sonrakine kalır.', 'negative');
      }
    } catch (e) {
      toast(`Rapor alınamadı: ${(e as Error).message}`, 'negative');
    }
    setCalisiyor(null);
  };

  const gecenGun = son ? Math.floor((Date.now() - son.olusturuldu) / 86400000) : null;
  const zamani = son === null || (gecenGun !== null && gecenGun >= RITIM);

  return (
    <Page wide>
      <PageTitle
        title="Kullanım raporu"
        subtitle="Kim kullanıyor, nerede takılıyor, neyi sadeleştirelim. Rapor düğmeye basınca canlı veriden çıkar."
      />

      {/* --- Kumanda --- */}
      <div className={`${t.card} ${t.cardPad} flex flex-col gap-3`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className={t.segment}>
            {ARALIK.map((a) => (
              <button
                key={a.gun}
                onClick={() => setGun(a.gun)}
                disabled={!!calisiyor}
                className={`${t.segmentItem} ${gun === a.gun ? t.segmentItemOn : t.segmentItemOff}`}
              >
                {a.label}
              </button>
            ))}
          </div>
          <button onClick={uret} disabled={!!calisiyor} className={`${t.btn} ${t.btnPrimary} ${t.btnMd} ml-auto`}>
            {calisiyor ? <><Spinner size={13} /> {calisiyor}</> : <><Icon name="chart" size={15} /> Rapor al</>}
          </button>
        </div>

        {son === undefined ? null : son === null ? (
          <p className="text-[12.5px] text-fg-3">
            Henüz rapor alınmadı. İlk raporu aldığınızda özeti kaydedilir; sonraki raporlar farkı gösterir.
          </p>
        ) : (
          <p className={`text-[12.5px] ${zamani ? 'text-caution' : 'text-fg-3'}`}>
            {zamani && <Icon name="info" size={13} className="inline mr-1 -mt-0.5" />}
            Son rapor {son.tarih} tarihinde alındı ({gecenGun === 0 ? 'bugün' : `${gecenGun} gün önce`}, {son.gun} günlük dönem).
            {zamani && ` ${RITIM} gün doldu, yenisini almanın zamanı.`}
          </p>
        )}

        <p className="text-[12px] text-fg-4">
          Rapor hiçbir kaydı değiştirmez; yalnızca okur. Tek yazma, raporun kişi içermeyen özetini
          saklamaktır. Uygulama geliştiricisinin kendi kullanımı hiçbir sayıya girmez.
        </p>
      </div>

      {!rapor && !calisiyor && (
        <Empty icon="chart" text="Dönemi seçin ve Rapor al deyin." />
      )}

      {rapor && <Rapory r={rapor} />}
    </Page>
  );
};

/* ================= Raporun kendisi ================= */

const Rapory: React.FC<{ r: Rapor }> = ({ r }) => {
  const o = r.ozet;
  const bekleyen = r.bolumler.filter((b) => b.durum === 'bekliyor');
  const hazir = (id: string) => r.bolumler.find((b) => b.id === id)?.durum === 'hazir';
  const enCokSaat = r.saatler.reduce((m, s) => (s.n > m.n ? s : m), { saat: 0, n: 0 });
  const geceToplam = r.saatler.filter((s) => s.saat < 6).reduce((n, s) => n + s.n, 0);

  return (
    <>
      <Section label={`Özet · son ${o.gun} gün`}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Hareket" value={sayi(o.hareket)} hint={`Günlük ortalama ${sayi(Math.round(o.hareket / o.gun))}`} icon="chart" />
          <Stat label="Kullanan barista" value={`${o.kisi}`} hint={`${o.pinli} kişinin PIN'i var`} icon="users"
            tone={o.pinli && o.kisi * 2 < o.pinli ? 'caution' : 'neutral'} />
          <Stat label="Kullanan mağaza" value={`${o.magaza}/${o.aktifMagaza}`} hint="dönemde hareket bırakan" icon="store"
            tone={o.magaza < o.aktifMagaza ? 'caution' : 'positive'} />
          <Stat label="Ders tamamlama" value={sayi(o.ders)} icon="layers" />
          <Stat label="Sınav denemesi" value={sayi(o.sinav)} hint={`${o.teslim} teslim · terk %${o.terkOrani}`} icon="target" />
          <Stat label="Modül geçme" value={sayi(o.gecme)} icon="medal" tone="positive" />
          <Stat label="Otomatik hata" value={sayi(o.hata)} icon="wrench" tone={o.hata ? 'negative' : 'positive'} />
          <Stat label="Açık geri bildirim" value={sayi(o.acikGeriBildirim)} icon="message"
            tone={o.acikGeriBildirim ? 'caution' : 'positive'} />
        </div>
      </Section>

      {/* --- Önceki rapora göre --- */}
      {r.onceki && (
        <Section label={`Önceki rapora göre · ${r.onceki.tarih}`}>
          <div className={`${t.card} overflow-x-auto`}>
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-fg-3 text-[12px]">
                  <th className="text-left p-2.5 font-medium">Ölçü</th>
                  <th className="text-right p-2.5 font-medium">{r.onceki.tarih}</th>
                  <th className="text-right p-2.5 font-medium">Şimdi</th>
                  <th className="text-right p-2.5 font-medium">Fark</th>
                </tr>
              </thead>
              <tbody>
                {([
                  ['Hareket', o.hareket, r.onceki.ozet.hareket],
                  ['Kullanan barista', o.kisi, r.onceki.ozet.kisi],
                  ['Kullanan mağaza', o.magaza, r.onceki.ozet.magaza],
                  ['Ders tamamlama', o.ders, r.onceki.ozet.ders],
                  ['Sınav denemesi', o.sinav, r.onceki.ozet.sinav],
                  ['Modül geçme', o.gecme, r.onceki.ozet.gecme],
                  ["PIN'i olan", o.pinli, r.onceki.ozet.pinli]
                ] as [string, number, number][]).map(([ad, yeni, eski]) => (
                  <tr key={ad} className="border-t border-line">
                    <td className="p-2.5 text-fg-2">{ad}</td>
                    <td className="p-2.5 text-right tnum text-fg-3">{sayi(eski)}</td>
                    <td className="p-2.5 text-right tnum font-semibold">{sayi(yeni)}</td>
                    <td className={`p-2.5 text-right tnum font-semibold ${yeni > eski ? 'text-positive' : yeni < eski ? 'text-negative' : 'text-fg-3'}`}>
                      {fark(yeni, eski)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.onceki.gun !== o.gun && (
            <p className="text-[12px] text-fg-3 mt-2">
              Dikkat: önceki rapor {r.onceki.gun} günlük, bu rapor {o.gun} günlük. Farklar bu yüzden tek başına okunmamalı.
            </p>
          )}
        </Section>
      )}

      {/* --- Müdahale listesi --- */}
      {r.mudahale.length > 0 && (
        <Section label="Operasyondan müdahale edilebilecekler">
          <div className="flex flex-col gap-2.5">
            {r.mudahale.map((m) => (
              <div
                key={m.id}
                className={`${t.card} ${t.cardPad} border-l-[3px] ${
                  m.tone === 'negative' ? 'border-l-negative' : m.tone === 'positive' ? 'border-l-positive' : 'border-l-caution'
                }`}
              >
                <div className="flex flex-col gap-1.5">
                  <span className="text-[14px] font-semibold">{m.baslik}</span>
                  <span className="text-[13px] text-fg-2 leading-relaxed">{m.metin}</span>
                  {m.liste && m.liste.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5 mt-1">
                      {m.liste.map((x) => (
                        <li key={x} className="text-[12px] px-2 py-1 rounded-md bg-panel-2 border border-line text-fg-2">{x}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* --- Mağaza tablosu --- */}
      <Section label="Mağaza bazında">
        <div className={`${t.card} overflow-x-auto`}>
          <table className="w-full text-[13px] whitespace-nowrap">
            <thead>
              <tr className="text-fg-3 text-[12px]">
                <th className="text-left p-2.5 font-medium">Mağaza</th>
                <th className="text-right p-2.5 font-medium">Hareket</th>
                <th className="text-right p-2.5 font-medium">Ders</th>
                <th className="text-right p-2.5 font-medium">Sınav</th>
                <th className="text-right p-2.5 font-medium">Kullanan</th>
                <th className="text-right p-2.5 font-medium">PIN'li</th>
                <th className="text-left p-2.5 font-medium">Telefon son açılış</th>
              </tr>
            </thead>
            <tbody>
              {r.magazalar.map((m) => {
                const uyuyor = !m.telefonSon || Date.now() - m.telefonSon > 3 * 86400000;
                return (
                  <tr key={m.id} className="border-t border-line">
                    <td className={`p-2.5 ${m.hareket === 0 ? 'text-fg-3' : ''}`}>{m.ad}</td>
                    <td className="p-2.5 text-right tnum font-semibold">{sayi(m.hareket)}</td>
                    <td className="p-2.5 text-right tnum">{sayi(m.ders)}</td>
                    <td className={`p-2.5 text-right tnum ${m.ders > 20 && m.sinav === 0 ? 'text-caution font-semibold' : ''}`}>{m.sinav}</td>
                    <td className={`p-2.5 text-right tnum ${m.pinli >= 3 && m.kullanan * 2 < m.pinli ? 'text-caution font-semibold' : ''}`}>{m.kullanan}</td>
                    <td className="p-2.5 text-right tnum text-fg-3">{m.pinli}</td>
                    <td className={`p-2.5 ${uyuyor ? 'text-caution' : 'text-fg-3'}`}>{once(m.telefonSon)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      {/* --- Özellikler --- */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Section label="Hangi özellikler kullanılıyor">
          <BarListe rows={r.ozellikler} />
        </Section>
        <Section label="Kahve Operasyonu tarafı (panel)">
          <BarListe rows={r.panel} tone="bg-accent" />
        </Section>
      </div>

      {/* --- Saat dağılımı --- */}
      <Section label="Etkinlik saatleri">
        <div className={`${t.card} ${t.cardPad} flex flex-col gap-3`}>
          <div className="flex items-end gap-[3px] h-32 border-b border-line">
            {r.saatler.map((s) => (
              <div key={s.saat} className="flex-1 min-w-0 h-full flex items-end" title={`${String(s.saat).padStart(2, '0')}:00 · ${sayi(s.n)} hareket`}>
                <div
                  className={`w-full rounded-t ${s.n === enCokSaat.n && s.n > 0 ? 'bg-crema' : 'bg-accent'}`}
                  style={{ height: `${enCokSaat.n ? (s.n / enCokSaat.n) * 100 : 0}%`, minHeight: s.n ? 2 : 0 }}
                />
              </div>
            ))}
          </div>
          <div className="flex gap-[3px] text-[10px] text-fg-4 tnum">
            {r.saatler.map((s) => (
              <span key={s.saat} className="flex-1 min-w-0 text-center overflow-hidden">
                {s.saat % 3 === 0 ? String(s.saat).padStart(2, '0') : ''}
              </span>
            ))}
          </div>
          <p className="text-[12.5px] text-fg-2">
            En yoğun saat <b className="text-crema tnum">{String(enCokSaat.saat).padStart(2, '0')}:00</b> ({sayi(enCokSaat.n)} hareket).
            Mesai dışında (00:00–06:00) {sayi(geceToplam)} hareket var.
          </p>
        </div>
      </Section>

      {/* --- Gün gün --- */}
      {hazir('gunler') ? (
        <Section label="Gün gün">
          <GunGrafik rows={r.gunler} />
        </Section>
      ) : null}

      {/* --- Sınav hızı --- */}
      {hazir('sinavHizi') && (
        <Section label="Sınav hızı">
          <div className={`${t.card} ${t.cardPad} flex flex-col gap-2`}>
            <div className="flex flex-wrap gap-x-8 gap-y-2">
              <div>
                <div className="text-[24px] font-bold tnum leading-none">{sure(r.sinavHizi.medyanMs)}</div>
                <div className="text-[12px] text-fg-3 mt-1">teslim süresi ortalaması</div>
              </div>
              <div>
                <div className="text-[24px] font-bold tnum leading-none">
                  {r.sinavHizi.medyanMs ? Math.round(r.sinavHizi.medyanMs / 1000 / r.sinavHizi.soru) : '—'} sn
                </div>
                <div className="text-[12px] text-fg-3 mt-1">soru başına ({r.sinavHizi.soru} soruluk sınav)</div>
              </div>
              <div>
                <div className="text-[24px] font-bold tnum leading-none">{r.sinavHizi.yarim}</div>
                <div className="text-[12px] text-fg-3 mt-1">yarım kalan sınav</div>
              </div>
            </div>
            <p className="text-[12.5px] text-fg-2 leading-relaxed">
              Soru başına süre çok kısaysa iki ihtimal var: sorular fazla kolay ya da sınav hızla tıklanıyor.
              Soru havuzunu zorlaştırma kararı için bakılacak sayı budur.
            </p>
          </div>
        </Section>
      )}

      {/* --- Sayaçtan gelenler --- */}
      {hazir('ekranlar') && (
        <div className="grid lg:grid-cols-2 gap-5">
          <Section label={`Ekran kullanımı · ${sayi(r.ozet.acilis)} açılış`}>
            <BarListe rows={r.ekranlar} />
          </Section>
          <Section label="En çok bakılan reçeteler">
            {r.receteler.length ? <BarListe rows={r.receteler} tone="bg-caution" />
              : <Empty icon="coffee" text="Dönemde reçete açılmamış." />}
          </Section>
        </div>
      )}

      {/* --- Akademi --- */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Section label="En çok tamamlanan dersler">
          {r.dersler.length ? <BarListe rows={r.dersler} /> : <Empty icon="layers" text="Dönemde ders tamamlanmamış." />}
        </Section>
        <Section label="En çok girilen modül sınavları">
          {r.modulSinavlari.length ? <BarListe rows={r.modulSinavlari} tone="bg-positive" />
            : <Empty icon="target" text="Dönemde sınava girilmemiş." />}
        </Section>
      </div>

      {/* --- Evde ders çalışma --- */}
      {hazir('derslik') && (
        <Section label="Evde ders çalışma">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Derslik kodu olan mağaza" value={`${r.derslik.toplam}`} icon="cap" />
            <Stat label="Kodu kullanılan" value={`${r.derslik.kullanilan}`} icon="check"
              tone={r.derslik.kullanilan < r.derslik.toplam ? 'caution' : 'positive'} />
            <Stat label="Son derslik girişi" value={once(r.derslik.son)} icon="clock" />
            <Stat label="Vardiya saatinde açılan" value={`${r.derslik.mesaiSaatinde}`}
              hint="10:00–20:00 arası: evde değil, mağazada ikinci ekran"
              icon="info" tone={r.derslik.mesaiSaatinde ? 'caution' : 'neutral'} />
          </div>
          <p className="text-[12px] text-fg-3 mt-2 leading-relaxed">
            Derslik hesabı mağaza başınadır, kişiye bağlı değildir: kimin evde çalıştığı kaydedilmez.
            Buradaki saat, o mağazanın kodunun en son ne zaman kullanıldığını söyler.
          </p>
        </Section>
      )}

      {/* --- Veri bekleyen bölümler --- */}
      {bekleyen.length > 0 && (
        <Section label="Veri birikince açılacak bölümler">
          <div className={`${t.card} ${t.cardPad} flex flex-col gap-2.5`}>
            {bekleyen.map((b) => (
              <div key={b.id} className="flex gap-2.5 text-[13px]">
                <Icon name="clock" size={15} className="text-fg-4 shrink-0 mt-0.5" />
                <span><b className="text-crema">{b.baslik}</b> — <span className="text-fg-2">{b.not}</span></span>
              </div>
            ))}
          </div>
        </Section>
      )}

      <p className="text-[12px] text-fg-4 leading-relaxed">
        Bu rapor {sayi(r.okuma)} belge okudu — Spark planının günlük 50.000 okuma sınırının
        %{((r.okuma / 50000) * 100).toFixed(1)}'i. Mağaza sayacından {sayi(r.sayacGunu)} mağaza-gün kaydı geldi.
        Ders ve modül adları uygulamanın kendi müfredatından okundu, okuma harcamadı.
      </p>
    </>
  );
};

/* ================= Gün gün çubukları ================= */

const GunGrafik: React.FC<{ rows: { gun: string; n: number }[] }> = ({ rows }) => {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const toplam = rows.reduce((n, r) => n + r.n, 0);
  const ilkUc = [...rows].sort((a, b) => b.n - a.n).slice(0, 3);
  const ilkUcPay = toplam ? Math.round((ilkUc.reduce((n, r) => n + r.n, 0) / toplam) * 100) : 0;
  return (
    <div className={`${t.card} ${t.cardPad} flex flex-col gap-3`}>
      <div className="flex items-end gap-[3px] h-28 border-b border-line">
        {rows.map((r) => (
          <div key={r.gun} className="flex-1 min-w-0 h-full flex items-end" title={`${r.gun} · ${sayi(r.n)} hareket`}>
            <div
              className={`w-full rounded-t ${ilkUc.some((x) => x.gun === r.gun) ? 'bg-caution' : 'bg-accent'}`}
              style={{ height: `${(r.n / max) * 100}%`, minHeight: r.n ? 2 : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-[3px] text-[10px] text-fg-4 tnum">
        {rows.map((r, i) => (
          <span key={r.gun} className="flex-1 min-w-0 text-center overflow-hidden">
            {i % 2 === 0 ? r.gun.slice(8) : ''}
          </span>
        ))}
      </div>
      <p className="text-[12.5px] text-fg-2">
        En hareketli üç gün toplamın <b className="text-crema tnum">%{ilkUcPay}</b>'ini taşıyor.
        {ilkUcPay >= 60 && ' Bu kadar yığılma, kullanımın düzenli bir ritme oturmadığını gösterir.'}
      </p>
    </div>
  );
};
