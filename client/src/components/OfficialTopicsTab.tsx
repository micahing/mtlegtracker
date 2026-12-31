import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { SavedFilterPreset, SubjectSummary } from '../../../shared/types.js';
import type { UrlViewState } from '../../../shared/filterUrl.js';
import { fetchSubjects } from '../api.js';
import { BillTableView, type SavedViewsProps } from './BillTableView.js';

interface OfficialTopicsTabProps {
  selectedSubjects: string[];
  initialUrlState?: UrlViewState | null;
  appliedPreset?: { preset: SavedFilterPreset; seq: number } | null;
  savedViews?: SavedViewsProps;
  availableStages: string[];
  dataVersion: number;
  onChangeSelectedSubjects: (codes: string[]) => void;
  onOpenBill: (billId: number, activeQuery?: string) => void;
  onDataMutated: () => void;
}

export function OfficialTopicsTab({
  selectedSubjects,
  initialUrlState = null,
  appliedPreset = null,
  savedViews,
  availableStages,
  dataVersion,
  onChangeSelectedSubjects,
  onOpenBill,
  onDataMutated,
}: OfficialTopicsTabProps) {
  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [topicSearch, setTopicSearch] = useState('');
  const [sortTopicsBy, setSortTopicsBy] = useState<'count' | 'alpha'>('count');
  const [subjectMode, setSubjectMode] = useState<'any' | 'all'>(
    initialUrlState?.tab === 'topics' && initialUrlState.subjectMode === 'all' ? 'all' : 'any',
  );

  useEffect(() => {
    void fetchSubjects().then(setSubjects).catch(() => {});
  }, [dataVersion]);

  const filteredTopics = useMemo(() => {
    const q = topicSearch.trim().toLowerCase();
    const list = q
      ? subjects.filter(
          (s) => s.description.toLowerCase().includes(q) || s.code.toLowerCase().includes(q),
        )
      : [...subjects];

    if (sortTopicsBy === 'alpha') {
      list.sort((a, b) => a.description.localeCompare(b.description));
    } else {
      list.sort((a, b) => b.total - a.total || a.description.localeCompare(b.description));
    }
    return list;
  }, [subjects, topicSearch, sortTopicsBy]);

  function toggleSubject(code: string) {
    if (selectedSubjects.includes(code)) {
      onChangeSelectedSubjects(selectedSubjects.filter((c) => c !== code));
    } else {
      onChangeSelectedSubjects([...selectedSubjects, code]);
    }
  }

  const subjectLookup = useMemo(() => new Map(subjects.map((s) => [s.code, s])), [subjects]);

  const activeTitle =
    selectedSubjects.length === 0
      ? 'All Official Legislature Topics'
      : selectedSubjects
          .map((code) => subjectLookup.get(code)?.description ?? code)
          .slice(0, 3)
          .join(subjectMode === 'all' ? ' + ' : ' / ') +
        (selectedSubjects.length > 3 ? ` (+${selectedSubjects.length - 3} more)` : '');

  return (
    <div className="flex flex-col gap-5 lg:flex-row">
      {/* Left Rail: All 156 Official Montana Legislature Subject Codes */}
      <aside className="w-full shrink-0 lg:w-80">
        <div className="flex max-h-[calc(100vh-140px)] flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
          <div className="flex items-center justify-between px-1 pb-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Official Topics ({subjects.length})
            </span>
            <div className="flex rounded-md border border-slate-200 text-[11px]">
              <button
                type="button"
                onClick={() => setSortTopicsBy('count')}
                className={`px-2 py-0.5 ${
                  sortTopicsBy === 'count' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Most
              </button>
              <button
                type="button"
                onClick={() => setSortTopicsBy('alpha')}
                className={`px-2 py-0.5 ${
                  sortTopicsBy === 'alpha' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                A–Z
              </button>
            </div>
          </div>

          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={topicSearch}
              onChange={(e) => setTopicSearch(e.target.value)}
              placeholder="Filter 156 topics (e.g. Water, Tax)..."
              aria-label="Filter official topics"
              className="w-full rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs focus:border-sky-500 focus:outline-none"
            />
          </div>

          {selectedSubjects.length > 0 && (
            <div className="mb-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-sky-900">
                  Selected ({selectedSubjects.length})
                </span>
                <div className="flex items-center gap-2">
                  {selectedSubjects.length > 1 && (
                    <div className="flex rounded border border-sky-200 bg-white text-[10px]">
                      <button
                        type="button"
                        onClick={() => setSubjectMode('any')}
                        className={`px-1.5 py-0.5 ${
                          subjectMode === 'any' ? 'bg-sky-600 text-white' : 'text-sky-700'
                        }`}
                      >
                        Match Any
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubjectMode('all')}
                        className={`px-1.5 py-0.5 ${
                          subjectMode === 'all' ? 'bg-sky-600 text-white' : 'text-sky-700'
                        }`}
                      >
                        Match All
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangeSelectedSubjects([])}
                    className="text-sky-700 hover:text-sky-950"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {selectedSubjects.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => toggleSubject(code)}
                    className="inline-flex items-center gap-1 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-sky-700"
                  >
                    {subjectLookup.get(code)?.description ?? code}
                    <X className="h-2.5 w-2.5" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto pr-1">
            <ul className="space-y-0.5">
              {filteredTopics.map((s) => {
                const checked = selectedSubjects.includes(s.code);
                return (
                  <li key={s.id}>
                    <label
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition ${
                        checked ? 'bg-sky-50 font-medium text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSubject(s.code)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                        />
                        <span className="truncate">{s.description}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                        {s.total}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </aside>

      {/* Filtered Table for Selected Official Topic(s) */}
      <BillTableView
        viewTab="topics"
        title={activeTitle}
        subtitle={
          selectedSubjects.length === 0
            ? 'Select one or more official Montana Legislature topics on the left to slice and export locally.'
            : `Filtered locally by official subject code(s): ${selectedSubjects.join(', ')}`
        }
        fixedSubjects={selectedSubjects}
        subjectMode={subjectMode}
        initialUrlState={initialUrlState}
        appliedPreset={appliedPreset}
        savedViews={savedViews}
        availableStages={availableStages}
        dataVersion={dataVersion}
        onOpenBill={onOpenBill}
        onDataMutated={onDataMutated}
      />
    </div>
  );
}
