import type {
  BillDetail,
  BillFilters,
  BillListItem,
  BillsResponse,
  CategorySummary,
  FilterOptionsResponse,
  OverviewResponse,
  SubjectSummary,
} from '../../shared/types.js';
import {
  filterAndFacetBills,
  type CompactStatusTuple,
} from '../../shared/billFilterEngine.js';

const SHARD_COUNT = 64;

const CSV_HEADERS = [
  'Bill / Draft',
  'Draft Number',
  'Short Title',
  'Introduced',
  'Has Drafted Text',
  'Stage',
  'Latest Status',
  'Latest Status Date',
  'Sponsor',
  'Party',
  'District',
  'Western MT Signal',
  'Western MT Reasons',
  'MUS / UM Signal',
  'MUS / UM Reasons',
  'Categories',
  'Match Tier',
  'Match Score',
  'Match Reasons',
  'Official Subjects',
  'Official URL',
];

function csvEscape(value: unknown): string {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildClientCsv(rows: BillListItem[]): string {
  const lines = [CSV_HEADERS.map(csvEscape).join(',')];
  for (const b of rows) {
    const categoryNames = b.categories.map((c) => `${c.categoryName} (${c.tier})`).join('; ');
    const allReasons = b.categories.flatMap((c) => c.reasons.map((r) => `[${c.categoryName}] ${r}`)).join('; ');
    const subjects = b.subjects.map((s) => `${s.description} (${s.code})`).join('; ');
    const flat = [
      b.displayNumber,
      b.draftNumber,
      b.shortTitle,
      b.isIntroduced ? 'Yes' : 'No',
      b.hasText ? 'Yes' : 'No',
      b.latestProgressCategory ?? 'Unassigned',
      b.latestStatusName ?? '',
      b.latestStatusDate ? b.latestStatusDate.slice(0, 10) : '',
      b.sponsorName ?? '',
      b.sponsorParty ?? '',
      b.sponsorDistrict ?? '',
      b.isWesternMtSignal ? 'Yes' : 'No',
      b.westernMtReasons.join('; '),
      b.isMusUmSignal ? 'Yes' : 'No',
      b.musUmReasons.join('; '),
      categoryNames,
      b.matchedTier ?? b.categories[0]?.tier ?? '',
      b.matchedScore ?? b.categories[0]?.score ?? '',
      allReasons,
      subjects,
      b.officialUrl,
    ];
    lines.push(flat.map(csvEscape).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export interface StaticIndexes {
  statusIndex?: Record<string, CompactStatusTuple[]>;
  textIndex?: Record<string, string>;
  statusMap?: Map<number, CompactStatusTuple[]>;
  textMap?: Map<number, string>;
}

function toStatusMap(
  raw?: Record<string, CompactStatusTuple[]>,
): Map<number, CompactStatusTuple[]> | undefined {
  if (!raw) return undefined;
  const map = new Map<number, CompactStatusTuple[]>();
  for (const [k, v] of Object.entries(raw)) {
    map.set(Number(k), v);
  }
  return map;
}

function toTextMap(raw?: Record<string, string>): Map<number, string> | undefined {
  if (!raw) return undefined;
  const map = new Map<number, string>();
  for (const [k, v] of Object.entries(raw)) {
    map.set(Number(k), v);
  }
  return map;
}

export function filterAndSortBills(
  allBills: BillListItem[],
  filters: BillFilters = {},
  indexes?: StaticIndexes,
): BillsResponse {
  return filterAndFacetBills(allBills, filters, {
    statusHistoryByBill: indexes?.statusMap ?? toStatusMap(indexes?.statusIndex),
    billTextByBill: indexes?.textMap ?? toTextMap(indexes?.textIndex),
  });
}

// Browser static JSON fetch + in-memory cache
export function buildStaticDataUrl(relPath: string, baseUrl = './', buildId?: string): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = `${normalizedBase}data/${relPath}`;
  if (buildId && buildId.trim().length > 0) {
    return `${url}?v=${encodeURIComponent(buildId.trim())}`;
  }
  return url;
}

function dataUrl(relPath: string): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : './';
  const buildId =
    typeof import.meta !== 'undefined' && typeof import.meta.env?.VITE_BUILD_ID === 'string'
      ? import.meta.env.VITE_BUILD_ID
      : '';
  return buildStaticDataUrl(relPath, base, buildId);
}

let overviewPromise: Promise<OverviewResponse> | null = null;
let categoriesPromise: Promise<CategorySummary[]> | null = null;
let subjectsPromise: Promise<SubjectSummary[]> | null = null;
let filterOptionsPromise: Promise<FilterOptionsResponse> | null = null;
let billsPromise: Promise<BillListItem[]> | null = null;
let statusMapPromise: Promise<Map<number, CompactStatusTuple[]>> | null = null;
let textMapPromise: Promise<Map<number, string>> | null = null;
const shardCache = new Map<number, Promise<Record<string, BillDetail>>>();

async function fetchStaticJson<T>(relPath: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(dataUrl(relPath), signal ? { signal } : undefined);
  if (!res.ok) {
    throw new Error(`Failed to load static snapshot (${relPath}: HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export function loadStaticOverview(): Promise<OverviewResponse> {
  if (!overviewPromise) {
    overviewPromise = fetchStaticJson<OverviewResponse>('overview.json');
  }
  return overviewPromise;
}

export function loadStaticCategories(): Promise<CategorySummary[]> {
  if (!categoriesPromise) {
    categoriesPromise = fetchStaticJson<CategorySummary[]>('categories.json');
  }
  return categoriesPromise;
}

export function loadStaticSubjects(): Promise<SubjectSummary[]> {
  if (!subjectsPromise) {
    subjectsPromise = fetchStaticJson<SubjectSummary[]>('subjects.json');
  }
  return subjectsPromise;
}

export function loadStaticFilterOptions(): Promise<FilterOptionsResponse> {
  if (!filterOptionsPromise) {
    filterOptionsPromise = fetchStaticJson<FilterOptionsResponse>('filter-options.json');
  }
  return filterOptionsPromise;
}

export function loadStaticAllBills(): Promise<BillListItem[]> {
  if (!billsPromise) {
    billsPromise = fetchStaticJson<BillListItem[]>('bills.json');
  }
  return billsPromise;
}

function loadStaticStatusMap(): Promise<Map<number, CompactStatusTuple[]>> {
  if (!statusMapPromise) {
    statusMapPromise = fetchStaticJson<Record<string, CompactStatusTuple[]>>('status-index.json')
      .then((raw) => toStatusMap(raw) ?? new Map())
      .catch(() => new Map());
  }
  return statusMapPromise;
}

function loadStaticTextMap(): Promise<Map<number, string>> {
  if (!textMapPromise) {
    textMapPromise = fetchStaticJson<Record<string, string>>('text-index.json')
      .then((raw) => toTextMap(raw) ?? new Map())
      .catch(() => new Map());
  }
  return textMapPromise;
}

export async function queryStaticBills(filters: BillFilters): Promise<BillsResponse> {
  const needsStatus = Boolean(
    filters.includeFacets ||
      (filters.statuses && filters.statuses.length > 0) ||
      (filters.committeeIds && filters.committeeIds.length > 0) ||
      filters.statusDateFrom ||
      filters.statusDateTo,
  );
  const scope = filters.searchScope ?? 'all';
  const needsText = Boolean(
    filters.q && filters.q.trim().length > 0 && (scope === 'all' || scope === 'text'),
  );

  const [all, statusMap, textMap] = await Promise.all([
    loadStaticAllBills(),
    needsStatus ? loadStaticStatusMap() : Promise.resolve(undefined),
    needsText ? loadStaticTextMap() : Promise.resolve(undefined),
  ]);

  return filterAndSortBills(all, filters, { statusMap, textMap });
}

export async function loadStaticBillDetail(billId: number): Promise<BillDetail> {
  const shardIdx = Math.abs(billId) % SHARD_COUNT;
  let promise = shardCache.get(shardIdx);
  if (!promise) {
    promise = fetchStaticJson<Record<string, BillDetail>>(`details/shard-${shardIdx}.json`);
    shardCache.set(shardIdx, promise);
  }
  const shard = await promise;
  const detail = shard[String(billId)];
  if (!detail) {
    throw new Error(`Bill #${billId} not found in snapshot`);
  }
  return detail;
}

export async function triggerStaticDownload(
  format: 'csv' | 'json',
  filters: BillFilters,
): Promise<void> {
  const { items } = await queryStaticBills({ ...filters, includeFacets: false, page: 1, pageSize: 20000 });
  const stamp = new Date().toISOString().slice(0, 10);
  const rawSlug = filters.category
    ? filters.category
    : filters.subjects?.length
      ? `topics-${filters.subjects.slice(0, 3).join('-').toLowerCase()}`
      : 'legislation';
  const slug = rawSlug.replace(/[^a-z0-9_-]/gi, '').slice(0, 48) || 'legislation';

  const content =
    format === 'csv'
      ? buildClientCsv(items)
      : JSON.stringify({ exportedAt: new Date().toISOString(), count: items.length, filters, bills: items }, null, 2);
  const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mtleg-${slug}-${stamp}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
