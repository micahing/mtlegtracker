import type { CategorySummary, SavedFilterPreset } from '../../../shared/types.js';
import type { UrlViewState } from '../../../shared/filterUrl.js';
import { BillTableView, type SavedViewsProps } from './BillTableView.js';

interface CollectionsTabProps {
  categories: CategorySummary[];
  selectedCategoryId: string;
  initialWesternMtOnly: boolean;
  initialHasTextOnly?: boolean;
  initialUrlState?: UrlViewState | null;
  appliedPreset?: { preset: SavedFilterPreset; seq: number } | null;
  savedViews?: SavedViewsProps;
  availableStages: string[];
  dataVersion: number;
  onSelectCategory: (id: string) => void;
  onOpenBill: (billId: number, activeQuery?: string) => void;
  onDataMutated: () => void;
}

export function CollectionsTab({
  categories,
  selectedCategoryId,
  initialWesternMtOnly,
  initialHasTextOnly = false,
  initialUrlState = null,
  appliedPreset = null,
  savedViews,
  availableStages,
  dataVersion,
  onSelectCategory,
  onOpenBill,
  onDataMutated,
}: CollectionsTabProps) {
  const active = categories.find((c) => c.id === selectedCategoryId) ?? categories[0];

  return (
    <div className="flex flex-col gap-5 lg:flex-row">
      {/* Left Rail: 8 Curated Collections */}
      <aside className="w-full shrink-0 lg:w-72">
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
          <div className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Curated Collections ({categories.length})
          </div>
          <ul className="space-y-1">
            {categories.map((cat) => {
              const selected = cat.id === active?.id;
              return (
                <li key={cat.id}>
                  <button
                    type="button"
                    onClick={() => onSelectCategory(cat.id)}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                      selected
                        ? 'bg-sky-50 text-sky-950 ring-1 ring-sky-200'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cat.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{cat.name}</span>
                      </div>
                      <div className="mt-0.5 pl-4 text-[11px] text-slate-500">
                        {cat.direct} direct · {cat.indirect} indirect · {cat.westernMtSignal} W.MT
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
                      {cat.total}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 border-t border-slate-100 px-2 pt-2.5 text-[11px] text-slate-500">
            Rules live in <code className="rounded bg-slate-100 px-1">config/categories.json</code>. Edit on disk
            and click <strong>Re-run Rules</strong> anytime.
          </p>
        </div>
      </aside>

      {/* Main Table */}
      {active && (
        <BillTableView
          viewTab="collections"
          title={active.name}
          subtitle={active.description}
          fixedCategory={active.id}
          initialWesternMtOnly={initialWesternMtOnly}
          initialHasTextOnly={initialHasTextOnly}
          initialUrlState={initialUrlState}
          appliedPreset={appliedPreset}
          savedViews={savedViews}
          availableStages={availableStages}
          dataVersion={dataVersion}
          onOpenBill={onOpenBill}
          onDataMutated={onDataMutated}
        />
      )}
    </div>
  );
}
