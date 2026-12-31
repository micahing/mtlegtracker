import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.js';
import { loadCategoriesConfig } from '../server/configLoader.js';
import { SyncManager } from '../server/syncService.js';
import { upsertBillOverride } from '../server/queryService.js';
import { createCustomList, createSavedFilter } from '../server/savedViewsService.js';
import type { MtLegClient, RawBill } from '../server/mtlegClient.js';
import { buildStaticSnapshot } from '../server/buildStaticData.js';
import { filterAndSortBills, buildClientCsv, buildStaticDataUrl } from '../client/src/staticClient.js';
import type { BillDetail, BillListItem, FilterOptionsResponse, OverviewResponse } from '../shared/types.js';
import type { CompactStatusTuple } from '../shared/billFilterEngine.js';

const config = loadCategoriesConfig();

async function seedSampleDb() {
  const db = openDatabase(':memory:');
  const mgr = new SyncManager();
  const bills: RawBill[] = [
    {
      id: 1,
      sessionId: 3,
      billNumber: 12,
      billType: { id: 1, code: 'HB', description: 'House Bill' },
      sponsorId: 33,
      draft: {
        draftNumber: 'LC0037',
        shortTitle: 'Protect "Flathead", ditch & water quality',
        description: null,
        date: '2026-10-01T09:00:00',
        requesterId: 33,
        requesterType: 'LEGISLATOR',
        subjects: [
          { subjectCode: { id: 175, code: 'WAT', description: 'Water' } },
          { subjectCode: { id: 54, code: 'ENVP', description: 'Environmental Protection' } },
        ],
        billStatuses: [
          {
            id: 101,
            timeStamp: '2027-01-05T10:00:00',
            billStatusCode: { code: '2', name: '(H) Introduced', chamber: 'HOUSE' },
            billProgressCategory: { id: 3, description: 'In First House--Introduced' },
          },
        ],
      },
    },
    {
      id: 2,
      sessionId: 3,
      billNumber: 2,
      billType: { id: 1, code: 'HB', description: 'House Bill' },
      sponsorId: 44,
      draft: {
        draftNumber: 'LC0002',
        shortTitle: 'General Appropriations Act',
        description: null,
        date: '2026-10-02T09:00:00',
        requesterId: 44,
        requesterType: 'LEGISLATOR',
        subjects: [{ subjectCode: { id: 10, code: 'APP', description: 'Appropriations' } }],
        billStatuses: [],
      },
    },
  ];

  const mockClient = {
    getActiveSession: async () => ({ id: 2, sessionId: 3 }),
    getSessions: async () => [
      {
        id: 3,
        ordinals: '20271',
        type: 'REGULAR',
        active: true,
        startDate: '2027-01-04T07:00:00',
        legislature: { id: 3, ordinals: '70' },
      },
    ],
    getSubjectCodes: async () => [
      { id: 175, code: 'WAT', description: 'Water' },
      { id: 54, code: 'ENVP', description: 'Environmental Protection' },
      { id: 10, code: 'APP', description: 'Appropriations' },
    ],
    getLegislators: async () => [
      {
        id: 33,
        firstName: 'Jane',
        lastName: 'River',
        displayName: 'Jane River',
        chamber: 'HOUSE',
        politicalParty: { code: 'D', name: 'Democrat' },
        district: { chamber: 'HOUSE', number: 96, name: 'HOUSE DISTRICT 96' },
      },
      {
        id: 44,
        firstName: 'John',
        lastName: 'Plains',
        displayName: 'John Plains',
        chamber: 'SENATE',
        politicalParty: { code: 'R', name: 'Republican' },
        district: { chamber: 'SENATE', number: 20, name: 'SENATE DISTRICT 20' },
      },
    ],
    getCommittees: async () => [],
    fetchAllSessionBills: async () => bills,
  } as unknown as MtLegClient;

  await mgr.runSync(db, mockClient, config);

  // Add personal curation + local saved views + local bill text to verify privacy stripping & text preservation
  upsertBillOverride(db, 1, { starred: true, notes: 'PRIVATE PERSONAL NOTE DO NOT PUBLISH' }, config);
  createSavedFilter(db, 'PRIVATE SAVED FILTER SECRET', { tab: 'all' });
  createCustomList(db, 'PRIVATE CUSTOM LIST SECRET');
  db.prepare(
    `UPDATE bills SET has_text = 1, text_doc_id = 777, text_file_name = 'HB0012_1.pdf',
     text_download_url = 'https://docs.legmt.gov/download-ticket?ticketId=test' WHERE id = 1`,
  ).run();
  db.prepare(
    `INSERT INTO bill_texts (bill_id, document_id, file_name, doc_date, pdf_path, text_content, page_count, extracted_at)
     VALUES (1, 777, 'HB0012_1.pdf', '2026-12-01', '/Users/private/local.pdf', 'Section 1. Section 85-2-436 MCA', 2, '2026-12-28')`,
  ).run();

  return db;
}

describe('static GitHub Pages snapshot & client adapter', () => {
  it('exports public snapshot JSONs while stripping all personal stars, notes, and local file paths', async () => {
    const db = await seedSampleDb();
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtleg-pages-'));
    try {
      const stats = buildStaticSnapshot(db, config, outDir);
      expect(stats.totalBills).toBe(2);
      expect(stats.withTextCount).toBe(2);

      const overview = JSON.parse(fs.readFileSync(path.join(outDir, 'overview.json'), 'utf8')) as OverviewResponse;
      expect(overview.kpis.totalBills).toBe(2);
      expect(overview.kpis.starredCount).toBe(0);
      expect(overview.kpis.hasTextCount).toBe(2);

      const bills = JSON.parse(fs.readFileSync(path.join(outDir, 'bills.json'), 'utf8')) as BillListItem[];
      expect(bills).toHaveLength(2);
      expect(bills.every((b) => b.starred === false && b.notes === '')).toBe(true);

      // Verify sharded detail contains extracted text & external download URL, but NO private notes or local paths
      const shard1Path = path.join(outDir, 'details', `shard-${1 % stats.shardCount}.json`);
      const shard1 = JSON.parse(fs.readFileSync(shard1Path, 'utf8')) as Record<string, BillDetail>;
      const detail1 = shard1['1'];
      expect(detail1).toBeDefined();
      expect(detail1.textContent).toContain('85-2-436');
      expect(detail1.localPdfUrl).toBeNull();
      expect(detail1.textDownloadUrl).toBe('https://docs.legmt.gov/download-ticket?ticketId=test');
      expect(detail1.notes).toBe('');
      expect(detail1.starred).toBe(false);

      // Scan entire output directory to guarantee private note & local path never appear anywhere
      const allJson = fs
        .readdirSync(outDir, { recursive: true })
        .filter((f) => String(f).endsWith('.json'))
        .map((f) => fs.readFileSync(path.join(outDir, String(f)), 'utf8'))
        .join('\n');
      expect(allJson).not.toContain('PRIVATE PERSONAL NOTE');
      expect(allJson).not.toContain('PRIVATE SAVED FILTER SECRET');
      expect(allJson).not.toContain('PRIVATE CUSTOM LIST SECRET');
      expect(allJson).not.toContain('/Users/private');
    } finally {
      db.close();
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });

  it('filters, numerically sorts, and generates RFC-4180 CSV in client static mode', async () => {
    const db = await seedSampleDb();
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtleg-pages-'));
    try {
      buildStaticSnapshot(db, config, outDir);
      const bills = JSON.parse(fs.readFileSync(path.join(outDir, 'bills.json'), 'utf8')) as BillListItem[];

      // Numeric sort: HB 2 before HB 12
      const sorted = filterAndSortBills(bills, { sortBy: 'number', sortDir: 'asc' });
      expect(sorted.items.map((b) => b.displayNumber)).toEqual(['HB 2', 'HB 12']);

      // Combined collection + westernMtOnly + hasTextOnly filter
      const waterWithText = filterAndSortBills(bills, {
        category: 'western-mt-water',
        westernMtOnly: true,
        hasTextOnly: true,
      });
      expect(waterWithText.total).toBe(1);
      expect(waterWithText.items[0].displayNumber).toBe('HB 12');

      // Multi-subject 'all' mode
      const bothSubj = filterAndSortBills(bills, { subjects: ['WAT', 'ENVP'], subjectMode: 'all' });
      expect(bothSubj.total).toBe(1);

      // CSV escaping
      const csv = buildClientCsv(waterWithText.items);
      expect(csv).toContain('"Protect ""Flathead"", ditch & water quality"');
      expect(csv.split('\r\n')[0]).toContain('Has Drafted Text');

      // Cache-busting URL helper
      expect(buildStaticDataUrl('overview.json', './', '1798567890')).toBe(
        './data/overview.json?v=1798567890',
      );
      expect(buildStaticDataUrl('details/shard-5.json', '/mtlegtracker', '20261229')).toBe(
        '/mtlegtracker/data/details/shard-5.json?v=20261229',
      );
      expect(buildStaticDataUrl('overview.json', './', '')).toBe('./data/overview.json');
    } finally {
      db.close();
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });

  it('exports filter-options, status-index, and text-index for full static search & facet parity', async () => {
    const db = await seedSampleDb();
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtleg-pages-phase1-'));
    try {
      buildStaticSnapshot(db, config, outDir);

      const filterOpts = JSON.parse(
        fs.readFileSync(path.join(outDir, 'filter-options.json'), 'utf8'),
      ) as FilterOptionsResponse;
      expect(filterOpts.billTypes.some((bt) => bt.code === 'HB' && bt.count === 2)).toBe(true);
      expect(filterOpts.sponsors.some((s) => s.id === 33 && s.name === 'Jane River')).toBe(true);
      expect(filterOpts.statuses.some((s) => s.name === '(H) Introduced')).toBe(true);

      const statusIndex = JSON.parse(
        fs.readFileSync(path.join(outDir, 'status-index.json'), 'utf8'),
      ) as Record<string, CompactStatusTuple[]>;
      expect(statusIndex['1']?.[0]?.[0]).toBe('(H) Introduced');

      const textIndex = JSON.parse(
        fs.readFileSync(path.join(outDir, 'text-index.json'), 'utf8'),
      ) as Record<string, string>;
      expect(textIndex['1']).toContain('85-2-436');

      const bills = JSON.parse(fs.readFileSync(path.join(outDir, 'bills.json'), 'utf8')) as BillListItem[];

      // Static mode bill-text search + snippet + normalized bill number + disjunctive facets
      const textSearch = filterAndSortBills(
        bills,
        { q: '85-2-436', searchScope: 'text', includeFacets: true },
        { statusIndex, textIndex },
      );
      expect(textSearch.total).toBe(1);
      expect(textSearch.items[0].displayNumber).toBe('HB 12');
      expect(textSearch.items[0].searchSnippet).toContain('85-2-436');
      expect(textSearch.facets?.billTypes.HB).toBe(1);

      const numSearch = filterAndSortBills(bills, { q: 'hb2' });
      expect(numSearch.items.map((b) => b.displayNumber)).toEqual(['HB 2']);

      const dateStatus = filterAndSortBills(
        bills,
        {
          statuses: ['(H) Introduced'],
          statusDateFrom: '2027-01-01',
          statusDateTo: '2027-01-10',
        },
        { statusIndex },
      );
      expect(dateStatus.items.map((b) => b.id)).toEqual([1]);
    } finally {
      db.close();
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
});
