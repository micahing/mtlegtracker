import { describe, it, expect } from 'vitest';
import { openDatabase } from '../server/db.js';
import {
  listSavedFilters,
  createSavedFilter,
  deleteSavedFilter,
  listCustomLists,
  createCustomList,
  renameCustomList,
  deleteCustomList,
  addBillToCustomList,
  removeBillFromCustomList,
} from '../server/savedViewsService.js';
import {
  createBrowserSavedViewsStore,
} from '../client/src/savedViewsStorage.js';
import { filterAndFacetBills } from '../shared/billFilterEngine.js';
import type { BillListItem } from '../shared/types.js';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    key(idx: number) {
      return [...map.keys()][idx] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
  };
}

describe('savedViewsService (SQLite)', () => {
  it('creates, lists, and deletes saved filter presets', () => {
    const db = openDatabase(':memory:');
    try {
      expect(listSavedFilters(db)).toEqual([]);
      const created = createSavedFilter(db, 'W. MT Water w/ Text', {
        tab: 'collections',
        collection: 'western-mt-water',
        westernMtOnly: true,
        hasTextOnly: true,
      });
      expect(created.id).toBeTruthy();
      expect(created.name).toBe('W. MT Water w/ Text');
      expect(created.filters.hasTextOnly).toBe(true);

      const all = listSavedFilters(db);
      expect(all).toHaveLength(1);
      expect(all[0].id).toBe(created.id);

      expect(deleteSavedFilter(db, created.id)).toBe(true);
      expect(listSavedFilters(db)).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('creates, renames, manages bill membership, and deletes custom lists', () => {
    const db = openDatabase(':memory:');
    try {
      const list = createCustomList(db, 'Priority Water Watchlist', 'Top basin bills');
      expect(list.name).toBe('Priority Water Watchlist');
      expect(list.billIds).toEqual([]);

      const withBill1 = addBillToCustomList(db, list.id, 101);
      const withBill2 = addBillToCustomList(db, list.id, 202);
      expect(withBill1?.billIds).toEqual([101]);
      expect(withBill2?.billIds).toEqual([101, 202]);

      const renamed = renameCustomList(db, list.id, '2027 Water Watchlist');
      expect(renamed?.name).toBe('2027 Water Watchlist');

      const afterRemove = removeBillFromCustomList(db, list.id, 101);
      expect(afterRemove?.billIds).toEqual([202]);

      expect(listCustomLists(db)).toHaveLength(1);
      expect(deleteCustomList(db, list.id)).toBe(true);
      expect(listCustomLists(db)).toEqual([]);
    } finally {
      db.close();
    }
  });
});

describe('browser savedViewsStorage (GitHub Pages static mode)', () => {
  it('persists saved filter presets and custom bill lists in Storage', () => {
    const store = createBrowserSavedViewsStore(createMemoryStorage());

    const preset = store.createSavedFilter('UM Hearings', {
      tab: 'all',
      musUmOnly: true,
      hasTextOnly: true,
    });
    expect(store.listSavedFilters()).toHaveLength(1);
    expect(store.listSavedFilters()[0].name).toBe('UM Hearings');
    store.deleteSavedFilter(preset.id);
    expect(store.listSavedFilters()).toHaveLength(0);

    const list = store.createCustomList('My Shortlist');
    store.addBillToList(list.id, 55);
    store.addBillToList(list.id, 88);
    expect(store.listCustomLists()[0].billIds).toEqual([55, 88]);
    store.removeBillFromList(list.id, 55);
    expect(store.listCustomLists()[0].billIds).toEqual([88]);
    store.renameCustomList(list.id, 'Renamed List');
    expect(store.listCustomLists()[0].name).toBe('Renamed List');
    store.deleteCustomList(list.id);
    expect(store.listCustomLists()).toHaveLength(0);
  });
});

describe('filterAndFacetBills billIds filter', () => {
  it('filters bills to an explicit custom list billIds set', () => {
    const stub = (id: number): BillListItem => ({
      id,
      sessionId: 3,
      draftNumber: `LC000${id}`,
      billTypeCode: 'HB',
      billNumber: id,
      displayNumber: `HB ${id}`,
      shortTitle: `Bill ${id}`,
      description: null,
      draftDate: null,
      isIntroduced: true,
      fiscalNote: false,
      legalNote: false,
      enrolled: false,
      latestStatusCode: null,
      latestStatusName: null,
      latestStatusDate: null,
      latestProgressCategory: null,
      latestCommitteeId: null,
      latestCommitteeName: null,
      sponsorId: null,
      sponsorName: null,
      sponsorParty: null,
      sponsorChamber: null,
      sponsorDistrict: null,
      carrierId: null,
      carrierName: null,
      isWesternMtSignal: false,
      westernMtReasons: [],
      isMusUmSignal: false,
      musUmReasons: [],
      hasText: false,
      textFileName: null,
      textDocDate: null,
      hasLocalText: false,
      officialUrl: 'https://bills.legmt.gov/',
      starred: false,
      notes: '',
      subjects: [],
      categories: [],
      updatedAt: '2026-12-30T00:00:00Z',
    });

    const res = filterAndFacetBills([stub(1), stub(2), stub(3)], { billIds: [2, 3] });
    expect(res.total).toBe(2);
    expect(res.items.map((b) => b.id)).toEqual([2, 3]);

    // Empty billIds list returns 0 matches (an empty custom list!)
    const emptyRes = filterAndFacetBills([stub(1), stub(2)], { billIds: [] });
    expect(emptyRes.total).toBe(0);
  });
});
