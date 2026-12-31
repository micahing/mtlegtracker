import { useEffect, useId, useRef, useState } from 'react';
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
  Search,
  Star,
  X,
} from 'lucide-react';
import type { BillDetail, CategorySummary, CustomBillList } from '../../../shared/types.js';
import { parseSearchQuery } from '../../../shared/searchQuery.js';
import { IS_STATIC_MODE, fetchBillDetail, fetchBillTextNow, patchBillOverride } from '../api.js';
import { HighlightText } from './HighlightText.js';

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
  const titleId = useId();
  const [detail, setDetail] = useState<BillDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [fetchingText, setFetchingText] = useState(false);
  const [textQuery, setTextQuery] = useState('');
  const [filterLinesOnly, setFilterLinesOnly] = useState(false);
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

    // Fallback for browsers without native closedby="any" (e.g. Safari)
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
    setTextQuery(initialSearchQuery);
    setFilterLinesOnly(false);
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
                {detail.isWesternMtSignal && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">
                    <MapPin className="h-3 w-3" aria-hidden="true" />
                    Western MT Signal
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

      {/* Scrollable Body */}
      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 text-sm">
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {error}
          </div>
        )}
        {detail && (
          <>
            {/* Quick Metadata & External Link */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div>
                <div className="font-medium text-slate-500">Sponsor / Requester</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {detail.sponsorName ?? 'Not assigned'}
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
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {detail.fiscalNote && (
                    <span className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
                      Fiscal Note
                    </span>
                  )}
                  {detail.legalNote && (
                    <span className="rounded bg-rose-100 px-2 py-0.5 font-medium text-rose-800">
                      Legal Note
                    </span>
                  )}
                  {detail.enrolled && (
                    <span className="rounded bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">
                      Enrolled
                    </span>
                  )}
                  {detail.latestCommitteeName && (
                    <span className="rounded bg-slate-200 px-2 py-0.5 font-medium text-slate-700">
                      {detail.latestCommitteeName}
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

            {/* Local Drafted Bill Text Viewer */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    Drafted Bill Text
                  </h2>
                  {detail.textFileName && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                      {detail.textFileName}
                    </span>
                  )}
                  {detail.textPageCount != null && detail.textPageCount > 0 && (
                    <span className="text-[11px] text-slate-500">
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
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                    >
                      Open Local PDF <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : detail.textDownloadUrl ? (
                    <a
                      href={detail.textDownloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                    >
                      Official PDF <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                  {detail.textContent && (
                    <button
                      type="button"
                      onClick={() => void handleCopyText()}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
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
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${fetchingText ? 'animate-spin' : ''}`} />
                      {fetchingText ? 'Fetching...' : detail.textContent ? 'Refresh' : 'Pull Text'}
                    </button>
                  )}
                </div>
              </div>

              {detail.textContent ? (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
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
                  <pre className="max-h-96 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-800">
                    {(() => {
                      const q = textQuery.trim();
                      if (!q) return detail.textContent;
                      const parsed = parseSearchQuery(q);
                      const terms = parsed.includeTerms.length > 0 ? parsed.includeTerms : [q.toLowerCase()];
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
                <div className="mt-3 flex items-center justify-between rounded-lg border border-dashed border-emerald-200 bg-emerald-50/50 p-3 text-xs text-emerald-900">
                  <span>Drafted PDF is published on legmt.gov but not downloaded locally yet.</span>
                  <button
                    type="button"
                    disabled={fetchingText}
                    onClick={() => void handleFetchText(false)}
                    className="rounded-md bg-emerald-700 px-3 py-1 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {fetchingText ? 'Downloading...' : 'Download & View Text'}
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  No drafted bill text PDF has been published yet for {detail.displayNumber}.
                </p>
              )}
            </div>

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
                  Not currently matched to any curated collection. You can add it manually below.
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
                      {s.description} <span className="font-mono text-[10px] text-slate-400">({s.code})</span>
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

            {/* Status Timeline */}
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Status Timeline ({detail.statuses.length})
              </h2>
              {detail.statuses.length === 0 ? (
                <p className="mt-1 text-xs text-slate-400">No status history recorded yet.</p>
              ) : (
                <ol className="mt-2 space-y-2 border-l-2 border-slate-200 pl-4">
                  {detail.statuses.map((st) => (
                    <li key={st.id} className="relative text-xs">
                      <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-sky-600" />
                      <div className="font-semibold text-slate-900">
                        {st.statusName ?? st.progressCategory ?? 'Status update'}
                      </div>
                      <div className="text-slate-500">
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
          </>
        )}
      </div>
    </dialog>
  );
}
