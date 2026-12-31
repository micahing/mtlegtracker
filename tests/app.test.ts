import { describe, it, expect, afterEach } from 'vitest';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDatabase } from '../server/db.js';
import { loadCategoriesConfig } from '../server/configLoader.js';
import { SyncManager } from '../server/syncService.js';
import type { MtLegClient, RawBill } from '../server/mtlegClient.js';
import { createApp } from '../server/app.js';

const config = loadCategoriesConfig();
const servers: http.Server[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
});

async function startTestServer(options?: { slowSyncMs?: number }) {
  const db = openDatabase(':memory:');
  const bills: RawBill[] = [
    {
      id: 1,
      sessionId: 3,
      billNumber: 10,
      billType: { id: 1, code: 'HB', description: 'House Bill' },
      sponsorId: 33,
      draft: {
        draftNumber: 'LC0010',
        shortTitle: 'Protect Flathead watershed water quality',
        description: null,
        date: '2026-10-01T09:00:00',
        requesterId: 33,
        requesterType: 'LEGISLATOR',
        subjects: [{ subjectCode: { id: 175, code: 'WAT', description: 'Water' } }],
        billStatuses: [
          {
            id: 501,
            timeStamp: '2027-01-05T10:00:00',
            billStatusCode: { code: '2', name: '(H) Introduced', chamber: 'HOUSE' },
            billProgressCategory: { id: 3, description: 'In First House--Introduced' },
          },
        ],
      },
    },
  ];

  const mockClient = {
    getActiveSession: async () => {
      if (options?.slowSyncMs) {
        await new Promise((r) => setTimeout(r, options.slowSyncMs));
      }
      return { id: 2, sessionId: 3 };
    },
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
    getSubjectCodes: async () => [{ id: 175, code: 'WAT', description: 'Water' }],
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
    ],
    getCommittees: async () => [],
    fetchAllSessionBills: async () => bills,
  } as unknown as MtLegClient;

  const syncManager = new SyncManager();
  await syncManager.runSync(db, mockClient, config);

  const app = createApp({ db, client: mockClient, syncManager });
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, db };
}

describe('Express REST API', () => {
  it('serves overview, categories, subjects, filtered bills, detail, and 404 for unknown bill', async () => {
    const { baseUrl, db } = await startTestServer();
    try {
      const ovRes = await fetch(`${baseUrl}/api/overview`);
      expect(ovRes.status).toBe(200);
      const ov = (await ovRes.json()) as { kpis: { totalBills: number; westernMtWaterCount: number } };
      expect(ov.kpis.totalBills).toBe(1);
      expect(ov.kpis.westernMtWaterCount).toBe(1);

      const catRes = await fetch(`${baseUrl}/api/categories`);
      expect(catRes.status).toBe(200);
      expect((await catRes.json()) as unknown[]).toHaveLength(9);

      const subjRes = await fetch(`${baseUrl}/api/subjects`);
      expect(subjRes.status).toBe(200);
      expect((await subjRes.json()) as unknown[]).toHaveLength(1);

      const filterOptsRes = await fetch(`${baseUrl}/api/filter-options`);
      expect(filterOptsRes.status).toBe(200);
      const filterOpts = (await filterOptsRes.json()) as {
        billTypes: Array<{ code: string; count: number }>;
        sponsors: Array<{ id: number; name: string }>;
      };
      expect(filterOpts.billTypes.some((bt) => bt.code === 'HB' && bt.count === 1)).toBe(true);
      expect(filterOpts.sponsors.some((s) => s.id === 33 && s.name === 'Jane River')).toBe(true);

      const billsRes = await fetch(
        `${baseUrl}/api/bills?category=western-mt-water&westernMtOnly=true&billTypes=HB&includeFacets=true&q=hb10`,
      );
      expect(billsRes.status).toBe(200);
      const billsBody = (await billsRes.json()) as {
        total: number;
        items: Array<{ id: number }>;
        facets?: { billTypes: Record<string, number> };
      };
      expect(billsBody.total).toBe(1);
      expect(billsBody.items[0].id).toBe(1);
      expect(billsBody.facets?.billTypes.HB).toBe(1);

      const musEmptyRes = await fetch(`${baseUrl}/api/bills?musUmOnly=true`);
      expect(musEmptyRes.status).toBe(200);
      const musEmpty = (await musEmptyRes.json()) as { total: number };
      expect(musEmpty.total).toBe(0);

      // Saved filters & custom lists API round-trip
      const sfCreate = await fetch(`${baseUrl}/api/saved-filters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Water Bills', filters: { tab: 'all', westernMtOnly: true } }),
      });
      expect(sfCreate.status).toBe(201);
      const createdPreset = (await sfCreate.json()) as { id: string; name: string };
      expect(createdPreset.name).toBe('Water Bills');

      const sfList = (await (await fetch(`${baseUrl}/api/saved-filters`)).json()) as Array<{ id: string }>;
      expect(sfList).toHaveLength(1);
      expect((await fetch(`${baseUrl}/api/saved-filters/${createdPreset.id}`, { method: 'DELETE' })).status).toBe(204);

      const listCreate = await fetch(`${baseUrl}/api/lists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'My Watchlist' }),
      });
      expect(listCreate.status).toBe(201);
      const createdList = (await listCreate.json()) as { id: string; billIds: number[] };

      const addBillRes = await fetch(`${baseUrl}/api/lists/${createdList.id}/bills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ billId: 1 }),
      });
      expect(addBillRes.status).toBe(200);
      expect(((await addBillRes.json()) as { billIds: number[] }).billIds).toEqual([1]);

      const byListRes = await fetch(`${baseUrl}/api/bills?billIds=1`);
      expect(((await byListRes.json()) as { total: number }).total).toBe(1);
      const emptyListRes = await fetch(`${baseUrl}/api/bills?billIds=none`);
      expect(((await emptyListRes.json()) as { total: number }).total).toBe(0);

      expect((await fetch(`${baseUrl}/api/lists/${createdList.id}`, { method: 'DELETE' })).status).toBe(204);

      const textFilterRes = await fetch(`${baseUrl}/api/bills?hasTextOnly=true`);
      expect(textFilterRes.status).toBe(200);
      const textFilterBody = (await textFilterRes.json()) as { total: number };
      expect(textFilterBody.total).toBe(1);

      const pdfMissingRes = await fetch(`${baseUrl}/api/bills/999999/pdf`);
      expect(pdfMissingRes.status).toBe(404);

      const missingRes = await fetch(`${baseUrl}/api/bills/999999`);
      expect(missingRes.status).toBe(404);
    } finally {
      db.close();
    }
  });

  it('persists overrides via PATCH /api/bills/:id/override and recategorizes via POST /api/recategorize', async () => {
    const { baseUrl, db } = await startTestServer();
    try {
      const patchRes = await fetch(`${baseUrl}/api/bills/1/override`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          starred: true,
          notes: 'Watch closely',
          includeCategories: ['forests-wildfire'],
        }),
      });
      expect(patchRes.status).toBe(200);
      const detail = (await patchRes.json()) as { starred: boolean; notes: string };
      expect(detail.starred).toBe(true);
      expect(detail.notes).toBe('Watch closely');

      const recatRes = await fetch(`${baseUrl}/api/recategorize`, { method: 'POST' });
      expect(recatRes.status).toBe(200);
      const recat = (await recatRes.json()) as { billsProcessed: number; categorizedCount: number };
      expect(recat.billsProcessed).toBe(1);
      expect(recat.categorizedCount).toBe(1);
    } finally {
      db.close();
    }
  });

  it('serves CSV, JSON, XLSX, and full workbook exports with attachment headers and rejects bad format', async () => {
    const { baseUrl, db } = await startTestServer();
    try {
      const csvRes = await fetch(`${baseUrl}/api/export/csv?category=western-mt-water`);
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get('content-type')).toContain('text/csv');
      expect(csvRes.headers.get('content-disposition')).toContain('attachment');

      const jsonRes = await fetch(`${baseUrl}/api/export/json`);
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers.get('content-type')).toContain('application/json');

      const xlsxRes = await fetch(`${baseUrl}/api/export/xlsx?scope=workbook`);
      expect(xlsxRes.status).toBe(200);
      expect(xlsxRes.headers.get('content-type')).toContain('spreadsheetml');
      expect((await xlsxRes.arrayBuffer()).byteLength).toBeGreaterThan(1000);

      const badRes = await fetch(`${baseUrl}/api/export/pdf`);
      expect(badRes.status).toBe(400);

      // Unsafe characters in category query param must produce safe header & valid XLSX (200)
      const trickyRes = await fetch(`${baseUrl}/api/export/xlsx?category=${encodeURIComponent('bad/name*:?[1]"')}`);
      expect(trickyRes.status).toBe(200);
      const disp = trickyRes.headers.get('content-disposition') ?? '';
      expect(disp).not.toMatch(/[*?:\\[\]]/);
      expect(disp).toMatch(/filename="mtleg-[a-z0-9_-]+-\d{4}-\d{2}-\d{2}\.xlsx"/i);
    } finally {
      db.close();
    }
  });

  it('returns 409 when POST /api/sync is called while a sync is already running', async () => {
    const { baseUrl, db } = await startTestServer({ slowSyncMs: 120 });
    try {
      const r1 = await fetch(`${baseUrl}/api/sync`, { method: 'POST' });
      expect(r1.status).toBe(202);
      const r2 = await fetch(`${baseUrl}/api/sync`, { method: 'POST' });
      expect(r2.status).toBe(409);

      // Wait for background sync to finish before closing DB
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      db.close();
    }
  });

  it('does not overwrite live config when a background sync fails', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmpCfg = path.join(os.tmpdir(), `mtleg-cfg-${Date.now()}.json`);
    fs.writeFileSync(tmpCfg, JSON.stringify(config));

    const db = openDatabase(':memory:');
    const failingClient = {
      getActiveSession: async () => {
        throw new Error('upstream down');
      },
    } as unknown as MtLegClient;
    const app = createApp({ db, configPath: tmpCfg, client: failingClient });
    const server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    servers.push(server);
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Edit config on disk to rename category 0, then trigger failing sync
      const modified = structuredClone(config);
      modified.categories[0].name = 'UNCOMMITTED_NAME';
      fs.writeFileSync(tmpCfg, JSON.stringify(modified));

      const syncRes = await fetch(`${baseUrl}/api/sync`, { method: 'POST' });
      expect(syncRes.status).toBe(202);
      await new Promise((r) => setTimeout(r, 60));

      const cats = (await (await fetch(`${baseUrl}/api/categories`)).json()) as Array<{ name: string }>;
      expect(cats[0].name).toBe('Western MT Water Resources');
    } finally {
      db.close();
      fs.unlinkSync(tmpCfg);
    }
  });
});
