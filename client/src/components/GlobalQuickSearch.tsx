import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  FileText,
  GraduationCap,
  Info,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import type { BillListItem } from '../../../shared/types.js';
import { fetchBills } from '../api.js';
import { HighlightText } from './HighlightText.js';

interface GlobalQuickSearchProps {
  onOpenBill: (billId: number, query: string) => void;
  onSubmitSearch: (query: string) => void;
}

export function GlobalQuickSearch({ onOpenBill, onSubmitSearch }: GlobalQuickSearchProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<BillListItem[]>([]);
  const [total, setTotal] = useState(0);

  // Press "/" outside form fields to focus quick search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
          return;
        }
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape') {
        setOpen(false);
        setShowHelp(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Dismiss dropdown on outside pointer click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setShowHelp(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setTotal(0);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        const res = await fetchBills(
          { q: trimmed, searchScope: 'all', page: 1, pageSize: 8, sortBy: 'number', sortDir: 'asc' },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setResults(res.items);
          setTotal(res.total);
        }
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setOpen(false);
    setShowHelp(false);
    onSubmitSearch(trimmed);
  }

  return (
    <div ref={containerRef} className="relative w-full max-w-md">
      <form onSubmit={handleSubmit} role="search" className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="Quick search: HB 1, LC1234, title, bill text, sponsor..."
          aria-label="Quick search bills and LC drafts"
          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-16 pl-8 text-xs text-slate-900 placeholder:text-slate-400 transition focus:border-sky-500 focus:bg-white focus:outline-none"
        />
        <div className="absolute right-1.5 flex items-center gap-1">
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults([]);
                setTotal(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear quick search"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
              /
            </kbd>
          )}
          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            aria-label="Quick search syntax tips"
            aria-expanded={showHelp}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-sky-700"
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>

      {showHelp && (
        <div className="absolute top-full right-0 z-50 mt-1.5 w-80 rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-700 shadow-lg">
          <div className="font-semibold text-slate-900">Quick Search Tips</div>
          <p className="mt-1 text-[11px] text-slate-600">
            Searches Bill #, LC #, short title, drafted bill text, sponsor, committee, and official subjects.
          </p>
          <ul className="mt-2 space-y-1 text-[11px]">
            <li>
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-900">hb1</code> or{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-900">lc37</code> — exact
              bill or LC jump
            </li>
            <li>
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-900">
                flathead groundwater
              </code>{' '}
              — matches all words
            </li>
            <li>
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-900">
                &quot;beneficial use&quot;
              </code>{' '}
              — exact phrase
            </li>
            <li>
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-900">water -tax</code> —
              exclude term
            </li>
          </ul>
        </div>
      )}

      {open && query.trim().length > 0 && (
        <div className="absolute top-full left-0 z-40 mt-1.5 w-full min-w-[320px] max-w-[460px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl sm:w-[440px]">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <span>
              {loading
                ? 'Searching legislation & drafted text...'
                : `${total.toLocaleString()} ${total === 1 ? 'match' : 'matches'}`}
            </span>
            {total > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSubmitSearch(query.trim());
                }}
                className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-900"
              >
                View all in table <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>

          {results.length === 0 && !loading ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No bills or LC drafts matched &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {results.map((bill) => (
                <li key={bill.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenBill(bill.id, query.trim());
                    }}
                    className="w-full px-3.5 py-2.5 text-left transition hover:bg-sky-50/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {bill.displayNumber}
                        </span>
                        {bill.isIntroduced && (
                          <span className="font-mono text-[10px] text-slate-400">{bill.draftNumber}</span>
                        )}
                        {bill.isWesternMtSignal && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-teal-50 px-1 py-0.5 text-[10px] font-semibold text-teal-800">
                            <MapPin className="h-2.5 w-2.5" /> W. MT
                          </span>
                        )}
                        {bill.isMusUmSignal && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-rose-50 px-1 py-0.5 text-[10px] font-semibold text-rose-900">
                            <GraduationCap className="h-2.5 w-2.5" /> MUS
                          </span>
                        )}
                        {bill.hasText && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1 py-0.5 text-[10px] font-semibold text-emerald-800">
                            <FileText className="h-2.5 w-2.5" /> Text
                          </span>
                        )}
                      </div>
                      <span className="truncate text-[10px] text-slate-500">
                        {bill.sponsorName ?? bill.latestProgressCategory ?? ''}
                      </span>
                    </div>
                    <div className="mt-0.5 line-clamp-1 text-xs font-medium text-slate-800">
                      <HighlightText text={bill.shortTitle} query={query} />
                    </div>
                    {bill.searchSnippet && (
                      <div className="mt-1 line-clamp-2 rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">
                        <HighlightText text={bill.searchSnippet} query={query} />
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
