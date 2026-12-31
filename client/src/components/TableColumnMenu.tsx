import { useEffect, useRef, useState } from 'react';
import { Columns3, RotateCcw } from 'lucide-react';

export type OptionalColumnKey =
  | 'stage'
  | 'sponsor'
  | 'date'
  | 'committee'
  | 'carrier'
  | 'flags'
  | 'subjects';

export type ColumnVisibility = Record<OptionalColumnKey, boolean>;

export const DEFAULT_COLUMN_VISIBILITY: ColumnVisibility = {
  stage: true,
  sponsor: true,
  date: true,
  committee: false,
  carrier: false,
  flags: false,
  subjects: false,
};

const COLUMNS_STORAGE_KEY = 'mtleg:table-columns:v1';

const COLUMN_OPTIONS: Array<{ key: OptionalColumnKey; label: string }> = [
  { key: 'stage', label: 'Stage & Status' },
  { key: 'sponsor', label: 'Sponsor / Requester' },
  { key: 'date', label: 'Status Date' },
  { key: 'committee', label: 'Committee' },
  { key: 'carrier', label: 'Carrier' },
  { key: 'flags', label: 'Fiscal / Legal / Text' },
  { key: 'subjects', label: 'Official Subjects' },
];

export function loadStoredColumnVisibility(): ColumnVisibility {
  if (typeof window === 'undefined') return { ...DEFAULT_COLUMN_VISIBILITY };
  try {
    const raw = window.localStorage.getItem(COLUMNS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COLUMN_VISIBILITY };
    const parsed = JSON.parse(raw) as Partial<ColumnVisibility>;
    return {
      ...DEFAULT_COLUMN_VISIBILITY,
      ...(typeof parsed === 'object' && parsed ? parsed : {}),
    };
  } catch {
    return { ...DEFAULT_COLUMN_VISIBILITY };
  }
}

export function saveColumnVisibility(next: ColumnVisibility): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

interface TableColumnMenuProps {
  columns: ColumnVisibility;
  onChange: (next: ColumnVisibility) => void;
}

export function TableColumnMenu({ columns, onChange }: TableColumnMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  function toggle(key: OptionalColumnKey) {
    const next = { ...columns, [key]: !columns[key] };
    onChange(next);
    saveColumnVisibility(next);
  }

  function resetDefaults() {
    const next = { ...DEFAULT_COLUMN_VISIBILITY };
    onChange(next);
    saveColumnVisibility(next);
  }

  const isCustomized = COLUMN_OPTIONS.some(
    (opt) => columns[opt.key] !== DEFAULT_COLUMN_VISIBILITY[opt.key],
  );

  return (
    <div ref={containerRef} className="relative no-print">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Customize visible table columns"
        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
          isCustomized
            ? 'border-sky-300 bg-sky-50 text-sky-800'
            : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800'
        }`}
      >
        <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
        Columns
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white p-2.5 text-xs shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="font-semibold text-slate-800">Visible Columns</span>
            <button
              type="button"
              onClick={resetDefaults}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:text-sky-900"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>
          <div className="mt-2 space-y-1">
            {COLUMN_OPTIONS.map((opt) => (
              <label
                key={opt.key}
                className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-slate-700 hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={columns[opt.key]}
                  onChange={() => toggle(opt.key)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 border-t border-slate-100 pt-1.5 text-[10px] text-slate-400">
            Bill / LC # and Short Title are always shown.
          </p>
        </div>
      )}
    </div>
  );
}
