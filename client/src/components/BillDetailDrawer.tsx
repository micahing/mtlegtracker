import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  GraduationCap,
  ListChecks,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Scale,
  Search,
  Star,
  Vote,
  X,
} from 'lucide-react';
import type { BillDetail, CategorySummary, CustomBillList } from '../../../shared/types.js';
import { parseSearchQuery, sanitizeExternalHttpsUrl } from '../../../shared/searchQuery.js';
import {
  IS_STATIC_MODE,
  fetchBillDetail,
  fetchBillTextNow,
  patchBillOverride,
  refreshBillDetails,
} from '../api.js';
import { HighlightText } from './HighlightText.js';

type DetailTab = 'summary' | 'text' | 'status' | 'fiscal' | 'docs';

interface BillDetailDrawerProps {
  billId: number | null;
  initialSearchQuery?: string;
  allCategories: CategorySummary[];
  customLists: CustomBillList[];
  onToggleBillInList: (listId: string, billId: number, currentlyIn: boolean) => Promise<void>;
  onCreateListWithBill: (name: string, billId: number) => Promise<void>;
  onClose: () => void;
  onSelectSubject: (code: string) => void;
  onUpdated: () => void;
}

function buildOfficialTabUrl(detail: BillDetail, tab: 'sum' | 'bill' | 'status' | 'fiscal' | 'amend' | 'docs'): string {
  if (!detail.isIntroduced) return detail.officialUrl;
  return `https://bills.legmt.gov/#/laws/bill/${detail.sessionId}/${detail.draftNumber}?open_tab=${tab}`;
}

export function BillDetailDrawer({
  billId,
  initialSearchQuery = '',
  allCategories,
  customLists,
  onToggleBillInList,
  onCreateListWithBill,
  onClose,
  onSelectSubject,
  onUpdated,
}: BillDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const tabRefs = useRef<Record<DetailTab, HTMLButtonElement | null>>({
    summary: null,
    text: null,
    status: null,
    fiscal: null,
    docs: null,
  });
  const titleId = useId();
  const [activeTab, setActiveTab] = useState<DetailTab>('summary');
  const [detail, setDetail] = useState<BillDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [fetchingText, setFetchingText] = useState(false);
  const [refreshingExtras, setRefreshingExtras] = useState(false);
  const [textQuery, setTextQuery] = useState('');
  const [filterLinesOnly, setFilterLinesOnly] = useState(false);
  const [statusQuery, setStatusQuery] = useState('');
  const [votesOnly, setVotesOnly] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [listBusy, setListBusy] = useState(false);

  // Sync native <dialog> modal open/close state + Safari closedby fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (billId != null) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [billId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    let cleanupFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  useEffect(() => {
    if (billId == null) {
      setDetail(null);
      setError(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSavedNotice(false);
    setActiveTab('summary');
    setTextQuery(initialSearchQuery);
    setFilterLinesOnly(false);
    setStatusQuery('');
    setVotesOnly(false);
    setCopiedText(false);
    fetchBillDetail(billId, controller.signal)
      .then((d) => {
        if (!controller.signal.aborted) {
          setDetail(d);
          setNotesDraft(d.notes);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load bill details');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [billId, initialSearchQuery]);

  async function applyOverride(patch: {
    starred?: boolean;
    notes?: string;
    includeCategories?: string[];
    excludeCategories?: string[];
  }) {
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await patchBillOverride(detail.id, patch);
      setDetail(updated);
      setNotesDraft(updated.notes);
      onUpdated();
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  }

  async function handleFetchText(refresh = false) {
    if (!detail) return;
    setFetchingText(true);
    setError(null);
    try {
      const updated = await fetchBillTextNow(detail.id, refresh);
      setDetail(updated);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch drafted bill text');
    } finally {
      setFetchingText(false);
    }
  }

  async function handleRefreshExtras() {
    if (!detail) return;
    setRefreshingExtras(true);
    setError(null);
    try {
      const updated = await refreshBillDetails(detail.id);
      setDetail(updated);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh bill votes, amendments, and versions');
    } finally {
      setRefreshingExtras(false);
    }
  }

  async function handleCopyText() {
    if (!detail?.textContent) return;
    try {
      await navigator.clipboard.writeText(detail.textContent);
      setCopiedText(true);
      window.setTimeout(() => setCopiedText(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  function toggleCategoryOverride(catId: string, currentlyMatched: boolean) {
    if (!detail) return;
    const inc = new Set(detail.includeCategories);
    const exc = new Set(detail.excludeCategories);
    if (currentlyMatched) {
      inc.delete(catId);
      exc.add(catId);
    } else {
      exc.delete(catId);
      inc.add(catId);
    }
    void applyOverride({
      includeCategories: [...inc],
      excludeCategories: [...exc],
    });
  }

  const textHasSearchMatch = useMemo(() => {
    if (!detail?.textContent || !initialSearchQuery.trim()) return false;
    const parsed = parseSearchQuery(initialSearchQuery);
    const terms = parsed.includeTerms.length > 0 ? parsed.includeTerms : [initialSearchQuery.trim().toLowerCase()];
    const lower = detail.textContent.toLowerCase();
    return terms.some((t) => lower.includes(t));
  }, [detail?.textContent, initialSearchQuery]);

  const filteredStatuses = useMemo(() => {
    if (!detail) return [];
    const q = statusQuery.trim().toLowerCase();
    return detail.statuses.filter((st) => {
      if (votesOnly && !st.voteId && st.yesCount == null && st.noCount == null) return false;
      if (!q) return true;
      const hay = [st.statusName, st.progressCategory, st.committeeName, st.result, st.voteMotion, st.timestamp]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [detail, statusQuery, votesOnly]);

  const fiscalLegalStatuses = useMemo(() => {
    if (!detail) return [];
    return detail.statuses.filter((st) =>
      /fiscal|legal/i.test([st.statusName, st.progressCategory, st.result].filter(Boolean).join(' ')),
    );
  }, [detail]);

  const tabs: Array<{ id: DetailTab; label: string; badge?: string | number }> = [
    { id: 'summary', label: 'Summary' },
    {
      id: 'text',
      label: detail?.isIntroduced ? 'Bill Text' : 'LC Text',
      badge: detail?.hasText ? (detail.textPageCount ? `${detail.textPageCount}p` : 'PDF') : undefined,
    },
    {
      id: 'status',
      label: 'Status & Votes',
      badge: detail ? detail.statuses.length : undefined,
    },
    {
      id: 'fiscal',
      label: 'Fiscal & Legal',
      badge: detail && (detail.fiscalNote || detail.legalNote) ? '!' : undefined,
    },
    {
      id: 'docs',
      label: 'Amendments & Docs',
      badge: detail && detail.amendments.length + detail.documents.length > 0
        ? detail.amendments.length + detail.documents.length
        : undefined,
    },
  ];

  function selectTab(next: DetailTab) {
    setActiveTab(next);
    const el = tabRefs.current[next];
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function handleTabKeyDown(e: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = tabs[nextIdx].id;
      selectTab(target);
      tabRefs.current[target]?.focus();
    }
  }

  const sponsorProfileUrl =
    detail?.sponsorId != null
      ? `https://legislators.legmt.gov/#/legislator/${detail.sponsorId}?sessionId=${detail.sessionId}`
      : null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="bill-drawer"
    >
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
        <div className="min-w-0">
          {detail ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-slate-900">{detail.displayNumber}</span>
                {detail.isIntroduced && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                    {detail.draftNumber}
                  </span>
                )}
                {detail.chapterNumber != null && (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-800">
                    Ch. {detail.chapterNumber}
                  </span>
                )}
                {detail.isWesternMtSignal && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">
                    <MapPin className="h-3 w-3" aria-hidden="true" />
                    Western MT
                  </span>
                )}
                {detail.isMusUmSignal && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-900">
                    <GraduationCap className="h-3 w-3" aria-hidden="true" />
                    MUS / UM
                  </span>
                )}
              </div>
              <h1 id={titleId} className="mt-1 text-base font-semibold text-slate-900">
                {detail.shortTitle}
              </h1>
            </>
          ) : (
            <h1 id={titleId} className="text-base font-semibold text-slate-900">
              {loading ? 'Loading bill details...' : 'Bill Details'}
            </h1>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {detail?.voteHistoryUrl && (
            <a
              href={detail.voteHistoryUrl}
              target="_blank"
              rel="noreferrer"
              title="Open Vote History on votes.legmt.gov"
              className="hidden items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:inline-flex"
            >
              <Vote className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
              Votes
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>
          )}
          {detail && !IS_STATIC_MODE && (
            <button
              type="button"
              onClick={() => void applyOverride({ starred: !detail.starred })}
              aria-label={detail.starred ? 'Remove from watchlist' : 'Star bill'}
              className="rounded-lg border border-slate-200 p-2 hover:bg-slate-50"
            >
              <Star
                className={`h-4 w-4 ${
                  detail.starred ? 'fill-amber-400 text-amber-500' : 'text-slate-400'
                }`}
              />
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            aria-label="Close bill detail drawer"
            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Accessible Single-Row Tablist */}
      {detail && (
        <div
          role="tablist"
          aria-label="Bill detail sections"
          className="drawer-tablist border-b border-slate-200 bg-slate-50/70 px-4"
        >
          {tabs.map((tab, idx) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`detail-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold transition ${
                  selected ? 'text-sky-700' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                      tab.badge === '!'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Scrollable Tab Panel Body */}
      <div className="flex-1 overflow-y-auto px-6 py-5 text-sm">
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        {detail && (
          <>
            {/* TAB 1: SUMMARY */}
            <div
              role="tabpanel"
              aria-labelledby="detail-tab-summary"
              hidden={activeTab !== 'summary'}
            >
              <div className="space-y-6">
                {textHasSearchMatch && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3.5 py-2 text-xs text-amber-900">
                    <span>
                      Your search <strong>&ldquo;{initialSearchQuery}&rdquo;</strong> matched inside the
                      drafted bill text.
                    </span>
                    <button
                      type="button"
                      onClick={() => selectTab('text')}
                      className="shrink-0 font-semibold text-sky-700 hover:underline"
                    >
                      Jump to Bill Text →
                    </button>
                  </div>
                )}

                {/* Sponsor, Stage, & Extended Metadata Grid */}
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div>
                    <div className="font-medium text-slate-500">Sponsor / Requester</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {detail.sponsorName ? (
                        sponsorProfileUrl ? (
                          <a
                            href={sponsorProfileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 hover:text-sky-700 hover:underline"
                          >
                            {detail.sponsorName}
                            <ExternalLink className="h-3 w-3 text-slate-400" />
                          </a>
                        ) : (
                          detail.sponsorName
                        )
                      ) : (
                        'Not assigned'
                      )}
                    </div>
                    {(detail.sponsorParty || detail.sponsorDistrict) && (
                      <div className="text-slate-600">
                        {[detail.sponsorParty, detail.sponsorDistrict].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="font-medium text-slate-500">Current Stage</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {detail.latestProgressCategory ?? 'Unassigned'}
                    </div>
                    {detail.latestStatusName && <div className="text-slate-600">{detail.latestStatusName}</div>}
                  </div>

                  {detail.carrierName && (
                    <div>
                      <div className="font-medium text-slate-500">Carrier</div>
                      <div className="mt-0.5 font-semibold text-slate-900">{detail.carrierName}</div>
                    </div>
                  )}

                  {detail.latestCommitteeName && (
                    <div>
                      <div className="font-medium text-slate-500">Committee</div>
                      <div className="mt-0.5 font-semibold text-slate-900">{detail.latestCommitteeName}</div>
                    </div>
                  )}

                  {detail.byRequestOf.length > 0 && (
                    <div className="col-span-2">
                      <div className="font-medium text-slate-500">By Request Of</div>
                      <div className="mt-0.5 font-medium text-slate-800">{detail.byRequestOf.join(', ')}</div>
                    </div>
                  )}

                  <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {detail.versionNumber != null && (
                        <span className="rounded bg-slate-200 px-2 py-0.5 font-medium text-slate-700">
                          Version {detail.versionNumber}
                        </span>
                      )}
                      {detail.preIntroRequired && (
                        <span className="rounded bg-sky-100 px-2 py-0.5 font-medium text-sky-800">
                          Preintroduction Required
                        </span>
                      )}
                      {detail.fiscalNote && (
                        <button
                          type="button"
                          onClick={() => selectTab('fiscal')}
                          className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-800 hover:underline"
                        >
                          Fiscal Note
                        </button>
                      )}
                      {detail.legalNote && (
                        <button
                          type="button"
                          onClick={() => selectTab('fiscal')}
                          className="rounded bg-rose-100 px-2 py-0.5 font-medium text-rose-800 hover:underline"
                        >
                          Legal Review
                        </button>
                      )}
                      {detail.enrolled && (
                        <span className="rounded bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">
                          Enrolled
                        </span>
                      )}
                    </div>
                    <a
                      href={detail.officialUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-900"
                    >
                      Open on bills.legmt.gov <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>

                {detail.description && (
                  <div>
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Description</h2>
                    <p className="mt-1 text-sm text-slate-700">{detail.description}</p>
                  </div>
                )}

                {/* Transparent Match Explanations */}
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Why It Matched
                  </h2>
                  {detail.westernMtReasons.length > 0 && (
                    <div className="mt-2 rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs">
                      <div className="font-semibold text-teal-900">Western Montana Regional Signal</div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {detail.westernMtReasons.map((r) => (
                          <span key={r} className="rounded bg-white px-2 py-0.5 text-teal-800 shadow-2xs">
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {detail.musUmReasons.length > 0 && (
                    <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs">
                      <div className="font-semibold text-rose-950">Montana University System / UM Signal</div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {detail.musUmReasons.map((r) => (
                          <span key={r} className="rounded bg-white px-2 py-0.5 text-rose-900 shadow-2xs">
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {detail.categories.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Not currently matched to any curated collection.
                      {!IS_STATIC_MODE ? ' You can add it manually below.' : ''}
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {detail.categories.map((cat) => (
                        <div
                          key={cat.categoryId}
                          className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">{cat.categoryName}</span>
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                              {cat.tier} · score {cat.score}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {cat.reasons.map((r) => (
                              <span key={r} className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                                {r}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Official Subjects */}
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Official Legislature Subjects
                  </h2>
                  {detail.subjects.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-400">No official subjects assigned yet.</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {detail.subjects.map((s) => (
                        <button
                          key={s.code}
                          type="button"
                          onClick={() => {
                            onSelectSubject(s.code);
                            dialogRef.current?.close();
                          }}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                        >
                          {s.description}{' '}
                          <span className="font-mono text-[10px] text-slate-400">({s.code})</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom Bill Lists (works locally AND in browser storage on GitHub Pages) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ListChecks className="h-4 w-4 text-sky-600" aria-hidden="true" />
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        Custom Bill Lists
                      </h2>
                    </div>
                    {IS_STATIC_MODE && (
                      <span className="text-[10px] text-slate-500">Saved in this browser</span>
                    )}
                  </div>

                  {customLists.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {customLists.map((list) => {
                        const included = list.billIds.includes(detail.id);
                        return (
                          <button
                            key={list.id}
                            type="button"
                            disabled={listBusy}
                            onClick={async () => {
                              setListBusy(true);
                              try {
                                await onToggleBillInList(list.id, detail.id, included);
                              } finally {
                                setListBusy(false);
                              }
                            }}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                              included
                                ? 'border-purple-500 bg-purple-600 text-white hover:bg-purple-700'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {included ? '✓ ' : '+ '}
                            {list.name}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const clean = newListName.trim();
                      if (!clean || listBusy) return;
                      setListBusy(true);
                      try {
                        await onCreateListWithBill(clean, detail.id);
                        setNewListName('');
                      } finally {
                        setListBusy(false);
                      }
                    }}
                    className="mt-2.5 flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={newListName}
                      onChange={(e) => setNewListName(e.target.value)}
                      placeholder="Create new list & add this bill..."
                      aria-label="Create new custom bill list"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!newListName.trim() || listBusy}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </form>
                </div>

                {/* Persistent User Curation (local mode only) */}
                {!IS_STATIC_MODE && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        Your Local Curation (Persists Across Refreshes)
                      </h2>
                      {savedNotice && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <Check className="h-3.5 w-3.5" /> Saved
                        </span>
                      )}
                    </div>

                    <div className="mt-3">
                      <div className="text-xs font-medium text-slate-600">Collection Membership Overrides</div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {allCategories.map((cat) => {
                          const matched = detail.categories.some((c) => c.categoryId === cat.id);
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              disabled={saving}
                              onClick={() => toggleCategoryOverride(cat.id, matched)}
                              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                                matched
                                  ? 'border-sky-500 bg-sky-600 text-white hover:bg-sky-700'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {matched ? '✓ ' : '+ '}
                              {cat.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-4">
                      <label htmlFor="bill-notes" className="block text-xs font-medium text-slate-600">
                        Personal Notes
                      </label>
                      <textarea
                        id="bill-notes"
                        rows={3}
                        value={notesDraft}
                        onChange={(e) => setNotesDraft(e.target.value)}
                        placeholder="Add notes on water impact, stakeholders, hearing dates..."
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                      />
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          disabled={saving || notesDraft === detail.notes}
                          onClick={() => void applyOverride({ notes: notesDraft })}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                        >
                          <Save className="h-3.5 w-3.5" />
                          Save Notes
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* TAB 2: BILL / LC TEXT */}
            <div
              role="tabpanel"
              aria-labelledby="detail-tab-text"
              hidden={activeTab !== 'text'}
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    <span className="text-xs font-semibold text-slate-800">
                      {detail.textFileName ?? (detail.isIntroduced ? 'Introduced Bill Text' : 'Drafted LC Text')}
                    </span>
                    {detail.textPageCount != null && detail.textPageCount > 0 && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                        {detail.textPageCount} {detail.textPageCount === 1 ? 'page' : 'pages'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {detail.localPdfUrl ? (
                      <a
                        href={detail.localPdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                      >
                        Open Local PDF <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : sanitizeExternalHttpsUrl(detail.textDownloadUrl) ? (
                      <a
                        href={sanitizeExternalHttpsUrl(detail.textDownloadUrl)!}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                      >
                        Official PDF <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                    {detail.textContent && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText()}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {copiedText ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        {copiedText ? 'Copied' : 'Copy'}
                      </button>
                    )}
                    {detail.hasText && !IS_STATIC_MODE && (
                      <button
                        type="button"
                        disabled={fetchingText}
                        onClick={() => void handleFetchText(Boolean(detail.textContent))}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${fetchingText ? 'animate-spin' : ''}`} />
                        {fetchingText ? 'Fetching...' : detail.textContent ? 'Refresh' : 'Pull Text'}
                      </button>
                    )}
                  </div>
                </div>

                {detail.textContent ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-[200px] flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type="search"
                          value={textQuery}
                          onChange={(e) => setTextQuery(e.target.value)}
                          placeholder="Highlight or filter inside bill text (e.g. 85-2, Flathead)..."
                          aria-label="Find in bill text"
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none"
                        />
                      </div>
                      {textQuery.trim() && (
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
                          <input
                            type="checkbox"
                            checked={filterLinesOnly}
                            onChange={(e) => setFilterLinesOnly(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                          />
                          Matching lines only
                        </label>
                      )}
                    </div>
                    <pre className="max-h-[62vh] overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-800">
                      {(() => {
                        const q = textQuery.trim();
                        if (!q) return detail.textContent;
                        const parsed = parseSearchQuery(q);
                        const terms =
                          parsed.includeTerms.length > 0 ? parsed.includeTerms : [q.toLowerCase()];
                        const bodyText = filterLinesOnly
                          ? detail.textContent
                              .split('\n')
                              .filter((line) => {
                                const lower = line.toLowerCase();
                                return terms.some((t) => lower.includes(t));
                              })
                              .join('\n') || `No lines matching "${q}"`
                          : detail.textContent;
                        return <HighlightText text={bodyText} query={q} />;
                      })()}
                    </pre>
                  </div>
                ) : detail.hasText && !IS_STATIC_MODE ? (
                  <div className="flex items-center justify-between rounded-lg border border-dashed border-emerald-200 bg-emerald-50/50 p-4 text-xs text-emerald-900">
                    <span>Drafted PDF is published on legmt.gov but not downloaded locally yet.</span>
                    <button
                      type="button"
                      disabled={fetchingText}
                      onClick={() => void handleFetchText(false)}
                      className="rounded-md bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {fetchingText ? 'Downloading...' : 'Download & View Text'}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                    No drafted bill text PDF has been published yet for {detail.displayNumber}.
                  </div>
                )}
              </div>
            </div>

            {/* TAB 3: STATUS & VOTES */}
            <div
              role="tabpanel"
              aria-labelledby="detail-tab-status"
              hidden={activeTab !== 'status'}
            >
              <div className="space-y-5">
                {/* Roll-Call Votes Summary */}
                {detail.votes.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        Recorded Roll-Call Votes ({detail.votes.length})
                      </h2>
                      {detail.voteHistoryUrl && (
                        <a
                          href={detail.voteHistoryUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                        >
                          Full roll call on votes.legmt.gov <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <div className="mt-2.5 overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-500">
                            <th className="py-1.5 pr-3">Date</th>
                            <th className="py-1.5 pr-3">Chamber</th>
                            <th className="py-1.5 pr-3">Motion</th>
                            <th className="py-1.5 pr-3 text-right">Yes</th>
                            <th className="py-1.5 pr-3 text-right">No</th>
                            <th className="py-1.5 text-right">Other</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.votes.map((v) => (
                            <tr key={v.id}>
                              <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-500">
                                {v.dateTime?.slice(0, 10) ?? '—'}
                              </td>
                              <td className="py-1.5 pr-3 font-medium text-slate-700">{v.chamber ?? '—'}</td>
                              <td className="py-1.5 pr-3 text-slate-800">{v.motion ?? v.result ?? 'Vote'}</td>
                              <td className="py-1.5 pr-3 text-right font-mono font-semibold text-emerald-700">
                                {v.yesCount}
                              </td>
                              <td className="py-1.5 pr-3 text-right font-mono font-semibold text-rose-800">
                                {v.noCount}
                              </td>
                              <td className="py-1.5 text-right font-mono text-slate-500">{v.otherCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Status Filter Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative min-w-[200px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={statusQuery}
                      onChange={(e) => setStatusQuery(e.target.value)}
                      placeholder="Filter status history (e.g. Hearing, Committee, Tabled)..."
                      aria-label="Filter bill statuses"
                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={votesOnly}
                      onChange={(e) => setVotesOnly(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                    />
                    Show votes only
                  </label>
                  {!IS_STATIC_MODE && detail.isIntroduced && (
                    <button
                      type="button"
                      disabled={refreshingExtras}
                      onClick={() => void handleRefreshExtras()}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${refreshingExtras ? 'animate-spin' : ''}`} />
                      {refreshingExtras ? 'Syncing...' : 'Sync Votes'}
                    </button>
                  )}
                </div>

                {filteredStatuses.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    No matching status entries recorded yet.
                  </p>
                ) : (
                  <ol className="space-y-2.5 border-l-2 border-slate-200 pl-4">
                    {filteredStatuses.map((st) => (
                      <li key={st.id} className="relative text-xs">
                        <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-sky-600" />
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {st.statusName ?? st.progressCategory ?? 'Status update'}
                          </span>
                          {(st.yesCount != null || st.noCount != null) && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                              Yes {st.yesCount ?? 0} – No {st.noCount ?? 0}
                            </span>
                          )}
                          {st.voteMotion && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                              {st.voteMotion}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          {[
                            st.timestamp?.slice(0, 10),
                            st.progressCategory,
                            st.committeeName,
                            st.result,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>

            {/* TAB 4: FISCAL & LEGAL */}
            <div
              role="tabpanel"
              aria-labelledby="detail-tab-fiscal"
              hidden={activeTab !== 'fiscal'}
            >
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold uppercase tracking-wide text-slate-500">Fiscal Note</span>
                      <Scale className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    </div>
                    <div className="mt-1.5 text-sm font-bold text-slate-900">
                      {detail.fiscalNote ? 'Fiscal Note Flagged / Probable' : 'No Fiscal Note Flagged'}
                    </div>
                    {detail.isIntroduced && (
                      <a
                        href={buildOfficialTabUrl(detail, 'fiscal')}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1 font-medium text-sky-700 hover:underline"
                      >
                        View official Fiscal tab <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold uppercase tracking-wide text-slate-500">Legal Review</span>
                      <FileText className="h-4 w-4 text-rose-700" aria-hidden="true" />
                    </div>
                    <div className="mt-1.5 text-sm font-bold text-slate-900">
                      {detail.legalNote ? 'Legal Review Note Recorded' : 'No Legal Review Note'}
                    </div>
                    {detail.isIntroduced && (
                      <a
                        href={buildOfficialTabUrl(detail, 'docs')}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1 font-medium text-sky-700 hover:underline"
                      >
                        View official Documents tab <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Fiscal &amp; Legal Status Actions ({fiscalLegalStatuses.length})
                  </h2>
                  {fiscalLegalStatuses.length === 0 ? (
                    <p className="mt-2 rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                      No fiscal note or legal review status actions recorded yet.
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {fiscalLegalStatuses.map((st) => (
                        <li key={st.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                          <div>
                            <div className="font-semibold text-slate-900">{st.statusName}</div>
                            {st.result && <div className="text-slate-500">{st.result}</div>}
                          </div>
                          <span className="font-mono text-[11px] text-slate-500">
                            {st.timestamp?.slice(0, 10) ?? '—'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            {/* TAB 5: AMENDMENTS & DOCS */}
            <div
              role="tabpanel"
              aria-labelledby="detail-tab-docs"
              hidden={activeTab !== 'docs'}
            >
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">
                    Amendments and posted bill versions from the Montana Legislature Document Service.
                  </span>
                  <div className="flex items-center gap-2">
                    {!IS_STATIC_MODE && detail.isIntroduced && (
                      <button
                        type="button"
                        disabled={refreshingExtras}
                        onClick={() => void handleRefreshExtras()}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${refreshingExtras ? 'animate-spin' : ''}`} />
                        {refreshingExtras ? 'Refreshing...' : 'Refresh Live Details'}
                      </button>
                    )}
                    {detail.isIntroduced && (
                      <a
                        href={buildOfficialTabUrl(detail, 'amend')}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                      >
                        Official Amendments <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Amendments */}
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Amendments ({detail.amendments.length})
                  </h2>
                  {detail.amendments.length === 0 ? (
                    <p className="mt-2 rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                      No amendments recorded yet.
                    </p>
                  ) : (
                    <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2">#</th>
                            <th className="px-3 py-2">Version</th>
                            <th className="px-3 py-2">Type</th>
                            <th className="px-3 py-2">Requester</th>
                            <th className="px-3 py-2">Section</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.amendments.map((a) => (
                            <tr key={a.id}>
                              <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                                {a.number ?? a.id}
                              </td>
                              <td className="px-3 py-2 text-slate-600">
                                {a.billVersion != null ? `v${a.billVersion}` : '—'}
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-800">{a.type ?? '—'}</td>
                              <td className="px-3 py-2 text-slate-700">{a.requestorName ?? '—'}</td>
                              <td className="px-3 py-2 text-slate-600">{a.section ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Documents & Bill Versions */}
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Posted Bill Versions &amp; Documents ({detail.documents.length})
                  </h2>
                  {detail.documents.length === 0 ? (
                    <div className="mt-2 rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                      {detail.textFileName ? (
                        <div className="flex flex-wrap items-center justify-center gap-3">
                          <span>Primary draft PDF: {detail.textFileName}</span>
                          {(detail.localPdfUrl || sanitizeExternalHttpsUrl(detail.textDownloadUrl)) && (
                            <a
                              href={detail.localPdfUrl ?? sanitizeExternalHttpsUrl(detail.textDownloadUrl)!}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                            >
                              Open PDF <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      ) : (
                        'No posted document versions synced yet.'
                      )}
                    </div>
                  ) : (
                    <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2">File</th>
                            <th className="px-3 py-2">Type</th>
                            <th className="px-3 py-2">Posted</th>
                            <th className="px-3 py-2 text-right">Link</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.documents.map((doc) => (
                            <tr key={doc.id}>
                              <td className="px-3 py-2 font-mono font-medium text-slate-900">
                                {doc.fileName}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{doc.docType}</td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                                {doc.docDate?.slice(0, 10) ?? '—'}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {sanitizeExternalHttpsUrl(doc.downloadUrl) ? (
                                  <a
                                    href={sanitizeExternalHttpsUrl(doc.downloadUrl)!}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                                  >
                                    Download <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
