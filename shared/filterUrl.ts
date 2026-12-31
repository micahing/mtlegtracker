import type { BillFilters, CategoryTier, SearchScope } from './types.js';

export type ViewTab = 'overview' | 'collections' | 'topics' | 'all' | 'changes';

export interface UrlViewState extends Partial<BillFilters> {
  tab?: ViewTab;
  collection?: string;
}

const VALID_TABS = new Set<ViewTab>(['overview', 'collections', 'topics', 'all', 'changes']);
const VALID_SCOPES = new Set<SearchScope>(['all', 'meta', 'text', 'sponsor']);
const VALID_SORTS = new Set<NonNullable<BillFilters['sortBy']>>([
  'score',
  'updated',
  'number',
  'title',
  'stage',
]);
const VALID_TIERS = new Set<CategoryTier>(['direct', 'indirect', 'manual']);

function splitCsv(val: string | null): string[] | undefined {
  if (!val) return undefined;
  const items = val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function splitNumCsv(val: string | null): number[] | undefined {
  const raw = splitCsv(val);
  if (!raw) return undefined;
  const nums = raw.map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0);
  return nums.length > 0 ? nums : undefined;
}

function parseBool(val: string | null): boolean | undefined {
  if (val === '1' || val === 'true') return true;
  return undefined;
}

export function serializeViewStateToSearchParams(state: UrlViewState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.tab && state.tab !== 'overview') params.set('tab', state.tab);
  if (state.collection) params.set('collection', state.collection);
  if (state.q && state.q.trim()) params.set('q', state.q.trim());
  if (state.searchScope && state.searchScope !== 'all') params.set('scope', state.searchScope);
  if (state.tier) params.set('tier', state.tier);
  if (state.billTypes && state.billTypes.length > 0) params.set('billTypes', state.billTypes.join(','));
  if (state.chambers && state.chambers.length > 0) params.set('chambers', state.chambers.join(','));
  if (state.parties && state.parties.length > 0) params.set('parties', state.parties.join(','));
  if (state.stages && state.stages.length > 0) params.set('stages', state.stages.join('|'));
  if (state.statuses && state.statuses.length > 0) params.set('statuses', state.statuses.join('|'));
  if (state.statusDateFrom) params.set('dateFrom', state.statusDateFrom);
  if (state.statusDateTo) params.set('dateTo', state.statusDateTo);
  if (state.committeeIds && state.committeeIds.length > 0) {
    params.set('committees', state.committeeIds.join(','));
  }
  if (state.sponsorIds && state.sponsorIds.length > 0) {
    params.set('sponsors', state.sponsorIds.join(','));
  }
  if (state.carrierIds && state.carrierIds.length > 0) {
    params.set('carriers', state.carrierIds.join(','));
  }
  if (state.subjects && state.subjects.length > 0) {
    params.set('subjects', state.subjects.join(','));
    if (state.subjectMode === 'all') params.set('subjectMode', 'all');
  }
  if (state.westernMtOnly) params.set('westernMt', '1');
  if (state.musUmOnly) params.set('musUm', '1');
  if (state.hasTextOnly) params.set('hasText', '1');
  if (state.introducedOnly) params.set('introduced', '1');
  if (state.fiscalNoteOnly) params.set('fiscalNote', '1');
  if (state.legalNoteOnly) params.set('legalNote', '1');
  if (state.enrolledOnly) params.set('enrolled', '1');
  if (state.starredOnly) params.set('starred', '1');
  if (state.sortBy) params.set('sortBy', state.sortBy);
  if (state.sortDir) params.set('sortDir', state.sortDir);
  return params;
}

export function parseViewStateFromSearchParams(search: string): UrlViewState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const tabRaw = params.get('tab') as ViewTab | null;
  const scopeRaw = params.get('scope') as SearchScope | null;
  const tierRaw = params.get('tier') as CategoryTier | null;
  const sortByRaw = params.get('sortBy') as BillFilters['sortBy'] | null;
  const sortDirRaw = params.get('sortDir');

  const stagesRaw = params.get('stages');
  const stages = stagesRaw
    ? stagesRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const statusesRaw = params.get('statuses');
  const statuses = statusesRaw
    ? statusesRaw
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const subjects = splitCsv(params.get('subjects'))?.map((s) => s.toUpperCase());

  return {
    tab: tabRaw && VALID_TABS.has(tabRaw) ? tabRaw : undefined,
    collection: params.get('collection')?.trim() || undefined,
    q: params.get('q')?.trim() || undefined,
    searchScope: scopeRaw && VALID_SCOPES.has(scopeRaw) ? scopeRaw : undefined,
    tier: tierRaw && VALID_TIERS.has(tierRaw) ? tierRaw : undefined,
    billTypes: splitCsv(params.get('billTypes'))?.map((s) => s.toUpperCase()),
    chambers: splitCsv(params.get('chambers'))?.map((s) => s.toUpperCase()),
    parties: splitCsv(params.get('parties'))?.map((s) => s.toUpperCase()),
    stages: stages && stages.length > 0 ? stages : undefined,
    statuses: statuses && statuses.length > 0 ? statuses : undefined,
    statusDateFrom: params.get('dateFrom')?.trim() || undefined,
    statusDateTo: params.get('dateTo')?.trim() || undefined,
    committeeIds: splitNumCsv(params.get('committees')),
    sponsorIds: splitNumCsv(params.get('sponsors')),
    carrierIds: splitNumCsv(params.get('carriers')),
    subjects,
    subjectMode: params.get('subjectMode') === 'all' ? 'all' : undefined,
    westernMtOnly: parseBool(params.get('westernMt')),
    musUmOnly: parseBool(params.get('musUm')),
    hasTextOnly: parseBool(params.get('hasText')),
    introducedOnly: parseBool(params.get('introduced')),
    fiscalNoteOnly: parseBool(params.get('fiscalNote')),
    legalNoteOnly: parseBool(params.get('legalNote')),
    enrolledOnly: parseBool(params.get('enrolled')),
    starredOnly: parseBool(params.get('starred')),
    sortBy: sortByRaw && VALID_SORTS.has(sortByRaw) ? sortByRaw : undefined,
    sortDir: sortDirRaw === 'asc' || sortDirRaw === 'desc' ? sortDirRaw : undefined,
  };
}
