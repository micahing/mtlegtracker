import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import type {
  BillFacets,
  FilterOptionsResponse,
} from '../../../shared/types.js';
import { IS_STATIC_MODE } from '../api.js';

export interface GranularFilterValues {
  billTypes: string[];
  chambers: string[];
  parties: string[];
  stages: string[];
  statuses: string[];
  statusDateFrom: string;
  statusDateTo: string;
  committeeIds: number[];
  sponsorIds: number[];
  carrierIds: number[];
  subjects: string[];
  subjectMode: 'any' | 'all';
  westernMtOnly: boolean;
  musUmOnly: boolean;
  hasTextOnly: boolean;
  introducedOnly: boolean;
  fiscalNoteOnly: boolean;
  legalNoteOnly: boolean;
  enrolledOnly: boolean;
  starredOnly: boolean;
}

interface FilterDrawerProps {
  open: boolean;
  onClose: () => void;
  values: GranularFilterValues;
  onChange: (next: Partial<GranularFilterValues>) => void;
  onClearAll: () => void;
  options: FilterOptionsResponse | null;
  facets?: BillFacets;
  totalMatching: number;
  activeCount: number;
  /** Hide the Subjects section when OfficialTopicsTab already manages subjects in the left rail */
  hideSubjects?: boolean;
}

function toggleString(list: string[], val: string): string[] {
  return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
}

function toggleNumber(list: number[], val: number): number[] {
  return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
}

export function FilterDrawer({
  open,
  onClose,
  values,
  onChange,
  onClearAll,
  options,
  facets,
  totalMatching,
  activeCount,
  hideSubjects = false,
}: FilterDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [hideZero, setHideZero] = useState(true);
  const [statusSearch, setStatusSearch] = useState('');
  const [committeeSearch, setCommitteeSearch] = useState('');
  const [sponsorSearch, setSponsorSearch] = useState('');
  const [carrierSearch, setCarrierSearch] = useState('');
  const [subjectSearch, setSubjectSearch] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    // Light-dismiss fallback when clicking backdrop outside modal box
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

  function facetCount(
    map: Record<string, number> | undefined,
    key: string | number,
    fallback: number,
  ): number {
    if (!map) return fallback;
    return map[String(key)] ?? 0;
  }

  const billTypesList = useMemo(() => {
    const list = options?.billTypes ?? [];
    return list.filter((bt) => {
      const c = facetCount(facets?.billTypes, bt.code, bt.count);
      return !hideZero || c > 0 || values.billTypes.includes(bt.code);
    });
  }, [options?.billTypes, facets?.billTypes, hideZero, values.billTypes]);

  const stagesList = useMemo(() => {
    const list = options?.stages ?? [];
    return list.filter((st) => {
      const c = facetCount(facets?.stages, st.stage, st.count);
      return !hideZero || c > 0 || values.stages.includes(st.stage);
    });
  }, [options?.stages, facets?.stages, hideZero, values.stages]);

  const statusesList = useMemo(() => {
    const q = statusSearch.trim().toLowerCase();
    return (options?.statuses ?? []).filter((st) => {
      if (q && !st.name.toLowerCase().includes(q)) return false;
      const c = facetCount(facets?.statuses, st.name, st.count);
      return !hideZero || c > 0 || values.statuses.includes(st.name);
    });
  }, [options?.statuses, facets?.statuses, statusSearch, hideZero, values.statuses]);

  const committeesList = useMemo(() => {
    const q = committeeSearch.trim().toLowerCase();
    return (options?.committees ?? []).filter((cm) => {
      if (q && !cm.name.toLowerCase().includes(q)) return false;
      const c = facetCount(facets?.committees, cm.id, cm.count);
      return !hideZero || c > 0 || values.committeeIds.includes(cm.id);
    });
  }, [options?.committees, facets?.committees, committeeSearch, hideZero, values.committeeIds]);

  const sponsorsList = useMemo(() => {
    const q = sponsorSearch.trim().toLowerCase();
    return (options?.sponsors ?? []).filter((sp) => {
      if (
        q &&
        !sp.name.toLowerCase().includes(q) &&
        !(sp.district ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      const c = facetCount(facets?.sponsors, sp.id, sp.count);
      return !hideZero || c > 0 || values.sponsorIds.includes(sp.id);
    });
  }, [options?.sponsors, facets?.sponsors, sponsorSearch, hideZero, values.sponsorIds]);

  const carriersList = useMemo(() => {
    const q = carrierSearch.trim().toLowerCase();
    return (options?.carriers ?? []).filter((cr) => {
      if (q && !cr.name.toLowerCase().includes(q)) return false;
      const c = facetCount(facets?.carriers, cr.id, cr.count);
      return !hideZero || c > 0 || values.carrierIds.includes(cr.id);
    });
  }, [options?.carriers, facets?.carriers, carrierSearch, hideZero, values.carrierIds]);

  const subjectsList = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    return (options?.subjects ?? []).filter((s) => {
      if (q && !s.description.toLowerCase().includes(q) && !s.code.toLowerCase().includes(q)) {
        return false;
      }
      const c = facetCount(facets?.subjects, s.code, s.count);
      return !hideZero || c > 0 || values.subjects.includes(s.code);
    });
  }, [options?.subjects, facets?.subjects, subjectSearch, hideZero, values.subjects]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="filter-drawer"
    >
      {/* Sticky Drawer Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-sky-700" aria-hidden="true" />
          <h2 id={titleId} className="text-sm font-bold text-slate-900">
            Filter &amp; Refine
          </h2>
          {activeCount > 0 && (
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800 tabular-nums">
              {activeCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" /> Clear
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            aria-label="Close filters drawer"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Dynamic option pruning switch */}
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-600">
        <span>Options update live as you refine</span>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
          <input
            type="checkbox"
            checked={hideZero}
            onChange={(e) => setHideZero(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
          />
          Hide 0 matches
        </label>
      </div>

      {/* Scrollable Accordion Sections */}
      <div className="filter-accordion flex-1 overflow-y-auto">
        {/* 1. Bill Type */}
        <details open>
          <summary>
            <span className="flex-1">Bill Type</span>
            {values.billTypes.length > 0 && (
              <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                {values.billTypes.length}
              </span>
            )}
          </summary>
          <div className="space-y-1 px-4 pb-3">
            {billTypesList.map((bt) => {
              const c = facetCount(facets?.billTypes, bt.code, bt.count);
              const checked = values.billTypes.includes(bt.code);
              return (
                <label
                  key={bt.code}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                    checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onChange({ billTypes: toggleString(values.billTypes, bt.code) })}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                    />
                    <span>{bt.label}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {c.toLocaleString()}
                  </span>
                </label>
              );
            })}
          </div>
        </details>

        {/* 2. Chamber & Party */}
        <details open>
          <summary>
            <span className="flex-1">Chamber &amp; Sponsor Party</span>
            {values.chambers.length + values.parties.length > 0 && (
              <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                {values.chambers.length + values.parties.length}
              </span>
            )}
          </summary>
          <div className="space-y-3 px-4 pb-3">
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Chamber
              </div>
              <div className="space-y-1">
                {(options?.chambers ?? []).map((ch) => {
                  const c = facetCount(facets?.chambers, ch.code, ch.count);
                  const checked = values.chambers.includes(ch.code);
                  return (
                    <label
                      key={ch.code}
                      className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            onChange({ chambers: toggleString(values.chambers, ch.code) })
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                        />
                        <span>{ch.label}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {c.toLocaleString()}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Party
              </div>
              <div className="space-y-1">
                {(options?.parties ?? []).map((p) => {
                  const c = facetCount(facets?.parties, p.code, p.count);
                  const checked = values.parties.includes(p.code);
                  return (
                    <label
                      key={p.code}
                      className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onChange({ parties: toggleString(values.parties, p.code) })}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                        />
                        <span>{p.label}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {c.toLocaleString()}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </details>

        {/* 3. Progress Stage */}
        <details open>
          <summary>
            <span className="flex-1">Progress Stage</span>
            {values.stages.length > 0 && (
              <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                {values.stages.length}
              </span>
            )}
          </summary>
          <div className="space-y-1 px-4 pb-3">
            {stagesList.map((st) => {
              const c = facetCount(facets?.stages, st.stage, st.count);
              const checked = values.stages.includes(st.stage);
              return (
                <label
                  key={st.stage}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                    checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onChange({ stages: toggleString(values.stages, st.stage) })}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-sky-600"
                    />
                    <span className="truncate">{st.stage}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                    {c.toLocaleString()}
                  </span>
                </label>
              );
            })}
          </div>
        </details>

        {/* 4. Specific Status & Date Range */}
        <details open={values.statuses.length > 0 || Boolean(values.statusDateFrom || values.statusDateTo)}>
          <summary>
            <span className="flex-1">Status Action &amp; Date Range</span>
            {(values.statuses.length > 0 || values.statusDateFrom || values.statusDateTo) && (
              <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                {values.statuses.length + (values.statusDateFrom || values.statusDateTo ? 1 : 0)}
              </span>
            )}
          </summary>
          <div className="space-y-2.5 px-4 pb-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-slate-600">
                Date Start
                <input
                  type="date"
                  value={values.statusDateFrom}
                  onChange={(e) => onChange({ statusDateFrom: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-800"
                />
              </label>
              <label className="block text-[11px] text-slate-600">
                Date End
                <input
                  type="date"
                  value={values.statusDateTo}
                  onChange={(e) => onChange({ statusDateTo: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-800"
                />
              </label>
            </div>
            <p className="text-[10px] leading-snug text-slate-500">
              Without dates, status filters match a bill&apos;s current status. With dates, they match any
              bill reaching that status during the date range.
            </p>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={statusSearch}
                onChange={(e) => setStatusSearch(e.target.value)}
                placeholder="Filter status actions..."
                aria-label="Filter status actions"
                className="w-full rounded-md border border-slate-200 py-1 pr-2 pl-7 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="max-h-48 space-y-0.5 overflow-y-auto pr-1">
              {statusesList.map((st) => {
                const c = facetCount(facets?.statuses, st.name, st.count);
                const checked = values.statuses.includes(st.name);
                return (
                  <label
                    key={st.name}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                      checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onChange({ statuses: toggleString(values.statuses, st.name) })}
                        className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-sky-600"
                      />
                      <span className="truncate" title={st.name}>
                        {st.name}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                      {c.toLocaleString()}
                    </span>
                  </label>
                );
              })}
              {statusesList.length === 0 && (
                <div className="py-2 text-center text-[11px] text-slate-400">No matching statuses</div>
              )}
            </div>
          </div>
        </details>

        {/* 5. Committee */}
        <details open={values.committeeIds.length > 0}>
          <summary>
            <span className="flex-1">Committee</span>
            {values.committeeIds.length > 0 && (
              <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                {values.committeeIds.length}
              </span>
            )}
          </summary>
          <div className="space-y-2 px-4 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={committeeSearch}
                onChange={(e) => setCommitteeSearch(e.target.value)}
                placeholder="Search committees..."
                aria-label="Search committees"
                className="w-full rounded-md border border-slate-200 py-1 pr-2 pl-7 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="max-h-48 space-y-0.5 overflow-y-auto pr-1">
              {committeesList.map((cm) => {
                const c = facetCount(facets?.committees, cm.id, cm.count);
                const checked = values.committeeIds.includes(cm.id);
                return (
                  <label
                    key={cm.id}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                      checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          onChange({ committeeIds: toggleNumber(values.committeeIds, cm.id) })
                        }
                        className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-sky-600"
                      />
                      <span className="truncate" title={cm.name}>
                        {cm.name}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                      {c.toLocaleString()}
                    </span>
                  </label>
                );
              })}
              {committeesList.length === 0 && (
                <div className="py-2 text-center text-[11px] text-slate-400">No matching committees</div>
              )}
            </div>
          </div>
        </details>

        {/* 6. Sponsor / Requester */}
        <details open={values.sponsorIds.length > 0}>
          <summary>
            <span className="flex-1">Sponsor / Requester</span>
            {values.sponsorIds.length > 0 && (
              <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                {values.sponsorIds.length}
              </span>
            )}
          </summary>
          <div className="space-y-2 px-4 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={sponsorSearch}
                onChange={(e) => setSponsorSearch(e.target.value)}
                placeholder="Search legislator or district (e.g. HD 96)..."
                aria-label="Search sponsors"
                className="w-full rounded-md border border-slate-200 py-1 pr-2 pl-7 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="max-h-52 space-y-0.5 overflow-y-auto pr-1">
              {sponsorsList.map((sp) => {
                const c = facetCount(facets?.sponsors, sp.id, sp.count);
                const checked = values.sponsorIds.includes(sp.id);
                const meta = [sp.party, sp.district].filter(Boolean).join(' · ');
                return (
                  <label
                    key={sp.id}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                      checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onChange({ sponsorIds: toggleNumber(values.sponsorIds, sp.id) })}
                        className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-sky-600"
                      />
                      <span className="truncate">
                        {sp.name}
                        {meta && <span className="ml-1 text-[10px] text-slate-400">({meta})</span>}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                      {c.toLocaleString()}
                    </span>
                  </label>
                );
              })}
              {sponsorsList.length === 0 && (
                <div className="py-2 text-center text-[11px] text-slate-400">No matching sponsors</div>
              )}
            </div>
          </div>
        </details>

        {/* 7. Carrier (when carriers exist) */}
        {(options?.carriers.length ?? 0) > 0 && (
          <details open={values.carrierIds.length > 0}>
            <summary>
              <span className="flex-1">Carrier</span>
              {values.carrierIds.length > 0 && (
                <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                  {values.carrierIds.length}
                </span>
              )}
            </summary>
            <div className="space-y-2 px-4 pb-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={carrierSearch}
                  onChange={(e) => setCarrierSearch(e.target.value)}
                  placeholder="Search carriers..."
                  aria-label="Search carriers"
                  className="w-full rounded-md border border-slate-200 py-1 pr-2 pl-7 text-xs focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div className="max-h-44 space-y-0.5 overflow-y-auto pr-1">
                {carriersList.map((cr) => {
                  const c = facetCount(facets?.carriers, cr.id, cr.count);
                  const checked = values.carrierIds.includes(cr.id);
                  return (
                    <label
                      key={cr.id}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                        checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            onChange({ carrierIds: toggleNumber(values.carrierIds, cr.id) })
                          }
                          className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-sky-600"
                        />
                        <span className="truncate">{cr.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                        {c.toLocaleString()}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </details>
        )}

        {/* 8. Official Subjects (inside Collections / All Legislation) */}
        {!hideSubjects && (
          <details open={values.subjects.length > 0}>
            <summary>
              <span className="flex-1">Official Subjects (156)</span>
              {values.subjects.length > 0 && (
                <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                  {values.subjects.length}
                </span>
              )}
            </summary>
            <div className="space-y-2 px-4 pb-3">
              {values.subjects.length > 1 && (
                <div className="flex items-center justify-between rounded-md bg-slate-50 px-2 py-1 text-[11px]">
                  <span className="text-slate-600">Multi-subject logic:</span>
                  <div className="flex rounded border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => onChange({ subjectMode: 'any' })}
                      className={`px-2 py-0.5 ${
                        values.subjectMode === 'any' ? 'bg-sky-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      Any
                    </button>
                    <button
                      type="button"
                      onClick={() => onChange({ subjectMode: 'all' })}
                      className={`px-2 py-0.5 ${
                        values.subjectMode === 'all' ? 'bg-sky-600 text-white' : 'text-slate-600'
                      }`}
                    >
                      All
                    </button>
                  </div>
                </div>
              )}
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={subjectSearch}
                  onChange={(e) => setSubjectSearch(e.target.value)}
                  placeholder="Search 156 subjects (e.g. Water, Tax)..."
                  aria-label="Search official subjects"
                  className="w-full rounded-md border border-slate-200 py-1 pr-2 pl-7 text-xs focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div className="max-h-52 space-y-0.5 overflow-y-auto pr-1">
                {subjectsList.map((s) => {
                  const c = facetCount(facets?.subjects, s.code, s.count);
                  const checked = values.subjects.includes(s.code);
                  return (
                    <label
                      key={s.code}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                        checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onChange({ subjects: toggleString(values.subjects, s.code) })}
                          className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-sky-600"
                        />
                        <span className="truncate">{s.description}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                        {c.toLocaleString()}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </details>
        )}

        {/* 9. Signals & Legislative Flags */}
        <details open>
          <summary>
            <span className="flex-1">Signals &amp; Bill Flags</span>
          </summary>
          <div className="space-y-1 px-4 pb-3">
            {[
              {
                key: 'westernMtOnly' as const,
                label: 'Western MT Regional Signal',
                checked: values.westernMtOnly,
                count: facets?.flags.westernMt,
              },
              {
                key: 'musUmOnly' as const,
                label: 'MUS / University of Montana',
                checked: values.musUmOnly,
                count: facets?.flags.musUm,
              },
              {
                key: 'hasTextOnly' as const,
                label: 'Has Drafted Bill Text',
                checked: values.hasTextOnly,
                count: facets?.flags.hasText,
              },
              {
                key: 'introducedOnly' as const,
                label: 'Introduced Bills Only',
                checked: values.introducedOnly,
                count: facets?.flags.introduced,
              },
              {
                key: 'fiscalNoteOnly' as const,
                label: 'Has Fiscal Note',
                checked: values.fiscalNoteOnly,
                count: facets?.flags.fiscalNote,
              },
              {
                key: 'legalNoteOnly' as const,
                label: 'Has Legal Review Note',
                checked: values.legalNoteOnly,
                count: facets?.flags.legalNote,
              },
              {
                key: 'enrolledOnly' as const,
                label: 'Enrolled',
                checked: values.enrolledOnly,
                count: facets?.flags.enrolled,
              },
              ...(!IS_STATIC_MODE
                ? [
                    {
                      key: 'starredOnly' as const,
                      label: 'Starred Watchlist Only',
                      checked: values.starredOnly,
                      count: facets?.flags.starred,
                    },
                  ]
                : []),
            ].map((flag) => (
              <label
                key={flag.key}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                  flag.checked
                    ? 'bg-sky-50 font-medium text-sky-950'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={flag.checked}
                    onChange={(e) => onChange({ [flag.key]: e.target.checked })}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                  />
                  <span>{flag.label}</span>
                </span>
                {flag.count != null && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {flag.count.toLocaleString()}
                  </span>
                )}
              </label>
            ))}
          </div>
        </details>
      </div>

      {/* Sticky Footer */}
      <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-3">
        <span className="text-xs font-medium text-slate-600 tabular-nums">
          {totalMatching.toLocaleString()} matching {totalMatching === 1 ? 'bill' : 'bills'}
        </span>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-700"
        >
          View Results
        </button>
      </div>
    </dialog>
  );
}
