import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, RefreshCw, RotateCcw, Save, Target } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getActiveCity, supabase } from '../lib/supabase';

type Hospital = { id: number; ad: string; aktif: boolean };
type MonthlyTarget = { hastane_id: number; hedef: number };
type MonthlyActual = { hastane_id: number; gerceklesen: number };
type TargetStatus = {
  hastane_id: number;
  hedef: number;
  gerceklesen: number;
  kalan: number;
  gerceklesme_yuzdesi: number | null;
};

function currentMonth(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 7);
}

function monthLabel(value: string): string {
  return new Date(`${value}-01T12:00:00`).toLocaleDateString('tr-TR', {
    month: 'long', year: 'numeric',
  });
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
  const [month, setMonth] = useState(currentMonth);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [statuses, setStatuses] = useState<TargetStatus[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const fetchMonth = useCallback(async () => {
    if (getActiveCity() !== 'ankara') {
      throw new Error('Hastane Hedefleri şu anda yalnızca Ankara veritabanında yapılandırıldı.');
    }

    const period = `${month}-01`;
    const [hospitalResult, targetResult, actualResult] = await Promise.all([
      supabase.from('hastaneler').select('id,ad,aktif').eq('aktif', true).order('ad'),
      supabase.from('hastane_hedefleri').select('hastane_id,hedef').eq('donem', period),
      supabase.from('v_hastane_aylik_gerceklesmeler')
        .select('hastane_id,gerceklesen').eq('donem', period),
    ]);

    if (hospitalResult.error) throw hospitalResult.error;
    if (targetResult.error) throw targetResult.error;
    if (actualResult.error) throw actualResult.error;

    const hs = (hospitalResult.data ?? []) as Hospital[];
    const targetById = new Map(((targetResult.data ?? []) as MonthlyTarget[])
      .map(row => [row.hastane_id, row.hedef]));
    const actualById = new Map(((actualResult.data ?? []) as MonthlyActual[])
      .map(row => [row.hastane_id, row.gerceklesen]));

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

    setHospitals(hs);
    setStatuses(nextStatuses);
    setDrafts(Object.fromEntries(nextStatuses.map(row => [row.hastane_id, String(row.hedef)])));
  }, [month]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      await fetchMonth();
    } catch (cause) {
      setHospitals([]);
      setStatuses([]);
      setError(errorMessage(cause, 'Hastane hedefleri yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [fetchMonth]);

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
      !window.confirm(`${hospital.ad} için ${monthLabel(month)} hedefi sıfırlansın mı? Vaka kayıtları silinmez.`)) {
      return;
    }

    setSavingId(hospital.id);
    setError('');
    setMessage('');
    try {
      const { error: saveError } = await supabase.from('hastane_hedefleri').upsert(
        { hastane_id: hospital.id, donem: `${month}-01`, hedef: value },
        { onConflict: 'hastane_id,donem' },
      );
      if (saveError) throw saveError;
      await fetchMonth();
      setMessage(value === 0
        ? `${hospital.ad} için ${monthLabel(month)} hedefi sıfırlandı.`
        : `${hospital.ad} için ${monthLabel(month)} hedefi kaydedildi.`);
    } catch (cause) {
      setError(errorMessage(cause, 'Hedef kaydedilemedi veya güncel veriler yüklenemedi.'));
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
          <p className="mt-1 text-sm text-slate-400">Aylık vaka hedefleri ve gerçekleşme durumu</p>
        </div>
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-slate-400" />
          <label htmlFor="target-month" className="sr-only">Hedef ayı</label>
          <input id="target-month" type="month" value={month} disabled={savingId !== null}
            onChange={e => setMonth(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white" />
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
      {admin && <p className="text-xs text-slate-400">Hedefleri yalnızca yönetici düzenleyebilir. Yanlış hedefi değiştirip Kaydet'e basabilir veya Hedefi sıfırla seçeneğini kullanabilirsin.</p>}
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
