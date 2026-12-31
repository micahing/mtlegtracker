import type { CustomBillList, SavedFilterPreset } from '../../shared/types.js';

const SAVED_FILTERS_KEY = 'mtleg:saved-filters:v1';
const CUSTOM_LISTS_KEY = 'mtleg:custom-lists:v1';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function readJson<T>(storage: Storage | null, key: string, fallback: T): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(storage: Storage | null, key: string, value: unknown): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function createBrowserSavedViewsStore(storage: Storage | null) {
  return {
    listSavedFilters(): SavedFilterPreset[] {
      const items = readJson<SavedFilterPreset[]>(storage, SAVED_FILTERS_KEY, []);
      return Array.isArray(items) ? items : [];
    },

    createSavedFilter(name: string, filters: Record<string, unknown>): SavedFilterPreset {
      const cleanName = name.trim();
      if (!cleanName) throw new Error('Saved filter name is required');
      const next: SavedFilterPreset = {
        id: generateId(),
        name: cleanName,
        filters: filters ?? {},
        createdAt: new Date().toISOString(),
      };
      const items = [next, ...this.listSavedFilters()];
      writeJson(storage, SAVED_FILTERS_KEY, items);
      return next;
    },

    deleteSavedFilter(id: string): boolean {
      const prev = this.listSavedFilters();
      const next = prev.filter((item) => item.id !== id);
      writeJson(storage, SAVED_FILTERS_KEY, next);
      return next.length !== prev.length;
    },

    listCustomLists(): CustomBillList[] {
      const items = readJson<CustomBillList[]>(storage, CUSTOM_LISTS_KEY, []);
      return Array.isArray(items) ? items : [];
    },

    createCustomList(name: string, description = ''): CustomBillList {
      const cleanName = name.trim();
      if (!cleanName) throw new Error('List name is required');
      const now = new Date().toISOString();
      const next: CustomBillList = {
        id: generateId(),
        name: cleanName,
        description: description.trim(),
        billIds: [],
        createdAt: now,
        updatedAt: now,
      };
      const items = [next, ...this.listCustomLists()];
      writeJson(storage, CUSTOM_LISTS_KEY, items);
      return next;
    },

    renameCustomList(id: string, name: string, description?: string): CustomBillList | null {
      const cleanName = name.trim();
      if (!cleanName) throw new Error('List name is required');
      const items = this.listCustomLists();
      let updated: CustomBillList | null = null;
      const next = items.map((l) => {
        if (l.id !== id) return l;
        updated = {
          ...l,
          name: cleanName,
          description: description !== undefined ? description.trim() : l.description,
          updatedAt: new Date().toISOString(),
        };
        return updated;
      });
      if (updated) writeJson(storage, CUSTOM_LISTS_KEY, next);
      return updated;
    },

    deleteCustomList(id: string): boolean {
      const prev = this.listCustomLists();
      const next = prev.filter((l) => l.id !== id);
      writeJson(storage, CUSTOM_LISTS_KEY, next);
      return next.length !== prev.length;
    },

    addBillToList(listId: string, billId: number): CustomBillList | null {
      const items = this.listCustomLists();
      let updated: CustomBillList | null = null;
      const next = items.map((l) => {
        if (l.id !== listId) return l;
        const billIds = l.billIds.includes(billId) ? l.billIds : [...l.billIds, billId];
        updated = { ...l, billIds, updatedAt: new Date().toISOString() };
        return updated;
      });
      if (updated) writeJson(storage, CUSTOM_LISTS_KEY, next);
      return updated;
    },

    removeBillFromList(listId: string, billId: number): CustomBillList | null {
      const items = this.listCustomLists();
      let updated: CustomBillList | null = null;
      const next = items.map((l) => {
        if (l.id !== listId) return l;
        updated = {
          ...l,
          billIds: l.billIds.filter((id) => id !== billId),
          updatedAt: new Date().toISOString(),
        };
        return updated;
      });
      if (updated) writeJson(storage, CUSTOM_LISTS_KEY, next);
      return updated;
    },
  };
}

export function getBrowserSavedViewsStore() {
  let storage: Storage | null = null;
  if (typeof window !== 'undefined') {
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
  }
  return createBrowserSavedViewsStore(storage);
}
