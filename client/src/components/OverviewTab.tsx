import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Download,
  Droplets,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Landmark,
  RefreshCw,
  Scale,
} from 'lucide-react';
import type { OverviewResponse } from '../../../shared/types.js';
import { IS_STATIC_MODE, buildExportUrl, downloadStaticExport } from '../api.js';
import { useTheme } from '../theme.js';

export interface OpenAllBillsOptions {
  stage?: string;
  hasTextOnly?: boolean;
  introducedOnly?: boolean;
  fiscalNoteOnly?: boolean;
}

interface OverviewTabProps {
  overview: OverviewResponse | null;
  loading: boolean;
  syncRunning: boolean;
  onStartSync: () => void;
  onSelectCollection: (categoryId: string, options?: { westernMtOnly?: boolean; hasTextOnly?: boolean }) => void;
  onSelectSubject: (subjectCode: string) => void;
  onOpenAllBills: (options?: OpenAllBillsOptions) => void;
  onOpenChanges: () => void;
  onOpenBill: (billId: number) => void;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatPct(part: number, total: number): string {
  if (total <= 0) return '0%';
  const pct = (part / total) * 100;
  return pct > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
}

export function OverviewTab({
  overview,
  loading,
  syncRunning,
  onStartSync,
  onSelectCollection,
  onSelectSubject,
  onOpenAllBills,
  onOpenChanges,
  onOpenBill,
}: OverviewTabProps) {
  const { effectiveTheme } = useTheme();
  const isDark = effectiveTheme === 'dark';

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const axisLabelColor = isDark ? '#cbd5e1' : '#334155';
  const tooltipStyle = isDark
    ? {
        borderRadius: 8,
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        color: '#f1f5f9',
        fontSize: 12,
      }
    : {
        borderRadius: 8,
        backgroundColor: '#ffffff',
        borderColor: '#cbd5e1',
        color: '#0f172a',
        fontSize: 12,
      };
  const stageBarFill = isDark ? '#38bdf8' : '#0f172a';
  const topicBarFill = isDark ? '#0ea5e9' : '#0284c7';

  if (loading && !overview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-slate-500">
        Loading Montana legislative overview...
      </div>
    );
  }

  if (!overview || overview.kpis.totalBills === 0) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-sky-200 bg-white p-10 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-sky-50 text-sky-600">
          <Droplets className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900">Ready to Sync 2027 Montana Legislation</h2>
        <p className="mt-2 text-sm text-slate-600">
          Your local SQLite database is currently empty. Run an initial sync to pull all active 70th Legislature
          drafts, bills, legislators, committees, and all 156 official topics from{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">api-public.legmt.gov</code>.
        </p>
        <button
          type="button"
          onClick={onStartSync}
          disabled={syncRunning}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${syncRunning ? 'animate-spin' : ''}`} />
          {syncRunning ? 'Syncing 2027 Session...' : 'Run Initial Sync (2027 Session)'}
        </button>
      </div>
    );
  }

  const { kpis, categories, topSubjects, stageBreakdown, chamberPartyBreakdown, recentChanges } = overview;

  const partyTotals = chamberPartyBreakdown.reduce<Record<string, number>>((acc, row) => {
    const key = row.party === 'R' ? 'Republican' : row.party === 'D' ? 'Democrat' : 'Other / Unassigned';
    acc[key] = (acc[key] ?? 0) + row.count;
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {/* High-Level Session KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onOpenAllBills()}
          className="group rounded-xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-slate-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>Total Legislation</span>
            <Landmark className="h-4 w-4 text-slate-400 group-hover:text-slate-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-slate-900">
            {kpis.totalBills.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.introducedCount.toLocaleString()} introduced · {kpis.draftCount.toLocaleString()} LC drafts
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenAllBills({ introducedOnly: true })}
          className="group rounded-xl border border-sky-200 bg-sky-50/40 p-5 text-left shadow-xs transition hover:border-sky-300 hover:bg-sky-50/70"
        >
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-sky-700">
            <span>Introduced Bills</span>
            <FileCheck2 className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-sky-950">
            {kpis.introducedCount.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-sky-700">
            {formatPct(kpis.introducedCount, kpis.totalBills)} of session ·{' '}
            {kpis.inCommitteeCount.toLocaleString()} in committee
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenAllBills({ hasTextOnly: true })}
          className="group rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 text-left shadow-xs transition hover:border-emerald-300 hover:bg-emerald-50/70"
        >
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-emerald-800">
            <span>With Drafted Text</span>
            <FileText className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-emerald-950">
            {kpis.hasTextCount.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-emerald-800">
            {formatPct(kpis.hasTextCount, kpis.totalBills)} of session · full-text searchable
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenAllBills({ fiscalNoteOnly: true })}
          className="group rounded-xl border border-amber-200 bg-amber-50/40 p-5 text-left shadow-xs transition hover:border-amber-300 hover:bg-amber-50/70"
        >
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-amber-800">
            <span>Fiscal &amp; Legal Notes</span>
            <Scale className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-amber-950">
            {kpis.fiscalNoteCount.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-amber-800">
            Fiscal notes · {kpis.legalNoteCount.toLocaleString()} legal reviews
          </div>
        </button>
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Curated Policy Collections</h2>
              <p className="text-xs text-slate-500">Click any bar to inspect and export that collection</p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categories}
                layout="vertical"
                margin={{ top: 4, right: 20, bottom: 4, left: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 12, fill: axisTickColor }} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={175}
                  tick={{ fontSize: 12, fill: axisLabelColor }}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: number, name: string) => [
                    value.toLocaleString(),
                    name === 'westernMtSignal' ? 'W. MT Signal' : 'Total Bills',
                  ]}
                />
                <Bar
                  dataKey="total"
                  name="Total Bills"
                  radius={[0, 4, 4, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => {
                    if (entry?.id) onSelectCollection(String(entry.id));
                  }}
                >
                  {categories.map((c) => (
                    <Cell key={c.id} fill={c.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Legislative Pipeline Stages</h2>
              <p className="text-xs text-slate-500">Click any stage to filter All Legislation</p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={stageBreakdown.slice(0, 8)}
                layout="vertical"
                margin={{ top: 4, right: 20, bottom: 4, left: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 12, fill: axisTickColor }} />
                <YAxis
                  type="category"
                  dataKey="stage"
                  width={185}
                  tick={{ fontSize: 11, fill: axisLabelColor }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  dataKey="count"
                  name="Bills"
                  fill={stageBarFill}
                  radius={[0, 4, 4, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => {
                    if (entry?.stage) onOpenAllBills({ stage: String(entry.stage) });
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Secondary Row: Top Official Topics + Sponsor Split & Recent Changes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Top Official Legislature Topics</h2>
              <p className="text-xs text-slate-500">
                Top 12 of 156 synced official subjects — click any bar to browse locally
              </p>
            </div>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topSubjects.slice(0, 12)}
                layout="vertical"
                margin={{ top: 4, right: 20, bottom: 4, left: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 12, fill: axisTickColor }} />
                <YAxis
                  type="category"
                  dataKey="description"
                  width={180}
                  tick={{ fontSize: 11, fill: axisLabelColor }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  dataKey="total"
                  name="Bills"
                  fill={topicBarFill}
                  radius={[0, 4, 4, 0]}
                  className="cursor-pointer"
                  onClick={(entry) => {
                    if (entry?.code) onSelectSubject(String(entry.code));
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <div className="flex flex-col gap-6">
          {/* Sponsor Party Summary */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">Sponsor / Requester Party Split</h2>
            <div className="mt-3 grid grid-cols-3 gap-3">
              {Object.entries(partyTotals).map(([label, count]) => (
                <div key={label} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-xs font-medium text-slate-500">{label}</div>
                  <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                    {count.toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Morning Changes Preview (Local) or Public Snapshot Card (GitHub Pages) */}
          {IS_STATIC_MODE ? (
            <section className="flex flex-1 flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div>
                <h2 className="text-base font-semibold text-slate-900">About This Public Snapshot</h2>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  This read-only snapshot is refreshed from the official public{' '}
                  <a
                    href="https://www.legmt.gov/reference/api/"
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-sky-700 underline hover:text-sky-900"
                  >
                    Montana Legislature REST API
                  </a>
                  . Use quick search, granular filters, saved views, custom watchlists, drafted bill text search,
                  and CSV/JSON exports right in your browser.
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  Want local SQLite persistence, personal bill notes, morning diff tracking, or full 7-sheet
                  Excel exports? Run{' '}
                  <a
                    href="https://github.com/micahing/mtlegtracker"
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-slate-700 underline hover:text-slate-900"
                  >
                    mtlegtracker locally
                  </a>
                  .
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => void downloadStaticExport('csv', { category: 'western-mt-water' })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5 text-sky-700" />
                  Western MT Water (.csv)
                </button>
                <button
                  type="button"
                  onClick={() => void downloadStaticExport('csv', {})}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-700" />
                  All Legislation (.csv)
                </button>
              </div>
            </section>
          ) : (
            <section className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  Latest Morning Changes (24h){' '}
                  {kpis.changesLast24h > 0 && (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                      {kpis.changesLast24h}
                    </span>
                  )}
                </h2>
                <button
                  type="button"
                  onClick={onOpenChanges}
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                >
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              {recentChanges.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  <p>No changes detected in the last 24 hours.</p>
                  <p className="mt-1">
                    The initial sync sets a clean baseline; future morning refreshes will highlight new drafts,
                    bill introductions, and status moves here.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {recentChanges.slice(0, 6).map((ch) => (
                    <li key={ch.id} className="py-2">
                      <button
                        type="button"
                        onClick={() => onOpenBill(ch.billId)}
                        className="flex w-full items-start justify-between gap-3 text-left hover:text-sky-700"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-900">
                              {ch.displayNumber}
                            </span>
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              {ch.changeType}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-600">{ch.summary}</p>
                        </div>
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {formatShortDate(ch.detectedAt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3">
                <a
                  href={buildExportUrl('xlsx', {}, 'workbook')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                  Export Full 7-Sheet Workbook (.xlsx)
                </a>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
