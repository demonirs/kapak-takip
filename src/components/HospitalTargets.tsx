import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, RefreshCw, RotateCcw, Save, Target } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getActiveCity, supabase } from '../lib/supabase';

type Hospital = { id: number; ad: string; aktif: boolean };
type SixMonthTarget = { hastane_id: number; hedef: number };
type MonthlyActual = { hastane_id: number; gerceklesen: number };
type TargetStatus = {
  hastane_id: number;
  hedef: number;
  gerceklesen: number;
  kalan: number;
  gerceklesme_yuzdesi: number | null;
};

function currentPeriod(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return `${month >= 12 ? year : month < 6 ? year - 1 : year}-${month >= 6 && month < 12 ? '06' : '12'}-01`;
}

function nextPeriod(start: string, offset: number): string {
  const [year, month] = start.split('-').map(Number);
  const date = new Date(year, month - 1 + offset * 6, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}

function periodLabel(start: string): string {
  const [year, month] = start.split('-').map(Number);
  return month === 12
    ? `1 Aralık ${year} – 31 Mayıs ${year + 1}`
    : `1 Haziran ${year} – 30 Kasım ${year}`;
}

function errorMessage(cause: unknown, fallback: string): string {
  if (cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string') {
    return cause.message;
  }
  return fallback;
}

export default function HospitalTargets() {
  const { profile } = useAuth();
  const admin = profile?.role === 'admin';
  const [period, setPeriod] = useState(currentPeriod);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [statuses, setStatuses] = useState<TargetStatus[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestId = useRef(0);

  const fetchPeriod = useCallback(async (request: number) => {
    if (getActiveCity() !== 'ankara') {
      throw new Error('Hastane Hedefleri şu anda yalnızca Ankara veritabanında yapılandırıldı.');
    }

    const endExclusive = nextPeriod(period, 1);
    const [hospitalResult, targetResult, actualResult] = await Promise.all([
      supabase.from('hastaneler').select('id,ad,aktif').eq('aktif', true).order('ad'),
      supabase.from('hastane_alti_aylik_hedefleri')
        .select('hastane_id,hedef').eq('donem_baslangic', period),
      supabase.from('v_hastane_aylik_gerceklesmeler')
        .select('hastane_id,gerceklesen').gte('donem', period).lt('donem', endExclusive),
    ]);

    if (hospitalResult.error) throw hospitalResult.error;
    if (targetResult.error) throw targetResult.error;
    if (actualResult.error) throw actualResult.error;

    const hs = (hospitalResult.data ?? []) as Hospital[];
    const targetById = new Map(((targetResult.data ?? []) as SixMonthTarget[])
      .map(row => [row.hastane_id, row.hedef]));
    const actualById = new Map<number, number>();
    for (const row of (actualResult.data ?? []) as MonthlyActual[]) {
      actualById.set(row.hastane_id, (actualById.get(row.hastane_id) ?? 0) + row.gerceklesen);
    }

    const nextStatuses: TargetStatus[] = hs.map(hospital => {
      const target = targetById.get(hospital.id) ?? 0;
      const actual = actualById.get(hospital.id) ?? 0;
      return {
        hastane_id: hospital.id,
        hedef: target,
        gerceklesen: actual,
        kalan: Math.max(target - actual, 0),
        gerceklesme_yuzdesi: target > 0 ? Math.round((actual / target) * 1000) / 10 : null,
      };
    });

    if (request !== requestId.current) return;
    setHospitals(hs);
    setStatuses(nextStatuses);
    setDrafts(Object.fromEntries(nextStatuses.map(row => [row.hastane_id, String(row.hedef)])));
  }, [period]);

  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError('');
    setMessage('');
    try {
      await fetchPeriod(request);
    } catch (cause) {
      if (request !== requestId.current) return;
      setHospitals([]);
      setStatuses([]);
      setError(errorMessage(cause, 'Hastane hedefleri yüklenemedi.'));
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [fetchPeriod]);

  useEffect(() => { void load(); }, [load]);

  const statusById = useMemo(() => new Map(statuses.map(s => [s.hastane_id, s])), [statuses]);
  const totals = useMemo(() => hospitals.reduce((sum, hospital) => {
    const row = statusById.get(hospital.id);
    sum.target += row?.hedef ?? 0;
    sum.actual += row?.gerceklesen ?? 0;
    sum.remaining += row?.kalan ?? 0;
    return sum;
  }, { target: 0, actual: 0, remaining: 0 }), [hospitals, statusById]);

  async function saveTarget(hospital: Hospital, requestedValue?: number) {
    if (!admin || savingId !== null || loading || getActiveCity() !== 'ankara') return;
    const draft = drafts[hospital.id] ?? '';
    const value = requestedValue ?? Number(draft);
    if ((requestedValue === undefined && draft.trim() === '') || !Number.isSafeInteger(value) || value < 0) {
      setError('Hedef 0 veya daha büyük bir tam sayı olmalı.');
      return;
    }

    const previous = statusById.get(hospital.id)?.hedef ?? 0;
    if (requestedValue === 0 && previous > 0 &&
      !window.confirm(`${hospital.ad} için ${periodLabel(period)} hedefi sıfırlansın mı? Vaka kayıtları silinmez.`)) {
      return;
    }

    const request = requestId.current;
    setSavingId(hospital.id);
    setError('');
    setMessage('');
    try {
      const { error: saveError } = await supabase.from('hastane_alti_aylik_hedefleri').upsert(
        { hastane_id: hospital.id, donem_baslangic: period, hedef: value },
        { onConflict: 'hastane_id,donem_baslangic' },
      );
      if (saveError) throw saveError;
      await fetchPeriod(request);
      if (request === requestId.current) {
        setMessage(value === 0
          ? `${hospital.ad} için ${periodLabel(period)} hedefi sıfırlandı.`
          : `${hospital.ad} için ${periodLabel(period)} hedefi kaydedildi.`);
      }
    } catch (cause) {
      if (request === requestId.current) {
        setError(errorMessage(cause, 'Hedef kaydedilemedi veya güncel veriler yüklenemedi.'));
      }
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-3 py-5 text-slate-100 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold sm:text-2xl">
            <Target className="h-6 w-6 text-cyan-400" /> Hastane Hedefleri
          </h1>
          <p className="mt-1 text-sm text-slate-400">6 aylık vaka hedefleri ve gerçekleşme durumu</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="h-4 w-4 text-slate-400" />
          <button type="button" onClick={() => setPeriod(old => nextPeriod(old, -1))}
            disabled={savingId !== null} aria-label="Önceki 6 aylık dönem"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-50">‹</button>
          <span className="min-w-[220px] text-center text-sm font-medium" aria-live="polite">{periodLabel(period)}</span>
          <button type="button" onClick={() => setPeriod(old => nextPeriod(old, 1))}
            disabled={savingId !== null} aria-label="Sonraki 6 aylık dönem"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-50">›</button>
          <button type="button" onClick={() => void load()} disabled={loading || savingId !== null} aria-label="Yenile"
            className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Hastane', hospitals.length],
          ['Toplam hedef', totals.target],
          ['Gerçekleşen', totals.actual],
          ['Kalan', totals.remaining],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">{label}</p>
            <p className="mt-1 text-2xl font-semibold">{value}</p>
          </div>
        ))}
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}
      {message && <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</div>}
      {admin && <p className="text-xs text-slate-400">Hedefleri yalnızca yönetici düzenleyebilir. Hedefi değiştirip Kaydet'e basabilir veya Hedefi sıfırla seçeneğini kullanabilirsin.</p>}
      {!admin && <p className="text-xs text-slate-400">Hedefler görüntüleme modunda. Düzenleme yetkisi yöneticidedir.</p>}

      <div className="grid gap-3 md:grid-cols-2">
        {hospitals.map(hospital => {
          const row = statusById.get(hospital.id);
          const target = row?.hedef ?? 0;
          const actual = row?.gerceklesen ?? 0;
          const remaining = row?.kalan ?? 0;
          const percent = row?.gerceklesme_yuzdesi ?? null;
          const draft = drafts[hospital.id] ?? '0';
          const validDraft = draft.trim() !== '' && Number.isSafeInteger(Number(draft)) && Number(draft) >= 0;
          const changed = validDraft && Number(draft) !== target;
          return (
            <section key={hospital.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <h2 className="mb-3 text-sm font-semibold leading-snug">{hospital.ad}</h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div><p className="text-xs text-slate-400">Hedef</p><p className="text-lg font-semibold">{target}</p></div>
                <div><p className="text-xs text-slate-400">Gerçekleşen</p><p className="text-lg font-semibold text-cyan-300">{actual}</p></div>
                <div><p className="text-xs text-slate-400">Kalan</p><p className="text-lg font-semibold">{remaining}</p></div>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
                <div className="h-full rounded-full bg-cyan-500" style={{ width: `${percent === null ? 0 : Math.min(percent, 100)}%` }} />
              </div>
              <p className="mt-2 text-xs text-slate-400">
                {percent === null ? 'Hedef belirlenmedi' : `%${percent.toLocaleString('tr-TR')} gerçekleşti`}
              </p>
              {admin && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                  <label htmlFor={`target-${hospital.id}`} className="text-xs text-slate-400">Yeni hedef</label>
                  <input id={`target-${hospital.id}`} type="number" min="0" step="1" value={draft}
                    onChange={e => setDrafts(old => ({ ...old, [hospital.id]: e.target.value }))}
                    className="min-w-0 w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm" />
                  <button type="button" onClick={() => void saveTarget(hospital)}
                    disabled={!changed || savingId !== null || loading}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg bg-cyan-700 px-3 py-2 text-xs font-semibold hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-40">
                    <Save className="h-4 w-4" /> {savingId === hospital.id ? 'Kaydediliyor' : 'Kaydet'}
                  </button>
                  <button type="button" onClick={() => void saveTarget(hospital, 0)}
                    disabled={target === 0 || savingId !== null || loading}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-700/60 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-900/30 disabled:cursor-not-allowed disabled:opacity-40">
                    <RotateCcw className="h-4 w-4" /> Hedefi sıfırla
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      {!loading && hospitals.length === 0 && !error && <p className="text-sm text-slate-400">Gösterilecek hastane bulunamadı.</p>}
    </div>
  );
}
