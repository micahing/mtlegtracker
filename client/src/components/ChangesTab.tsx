import { useEffect, useState } from 'react';
import { Activity, GraduationCap, MapPin } from 'lucide-react';
import type { CategorySummary, ChangesResponse, ChangeType } from '../../../shared/types.js';
import { fetchChanges } from '../api.js';

interface ChangesTabProps {
  categories: CategorySummary[];
  dataVersion: number;
  onOpenBill: (billId: number) => void;
}

const BADGE_COLORS: Record<ChangeType, string> = {
  NEW_DRAFT: 'bg-sky-100 text-sky-800',
  BILL_INTRODUCED: 'bg-emerald-100 text-emerald-800',
  STATUS_CHANGED: 'bg-amber-100 text-amber-800',
  TITLE_CHANGED: 'bg-purple-100 text-purple-800',
  SUBJECTS_CHANGED: 'bg-slate-200 text-slate-800',
  TEXT_ADDED: 'bg-teal-100 text-teal-800',
};

export function ChangesTab({ categories, dataVersion, onOpenBill }: ChangesTabProps) {
  const [windowVal, setWindowVal] = useState<'24h' | '7d' | 'all'>('24h');
  const [syncRunId, setSyncRunId] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [data, setData] = useState<ChangesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchChanges(
      {
        window: syncRunId ? undefined : windowVal,
        syncRunId: syncRunId ? Number(syncRunId) : undefined,
        category: category || undefined,
      },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) setData(res);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load changes');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [windowVal, syncRunId, category, dataVersion]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Morning Changes &amp; Sync History</h2>
          <p className="text-xs text-slate-500">
            Tracks new drafts, LC → HB/SB introductions, status advances, and title/subject edits across refreshes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(['24h', '7d', 'all'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setSyncRunId('');
                  setWindowVal(w);
                }}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  !syncRunId && windowVal === w
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {w === '24h' ? 'Last 24h' : w === '7d' ? 'Last 7d' : 'All'}
              </button>
            ))}
          </div>

          <select
            value={syncRunId}
            onChange={(e) => setSyncRunId(e.target.value)}
            aria-label="Filter by sync run"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="">All Sync Runs</option>
            {(data?.runs ?? []).map((r) => (
              <option key={r.id} value={String(r.id)}>
                Run #{r.id} · {new Date(r.startedAt).toLocaleString()}
                {r.status === 'failed'
                  ? ' (Failed)'
                  : r.status === 'running'
                    ? ' (Running)'
                    : r.isBaseline
                      ? ' (Baseline)'
                      : ` (+${r.newCount} new, ${r.updatedCount} upd)`}
              </option>
            ))}
          </select>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter changes by collection"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="">All Collections</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        {error && (
          <div className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {error}
          </div>
        )}
        {loading && !data ? (
          <div className="p-10 text-center text-xs text-slate-400">Loading change history...</div>
        ) : !data || data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center text-slate-500">
            <Activity className="mb-3 h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-700">No recorded changes in this window</p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Your first sync sets a silent baseline so 4,600+ existing drafts don&apos;t flood this feed. Run{' '}
              <strong>Refresh Data</strong> (or <code className="rounded bg-slate-100 px-1">npm run sync</code>)
              tomorrow morning to see everything that moved.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.items.map((ch) => (
              <li key={ch.id}>
                <button
                  type="button"
                  onClick={() => onOpenBill(ch.billId)}
                  className="flex w-full items-start justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-sky-50/40"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">{ch.displayNumber}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${BADGE_COLORS[ch.changeType]}`}
                      >
                        {ch.changeType}
                      </span>
                      {ch.isWesternMtSignal && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                          <MapPin className="h-2.5 w-2.5" /> W. MT
                        </span>
                      )}
                      {ch.isMusUmSignal && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                          <GraduationCap className="h-2.5 w-2.5" /> MUS / UM
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs font-medium text-slate-900">{ch.shortTitle}</div>
                    <div className="mt-0.5 text-xs text-slate-600">{ch.summary}</div>
                    {(ch.oldValue || ch.newValue) && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        {ch.oldValue && <span className="line-through">{ch.oldValue}</span>}
                        {ch.oldValue && ch.newValue && ' → '}
                        {ch.newValue && <span className="font-medium text-slate-800">{ch.newValue}</span>}
                      </div>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400">
                    {new Date(ch.detectedAt).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
