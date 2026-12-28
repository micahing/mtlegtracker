import { useCallback, useEffect, useId, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  MapPin,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { BillFilters, BillListItem, BillsResponse, CategoryTier } from '../../../shared/types.js';
import {
  IS_STATIC_MODE,
  buildExportUrl,
  downloadStaticExport,
  fetchBills,
  patchBillOverride,
} from '../api.js';

interface BillTableViewProps {
  title: string;
  subtitle?: string;
  fixedCategory?: string;
  fixedSubjects?: string[];
  subjectMode?: 'any' | 'all';
  initialWesternMtOnly?: boolean;
  initialHasTextOnly?: boolean;
  initialStage?: string;
  availableStages: string[];
  dataVersion: number;
  onOpenBill: (billId: number) => void;
  onDataMutated: () => void;
}

const TIER_STYLES: Record<CategoryTier, string> = {
  direct: 'bg-sky-100 text-sky-800 border-sky-200',
  indirect: 'bg-amber-100 text-amber-800 border-amber-200',
  manual: 'bg-purple-100 text-purple-800 border-purple-200',
};

export function BillTableView({
  title,
  subtitle,
  fixedCategory,
  fixedSubjects,
  subjectMode = 'any',
  initialWesternMtOnly = false,
  initialHasTextOnly = false,
  initialStage = '',
  availableStages,
  dataVersion,
  onOpenBill,
  onDataMutated,
}: BillTableViewProps) {
  const captionId = useId();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [tier, setTier] = useState<CategoryTier | ''>('');
  const [stage, setStage] = useState(initialStage);
  const [party, setParty] = useState('');
  const [chamber, setChamber] = useState('');
  const [westernMtOnly, setWesternMtOnly] = useState(initialWesternMtOnly);
  const [musUmOnly, setMusUmOnly] = useState(false);
  const [hasTextOnly, setHasTextOnly] = useState(initialHasTextOnly);
  const [starredOnly, setStarredOnly] = useState(false);
  const [introducedOnly, setIntroducedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<NonNullable<BillFilters['sortBy']>>(
    fixedCategory ? 'score' : 'number',
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(fixedCategory ? 'desc' : 'asc');
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const [response, setResponse] = useState<BillsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  useEffect(() => {
    setWesternMtOnly(initialWesternMtOnly);
    setHasTextOnly(initialHasTextOnly);
    setPage(1);
  }, [initialWesternMtOnly, initialHasTextOnly, fixedCategory]);

  useEffect(() => {
    setStage(initialStage);
    setPage(1);
  }, [initialStage]);

  useEffect(() => {
    setPage(1);
  }, [fixedCategory, fixedSubjects?.join(','), subjectMode]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQ(searchInput);
      setPage(1);
    }, 220);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  const activeFilters: BillFilters = {
    category: fixedCategory || undefined,
    tier: tier || undefined,
    subjects: fixedSubjects && fixedSubjects.length > 0 ? fixedSubjects : undefined,
    subjectMode,
    westernMtOnly: westernMtOnly || undefined,
    musUmOnly: musUmOnly || undefined,
    hasTextOnly: hasTextOnly || undefined,
    introducedOnly: introducedOnly || undefined,
    stage: stage || undefined,
    party: party || undefined,
    chamber: chamber || undefined,
    starredOnly: starredOnly || undefined,
    q: debouncedQ || undefined,
    sortBy,
    sortDir,
    page,
    pageSize,
  };

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setLoading(true);
        setError(null);
        const data = await fetchBills(activeFilters, signal);
        if (!signal?.aborted) {
          setResponse(data);
        }
      } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load bills');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      fixedCategory,
      fixedSubjects?.join(','),
      subjectMode,
      tier,
      westernMtOnly,
      musUmOnly,
      hasTextOnly,
      introducedOnly,
      stage,
      party,
      chamber,
      starredOnly,
      debouncedQ,
      sortBy,
      sortDir,
      page,
      dataVersion,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function handleSort(column: NonNullable<BillFilters['sortBy']>, label: string) {
    let nextDir: 'asc' | 'desc' = 'asc';
    if (sortBy === column) {
      nextDir = sortDir === 'asc' ? 'desc' : 'asc';
    } else if (column === 'score' || column === 'updated') {
      nextDir = 'desc';
    }
    setSortBy(column);
    setSortDir(nextDir);
    setPage(1);
    setSortAnnouncement(`Sorted by ${label}, ${nextDir === 'asc' ? 'ascending' : 'descending'}`);
  }

  async function handleToggleStar(bill: BillListItem, e: React.MouseEvent) {
    e.stopPropagation();
    const nextStarred = !bill.starred;
    setResponse((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.id === bill.id ? { ...item, starred: nextStarred } : item,
            ),
          }
        : prev,
    );
    try {
      await patchBillOverride(bill.id, { starred: nextStarred });
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update star status');
      void load();
    }
  }

  function clearFilters() {
    setSearchInput('');
    setDebouncedQ('');
    setTier('');
    setStage('');
    setParty('');
    setChamber('');
    setWesternMtOnly(false);
    setMusUmOnly(false);
    setHasTextOnly(false);
    setStarredOnly(false);
    setIntroducedOnly(false);
    setPage(1);
  }

  const hasFilters = Boolean(
    searchInput ||
      tier ||
      stage ||
      party ||
      chamber ||
      westernMtOnly ||
      musUmOnly ||
      hasTextOnly ||
      starredOnly ||
      introducedOnly,
  );

  const total = response?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const items = response?.items ?? [];

  function renderSortIcon(col: NonNullable<BillFilters['sortBy']>) {
    if (sortBy !== col) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
    );
  }

  function ariaSortFor(col: NonNullable<BillFilters['sortBy']>): 'ascending' | 'descending' | undefined {
    if (sortBy !== col) return undefined;
    return sortDir === 'asc' ? 'ascending' : 'descending';
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white shadow-xs">
      {/* Header + Export Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 id={captionId} className="text-base font-semibold text-slate-900">
            {title}{' '}
            <span className="ml-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
              {total.toLocaleString()}
            </span>
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export view:
          </span>
          {IS_STATIC_MODE ? (
            (['csv', 'json'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => void downloadStaticExport(fmt, activeFilters)}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium uppercase text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
              >
                .{fmt}
              </button>
            ))
          ) : (
            (['xlsx', 'csv', 'json'] as const).map((fmt) => (
              <a
                key={fmt}
                href={buildExportUrl(fmt, activeFilters, 'filtered')}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium uppercase text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
              >
                .{fmt}
              </a>
            ))
          )}
        </div>
      </div>

      {/* Filter Controls */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
        <div className="relative min-w-[210px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search number, title, bill text, sponsor, or subject..."
            aria-label="Search legislation"
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
          />
        </div>

        {fixedCategory && (
          <select
            value={tier}
            onChange={(e) => {
              setTier(e.target.value as CategoryTier | '');
              setPage(1);
            }}
            aria-label="Filter by match tier"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="">All Tiers</option>
            <option value="direct">Direct Match</option>
            <option value="indirect">Indirect Match</option>
            <option value="manual">Manual Include</option>
          </select>
        )}

        <select
          value={stage}
          onChange={(e) => {
            setStage(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by stage"
          className="max-w-[190px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="">All Stages</option>
          {availableStages.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={party}
          onChange={(e) => {
            setParty(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by sponsor party"
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="">All Parties</option>
          <option value="R">Republican (R)</option>
          <option value="D">Democrat (D)</option>
        </select>

        <select
          value={chamber}
          onChange={(e) => {
            setChamber(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by chamber"
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="">All Chambers</option>
          <option value="HOUSE">House</option>
          <option value="SENATE">Senate</option>
        </select>

        <button
          type="button"
          onClick={() => {
            setWesternMtOnly((v) => !v);
            setPage(1);
          }}
          aria-pressed={westernMtOnly}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            westernMtOnly
              ? 'border-teal-500 bg-teal-50 text-teal-800'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          W. MT Signal
        </button>

        <button
          type="button"
          onClick={() => {
            setMusUmOnly((v) => !v);
            setPage(1);
          }}
          aria-pressed={musUmOnly}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            musUmOnly
              ? 'border-rose-500 bg-rose-50 text-rose-900'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
          MUS / UM
        </button>

        <button
          type="button"
          onClick={() => {
            setHasTextOnly((v) => !v);
            setPage(1);
          }}
          aria-pressed={hasTextOnly}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            hasTextOnly
              ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          Has Drafted Text
        </button>

        {!IS_STATIC_MODE && (
          <button
            type="button"
            onClick={() => {
              setStarredOnly((v) => !v);
              setPage(1);
            }}
            aria-pressed={starredOnly}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              starredOnly
                ? 'border-amber-500 bg-amber-50 text-amber-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Star className="h-3.5 w-3.5" aria-hidden="true" />
            Starred
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setIntroducedOnly((v) => !v);
            setPage(1);
          }}
          aria-pressed={introducedOnly}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            introducedOnly
              ? 'border-sky-500 bg-sky-50 text-sky-800'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          Introduced Only
        </button>

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        )}
      </div>

      <div role="status" className="sr-only-caption">
        {sortAnnouncement}
      </div>

      {error && (
        <div className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>
      )}

      {/* Horizontally Scrollable Accessible Table Region */}
      <div
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
        className="overflow-x-auto focus:outline-none"
      >
        <table className="min-w-[820px] w-full border-collapse text-left text-xs">
          <caption className="sr-only-caption">{title}</caption>
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              {!IS_STATIC_MODE && (
                <th scope="col" className="w-10 px-3 py-2.5 text-center">
                  <span className="sr-only-caption">Star</span>
                  ★
                </th>
              )}
              <th scope="col" aria-sort={ariaSortFor('number')} className="w-28 p-0">
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('number', 'Bill Number')}
                  className="flex min-h-[36px] w-full items-center gap-1 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  Bill / LC {renderSortIcon('number')}
                </button>
              </th>
              <th scope="col" aria-sort={ariaSortFor('title')} className="p-0">
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('title', 'Title')}
                  className="flex min-h-[36px] w-full items-center gap-1 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  Short Title &amp; Signals {renderSortIcon('title')}
                </button>
              </th>
              {fixedCategory && (
                <th scope="col" aria-sort={ariaSortFor('score')} className="w-24 p-0">
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('score', 'Score')}
                    className="flex min-h-[36px] w-full items-center gap-1 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                  >
                    Match {renderSortIcon('score')}
                  </button>
                </th>
              )}
              <th scope="col" aria-sort={ariaSortFor('stage')} className="w-44 p-0">
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('stage', 'Stage')}
                  className="flex min-h-[36px] w-full items-center gap-1 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  Stage {renderSortIcon('stage')}
                </button>
              </th>
              <th scope="col" className="w-44 px-3 py-2.5">
                Sponsor / Requester
              </th>
              <th scope="col" aria-sort={ariaSortFor('updated')} className="w-28 p-0">
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('updated', 'Status Date')}
                  className="flex min-h-[36px] w-full items-center gap-1 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  Date {renderSortIcon('updated')}
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && items.length === 0 ? (
              <tr>
                <td
                  colSpan={(fixedCategory ? 7 : 6) - (IS_STATIC_MODE ? 1 : 0)}
                  className="px-4 py-12 text-center text-slate-400"
                >
                  Loading legislation...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={(fixedCategory ? 7 : 6) - (IS_STATIC_MODE ? 1 : 0)}
                  className="px-4 py-12 text-center text-slate-500"
                >
                  No bills match the current filters.
                </td>
              </tr>
            ) : (
              items.map((bill) => {
                const dateStr = (bill.latestStatusDate ?? bill.draftDate ?? '').slice(0, 10);
                return (
                  <tr
                    key={bill.id}
                    onClick={() => onOpenBill(bill.id)}
                    className="cursor-pointer transition hover:bg-sky-50/40"
                  >
                    {!IS_STATIC_MODE && (
                      <td className="px-3 py-3 text-center">
                        <button
                          type="button"
                          aria-label={bill.starred ? `Unstar ${bill.displayNumber}` : `Star ${bill.displayNumber}`}
                          onClick={(e) => handleToggleStar(bill, e)}
                          className="rounded p-1 hover:bg-slate-100"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              bill.starred ? 'fill-amber-400 text-amber-500' : 'text-slate-300 hover:text-amber-400'
                            }`}
                          />
                        </button>
                      </td>
                    )}
                    <td className="px-3 py-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-900">{bill.displayNumber}</span>
                        <a
                          href={bill.officialUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title="Open on bills.legmt.gov"
                          className="text-slate-400 hover:text-sky-600"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      {bill.isIntroduced && (
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">{bill.draftNumber}</div>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="font-medium text-slate-900">{bill.shortTitle}</div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {bill.isWesternMtSignal && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                            <MapPin className="h-2.5 w-2.5" aria-hidden="true" />
                            W. MT
                          </span>
                        )}
                        {bill.isMusUmSignal && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-900">
                            <GraduationCap className="h-2.5 w-2.5" aria-hidden="true" />
                            MUS / UM
                          </span>
                        )}
                        {bill.hasText && (
                          <span
                            title={bill.textFileName ?? 'Drafted bill text available'}
                            className="inline-flex items-center gap-0.5 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800"
                          >
                            <FileText className="h-2.5 w-2.5" aria-hidden="true" />
                            Text
                          </span>
                        )}
                        {!fixedCategory &&
                          bill.categories.slice(0, 2).map((c) => (
                            <span
                              key={c.categoryId}
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                            >
                              {c.categoryName}
                            </span>
                          ))}
                        {bill.subjects.slice(0, 3).map((s) => (
                          <span
                            key={s.code}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                          >
                            {s.description}
                          </span>
                        ))}
                        {bill.subjects.length > 3 && (
                          <span className="text-[10px] text-slate-400">+{bill.subjects.length - 3}</span>
                        )}
                      </div>
                    </td>
                    {fixedCategory && (
                      <td className="px-3 py-3 align-top">
                        {bill.matchedTier && (
                          <span
                            className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold capitalize ${TIER_STYLES[bill.matchedTier]}`}
                          >
                            {bill.matchedTier}
                          </span>
                        )}
                        {bill.matchedScore != null && (
                          <div className="mt-0.5 text-[10px] tabular-nums text-slate-400">
                            Score {bill.matchedScore}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-3 align-top">
                      <div className="font-medium text-slate-800">
                        {bill.latestProgressCategory ?? 'Unassigned'}
                      </div>
                      {bill.latestStatusName && (
                        <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                          {bill.latestStatusName}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      {bill.sponsorName ? (
                        <>
                          <div className="font-medium text-slate-800">{bill.sponsorName}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {[bill.sponsorParty, bill.sponsorDistrict].filter(Boolean).join(' · ')}
                          </div>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top font-mono text-[11px] text-slate-500">
                      {dateStr || '—'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
        <div>
          Showing {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of{' '}
          {total.toLocaleString()}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Prev
          </button>
          <span className="tabular-nums">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Next <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
