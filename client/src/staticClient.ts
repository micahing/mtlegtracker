import type {
  BillDetail,
  BillFilters,
  BillListItem,
  BillsResponse,
  CategorySummary,
  OverviewResponse,
  SubjectSummary,
} from '../../shared/types.js';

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

function compareBillNumbers(a: BillListItem, b: BillListItem, dir: 'asc' | 'desc'): number {
  if (a.isIntroduced !== b.isIntroduced) return a.isIntroduced ? -1 : 1;
  const factor = dir === 'asc' ? 1 : -1;
  if (a.isIntroduced && b.isIntroduced) {
    const typeCmp = (a.billTypeCode ?? '').localeCompare(b.billTypeCode ?? '');
    if (typeCmp !== 0) return typeCmp * factor;
    const numCmp = (a.billNumber ?? 0) - (b.billNumber ?? 0);
    if (numCmp !== 0) return numCmp * factor;
  }
  const draftCmp = a.draftNumber.localeCompare(b.draftNumber, undefined, { numeric: true });
  if (draftCmp !== 0) return draftCmp * factor;
  return a.id - b.id;
}

export function filterAndSortBills(allBills: BillListItem[], filters: BillFilters = {}): BillsResponse {
  const qLower = filters.q?.trim().toLowerCase() ?? '';
  const subjCodes = (filters.subjects ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean);
  const subjectMode = filters.subjectMode === 'all' ? 'all' : 'any';

  const matched: BillListItem[] = [];

  for (const bill of allBills) {
    let matchedTier = bill.matchedTier ?? null;
    let matchedScore = bill.matchedScore ?? null;

    if (filters.category) {
      const cat = bill.categories.find((c) => c.categoryId === filters.category);
      if (!cat) continue;
      if (filters.tier && cat.tier !== filters.tier) continue;
      matchedTier = cat.tier;
      matchedScore = cat.score;
    } else if (filters.tier) {
      if (!bill.categories.some((c) => c.tier === filters.tier)) continue;
    }

    if (subjCodes.length > 0) {
      const billSubjSet = new Set(bill.subjects.map((s) => s.code.toUpperCase()));
      if (subjectMode === 'all') {
        if (!subjCodes.every((code) => billSubjSet.has(code))) continue;
      } else {
        if (!subjCodes.some((code) => billSubjSet.has(code))) continue;
      }
    }

    if (filters.westernMtOnly && !bill.isWesternMtSignal) continue;
    if (filters.musUmOnly && !bill.isMusUmSignal) continue;
    if (filters.hasTextOnly && !bill.hasText) continue;
    if (filters.introducedOnly && !bill.isIntroduced) continue;
    if (filters.starredOnly && !bill.starred) continue;

    if (filters.stage) {
      if (filters.stage === 'Unassigned') {
        if (bill.latestProgressCategory != null) continue;
      } else if (bill.latestProgressCategory !== filters.stage) {
        continue;
      }
    }

    if (filters.billType) {
      if (filters.billType === 'DRAFT') {
        if (bill.isIntroduced) continue;
      } else if (bill.billTypeCode?.toUpperCase() !== filters.billType.toUpperCase()) {
        continue;
      }
    }

    if (filters.party && bill.sponsorParty?.toUpperCase() !== filters.party.toUpperCase()) continue;
    if (filters.chamber && bill.sponsorChamber?.toUpperCase() !== filters.chamber.toUpperCase()) continue;

    if (qLower) {
      const haystack = [
        bill.displayNumber,
        bill.draftNumber,
        bill.shortTitle,
        bill.description ?? '',
        bill.sponsorName ?? '',
        ...bill.subjects.map((s) => `${s.code} ${s.description}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(qLower)) continue;
    }

    matched.push(
      filters.category
        ? { ...bill, matchedTier, matchedScore }
        : bill,
    );
  }

  const sortBy = filters.sortBy ?? (filters.category ? 'score' : 'number');
  const sortDir = filters.sortDir ?? (filters.category ? 'desc' : 'asc');
  const factor = sortDir === 'asc' ? 1 : -1;

  matched.sort((a, b) => {
    switch (sortBy) {
      case 'score': {
        const diff = filters.category
          ? (a.matchedScore ?? 0) - (b.matchedScore ?? 0)
          : (a.isWesternMtSignal ? 1 : 0) - (b.isWesternMtSignal ? 1 : 0);
        if (diff !== 0) return diff * factor;
        if (a.isWesternMtSignal !== b.isWesternMtSignal) return a.isWesternMtSignal ? -1 : 1;
        return compareBillNumbers(a, b, 'asc');
      }
      case 'title':
        return a.shortTitle.localeCompare(b.shortTitle, undefined, { sensitivity: 'base' }) * factor;
      case 'stage': {
        const cmp = (a.latestProgressCategory ?? '').localeCompare(b.latestProgressCategory ?? '');
        if (cmp !== 0) return cmp * factor;
        return compareBillNumbers(a, b, 'asc');
      }
      case 'updated': {
        const da = a.latestStatusDate ?? a.draftDate ?? a.updatedAt ?? '';
        const db = b.latestStatusDate ?? b.draftDate ?? b.updatedAt ?? '';
        const cmp = da.localeCompare(db);
        if (cmp !== 0) return cmp * factor;
        return b.id - a.id;
      }
      case 'number':
      default:
        return compareBillNumbers(a, b, sortDir);
    }
  });

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(Math.max(1, filters.pageSize ?? 50), 20000);
  const start = (page - 1) * pageSize;

  return {
    items: matched.slice(start, start + pageSize),
    total: matched.length,
    page,
    pageSize,
  };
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
let billsPromise: Promise<BillListItem[]> | null = null;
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

export function loadStaticAllBills(): Promise<BillListItem[]> {
  if (!billsPromise) {
    billsPromise = fetchStaticJson<BillListItem[]>('bills.json');
  }
  return billsPromise;
}

export async function queryStaticBills(filters: BillFilters): Promise<BillsResponse> {
  const all = await loadStaticAllBills();
  return filterAndSortBills(all, filters);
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
  const all = await loadStaticAllBills();
  const { items } = filterAndSortBills(all, { ...filters, page: 1, pageSize: 20000 });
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
