import { useCallback, useEffect, useState } from 'react';
import {
  Droplets,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CustomBillList,
  OverviewResponse,
  SavedFilterPreset,
  SyncStatusResponse,
} from '../../shared/types.js';
import {
  parseViewStateFromSearchParams,
  serializeViewStateToSearchParams,
  type UrlViewState,
} from '../../shared/filterUrl.js';
import {
  IS_STATIC_MODE,
  addBillToBillList,
  buildExportUrl,
  createBillList,
  fetchCustomLists,
  fetchOverview,
  fetchSavedFilters,
  fetchSyncStatus,
  removeBillFromBillList,
  removeBillList,
  removeSavedFilter,
  saveFilterPreset,
  triggerRecategorize,
  triggerSync,
} from './api.js';
import { OverviewTab, type OpenAllBillsOptions } from './components/OverviewTab.js';
import { CollectionsTab } from './components/CollectionsTab.js';
import { OfficialTopicsTab } from './components/OfficialTopicsTab.js';
import { BillTableView, type SavedViewsProps } from './components/BillTableView.js';
import { ChangesTab } from './components/ChangesTab.js';
import { BillDetailDrawer } from './components/BillDetailDrawer.js';
import { GlobalQuickSearch } from './components/GlobalQuickSearch.js';
import { ThemeToggle } from './components/ThemeToggle.js';

export type ActiveTab = 'overview' | 'collections' | 'topics' | 'all' | 'changes';

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Never synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function App() {
  const [initialUrlState, setInitialUrlState] = useState<UrlViewState | null>(() =>
    typeof window !== 'undefined' ? parseViewStateFromSearchParams(window.location.search) : null,
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (initialUrlState?.tab) {
      if (IS_STATIC_MODE && initialUrlState.tab === 'changes') return 'overview';
      return initialUrlState.tab;
    }
    return 'overview';
  });
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatusResponse | null>(null);
  const [recatBusy, setRecatBusy] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const [selectedCollection, setSelectedCollection] = useState<string>(
    initialUrlState?.collection || 'western-mt-water',
  );
  const [collectionWesternOnly, setCollectionWesternOnly] = useState<boolean>(false);
  const [collectionHasTextOnly, setCollectionHasTextOnly] = useState<boolean>(false);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(
    initialUrlState?.tab === 'topics' && initialUrlState.subjects ? initialUrlState.subjects : [],
  );
  const [allStageFilter, setAllStageFilter] = useState<string>('');
  const [allHasTextOnly, setAllHasTextOnly] = useState<boolean>(false);
  const [allIntroducedOnly, setAllIntroducedOnly] = useState<boolean>(false);
  const [allFiscalNoteOnly, setAllFiscalNoteOnly] = useState<boolean>(false);
  const [allQuery, setAllQuery] = useState<string>('');
  const [allQuerySeq, setAllQuerySeq] = useState<number>(0);
  const [openBillId, setOpenBillId] = useState<number | null>(null);
  const [openBillSearchQuery, setOpenBillSearchQuery] = useState<string>('');

  const [savedFilters, setSavedFilters] = useState<SavedFilterPreset[]>([]);
  const [customLists, setCustomLists] = useState<CustomBillList[]>([]);
  const [appliedPreset, setAppliedPreset] = useState<{
    preset: SavedFilterPreset;
    seq: number;
  } | null>(null);

  const loadSavedViews = useCallback(async () => {
    try {
      const [sf, cl] = await Promise.all([fetchSavedFilters(), fetchCustomLists()]);
      setSavedFilters(sf);
      setCustomLists(cl);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadSavedViews();
  }, [loadSavedViews]);

  function navigateTab(next: ActiveTab) {
    setInitialUrlState(null);
    setActiveTab(next);
  }

  function handleOpenAllBills(options?: OpenAllBillsOptions) {
    setAllStageFilter(options?.stage ?? '');
    setAllHasTextOnly(Boolean(options?.hasTextOnly));
    setAllIntroducedOnly(Boolean(options?.introducedOnly));
    setAllFiscalNoteOnly(Boolean(options?.fiscalNoteOnly));
    setAllQuery('');
    navigateTab('all');
  }

  const savedViewsProps: SavedViewsProps = {
    savedFilters,
    customLists,
    onSaveFilter: async (name, state) => {
      const created = await saveFilterPreset(name, state as Record<string, unknown>);
      setSavedFilters((prev) => [created, ...prev]);
      setBannerMessage(`Saved filter preset "${created.name}".`);
    },
    onApplySavedFilter: (preset) => {
      const f = preset.filters as UrlViewState;
      if (f.tab === 'collections' && f.collection) {
        setSelectedCollection(f.collection);
        navigateTab('collections');
      } else if (f.tab === 'topics') {
        if (f.subjects) setSelectedSubjects(f.subjects);
        navigateTab('topics');
      } else {
        navigateTab('all');
      }
      setAppliedPreset((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }));
    },
    onDeleteSavedFilter: async (id) => {
      await removeSavedFilter(id);
      setSavedFilters((prev) => prev.filter((item) => item.id !== id));
    },
    onCreateList: async (name) => {
      const created = await createBillList(name);
      setCustomLists((prev) => [created, ...prev]);
    },
    onDeleteList: async (id) => {
      await removeBillList(id);
      setCustomLists((prev) => prev.filter((l) => l.id !== id));
    },
  };

  function openBillWithQuery(id: number, q?: string) {
    setOpenBillId(id);
    setOpenBillSearchQuery(q ?? '');
  }

  // Keep URL clean when switching to non-table tabs (overview / changes)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (activeTab === 'overview' || activeTab === 'changes') {
      const qs = serializeViewStateToSearchParams({ tab: activeTab }).toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.replaceState(null, '', nextUrl);
      }
    }
  }, [activeTab]);

  const loadOverview = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchOverview();
      setOverview(data);
    } catch (err) {
      setBannerMessage(err instanceof Error ? err.message : 'Failed to load overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    if (!IS_STATIC_MODE) {
      void fetchSyncStatus().then(setSyncStatus).catch(() => {});
    }
  }, [loadOverview, dataVersion]);

  const isSyncing = syncStatus?.state === 'running';

  useEffect(() => {
    if (!isSyncing) return;
    const timer = window.setInterval(async () => {
      try {
        const st = await fetchSyncStatus();
        setSyncStatus(st);
        if (st.state === 'completed') {
          setDataVersion((v) => v + 1);
          setBannerMessage(
            `Sync completed (${st.latestRun?.billsFetched.toLocaleString() ?? 0} bills loaded).`,
          );
        } else if (st.state === 'failed') {
          setBannerMessage(`Sync failed: ${st.errorMessage ?? 'Unknown error'}`);
        }
      } catch {
        // Ignore transient poll hiccup
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isSyncing]);

  async function handleRefreshSync() {
    try {
      setBannerMessage(null);
      await triggerSync();
      const st = await fetchSyncStatus();
      setSyncStatus(st);
    } catch (err) {
      setBannerMessage(err instanceof Error ? err.message : 'Could not start sync');
    }
  }

  async function handleRecategorize() {
    try {
      setRecatBusy(true);
      setBannerMessage(null);
      const res = await triggerRecategorize();
      setDataVersion((v) => v + 1);
      setBannerMessage(
        `Re-evaluated rules across ${res.billsProcessed.toLocaleString()} bills (${res.categorizedCount.toLocaleString()} categorized).`,
      );
    } catch (err) {
      setBannerMessage(err instanceof Error ? err.message : 'Recategorization failed');
    } finally {
      setRecatBusy(false);
    }
  }

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'collections', label: 'Collections' },
    { id: 'topics', label: 'Official Topics (156)' },
    { id: 'all', label: 'All Legislation' },
    ...(!IS_STATIC_MODE ? [{ id: 'changes' as const, label: 'Morning Changes' }] : []),
  ];

  const availableStages = (overview?.stageBreakdown ?? []).map((s) => s.stage);
  const categories = overview?.categories ?? [];
  const progressPct =
    syncStatus && syncStatus.totalPages > 0
      ? Math.min(100, Math.round((syncStatus.pagesFetched / syncStatus.totalPages) * 100))
      : 10;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-600 text-white shadow-xs">
              <Droplets className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-900">Montana Legislation Tracker</h1>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {overview?.session
                    ? `${overview.session.legislatureOrdinal}th Legislature · 2027`
                    : '2027 Session'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Last synced: {formatTimestamp(overview?.latestSync?.completedAt)}
              </p>
            </div>
          </div>

          <div className="order-3 w-full md:order-2 md:flex-1 md:px-2 lg:max-w-md no-print">
            <GlobalQuickSearch
              onOpenBill={(id, q) => openBillWithQuery(id, q)}
              onSubmitSearch={(q) => {
                setAllQuery(q);
                setAllQuerySeq((s) => s + 1);
                setAllStageFilter('');
                setAllHasTextOnly(false);
                setAllIntroducedOnly(false);
                setAllFiscalNoteOnly(false);
                navigateTab('all');
              }}
            />
          </div>

          <div className="order-2 flex flex-wrap items-center gap-2 md:order-3 no-print">
            <ThemeToggle />
            {IS_STATIC_MODE ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800">
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  Public Snapshot · Read-Only
                </span>
                <a
                  href="https://github.com/micahing/mtlegtracker"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  GitHub <ExternalLink className="h-3 w-3" />
                </a>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleRecategorize}
                  disabled={recatBusy || isSyncing}
                  title="Reload config/categories.json and re-run categorization locally"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {recatBusy ? 'Re-running...' : 'Re-run Rules'}
                </button>
                <a
                  href={buildExportUrl('xlsx', {}, 'workbook')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                  Export Workbook
                </a>
                <button
                  type="button"
                  onClick={handleRefreshSync}
                  disabled={isSyncing}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-700 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing ? 'Syncing...' : 'Refresh Data'}
                </button>
              </>
            )}
          </div>
        </div>

        <nav aria-label="Main views" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => navigateTab(item.id)}
                className={`relative shrink-0 px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'text-sky-700 after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px] after:border-sky-600'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {isSyncing && (
          <div className="border-t border-sky-100 bg-sky-50 px-4 py-2 text-xs text-sky-900 sm:px-6">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
              <span className="font-medium">{syncStatus?.phase ?? 'Syncing from api-public.legmt.gov...'}</span>
              <span className="tabular-nums text-sky-700">
                {syncStatus?.billsFetched.toLocaleString() ?? 0} bills ({progressPct}%)
              </span>
            </div>
            <div className="mx-auto mt-1.5 h-1.5 max-w-7xl overflow-hidden rounded-full bg-sky-200">
              <div
                className="h-full rounded-full bg-sky-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {bannerMessage && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 shadow-xs"
          >
            <span>{bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="ml-4 font-medium text-slate-400 hover:text-slate-700"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewTab
            overview={overview}
            loading={loading}
            syncRunning={isSyncing}
            onStartSync={handleRefreshSync}
            onSelectCollection={(catId, options) => {
              setSelectedCollection(catId);
              setCollectionWesternOnly(Boolean(options?.westernMtOnly));
              setCollectionHasTextOnly(Boolean(options?.hasTextOnly));
              navigateTab('collections');
            }}
            onSelectSubject={(code) => {
              setSelectedSubjects([code]);
              navigateTab('topics');
            }}
            onOpenAllBills={handleOpenAllBills}
            onOpenChanges={() => navigateTab('changes')}
            onOpenBill={(id) => openBillWithQuery(id)}
          />
        )}

        {activeTab === 'collections' && (
          <CollectionsTab
            categories={categories}
            selectedCategoryId={selectedCollection}
            initialWesternMtOnly={collectionWesternOnly}
            initialHasTextOnly={collectionHasTextOnly}
            initialUrlState={initialUrlState}
            appliedPreset={appliedPreset}
            savedViews={savedViewsProps}
            availableStages={availableStages}
            dataVersion={dataVersion}
            onSelectCategory={(id) => {
              setSelectedCollection(id);
              setCollectionWesternOnly(false);
              setCollectionHasTextOnly(false);
            }}
            onOpenBill={(id, q) => openBillWithQuery(id, q)}
            onDataMutated={() => setDataVersion((v) => v + 1)}
          />
        )}

        {activeTab === 'topics' && (
          <OfficialTopicsTab
            selectedSubjects={selectedSubjects}
            initialUrlState={initialUrlState}
            appliedPreset={appliedPreset}
            savedViews={savedViewsProps}
            availableStages={availableStages}
            dataVersion={dataVersion}
            onChangeSelectedSubjects={setSelectedSubjects}
            onOpenBill={(id, q) => openBillWithQuery(id, q)}
            onDataMutated={() => setDataVersion((v) => v + 1)}
          />
        )}

        {activeTab === 'all' && (
          <BillTableView
            viewTab="all"
            title="All 2027 Session Legislation"
            subtitle="Complete copy of all bills and LC drafts pulled from api-public.legmt.gov."
            initialStage={allStageFilter}
            initialHasTextOnly={allHasTextOnly}
            initialIntroducedOnly={allIntroducedOnly}
            initialFiscalNoteOnly={allFiscalNoteOnly}
            initialQuery={allQuery}
            initialQuerySeq={allQuerySeq}
            initialUrlState={initialUrlState}
            appliedPreset={appliedPreset}
            savedViews={savedViewsProps}
            availableStages={availableStages}
            dataVersion={dataVersion}
            onOpenBill={(id, q) => openBillWithQuery(id, q)}
            onDataMutated={() => setDataVersion((v) => v + 1)}
          />
        )}

        {!IS_STATIC_MODE && activeTab === 'changes' && (
          <ChangesTab
            categories={categories}
            dataVersion={dataVersion}
            onOpenBill={(id) => openBillWithQuery(id)}
          />
        )}
      </main>

      <BillDetailDrawer
        billId={openBillId}
        initialSearchQuery={openBillSearchQuery}
        allCategories={categories}
        customLists={customLists}
        onToggleBillInList={async (listId, billId, currentlyIn) => {
          const updated = currentlyIn
            ? await removeBillFromBillList(listId, billId)
            : await addBillToBillList(listId, billId);
          setCustomLists((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
        }}
        onCreateListWithBill={async (name, billId) => {
          const created = await createBillList(name);
          const updated = await addBillToBillList(created.id, billId);
          setCustomLists((prev) => [updated, ...prev]);
        }}
        onClose={() => setOpenBillId(null)}
        onSelectSubject={(code) => {
          setSelectedSubjects([code]);
          navigateTab('topics');
        }}
        onUpdated={() => setDataVersion((v) => v + 1)}
      />
    </div>
  );
}
