import type {
  BillDetail,
  BillFilters,
  BillOverridePatch,
  BillsResponse,
  CategorySummary,
  ChangesResponse,
  CustomBillList,
  FilterOptionsResponse,
  OverviewResponse,
  SavedFilterPreset,
  SubjectSummary,
  SyncStatusResponse,
} from '../../shared/types.js';
import { getBrowserSavedViewsStore } from './savedViewsStorage.js';
import {
  loadStaticBillDetail,
  loadStaticCategories,
  loadStaticFilterOptions,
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
  if (filters.fiscalNoteOnly) params.set('fiscalNoteOnly', 'true');
  if (filters.legalNoteOnly) params.set('legalNoteOnly', 'true');
  if (filters.enrolledOnly) params.set('enrolledOnly', 'true');
  if (filters.stage) params.set('stage', filters.stage);
  if (filters.stages && filters.stages.length > 0) params.set('stages', filters.stages.join('|'));
  if (filters.statuses && filters.statuses.length > 0) params.set('statuses', filters.statuses.join('|'));
  if (filters.statusDateFrom) params.set('statusDateFrom', filters.statusDateFrom);
  if (filters.statusDateTo) params.set('statusDateTo', filters.statusDateTo);
  if (filters.billType) params.set('billType', filters.billType);
  if (filters.billTypes && filters.billTypes.length > 0) params.set('billTypes', filters.billTypes.join(','));
  if (filters.party) params.set('party', filters.party);
  if (filters.parties && filters.parties.length > 0) params.set('parties', filters.parties.join(','));
  if (filters.chamber) params.set('chamber', filters.chamber);
  if (filters.chambers && filters.chambers.length > 0) params.set('chambers', filters.chambers.join(','));
  if (filters.committeeIds && filters.committeeIds.length > 0) {
    params.set('committeeIds', filters.committeeIds.join(','));
  }
  if (filters.sponsorIds && filters.sponsorIds.length > 0) {
    params.set('sponsorIds', filters.sponsorIds.join(','));
  }
  if (filters.carrierIds && filters.carrierIds.length > 0) {
    params.set('carrierIds', filters.carrierIds.join(','));
  }
  if (filters.billIds !== undefined) {
    params.set('billIds', filters.billIds.length > 0 ? filters.billIds.join(',') : 'none');
  }
  if (filters.starredOnly) params.set('starredOnly', 'true');
  if (filters.changedWindow) params.set('changedWindow', filters.changedWindow);
  if (filters.q && filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.searchScope && filters.searchScope !== 'all') params.set('searchScope', filters.searchScope);
  if (filters.includeFacets) params.set('includeFacets', 'true');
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

export function fetchFilterOptions(): Promise<FilterOptionsResponse> {
  if (IS_STATIC_MODE) return loadStaticFilterOptions();
  return fetchJson('/api/filter-options');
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

export function refreshBillDetails(billId: number): Promise<BillDetail> {
  return fetchJson(`/api/bills/${billId}/refresh-details`, {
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

export async function fetchSavedFilters(): Promise<SavedFilterPreset[]> {
  if (IS_STATIC_MODE) return getBrowserSavedViewsStore().listSavedFilters();
  return fetchJson('/api/saved-filters');
}

export async function saveFilterPreset(
  name: string,
  filters: Record<string, unknown>,
): Promise<SavedFilterPreset> {
  if (IS_STATIC_MODE) return getBrowserSavedViewsStore().createSavedFilter(name, filters);
  return fetchJson('/api/saved-filters', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, filters }),
  });
}

export async function removeSavedFilter(id: string): Promise<void> {
  if (IS_STATIC_MODE) {
    getBrowserSavedViewsStore().deleteSavedFilter(id);
    return;
  }
  const res = await fetch(`/api/saved-filters/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    throw new Error(`Failed to delete saved filter (${res.status})`);
  }
}

export async function fetchCustomLists(): Promise<CustomBillList[]> {
  if (IS_STATIC_MODE) return getBrowserSavedViewsStore().listCustomLists();
  return fetchJson('/api/lists');
}

export async function createBillList(name: string, description = ''): Promise<CustomBillList> {
  if (IS_STATIC_MODE) return getBrowserSavedViewsStore().createCustomList(name, description);
  return fetchJson('/api/lists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description }),
  });
}

export async function renameBillList(
  id: string,
  name: string,
  description?: string,
): Promise<CustomBillList> {
  if (IS_STATIC_MODE) {
    const updated = getBrowserSavedViewsStore().renameCustomList(id, name, description);
    if (!updated) throw new Error('List not found');
    return updated;
  }
  return fetchJson(`/api/lists/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description }),
  });
}

export async function removeBillList(id: string): Promise<void> {
  if (IS_STATIC_MODE) {
    getBrowserSavedViewsStore().deleteCustomList(id);
    return;
  }
  const res = await fetch(`/api/lists/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    throw new Error(`Failed to delete list (${res.status})`);
  }
}

export async function addBillToBillList(listId: string, billId: number): Promise<CustomBillList> {
  if (IS_STATIC_MODE) {
    const updated = getBrowserSavedViewsStore().addBillToList(listId, billId);
    if (!updated) throw new Error('List not found');
    return updated;
  }
  return fetchJson(`/api/lists/${encodeURIComponent(listId)}/bills`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ billId }),
  });
}

export async function removeBillFromBillList(
  listId: string,
  billId: number,
): Promise<CustomBillList> {
  if (IS_STATIC_MODE) {
    const updated = getBrowserSavedViewsStore().removeBillFromList(listId, billId);
    if (!updated) throw new Error('List not found');
    return updated;
  }
  return fetchJson(`/api/lists/${encodeURIComponent(listId)}/bills/${billId}`, {
    method: 'DELETE',
  });
}
