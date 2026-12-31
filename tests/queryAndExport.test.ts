import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { openDatabase } from '../server/db.js';
import { loadCategoriesConfig } from '../server/configLoader.js';
import { SyncManager } from '../server/syncService.js';
import type { MtLegClient, RawBill } from '../server/mtlegClient.js';
import {
  getOverview,
  getCategories,
  getSubjects,
  getFilterOptions,
  queryBills,
  getBillDetail,
  upsertBillOverride,
  getChanges,
} from '../server/queryService.js';
import {
  generateCsv,
  generateJson,
  generateFilteredXlsx,
  generateFullWorkbookXlsx,
} from '../server/exportService.js';

const config = loadCategoriesConfig();

async function seedTestDb() {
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
        shortTitle: 'Protect "Flathead", ditch & 100%_test\nlaws',
        description: 'Water quality measure',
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
      billNumber: null,
      billType: null,
      sponsorId: 44,
      draft: {
        draftNumber: 'LC0099',
        shortTitle: 'Revise 1000Xtest water allocation rules',
        description: null,
        date: '2026-10-02T09:00:00',
        requesterId: 44,
        requesterType: 'LEGISLATOR',
        subjects: [{ subjectCode: { id: 175, code: 'WAT', description: 'Water' } }],
        billStatuses: [
          {
            id: 102,
            timeStamp: '2026-10-02T09:05:00',
            billStatusCode: { code: '1', name: '(LC) Drafter Assigned', chamber: 'SENATE' },
            billProgressCategory: { id: 2, description: 'Drafting' },
          },
        ],
      },
    },
    {
      id: 3,
      sessionId: 3,
      billNumber: null,
      billType: null,
      sponsorId: 44,
      draft: {
        draftNumber: 'LC0200',
        shortTitle: 'Revise corporate income tax',
        description: null,
        date: '2026-10-03T09:00:00',
        requesterId: 44,
        requesterType: 'LEGISLATOR',
        subjects: [{ subjectCode: { id: 150, code: 'TX', description: 'Taxation' } }],
        billStatuses: [
          {
            id: 103,
            timeStamp: '2026-10-03T09:05:00',
            billStatusCode: { code: '1', name: '(LC) Drafter Assigned', chamber: 'SENATE' },
            billProgressCategory: { id: 2, description: 'Drafting' },
          },
        ],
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
      { id: 150, code: 'TX', description: 'Taxation' },
      { id: 62, code: 'FISH', description: 'Fish' },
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
  return db;
}

describe('queryService & exportService', () => {
  it('returns accurate overview KPIs, categories, and all official subjects', async () => {
    const db = await seedTestDb();
    const overview = getOverview(db, config);
    expect(overview.kpis.totalBills).toBe(3);
    expect(overview.kpis.introducedCount).toBe(1);
    expect(overview.kpis.draftCount).toBe(2);
    expect(overview.kpis.westernMtWaterCount).toBe(2);
    expect(overview.kpis.westernMtWaterRegionalCount).toBe(1);
    expect(overview.kpis.westernMtSignalTotal).toBe(1);

    const cats = getCategories(db, config);
    const waterCat = cats.find((c) => c.id === 'western-mt-water')!;
    expect(waterCat.total).toBe(2);
    expect(waterCat.westernMtSignal).toBe(1);

    const subjects = getSubjects(db);
    expect(subjects).toHaveLength(4);
    expect(subjects.find((s) => s.code === 'WAT')?.total).toBe(2);
    expect(subjects.find((s) => s.code === 'FISH')?.total).toBe(0);
    db.close();
  });

  it('preserves rolling 24h changes after a newer 0-change repeat sync', async () => {
    const db = await seedTestDb();
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();

    const r1 = db
      .prepare(
        `INSERT INTO sync_runs (session_id, started_at, completed_at, status, is_baseline, bills_fetched, new_count, updated_count)
         VALUES (3, ?, ?, 'completed', 0, 3, 1, 1)`,
      )
      .run(oneHourAgo, oneHourAgo);
    db.prepare(
      `INSERT INTO bill_changes (sync_run_id, bill_id, change_type, summary, old_value, new_value, detected_at)
       VALUES (?, 1, 'STATUS_CHANGED', 'Moved to committee', 'Drafting', 'Committee', ?),
              (?, 2, 'TITLE_CHANGED', 'Title edited', 'Old', 'New', ?)`,
    ).run(Number(r1.lastInsertRowid), oneHourAgo, Number(r1.lastInsertRowid), oneHourAgo);

    // Repeat 0-change sync 5 minutes ago
    db.prepare(
      `INSERT INTO sync_runs (session_id, started_at, completed_at, status, is_baseline, bills_fetched, new_count, updated_count)
       VALUES (3, ?, ?, 'completed', 0, 3, 0, 0)`,
    ).run(fiveMinAgo, fiveMinAgo);

    const overview = getOverview(db, config);
    expect(overview.kpis.changesLast24h).toBe(2);
    const changes = getChanges(db, { window: '24h' });
    expect(changes.items).toHaveLength(2);
    db.close();
  });

  it('supports multi-subject any/all, westernMtOnly, overrides, and escapes SQL LIKE wildcards', async () => {
    const db = await seedTestDb();

    // Multi-subject 'all' vs 'any'
    const bothRes = queryBills(db, { subjects: ['WAT', 'ENVP'], subjectMode: 'all' }, config);
    expect(bothRes.total).toBe(1);
    expect(bothRes.items[0].id).toBe(1);

    const anyRes = queryBills(db, { subjects: ['ENVP', 'TX'], subjectMode: 'any' }, config);
    expect(anyRes.total).toBe(2);

    // Escaped LIKE query: 100%_test should match bill 1 ONLY, not bill 2 ("1000Xtest")
    const escaped = queryBills(db, { q: '100%_test' }, config);
    expect(escaped.total).toBe(1);
    expect(escaped.items[0].id).toBe(1);

    // Override star & notes & detail lookup
    const updated = upsertBillOverride(
      db,
      1,
      { starred: true, notes: 'Priority Flathead bill', includeCategories: ['forests-wildfire'] },
      config,
    );
    expect(updated).not.toBeNull();
    expect(updated!.starred).toBe(true);
    expect(updated!.notes).toBe('Priority Flathead bill');
    expect(updated!.categories.some((c) => c.categoryId === 'forests-wildfire' && c.tier === 'manual')).toBe(true);

    const starredOnly = queryBills(db, { starredOnly: true }, config);
    expect(starredOnly.total).toBe(1);
    expect(getBillDetail(db, 99999, config)).toBeNull();
    db.close();
  });

  it('escapes RFC-4180 CSV, handles empty exports, and generates formatted 6-sheet XLSX workbook', async () => {
    const db = await seedTestDb();
    const { items } = queryBills(db, { category: 'western-mt-water' }, config);

    const csv = generateCsv(items);
    expect(csv).toContain('"Protect ""Flathead"", ditch & 100%_test\nlaws"');

    // Empty CSV & XLSX must succeed with headers only
    const emptyCsv = generateCsv([]);
    expect(emptyCsv.split('\n').filter(Boolean)).toHaveLength(1);
    const emptyXlsxBuf = await generateFilteredXlsx([]);
    const emptyWb = new ExcelJS.Workbook();
    await emptyWb.xlsx.load(emptyXlsxBuf as unknown as ArrayBuffer);
    expect(emptyWb.worksheets).toHaveLength(1);
    expect(emptyWb.worksheets[0].rowCount).toBe(1);

    // JSON export
    const jsonText = generateJson(items, { count: items.length });
    const parsedJson = JSON.parse(jsonText);
    expect(parsedJson.bills).toHaveLength(2);

    // Full 6-sheet workbook
    const fullBuf = await generateFullWorkbookXlsx(db, config);
    const fullWb = new ExcelJS.Workbook();
    await fullWb.xlsx.load(fullBuf as unknown as ArrayBuffer);
    const sheetNames = fullWb.worksheets.map((ws) => ws.name);
    expect(sheetNames).toEqual([
      'Summary',
      'Western MT Water',
      'MUS & Univ. of Montana',
      'All Categorized',
      'Official Topics Summary',
      'Recent Changes (24h)',
      'All Legislation',
    ]);

    const waterSheet = fullWb.getWorksheet('Western MT Water')!;
    const firstBillCell = waterSheet.getRow(2).getCell(1).value as { text: string; hyperlink: string };
    expect(firstBillCell.hyperlink).toBe('https://bills.legmt.gov/#/laws/bill/3/LC0037?open_tab=sum');
    const secondBillCell = waterSheet.getRow(3).getCell(1).value as { text: string; hyperlink: string };
    expect(secondBillCell.hyperlink).toBe('https://bills.legmt.gov/#/lc/bill/3/LC0099');
    db.close();
  });

  it('sorts introduced bills numerically (HB 2 before HB 10), sanitizes XLSX sheet names, and honors partial include over prior exclude', async () => {
    const db = await seedTestDb();
    // Add HB 2 alongside existing HB 12 (id=1)
    db.prepare(
      `INSERT INTO bills (
         id, session_id, draft_number, bill_type_code, bill_number, display_number,
         short_title, is_introduced, official_url, raw_hash, first_seen_at, updated_at
       ) VALUES (
         10, 3, 'LC0500', 'HB', 2, 'HB 2', 'General Appropriations Act', 1,
         'https://bills.legmt.gov/#/laws/bill/3/HB0002', 'h10', '2026-12-23T00:00:00Z', '2026-12-23T00:00:00Z'
       )`,
    ).run();

    const sorted = queryBills(db, { introducedOnly: true, sortBy: 'number', sortDir: 'asc' }, config);
    expect(sorted.items.map((b) => b.displayNumber)).toEqual(['HB 2', 'HB 12']);

    // Partial include overrides pre-existing exclude
    upsertBillOverride(db, 1, { excludeCategories: ['western-mt-water'] }, config);
    const reIncluded = upsertBillOverride(db, 1, { includeCategories: ['western-mt-water'] }, config)!;
    expect(reIncluded.includeCategories).toContain('western-mt-water');
    expect(reIncluded.excludeCategories).not.toContain('western-mt-water');
    expect(reIncluded.categories.some((c) => c.categoryId === 'western-mt-water')).toBe(true);

    // Forbidden ExcelJS sheet chars (* ? : \ / [ ]) must not throw
    const sanitizedBuf = await generateFilteredXlsx(sorted.items, 'bad/name*:?[1]');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(sanitizedBuf as unknown as ArrayBuffer);
    expect(wb.worksheets).toHaveLength(1);

    // hasTextOnly filter + full-text search across bill_texts.text_content
    db.prepare('UPDATE bills SET has_text = 1, text_doc_id = 555, text_file_name = ? WHERE id = 1').run('LC0037.pdf');
    db.prepare(
      `INSERT INTO bill_texts (bill_id, document_id, file_name, doc_date, pdf_path, text_content, page_count, extracted_at)
       VALUES (1, 555, 'LC0037.pdf', '2026-12-01', '/tmp/LC0037.pdf', 'Amending section 85-2-436 MCA for Clark Fork instream flow', 2, '2026-12-28')`,
    ).run();

    const withText = queryBills(db, { category: 'western-mt-water', hasTextOnly: true }, config);
    expect(withText.total).toBe(1);
    expect(withText.items[0].id).toBe(1);
    expect(withText.items[0].hasText).toBe(true);
    expect(withText.items[0].hasLocalText).toBe(true);

    const bodySearch = queryBills(db, { q: '85-2-436' }, config);
    expect(bodySearch.total).toBe(1);
    expect(bodySearch.items[0].id).toBe(1);

    const detail = getBillDetail(db, 1, config)!;
    expect(detail.textContent).toContain('Clark Fork instream flow');
    expect(detail.textPageCount).toBe(2);
    expect(detail.localPdfUrl).toBe('/api/bills/1/pdf');

    const csv = generateCsv(withText.items);
    expect(csv.split('\n')[0]).toContain('Has Drafted Text');
    db.close();
  });

  it('supports granular multi-select filters, status date windows, smart search snippets, and disjunctive facets', async () => {
    const db = await seedTestDb();
    // Seed committee, carrier, fiscal/legal flags, historical status, and bill text
    db.prepare(
      `INSERT INTO committees (id, session_id, chamber, code, name) VALUES (501, 3, 'HOUSE', 'HNR', '(H) Natural Resources')`,
    ).run();
    db.prepare(
      `UPDATE bills SET carrier_id = 44, fiscal_note = 1, legal_note = 1, latest_committee_id = 501, has_text = 1, text_file_name = 'HB0012_1.pdf' WHERE id = 1`,
    ).run();
    db.prepare(
      `INSERT INTO bill_statuses (id, bill_id, timestamp, status_code, status_name, chamber, progress_category_id, progress_category, standing_committee_id, result)
       VALUES (901, 1, '2026-12-15T10:00:00', '9', '(LC) Draft Ready for Delivery', 'HOUSE', 2, 'Drafting', NULL, NULL),
              (902, 1, '2027-01-08T10:00:00', '10', '(H) Referred to Committee', 'HOUSE', 4, 'First Chamber Committee Process', 501, NULL)`,
    ).run();
    db.prepare(
      `INSERT INTO bill_texts (bill_id, document_id, file_name, doc_date, pdf_path, text_content, page_count, extracted_at)
       VALUES (1, 555, 'HB0012_1.pdf', '2026-12-15', '/tmp/HB0012_1.pdf', 'Section 1. Amending section 85-2-436 MCA for Clark Fork beneficial use.', 2, '2026-12-28')`,
    ).run();

    // Filter options catalog
    const opts = getFilterOptions(db);
    expect(opts.committees.some((c) => c.id === 501 && c.name === '(H) Natural Resources')).toBe(true);
    expect(opts.sponsors.some((s) => s.id === 33 && s.name === 'Jane River')).toBe(true);
    expect(opts.carriers.some((c) => c.id === 44 && c.name === 'John Plains')).toBe(true);
    expect(opts.statuses.some((s) => s.name === '(H) Referred to Committee')).toBe(true);
    expect(opts.billTypes.some((bt) => bt.code === 'HB' && bt.count === 1)).toBe(true);

    // Normalized bill & LC quick search + bill-text snippet
    expect(queryBills(db, { q: 'hb12' }, config).items.map((b) => b.id)).toEqual([1]);
    expect(queryBills(db, { q: 'lc37' }, config).items.map((b) => b.id)).toEqual([1]);

    const textRes = queryBills(db, { q: '"beneficial use" -taxation', searchScope: 'text' }, config);
    expect(textRes.total).toBe(1);
    expect(textRes.items[0].id).toBe(1);
    expect(textRes.items[0].searchSnippet?.toLowerCase()).toContain('beneficial use');

    // Granular filters: committee, sponsor, carrier, fiscalNoteOnly, legalNoteOnly
    expect(queryBills(db, { committeeIds: [501] }, config).items.map((b) => b.id)).toEqual([1]);
    expect(queryBills(db, { sponsorIds: [33], carrierIds: [44], fiscalNoteOnly: true, legalNoteOnly: true }, config).total).toBe(1);
    expect(queryBills(db, { enrolledOnly: true }, config).total).toBe(0);

    // Status without date range checks latest status; with date range checks historical status in range
    expect(queryBills(db, { statuses: ['(LC) Draft Ready for Delivery'] }, config).total).toBe(0);
    expect(
      queryBills(
        db,
        {
          statuses: ['(LC) Draft Ready for Delivery'],
          statusDateFrom: '2026-12-01',
          statusDateTo: '2026-12-31',
        },
        config,
      ).items.map((b) => b.id),
    ).toEqual([1]);

    // Disjunctive facets: filtering by billTypes=['HB'] returns total=1, while facets.billTypes.DRAFT still shows 2
    const faceted = queryBills(db, { billTypes: ['HB'], includeFacets: true }, config);
    expect(faceted.total).toBe(1);
    expect(faceted.facets).toBeDefined();
    expect(faceted.facets!.billTypes.HB).toBe(1);
    expect(faceted.facets!.billTypes.DRAFT).toBe(2);
    expect(faceted.facets!.flags.fiscalNote).toBe(1);
    db.close();
  });
});
