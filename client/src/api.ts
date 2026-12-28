import type {
  BillDetail,
  BillFilters,
  BillOverridePatch,
  BillsResponse,
  CategorySummary,
  ChangesResponse,
  OverviewResponse,
  SubjectSummary,
  SyncStatusResponse,
} from '../../shared/types.js';
import {
  loadStaticBillDetail,
  loadStaticCategories,
  loadStaticOverview,
  loadStaticSubjects,
  queryStaticBills,
  triggerStaticDownload,
} from './staticClient.js';

export const IS_STATIC_MODE =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_STATIC_MODE === 'true';

export function buildBillsQueryString(filters: BillFilters): string {
  const params = new URLSearchParams();
  if (filters.category) params.set('category', filters.category);
  if (filters.tier) params.set('tier', filters.tier);
  if (filters.subjects && filters.subjects.length > 0) {
    params.set('subjects', filters.subjects.join(','));
    if (filters.subjectMode) params.set('subjectMode', filters.subjectMode);
  }
  if (filters.westernMtOnly) params.set('westernMtOnly', 'true');
  if (filters.musUmOnly) params.set('musUmOnly', 'true');
  if (filters.hasTextOnly) params.set('hasTextOnly', 'true');
  if (filters.introducedOnly) params.set('introducedOnly', 'true');
  if (filters.stage) params.set('stage', filters.stage);
  if (filters.billType) params.set('billType', filters.billType);
  if (filters.party) params.set('party', filters.party);
  if (filters.chamber) params.set('chamber', filters.chamber);
  if (filters.starredOnly) params.set('starredOnly', 'true');
  if (filters.changedWindow) params.set('changedWindow', filters.changedWindow);
  if (filters.q && filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.sortDir) params.set('sortDir', filters.sortDir);
  if (filters.page && filters.page > 1) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  return params.toString();
}

export function buildExportUrl(
  format: 'xlsx' | 'csv' | 'json',
  filters: BillFilters = {},
  scope: 'filtered' | 'workbook' = 'filtered',
): string {
  if (format === 'xlsx' && scope === 'workbook') {
    return '/api/export/xlsx?scope=workbook';
  }
  const qs = buildBillsQueryString({ ...filters, page: undefined, pageSize: undefined });
  return qs ? `/api/export/${format}?${qs}` : `/api/export/${format}`;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export function fetchOverview(): Promise<OverviewResponse> {
  if (IS_STATIC_MODE) return loadStaticOverview();
  return fetchJson('/api/overview');
}

export function fetchCategories(): Promise<CategorySummary[]> {
  if (IS_STATIC_MODE) return loadStaticCategories();
  return fetchJson('/api/categories');
}

export function fetchSubjects(): Promise<SubjectSummary[]> {
  if (IS_STATIC_MODE) return loadStaticSubjects();
  return fetchJson('/api/subjects');
}

export function fetchBills(filters: BillFilters, signal?: AbortSignal): Promise<BillsResponse> {
  if (IS_STATIC_MODE) return queryStaticBills(filters);
  const qs = buildBillsQueryString(filters);
  return fetchJson(qs ? `/api/bills?${qs}` : '/api/bills', signal ? { signal } : undefined);
}

export function fetchBillDetail(billId: number, signal?: AbortSignal): Promise<BillDetail> {
  if (IS_STATIC_MODE) return loadStaticBillDetail(billId);
  return fetchJson(`/api/bills/${billId}`, signal ? { signal } : undefined);
}

export function downloadStaticExport(format: 'csv' | 'json', filters: BillFilters): Promise<void> {
  return triggerStaticDownload(format, filters);
}

export function fetchBillTextNow(billId: number, refresh = false): Promise<BillDetail> {
  return fetchJson(`/api/bills/${billId}/fetch-text${refresh ? '?refresh=true' : ''}`, {
    method: 'POST',
  });
}

export function patchBillOverride(billId: number, patch: BillOverridePatch): Promise<BillDetail> {
  return fetchJson(`/api/bills/${billId}/override`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function fetchChanges(
  params: {
    window?: '24h' | '7d' | 'all';
    syncRunId?: number;
    category?: string;
    subject?: string;
  },
  signal?: AbortSignal,
): Promise<ChangesResponse> {
  const qs = new URLSearchParams();
  if (params.syncRunId != null) {
    qs.set('syncRunId', String(params.syncRunId));
  } else if (params.window) {
    qs.set('window', params.window);
  }
  if (params.category) qs.set('category', params.category);
  if (params.subject) qs.set('subject', params.subject);
  const str = qs.toString();
  return fetchJson(str ? `/api/changes?${str}` : '/api/changes', signal ? { signal } : undefined);
}

export function triggerSync(): Promise<{ runStarted: boolean }> {
  return fetchJson('/api/sync', { method: 'POST' });
}

export function fetchSyncStatus(): Promise<SyncStatusResponse> {
  return fetchJson('/api/sync/status');
}

export function triggerRecategorize(): Promise<{ billsProcessed: number; categorizedCount: number }> {
  return fetchJson('/api/recategorize', { method: 'POST' });
}
