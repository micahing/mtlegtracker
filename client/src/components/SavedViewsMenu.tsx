import { useEffect, useRef, useState } from 'react';
import { Bookmark, ListChecks, Plus, Trash2 } from 'lucide-react';
import type { CustomBillList, SavedFilterPreset } from '../../../shared/types.js';
import { IS_STATIC_MODE } from '../api.js';

interface SavedViewsMenuProps {
  savedFilters: SavedFilterPreset[];
  customLists: CustomBillList[];
  activeListId: string | null;
  onSaveCurrentFilter: (name: string) => Promise<void>;
  onApplySavedFilter: (preset: SavedFilterPreset) => void;
  onDeleteSavedFilter: (id: string) => Promise<void>;
  onSelectList: (listId: string | null) => void;
  onCreateList: (name: string) => Promise<void>;
  onDeleteList: (id: string) => Promise<void>;
}

export function SavedViewsMenu({
  savedFilters,
  customLists,
  activeListId,
  onSaveCurrentFilter,
  onApplySavedFilter,
  onDeleteSavedFilter,
  onSelectList,
  onCreateList,
  onDeleteList,
}: SavedViewsMenuProps) {
  const [openPanel, setOpenPanel] = useState<'filters' | 'lists' | null>(null);
  const [filterName, setFilterName] = useState('');
  const [listName, setListName] = useState('');
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpenPanel(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanel(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  async function handleSaveFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = filterName.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      await onSaveCurrentFilter(clean);
      setFilterName('');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateListSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = listName.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      await onCreateList(clean);
      setListName('');
    } finally {
      setBusy(false);
    }
  }

  const activeList = customLists.find((l) => l.id === activeListId);

  return (
    <div ref={containerRef} className="relative flex flex-wrap items-center gap-1.5 no-print">
      {/* Saved Filters Popover Trigger */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === 'filters' ? null : 'filters'))}
          aria-expanded={openPanel === 'filters'}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          <Bookmark className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
          Saved Views
          {savedFilters.length > 0 && (
            <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {savedFilters.length}
            </span>
          )}
        </button>

        {openPanel === 'filters' && (
          <div className="absolute left-0 z-40 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl">
            <div className="font-semibold text-slate-900">Saved Filter Presets</div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Save your current search &amp; filter setup for one-click recall
              {IS_STATIC_MODE ? ' (stored in this browser)' : ''}.
            </p>
            <form onSubmit={(e) => void handleSaveFilterSubmit(e)} className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={filterName}
                onChange={(e) => setFilterName(e.target.value)}
                placeholder="Name current filter..."
                aria-label="New saved filter name"
                className="min-w-0 flex-1 rounded-md border border-slate-200 px-2 py-1 text-xs focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!filterName.trim() || busy}
                className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
              >
                <Plus className="h-3 w-3" /> Save
              </button>
            </form>

            <div className="mt-2.5 max-h-52 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100 pt-1">
              {savedFilters.length === 0 ? (
                <p className="py-3 text-center text-[11px] text-slate-400">No saved views yet.</p>
              ) : (
                savedFilters.map((preset) => (
                  <div key={preset.id} className="flex items-center justify-between gap-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onApplySavedFilter(preset);
                        setOpenPanel(null);
                      }}
                      className="min-w-0 flex-1 truncate text-left font-medium text-slate-800 hover:text-sky-700"
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete saved filter ${preset.name}`}
                      onClick={() => void onDeleteSavedFilter(preset.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Custom Lists Popover Trigger */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === 'lists' ? null : 'lists'))}
          aria-expanded={openPanel === 'lists'}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            activeList
              ? 'border-purple-400 bg-purple-100 text-purple-800'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
          {activeList ? `List: ${activeList.name}` : 'Lists'}
          {customLists.length > 0 && !activeList && (
            <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {customLists.length}
            </span>
          )}
        </button>

        {openPanel === 'lists' && (
          <div className="absolute left-0 z-40 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl">
            <div className="font-semibold text-slate-900">Custom Bill Lists</div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Group bills into watchlists. Add bills to lists from any Bill Detail drawer
              {IS_STATIC_MODE ? ' (saved in this browser)' : ''}.
            </p>
            <form onSubmit={(e) => void handleCreateListSubmit(e)} className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                placeholder="New custom list name..."
                aria-label="New custom list name"
                className="min-w-0 flex-1 rounded-md border border-slate-200 px-2 py-1 text-xs focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!listName.trim() || busy}
                className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            </form>

            <div className="mt-2.5 max-h-52 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100 pt-1">
              {activeList && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectList(null);
                    setOpenPanel(null);
                  }}
                  className="w-full py-1.5 text-left text-[11px] font-semibold text-sky-700 hover:underline"
                >
                  Show all bills (clear active list filter)
                </button>
              )}
              {customLists.length === 0 ? (
                <p className="py-3 text-center text-[11px] text-slate-400">No custom lists yet.</p>
              ) : (
                customLists.map((list) => {
                  const selected = list.id === activeListId;
                  return (
                    <div key={list.id} className="flex items-center justify-between gap-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectList(selected ? null : list.id);
                          setOpenPanel(null);
                        }}
                        className={`min-w-0 flex-1 truncate text-left font-medium ${
                          selected ? 'text-sky-700' : 'text-slate-800 hover:text-sky-700'
                        }`}
                      >
                        {list.name}{' '}
                        <span className="font-mono text-[10px] text-slate-400">
                          ({list.billIds.length})
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete list ${list.name}`}
                        onClick={() => void onDeleteList(list.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
