import { describe, it, expect } from 'vitest';
import { openDatabase } from '../server/db.js';
import { loadCategoriesConfig } from '../server/configLoader.js';
import { SyncManager, runRecategorize } from '../server/syncService.js';
import type { MtLegClient, RawBill, RawCommittee, RawLegislator, RawSession, RawSubjectCode } from '../server/mtlegClient.js';

const config = loadCategoriesConfig();

function makeMockClient(overrides: {
  bills?: RawBill[];
  failOnBills?: boolean;
}): MtLegClient {
  const sessions: RawSession[] = [
    {
      id: 3,
      ordinals: '20271',
      type: 'REGULAR',
      active: true,
      startDate: '2027-01-04T07:00:00',
      sineDieDate: null,
      legislature: { id: 3, ordinals: '70' },
    },
  ];
  const subjects: RawSubjectCode[] = [
    { id: 175, code: 'WAT', description: 'Water' },
    { id: 54, code: 'ENVP', description: 'Environmental Protection' },
    { id: 64, code: 'FOR', description: 'Forests and Forestry' },
  ];
  const legislators: RawLegislator[] = [
    {
      id: 33,
      firstName: 'Jane',
      lastName: 'River',
      displayName: 'Jane River',
      chamber: 'HOUSE',
      emailAddress: 'jane@legmt.gov',
      politicalParty: { code: 'D', name: 'Democrat' },
      district: { chamber: 'HOUSE', number: 96, name: 'HOUSE DISTRICT 96' },
    },
    {
      id: 44,
      firstName: 'John',
      lastName: 'Plains',
      displayName: 'John Plains',
      chamber: 'SENATE',
      emailAddress: 'john@legmt.gov',
      politicalParty: { code: 'R', name: 'Republican' },
      district: { chamber: 'SENATE', number: 20, name: 'SENATE DISTRICT 20' },
    },
  ];
  const committees: RawCommittee[] = [
    {
      id: 77,
      sessionId: 3,
      chamber: 'HOUSE',
      committeeDetails: { committeeCode: { code: 'NR', name: '(H) Natural Resources' } },
    },
  ];

  const defaultBills: RawBill[] = [
    {
      id: 1001,
      sessionId: 3,
      billNumber: null,
      billType: null,
      sponsorId: null,
      draft: {
        draftNumber: 'LC0037',
        shortTitle: 'Revise river access laws',
        description: null,
        date: '2026-10-01T09:00:00',
        requesterId: 33,
        requesterType: 'LEGISLATOR',
        subjects: [{ subjectCode: { id: 175, code: 'WAT', description: 'Water' } }],
        billStatuses: [
          {
            id: 9001,
            timeStamp: '2026-10-01T09:05:00',
            billStatusCode: { code: '1', name: '(LC) Drafter Assigned', chamber: 'HOUSE' },
            billProgressCategory: { id: 2, description: 'Drafting' },
          },
        ],
      },
    },
    {
      id: 1002,
      sessionId: 3,
      billNumber: null,
      billType: null,
      sponsorId: 44,
      draft: {
        draftNumber: 'LC0099',
        shortTitle: 'Revise state income tax rates',
        description: null,
        date: '2026-10-02T09:00:00',
        requesterId: 44,
        requesterType: 'LEGISLATOR',
        subjects: [],
        billStatuses: [
          {
            id: 9002,
            timeStamp: '2026-10-02T09:05:00',
            billStatusCode: { code: '1', name: '(LC) Drafter Assigned', chamber: 'SENATE' },
            billProgressCategory: { id: 2, description: 'Drafting' },
          },
        ],
      },
    },
  ];

  return {
    getActiveSession: async () => ({ id: 2, sessionId: 3 }),
    getSessions: async () => sessions,
    getSubjectCodes: async () => subjects,
    getLegislators: async () => legislators,
    getCommittees: async () => committees,
    fetchAllSessionBills: async (
      _sessionId: number,
      onProgress?: (p: { pagesFetched: number; totalPages: number; billsFetched: number }) => void,
    ) => {
      if (overrides.failOnBills) {
        throw new Error('Upstream 503 failure on page 2');
      }
      const list = overrides.bills ?? defaultBills;
      onProgress?.({ pagesFetched: 1, totalPages: 1, billsFetched: list.length });
      return list;
    },
  } as unknown as MtLegClient;
}

describe('SyncManager & runRecategorize', () => {
  it('runs initial sync as a silent baseline with 0 bill_changes and populates all tables', async () => {
    const db = openDatabase(':memory:');
    const mgr = new SyncManager();
    const run = await mgr.runSync(db, makeMockClient({}), config);

    expect(run.status).toBe('completed');
    expect(run.isBaseline).toBe(true);
    expect(run.billsFetched).toBe(2);

    const changesCount = (db.prepare('SELECT COUNT(*) as c FROM bill_changes').get() as { c: number }).c;
    expect(changesCount).toBe(0);

    const leg = db.prepare('SELECT is_western_mt FROM legislators WHERE id = 33').get() as { is_western_mt: number };
    expect(leg.is_western_mt).toBe(1);

    const bill1 = db.prepare('SELECT is_western_mt_signal FROM bills WHERE id = 1001').get() as {
      is_western_mt_signal: number;
    };
    expect(bill1.is_western_mt_signal).toBe(1);

    const waterCat = db
      .prepare("SELECT tier, score FROM bill_categories WHERE bill_id = 1001 AND category_id = 'western-mt-water'")
      .get() as { tier: string; score: number };
    expect(waterCat.tier).toBe('direct');
    db.close();
  });

  it('records NEW_DRAFT, BILL_INTRODUCED, STATUS_CHANGED, TITLE_CHANGED, and SUBJECTS_CHANGED on second sync', async () => {
    const db = openDatabase(':memory:');
    const mgr = new SyncManager();
    await mgr.runSync(db, makeMockClient({}), config);

    const updatedBills: RawBill[] = [
      {
        id: 1001,
        sessionId: 3,
        billNumber: 15,
        billType: { id: 1, code: 'HB', description: 'House Bill' },
        sponsorId: 33,
        draft: {
          draftNumber: 'LC0037',
          shortTitle: 'Revise Montana river and stream access laws',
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
              id: 9001,
              timeStamp: '2026-10-01T09:05:00',
              billStatusCode: { code: '1', name: '(LC) Drafter Assigned', chamber: 'HOUSE' },
              billProgressCategory: { id: 2, description: 'Drafting' },
            },
            {
              id: 9050,
              timeStamp: '2027-01-05T10:00:00',
              standingCommitteeId: 77,
              billStatusCode: { code: '10', name: '(H) Referred to Committee', chamber: 'HOUSE' },
              billProgressCategory: { id: 5, description: 'First Chamber Committee Process' },
            },
          ],
        },
      },
      {
        id: 1002,
        sessionId: 3,
        billNumber: null,
        billType: null,
        sponsorId: 44,
        draft: {
          draftNumber: 'LC0099',
          shortTitle: 'Revise state income tax rates',
          description: null,
          date: '2026-10-02T09:00:00',
          requesterId: 44,
          requesterType: 'LEGISLATOR',
          subjects: [],
          billStatuses: [
            {
              id: 9002,
              timeStamp: '2026-10-02T09:05:00',
              billStatusCode: { code: '1', name: '(LC) Drafter Assigned', chamber: 'SENATE' },
              billProgressCategory: { id: 2, description: 'Drafting' },
            },
          ],
        },
      },
      {
        id: 1003,
        sessionId: 3,
        billNumber: null,
        billType: null,
        sponsorId: 33,
        draft: {
          draftNumber: 'LC0150',
          shortTitle: 'Protect Flathead watershed',
          description: null,
          date: '2027-01-05T11:00:00',
          requesterId: 33,
          requesterType: 'LEGISLATOR',
          subjects: [{ subjectCode: { id: 175, code: 'WAT', description: 'Water' } }],
          billStatuses: [],
        },
      },
    ];

    const run2 = await mgr.runSync(db, makeMockClient({ bills: updatedBills }), config);
    expect(run2.isBaseline).toBe(false);
    expect(run2.newCount).toBe(1);
    expect(run2.introducedCount).toBe(1);

    const types = (
      db.prepare('SELECT change_type FROM bill_changes WHERE sync_run_id = ?').all(run2.id) as {
        change_type: string;
      }[]
    ).map((r) => r.change_type);

    expect(types).toContain('NEW_DRAFT');
    expect(types).toContain('BILL_INTRODUCED');
    expect(types).toContain('STATUS_CHANGED');
    expect(types).toContain('TITLE_CHANGED');
    expect(types).toContain('SUBJECTS_CHANGED');
    db.close();
  });

  it('preserves bill_overrides across full sync and applies them on recategorize', async () => {
    const db = openDatabase(':memory:');
    const mgr = new SyncManager();
    await mgr.runSync(db, makeMockClient({}), config);

    db.prepare(
      `INSERT INTO bill_overrides (bill_id, starred, notes, include_categories_json, exclude_categories_json, updated_at)
       VALUES (1001, 1, 'Track closely', '["forests-wildfire"]', '["western-mt-water"]', '2026-12-23T12:00:00Z')`,
    ).run();

    await mgr.runSync(db, makeMockClient({}), config);

    const ov = db.prepare('SELECT starred, notes FROM bill_overrides WHERE bill_id = 1001').get() as {
      starred: number;
      notes: string;
    };
    expect(ov).toEqual({ starred: 1, notes: 'Track closely' });

    const cats = (
      db.prepare('SELECT category_id, tier FROM bill_categories WHERE bill_id = 1001').all() as {
        category_id: string;
        tier: string;
      }[]
    );
    expect(cats.find((c) => c.category_id === 'western-mt-water')).toBeUndefined();
    expect(cats.find((c) => c.category_id === 'forests-wildfire')?.tier).toBe('manual');

    // Run recategorize with custom keyword config — overrides stay preserved
    const customConfig = structuredClone(config);
    customConfig.categories[0].directKeywords.push('income tax');
    const recat = runRecategorize(db, customConfig);
    expect(recat.billsProcessed).toBe(2);
    const bill2Water = db
      .prepare("SELECT tier FROM bill_categories WHERE bill_id = 1002 AND category_id = 'western-mt-water'")
      .get() as { tier: string } | undefined;
    expect(bill2Water?.tier).toBe('direct');
    const bill1WaterStillExcluded = db
      .prepare("SELECT tier FROM bill_categories WHERE bill_id = 1001 AND category_id = 'western-mt-water'")
      .get();
    expect(bill1WaterStillExcluded).toBeUndefined();
    db.close();
  });

  it('leaves existing DB bills untouched if a subsequent sync fails mid-fetch', async () => {
    const db = openDatabase(':memory:');
    const mgr = new SyncManager();
    await mgr.runSync(db, makeMockClient({}), config);

    await expect(mgr.runSync(db, makeMockClient({ failOnBills: true }), config)).rejects.toThrow(/503/);

    const count = (db.prepare('SELECT COUNT(*) as c FROM bills').get() as { c: number }).c;
    expect(count).toBe(2);
    const failedRun = db.prepare('SELECT status, error_message FROM sync_runs ORDER BY id DESC LIMIT 1').get() as {
      status: string;
      error_message: string;
    };
    expect(failedRun.status).toBe('failed');
    expect(failedRun.error_message).toContain('503');
    db.close();
  });
});
