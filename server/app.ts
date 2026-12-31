import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import express, { type Express, type Request } from 'express';
import type { BillFilters, BillOverridePatch, CategoryTier, SearchScope } from '../shared/types.js';
import { loadCategoriesConfig } from './configLoader.js';
import { MtLegClient } from './mtlegClient.js';
import { SyncAlreadyRunningError, SyncManager, runRecategorize } from './syncService.js';
import {
  getBillDetail,
  getCategories,
  getChanges,
  getFilterOptions,
  getOverview,
  getSubjects,
  queryBills,
  upsertBillOverride,
} from './queryService.js';
import {
  generateCsv,
  generateFilteredXlsx,
  generateFullWorkbookXlsx,
  generateJson,
} from './exportService.js';
import {
  addBillToCustomList,
  createCustomList,
  createSavedFilter,
  deleteCustomList,
  deleteSavedFilter,
  listCustomLists,
  listSavedFilters,
  removeBillFromCustomList,
  renameCustomList,
} from './savedViewsService.js';
import { ensureBillText } from './billTextService.js';
import { syncBillExtrasForBill } from './billExtrasService.js';

export interface AppDeps {
  db: DatabaseSync;
  configPath?: string;
  client?: MtLegClient;
  syncManager?: SyncManager;
}

function getQueryString(req: Request, key: string): string | undefined {
  const val = req.query[key];
  if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  return undefined;
}

function getQueryBool(req: Request, key: string): boolean | undefined {
  const val = getQueryString(req, key);
  if (val === 'true' || val === '1') return true;
  if (val === 'false' || val === '0') return false;
  return undefined;
}

function getQueryList(req: Request, key: string, sep = ','): string[] | undefined {
  const raw = getQueryString(req, key);
  if (!raw) return undefined;
  const arr = raw
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);
  return arr.length > 0 ? arr : undefined;
}

function getQueryIntList(req: Request, key: string): number[] | undefined {
  const raw = getQueryList(req, key, ',');
  if (!raw) return undefined;
  const nums = raw.map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0);
  return nums.length > 0 ? nums : undefined;
}

function parseBillFilters(req: Request): BillFilters {
  const subjects = getQueryList(req, 'subjects', ',')?.map((s) => s.toUpperCase());

  const tierRaw = getQueryString(req, 'tier');
  const tier =
    tierRaw === 'direct' || tierRaw === 'indirect' || tierRaw === 'manual'
      ? (tierRaw as CategoryTier)
      : undefined;

  const subjectModeRaw = getQueryString(req, 'subjectMode');
  const subjectMode = subjectModeRaw === 'all' ? 'all' : 'any';

  const searchScopeRaw = getQueryString(req, 'searchScope');
  const searchScope: SearchScope | undefined =
    searchScopeRaw === 'all' ||
    searchScopeRaw === 'meta' ||
    searchScopeRaw === 'text' ||
    searchScopeRaw === 'sponsor'
      ? searchScopeRaw
      : undefined;

  const sortByRaw = getQueryString(req, 'sortBy');
  const sortBy =
    sortByRaw === 'score' ||
    sortByRaw === 'updated' ||
    sortByRaw === 'number' ||
    sortByRaw === 'title' ||
    sortByRaw === 'stage'
      ? sortByRaw
      : undefined;

  const sortDirRaw = getQueryString(req, 'sortDir');
  const sortDir = sortDirRaw === 'asc' || sortDirRaw === 'desc' ? sortDirRaw : undefined;

  const pageNum = Number(getQueryString(req, 'page'));
  const pageSizeNum = Number(getQueryString(req, 'pageSize'));

  return {
    category: getQueryString(req, 'category'),
    tier,
    subjects,
    subjectMode,
    westernMtOnly: getQueryBool(req, 'westernMtOnly'),
    musUmOnly: getQueryBool(req, 'musUmOnly'),
    hasTextOnly: getQueryBool(req, 'hasTextOnly'),
    introducedOnly: getQueryBool(req, 'introducedOnly'),
    fiscalNoteOnly: getQueryBool(req, 'fiscalNoteOnly'),
    legalNoteOnly: getQueryBool(req, 'legalNoteOnly'),
    enrolledOnly: getQueryBool(req, 'enrolledOnly'),
    stage: getQueryString(req, 'stage'),
    stages: getQueryList(req, 'stages', '|'),
    statuses: getQueryList(req, 'statuses', '|'),
    statusDateFrom: getQueryString(req, 'statusDateFrom'),
    statusDateTo: getQueryString(req, 'statusDateTo'),
    billType: getQueryString(req, 'billType'),
    billTypes: getQueryList(req, 'billTypes', ',')?.map((s) => s.toUpperCase()),
    party: getQueryString(req, 'party'),
    parties: getQueryList(req, 'parties', ',')?.map((s) => s.toUpperCase()),
    chamber: getQueryString(req, 'chamber'),
    chambers: getQueryList(req, 'chambers', ',')?.map((s) => s.toUpperCase()),
    committeeIds: getQueryIntList(req, 'committeeIds'),
    sponsorIds: getQueryIntList(req, 'sponsorIds'),
    carrierIds: getQueryIntList(req, 'carrierIds'),
    billIds:
      req.query.billIds !== undefined
        ? req.query.billIds === 'none' || req.query.billIds === ''
          ? []
          : (getQueryIntList(req, 'billIds') ?? [])
        : undefined,
    starredOnly: getQueryBool(req, 'starredOnly'),
    changedWindow: getQueryString(req, 'changedWindow'),
    q: getQueryString(req, 'q'),
    searchScope,
    includeFacets: getQueryBool(req, 'includeFacets'),
    sortBy,
    sortDir,
    page: Number.isInteger(pageNum) && pageNum > 0 ? pageNum : 1,
    pageSize: Number.isInteger(pageSizeNum) && pageSizeNum > 0 ? pageSizeNum : 50,
  };
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  const client = deps.client ?? new MtLegClient();
  const syncManager = deps.syncManager ?? new SyncManager();
  let config = loadCategoriesConfig(deps.configPath);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/overview', (_req, res) => {
    res.json(getOverview(deps.db, config));
  });

  app.get('/api/categories', (_req, res) => {
    res.json(getCategories(deps.db, config));
  });

  app.get('/api/subjects', (_req, res) => {
    res.json(getSubjects(deps.db));
  });

  app.get('/api/filter-options', (_req, res) => {
    res.json(getFilterOptions(deps.db));
  });

  // Saved Filter Presets
  app.get('/api/saved-filters', (_req, res) => {
    res.json(listSavedFilters(deps.db));
  });

  app.post('/api/saved-filters', (req, res) => {
    const body = (req.body ?? {}) as { name?: unknown; filters?: unknown };
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120) {
      res.status(400).json({ error: 'Saved filter name must be 1–120 characters' });
      return;
    }
    const filters =
      body.filters && typeof body.filters === 'object' && !Array.isArray(body.filters)
        ? (body.filters as Record<string, unknown>)
        : {};
    res.status(201).json(createSavedFilter(deps.db, body.name, filters));
  });

  app.delete('/api/saved-filters/:id', (req, res) => {
    const removed = deleteSavedFilter(deps.db, req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Saved filter not found' });
      return;
    }
    res.status(204).end();
  });

  // Custom Bill Lists
  app.get('/api/lists', (_req, res) => {
    res.json(listCustomLists(deps.db));
  });

  app.post('/api/lists', (req, res) => {
    const body = (req.body ?? {}) as { name?: unknown; description?: unknown };
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120) {
      res.status(400).json({ error: 'List name must be 1–120 characters' });
      return;
    }
    const desc = typeof body.description === 'string' ? body.description.slice(0, 500) : '';
    res.status(201).json(createCustomList(deps.db, body.name, desc));
  });

  app.patch('/api/lists/:id', (req, res) => {
    const body = (req.body ?? {}) as { name?: unknown; description?: unknown };
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120) {
      res.status(400).json({ error: 'List name must be 1–120 characters' });
      return;
    }
    const desc = typeof body.description === 'string' ? body.description.slice(0, 500) : undefined;
    const updated = renameCustomList(deps.db, req.params.id, body.name, desc);
    if (!updated) {
      res.status(404).json({ error: 'List not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/lists/:id', (req, res) => {
    const removed = deleteCustomList(deps.db, req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'List not found' });
      return;
    }
    res.status(204).end();
  });

  app.post('/api/lists/:id/bills', (req, res) => {
    const body = (req.body ?? {}) as { billId?: unknown };
    const billId = Number(body.billId);
    if (!Number.isInteger(billId) || billId <= 0) {
      res.status(400).json({ error: 'Valid billId is required' });
      return;
    }
    const updated = addBillToCustomList(deps.db, req.params.id, billId);
    if (!updated) {
      res.status(404).json({ error: 'List not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/lists/:id/bills/:billId', (req, res) => {
    const billId = Number(req.params.billId);
    if (!Number.isInteger(billId) || billId <= 0) {
      res.status(400).json({ error: 'Valid billId is required' });
      return;
    }
    const updated = removeBillFromCustomList(deps.db, req.params.id, billId);
    if (!updated) {
      res.status(404).json({ error: 'List not found' });
      return;
    }
    res.json(updated);
  });

  app.get('/api/bills', (req, res) => {
    const filters = parseBillFilters(req);
    res.json(queryBills(deps.db, filters, config));
  });

  app.get('/api/bills/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid bill ID' });
      return;
    }
    const detail = getBillDetail(deps.db, id, config);
    if (!detail) {
      res.status(404).json({ error: 'Bill not found' });
      return;
    }
    res.json(detail);
  });

  app.get('/api/bills/:id/pdf', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid bill ID' });
      return;
    }
    try {
      const record = await ensureBillText(deps.db, client, id);
      if (!record || !record.pdfPath || !fs.existsSync(record.pdfPath)) {
        res.status(404).json({ error: 'No drafted bill PDF available for this item' });
        return;
      }
      const safeName = record.fileName.replace(/[^a-z0-9._-]/gi, '_') || `bill-${id}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.sendFile(path.resolve(record.pdfPath));
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to fetch bill PDF' });
    }
  });

  app.post('/api/bills/:id/fetch-text', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid bill ID' });
      return;
    }
    try {
      const forceRefresh = req.query.refresh === 'true';
      await ensureBillText(deps.db, client, id, { forceRefresh });
      const detail = getBillDetail(deps.db, id, config);
      if (!detail) {
        res.status(404).json({ error: 'Bill not found' });
        return;
      }
      res.json(detail);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to fetch bill text' });
    }
  });

  app.post('/api/bills/:id/refresh-details', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid bill ID' });
      return;
    }
    try {
      await syncBillExtrasForBill(deps.db, client, id);
      const detail = getBillDetail(deps.db, id, config);
      if (!detail) {
        res.status(404).json({ error: 'Bill not found' });
        return;
      }
      res.json(detail);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to refresh bill details' });
    }
  });

  app.patch('/api/bills/:id/override', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid bill ID' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: BillOverridePatch = {};
    if (typeof body.starred === 'boolean') patch.starred = body.starred;
    if (typeof body.notes === 'string') patch.notes = body.notes;
    if (Array.isArray(body.includeCategories) && body.includeCategories.every((v) => typeof v === 'string')) {
      patch.includeCategories = body.includeCategories;
    }
    if (Array.isArray(body.excludeCategories) && body.excludeCategories.every((v) => typeof v === 'string')) {
      patch.excludeCategories = body.excludeCategories;
    }

    const updated = upsertBillOverride(deps.db, id, patch, config);
    if (!updated) {
      res.status(404).json({ error: 'Bill not found' });
      return;
    }
    res.json(updated);
  });

  app.get('/api/changes', (req, res) => {
    const windowRaw = getQueryString(req, 'window');
    const window = windowRaw === '7d' || windowRaw === 'all' ? windowRaw : '24h';
    const syncRunIdRaw = getQueryString(req, 'syncRunId');
    const syncRunId = syncRunIdRaw ? Number(syncRunIdRaw) : undefined;
    const category = getQueryString(req, 'category');
    const subject = getQueryString(req, 'subject');
    res.json(
      getChanges(deps.db, {
        window,
        syncRunId: syncRunId && Number.isInteger(syncRunId) ? syncRunId : undefined,
        category,
        subject,
      }),
    );
  });

  app.post('/api/sync', (_req, res) => {
    if (syncManager.isRunning()) {
      res.status(409).json({ error: new SyncAlreadyRunningError().message });
      return;
    }
    try {
      const nextConfig = loadCategoriesConfig(deps.configPath);
      const started = syncManager.startBackgroundSync(deps.db, client, nextConfig, () => {
        config = nextConfig;
      });
      res.status(202).json(started);
    } catch (err) {
      if (err instanceof SyncAlreadyRunningError) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/sync/status', (_req, res) => {
    res.json(syncManager.getSyncStatus(deps.db));
  });

  app.post('/api/recategorize', (_req, res) => {
    try {
      config = loadCategoriesConfig(deps.configPath);
      const result = runRecategorize(deps.db, config);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/export/:format', async (req, res) => {
    const format = req.params.format.toLowerCase();
    if (format !== 'csv' && format !== 'json' && format !== 'xlsx') {
      res.status(400).json({ error: `Unsupported export format "${format}". Use xlsx, csv, or json.` });
      return;
    }

    const scope = getQueryString(req, 'scope') ?? 'filtered';
    const stamp = new Date().toISOString().slice(0, 10);

    try {
      if (format === 'xlsx' && scope === 'workbook') {
        const buf = await generateFullWorkbookXlsx(deps.db, config);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="mtleg-2027-workbook-${stamp}.xlsx"`,
        );
        res.send(buf);
        return;
      }

      const filters = parseBillFilters(req);
      filters.page = 1;
      filters.pageSize = 10000;
      const { items } = queryBills(deps.db, filters, config);
      const rawSlug = filters.category
        ? filters.category
        : filters.subjects?.length
          ? `topics-${filters.subjects.slice(0, 3).join('-').toLowerCase()}`
          : 'legislation';
      const slug = rawSlug.replace(/[^a-z0-9_-]/gi, '').slice(0, 48) || 'legislation';

      if (format === 'csv') {
        const csv = generateCsv(items);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="mtleg-${slug}-${stamp}.csv"`);
        res.send(csv);
        return;
      }

      if (format === 'json') {
        const json = generateJson(items, { filters });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="mtleg-${slug}-${stamp}.json"`);
        res.send(json);
        return;
      }

      const buf = await generateFilteredXlsx(items, slug);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="mtleg-${slug}-${stamp}.xlsx"`);
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Serve built client assets in production mode
  const clientDist = path.resolve(process.cwd(), 'client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        res.sendFile(path.join(clientDist, 'index.html'));
        return;
      }
      next();
    });
  }

  return app;
}
