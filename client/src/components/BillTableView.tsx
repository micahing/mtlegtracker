import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  Link2,
  MapPin,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import type {
  BillFilters,
  BillListItem,
  BillsResponse,
  CategoryTier,
  FilterOptionsResponse,
  SearchScope,
} from '../../../shared/types.js';
import { BILL_TYPE_LABELS } from '../../../shared/billFilterEngine.js';
import {
  serializeViewStateToSearchParams,
  type UrlViewState,
  type ViewTab,
} from '../../../shared/filterUrl.js';
import {
  IS_STATIC_MODE,
  buildExportUrl,
  downloadStaticExport,
  fetchBills,
  fetchFilterOptions,
  patchBillOverride,
} from '../api.js';
import { FilterDrawer, type GranularFilterValues } from './FilterDrawer.js';
import { HighlightText } from './HighlightText.js';

interface BillTableViewProps {
  title: string;
  subtitle?: string;
  viewTab: ViewTab;
  fixedCategory?: string;
  fixedSubjects?: string[];
  subjectMode?: 'any' | 'all';
  initialWesternMtOnly?: boolean;
  initialHasTextOnly?: boolean;
  initialStage?: string;
  initialQuery?: string;
  initialQuerySeq?: number;
  initialUrlState?: UrlViewState | null;
  availableStages: string[];
  dataVersion: number;
  onOpenBill: (billId: number, activeQuery?: string) => void;
  onDataMutated: () => void;
}

const TIER_STYLES: Record<CategoryTier, string> = {
  direct: 'bg-sky-100 text-sky-800 border-sky-200',
  indirect: 'bg-amber-100 text-amber-800 border-amber-200',
  manual: 'bg-purple-100 text-purple-800 border-purple-200',
};

const SCOPE_LABELS: Record<SearchScope, string> = {
  all: 'All Fields + Text',
  meta: 'Number, Title & Topics',
  text: 'Drafted Bill Text',
  sponsor: 'Sponsor / Carrier',
};

interface ActiveChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export function BillTableView({
  title,
  subtitle,
  viewTab,
  fixedCategory,
  fixedSubjects,
  subjectMode = 'any',
  initialWesternMtOnly = false,
  initialHasTextOnly = false,
  initialStage = '',
  initialQuery = '',
  initialQuerySeq = 0,
  initialUrlState = null,
  availableStages: _availableStages,
  dataVersion,
  onOpenBill,
  onDataMutated,
}: BillTableViewProps) {
  const captionId = useId();
  const useUrlInit = Boolean(initialUrlState && initialUrlState.tab === viewTab);

  const [searchInput, setSearchInput] = useState(
    initialQuery || (useUrlInit ? initialUrlState?.q ?? '' : ''),
  );
  const [debouncedQ, setDebouncedQ] = useState(
    initialQuery || (useUrlInit ? initialUrlState?.q ?? '' : ''),
  );
  const [searchScope, setSearchScope] = useState<SearchScope>(
    useUrlInit ? initialUrlState?.searchScope ?? 'all' : 'all',
  );
  const [tier, setTier] = useState<CategoryTier | ''>(
    useUrlInit ? initialUrlState?.tier ?? '' : '',
  );

  const [granular, setGranular] = useState<GranularFilterValues>(() => ({
    billTypes: useUrlInit ? initialUrlState?.billTypes ?? [] : [],
    chambers: useUrlInit ? initialUrlState?.chambers ?? [] : [],
    parties: useUrlInit ? initialUrlState?.parties ?? [] : [],
    stages:
      initialStage
        ? [initialStage]
        : useUrlInit
          ? initialUrlState?.stages ?? []
          : [],
    statuses: useUrlInit ? initialUrlState?.statuses ?? [] : [],
    statusDateFrom: useUrlInit ? initialUrlState?.statusDateFrom ?? '' : '',
    statusDateTo: useUrlInit ? initialUrlState?.statusDateTo ?? '' : '',
    committeeIds: useUrlInit ? initialUrlState?.committeeIds ?? [] : [],
    sponsorIds: useUrlInit ? initialUrlState?.sponsorIds ?? [] : [],
    carrierIds: useUrlInit ? initialUrlState?.carrierIds ?? [] : [],
    subjects: !fixedSubjects && useUrlInit ? initialUrlState?.subjects ?? [] : [],
    subjectMode: useUrlInit && initialUrlState?.subjectMode === 'all' ? 'all' : 'any',
    westernMtOnly:
      initialWesternMtOnly || Boolean(useUrlInit && initialUrlState?.westernMtOnly),
    musUmOnly: Boolean(useUrlInit && initialUrlState?.musUmOnly),
    hasTextOnly:
      initialHasTextOnly || Boolean(useUrlInit && initialUrlState?.hasTextOnly),
    introducedOnly: Boolean(useUrlInit && initialUrlState?.introducedOnly),
    fiscalNoteOnly: Boolean(useUrlInit && initialUrlState?.fiscalNoteOnly),
    legalNoteOnly: Boolean(useUrlInit && initialUrlState?.legalNoteOnly),
    enrolledOnly: Boolean(useUrlInit && initialUrlState?.enrolledOnly),
    starredOnly: Boolean(useUrlInit && initialUrlState?.starredOnly),
  }));

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filterOptions, setFilterOptions] = useState<FilterOptionsResponse | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [sortBy, setSortBy] = useState<NonNullable<BillFilters['sortBy']>>(
    (useUrlInit && initialUrlState?.sortBy) || (fixedCategory ? 'score' : 'number'),
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(
    (useUrlInit && initialUrlState?.sortDir) || (fixedCategory ? 'desc' : 'asc'),
  );
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const [response, setResponse] = useState<BillsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  useEffect(() => {
    void fetchFilterOptions().then(setFilterOptions).catch(() => {});
  }, [dataVersion]);

  // Respond to external navigation triggers (e.g. KPI clicks on Overview or GlobalQuickSearch submit)
  useEffect(() => {
    if (initialWesternMtOnly || initialHasTextOnly) {
      setGranular((prev) => ({
        ...prev,
        westernMtOnly: initialWesternMtOnly,
        hasTextOnly: initialHasTextOnly,
      }));
      setPage(1);
    }
  }, [initialWesternMtOnly, initialHasTextOnly, fixedCategory]);

  useEffect(() => {
    if (initialStage) {
      setGranular((prev) => ({ ...prev, stages: [initialStage] }));
      setPage(1);
    }
  }, [initialStage]);

  useEffect(() => {
    if (initialQuery) {
      setSearchInput(initialQuery);
      setDebouncedQ(initialQuery);
      setPage(1);
    }
  }, [initialQuery, initialQuerySeq]);

  useEffect(() => {
    setPage(1);
  }, [fixedCategory, fixedSubjects?.join(','), subjectMode]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQ(searchInput);
      setPage(1);
    }, 200);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  function updateGranular(patch: Partial<GranularFilterValues>) {
    setGranular((prev) => ({ ...prev, ...patch }));
    setPage(1);
  }

  const effectiveSubjects =
    fixedSubjects !== undefined
      ? fixedSubjects.length > 0
        ? fixedSubjects
        : undefined
      : granular.subjects.length > 0
        ? granular.subjects
        : undefined;
  const effectiveSubjectMode = fixedSubjects !== undefined ? subjectMode : granular.subjectMode;

  const activeFilters: BillFilters = {
    category: fixedCategory || undefined,
    tier: tier || undefined,
    subjects: effectiveSubjects,
    subjectMode: effectiveSubjectMode,
    billTypes: granular.billTypes.length > 0 ? granular.billTypes : undefined,
    chambers: granular.chambers.length > 0 ? granular.chambers : undefined,
    parties: granular.parties.length > 0 ? granular.parties : undefined,
    stages: granular.stages.length > 0 ? granular.stages : undefined,
    statuses: granular.statuses.length > 0 ? granular.statuses : undefined,
    statusDateFrom: granular.statusDateFrom || undefined,
    statusDateTo: granular.statusDateTo || undefined,
    committeeIds: granular.committeeIds.length > 0 ? granular.committeeIds : undefined,
    sponsorIds: granular.sponsorIds.length > 0 ? granular.sponsorIds : undefined,
    carrierIds: granular.carrierIds.length > 0 ? granular.carrierIds : undefined,
    westernMtOnly: granular.westernMtOnly || undefined,
    musUmOnly: granular.musUmOnly || undefined,
    hasTextOnly: granular.hasTextOnly || undefined,
    introducedOnly: granular.introducedOnly || undefined,
    fiscalNoteOnly: granular.fiscalNoteOnly || undefined,
    legalNoteOnly: granular.legalNoteOnly || undefined,
    enrolledOnly: granular.enrolledOnly || undefined,
    starredOnly: granular.starredOnly || undefined,
    q: debouncedQ || undefined,
    searchScope,
    includeFacets: true,
    sortBy,
    sortDir,
    page,
    pageSize,
  };

  // Sync active filters + tab into bookmarkable/shareable browser URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = serializeViewStateToSearchParams({
      tab: viewTab,
      collection: fixedCategory,
      q: debouncedQ || undefined,
      searchScope,
      tier: tier || undefined,
      billTypes: granular.billTypes,
      chambers: granular.chambers,
      parties: granular.parties,
      stages: granular.stages,
      statuses: granular.statuses,
      statusDateFrom: granular.statusDateFrom || undefined,
      statusDateTo: granular.statusDateTo || undefined,
      committeeIds: granular.committeeIds,
      sponsorIds: granular.sponsorIds,
      carrierIds: granular.carrierIds,
      subjects: effectiveSubjects,
      subjectMode: effectiveSubjectMode,
      westernMtOnly: granular.westernMtOnly,
      musUmOnly: granular.musUmOnly,
      hasTextOnly: granular.hasTextOnly,
      introducedOnly: granular.introducedOnly,
      fiscalNoteOnly: granular.fiscalNoteOnly,
      legalNoteOnly: granular.legalNoteOnly,
      enrolledOnly: granular.enrolledOnly,
      starredOnly: granular.starredOnly,
      sortBy,
      sortDir,
    });
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [
    viewTab,
    fixedCategory,
    debouncedQ,
    searchScope,
    tier,
    granular,
    effectiveSubjects?.join(','),
    effectiveSubjectMode,
    sortBy,
    sortDir,
  ]);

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
      searchScope,
      JSON.stringify(granular),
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

  function clearAllFilters() {
    setSearchInput('');
    setDebouncedQ('');
    setSearchScope('all');
    setTier('');
    setGranular({
      billTypes: [],
      chambers: [],
      parties: [],
      stages: [],
      statuses: [],
      statusDateFrom: '',
      statusDateTo: '',
      committeeIds: [],
      sponsorIds: [],
      carrierIds: [],
      subjects: [],
      subjectMode: 'any',
      westernMtOnly: false,
      musUmOnly: false,
      hasTextOnly: false,
      introducedOnly: false,
      fiscalNoteOnly: false,
      legalNoteOnly: false,
      enrolledOnly: false,
      starredOnly: false,
    });
    setPage(1);
  }

  async function handleCopyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  // Lookup maps for human-readable active filter chips
  const committeeNameMap = useMemo(
    () => new Map((filterOptions?.committees ?? []).map((c) => [c.id, c.name])),
    [filterOptions?.committees],
  );
  const sponsorNameMap = useMemo(
    () => new Map((filterOptions?.sponsors ?? []).map((s) => [s.id, s.name])),
    [filterOptions?.sponsors],
  );
  const carrierNameMap = useMemo(
    () => new Map((filterOptions?.carriers ?? []).map((c) => [c.id, c.name])),
    [filterOptions?.carriers],
  );
  const subjectNameMap = useMemo(
    () => new Map((filterOptions?.subjects ?? []).map((s) => [s.code, s.description])),
    [filterOptions?.subjects],
  );

  const activeChips: ActiveChip[] = [];
  if (debouncedQ) {
    activeChips.push({
      key: 'q',
      label: `Search${searchScope !== 'all' ? ` (${SCOPE_LABELS[searchScope]})` : ''}: "${debouncedQ}"`,
      onRemove: () => {
        setSearchInput('');
        setDebouncedQ('');
        setPage(1);
      },
    });
  }
  if (tier) {
    activeChips.push({
      key: 'tier',
      label: `Tier: ${tier}`,
      onRemove: () => {
        setTier('');
        setPage(1);
      },
    });
  }
  for (const bt of granular.billTypes) {
    activeChips.push({
      key: `bt:${bt}`,
      label: `Type: ${BILL_TYPE_LABELS[bt] ?? bt}`,
      onRemove: () => updateGranular({ billTypes: granular.billTypes.filter((x) => x !== bt) }),
    });
  }
  for (const ch of granular.chambers) {
    activeChips.push({
      key: `ch:${ch}`,
      label: `Chamber: ${ch === 'HOUSE' ? 'House' : ch === 'SENATE' ? 'Senate' : ch}`,
      onRemove: () => updateGranular({ chambers: granular.chambers.filter((x) => x !== ch) }),
    });
  }
  for (const p of granular.parties) {
    activeChips.push({
      key: `p:${p}`,
      label: `Party: ${p}`,
      onRemove: () => updateGranular({ parties: granular.parties.filter((x) => x !== p) }),
    });
  }
  for (const st of granular.stages) {
    activeChips.push({
      key: `stage:${st}`,
      label: `Stage: ${st}`,
      onRemove: () => updateGranular({ stages: granular.stages.filter((x) => x !== st) }),
    });
  }
  for (const st of granular.statuses) {
    activeChips.push({
      key: `status:${st}`,
      label: `Status: ${st}`,
      onRemove: () => updateGranular({ statuses: granular.statuses.filter((x) => x !== st) }),
    });
  }
  if (granular.statusDateFrom || granular.statusDateTo) {
    activeChips.push({
      key: 'dates',
      label: `Dates: ${granular.statusDateFrom || '…'} → ${granular.statusDateTo || '…'}`,
      onRemove: () => updateGranular({ statusDateFrom: '', statusDateTo: '' }),
    });
  }
  for (const cid of granular.committeeIds) {
    activeChips.push({
      key: `comm:${cid}`,
      label: `Committee: ${committeeNameMap.get(cid) ?? `#${cid}`}`,
      onRemove: () =>
        updateGranular({ committeeIds: granular.committeeIds.filter((x) => x !== cid) }),
    });
  }
  for (const sid of granular.sponsorIds) {
    activeChips.push({
      key: `spon:${sid}`,
      label: `Sponsor: ${sponsorNameMap.get(sid) ?? `#${sid}`}`,
      onRemove: () => updateGranular({ sponsorIds: granular.sponsorIds.filter((x) => x !== sid) }),
    });
  }
  for (const cid of granular.carrierIds) {
    activeChips.push({
      key: `carr:${cid}`,
      label: `Carrier: ${carrierNameMap.get(cid) ?? `#${cid}`}`,
      onRemove: () => updateGranular({ carrierIds: granular.carrierIds.filter((x) => x !== cid) }),
    });
  }
  if (fixedSubjects === undefined) {
    for (const code of granular.subjects) {
      activeChips.push({
        key: `subj:${code}`,
        label: `Subject: ${subjectNameMap.get(code) ?? code}`,
        onRemove: () => updateGranular({ subjects: granular.subjects.filter((x) => x !== code) }),
      });
    }
  }
  if (granular.westernMtOnly) {
    activeChips.push({
      key: 'wmt',
      label: 'W. MT Signal',
      onRemove: () => updateGranular({ westernMtOnly: false }),
    });
  }
  if (granular.musUmOnly) {
    activeChips.push({
      key: 'mus',
      label: 'MUS / UM',
      onRemove: () => updateGranular({ musUmOnly: false }),
    });
  }
  if (granular.hasTextOnly) {
    activeChips.push({
      key: 'text',
      label: 'Has Drafted Text',
      onRemove: () => updateGranular({ hasTextOnly: false }),
    });
  }
  if (granular.introducedOnly) {
    activeChips.push({
      key: 'intro',
      label: 'Introduced Only',
      onRemove: () => updateGranular({ introducedOnly: false }),
    });
  }
  if (granular.fiscalNoteOnly) {
    activeChips.push({
      key: 'fn',
      label: 'Has Fiscal Note',
      onRemove: () => updateGranular({ fiscalNoteOnly: false }),
    });
  }
  if (granular.legalNoteOnly) {
    activeChips.push({
      key: 'ln',
      label: 'Has Legal Review',
      onRemove: () => updateGranular({ legalNoteOnly: false }),
    });
  }
  if (granular.enrolledOnly) {
    activeChips.push({
      key: 'enr',
      label: 'Enrolled',
      onRemove: () => updateGranular({ enrolledOnly: false }),
    });
  }
  if (granular.starredOnly) {
    activeChips.push({
      key: 'star',
      label: 'Starred',
      onRemove: () => updateGranular({ starredOnly: false }),
    });
  }

  const drawerFilterCount =
    granular.billTypes.length +
    granular.chambers.length +
    granular.parties.length +
    granular.stages.length +
    granular.statuses.length +
    (granular.statusDateFrom || granular.statusDateTo ? 1 : 0) +
    granular.committeeIds.length +
    granular.sponsorIds.length +
    granular.carrierIds.length +
    (fixedSubjects === undefined ? granular.subjects.length : 0) +
    (granular.westernMtOnly ? 1 : 0) +
    (granular.musUmOnly ? 1 : 0) +
    (granular.hasTextOnly ? 1 : 0) +
    (granular.introducedOnly ? 1 : 0) +
    (granular.fiscalNoteOnly ? 1 : 0) +
    (granular.legalNoteOnly ? 1 : 0) +
    (granular.enrolledOnly ? 1 : 0) +
    (granular.starredOnly ? 1 : 0);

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
          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            title="Copy bookmarkable link to this filtered view"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
          >
            {copiedLink ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copiedLink ? 'Copied link' : 'Share view'}
          </button>

          <span className="ml-1 mr-0.5 inline-flex items-center gap-1 text-xs font-medium text-slate-500">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export:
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

      {/* Compact Search + Filter Drawer Trigger + Quick Toggles */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
            drawerFilterCount > 0
              ? 'border-sky-500 bg-sky-600 text-white shadow-xs hover:bg-sky-700'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          Filters
          {drawerFilterCount > 0 && (
            <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-bold tabular-nums">
              {drawerFilterCount}
            </span>
          )}
        </button>

        <div className="flex min-w-[240px] flex-1 items-center overflow-hidden rounded-lg border border-slate-200 bg-white focus-within:border-sky-500">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder='Search HB 1, LC1234, "exact phrase", -exclude...'
              aria-label="Search legislation in table"
              className="w-full bg-transparent py-1.5 pr-2 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <select
            value={searchScope}
            onChange={(e) => {
              setSearchScope(e.target.value as SearchScope);
              setPage(1);
            }}
            aria-label="Search scope"
            className="border-l border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-600 focus:outline-none"
          >
            <option value="all">All + Text</option>
            <option value="meta">Title &amp; #</option>
            <option value="text">Bill Text</option>
            <option value="sponsor">Sponsor</option>
          </select>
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

        <button
          type="button"
          onClick={() => updateGranular({ westernMtOnly: !granular.westernMtOnly })}
          aria-pressed={granular.westernMtOnly}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            granular.westernMtOnly
              ? 'border-teal-500 bg-teal-50 text-teal-800'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          W. MT
        </button>

        <button
          type="button"
          onClick={() => updateGranular({ musUmOnly: !granular.musUmOnly })}
          aria-pressed={granular.musUmOnly}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            granular.musUmOnly
              ? 'border-rose-500 bg-rose-50 text-rose-900'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
          MUS / UM
        </button>

        <button
          type="button"
          onClick={() => updateGranular({ hasTextOnly: !granular.hasTextOnly })}
          aria-pressed={granular.hasTextOnly}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            granular.hasTextOnly
              ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          Has Text
        </button>

        {!IS_STATIC_MODE && (
          <button
            type="button"
            onClick={() => updateGranular({ starredOnly: !granular.starredOnly })}
            aria-pressed={granular.starredOnly}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              granular.starredOnly
                ? 'border-amber-500 bg-amber-50 text-amber-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Star className="h-3.5 w-3.5" aria-hidden="true" />
            Starred
          </button>
        )}
      </div>

      {/* Active Filter Chips Bar */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-sky-50/40 px-5 py-2 text-xs">
          <span className="mr-1 text-[11px] font-semibold text-slate-500">Active Filters:</span>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-sky-900 shadow-2xs transition hover:border-sky-400 hover:bg-sky-50"
            >
              <span>{chip.label}</span>
              <X className="h-3 w-3 text-sky-500" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={clearAllFilters}
            className="ml-auto text-[11px] font-semibold text-slate-500 hover:text-slate-900"
          >
            Clear all
          </button>
        </div>
      )}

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
                    onClick={() => onOpenBill(bill.id, debouncedQ || undefined)}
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
                      <div className="font-medium text-slate-900">
                        <HighlightText text={bill.shortTitle} query={debouncedQ} />
                      </div>
                      {bill.searchSnippet && (
                        <div className="mt-1 rounded border border-amber-100 bg-amber-50/60 px-2 py-1 text-[11px] leading-snug text-slate-700">
                          <span className="mr-1 font-semibold text-amber-900">Bill text:</span>
                          <HighlightText text={bill.searchSnippet} query={debouncedQ} />
                        </div>
                      )}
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
                        {bill.fiscalNote && (
                          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                            Fiscal Note
                          </span>
                        )}
                        {bill.legalNote && (
                          <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-800">
                            Legal Review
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
                      {bill.latestCommitteeName && (
                        <div className="mt-0.5 line-clamp-1 text-[10px] text-sky-700">
                          {bill.latestCommitteeName}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      {bill.sponsorName ? (
                        <>
                          <div className="font-medium text-slate-800">
                            <HighlightText text={bill.sponsorName} query={debouncedQ} />
                          </div>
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

      <FilterDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        values={granular}
        onChange={updateGranular}
        onClearAll={clearAllFilters}
        options={filterOptions}
        facets={response?.facets}
        totalMatching={total}
        activeCount={drawerFilterCount}
        hideSubjects={fixedSubjects !== undefined}
      />
    </div>
  );
}
