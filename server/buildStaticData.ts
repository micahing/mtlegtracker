import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import type {
  BillDetail,
  BillListItem,
  BillStatusEntry,
  CategoriesConfig,
  CategorySummary,
  OverviewResponse,
  SubjectSummary,
} from '../shared/types.js';
import { openDatabase } from './db.js';
import { loadCategoriesConfig } from './configLoader.js';
import { getCategories, getFilterOptions, getOverview, getSubjects, queryBills } from './queryService.js';
import type { CompactStatusTuple } from '../shared/billFilterEngine.js';

export const STATIC_SHARD_COUNT = 64;

export interface StaticSnapshotStats {
  totalBills: number;
  withTextCount: number;
  shardCount: number;
  generatedAt: string;
}

function stripPersonalBill(bill: BillListItem): BillListItem {
  return {
    ...bill,
    starred: false,
    notes: '',
  };
}

export function buildStaticSnapshot(
  db: DatabaseSync,
  config: CategoriesConfig,
  outDir: string,
): StaticSnapshotStats {
  fs.mkdirSync(outDir, { recursive: true });
  const detailsDir = path.join(outDir, 'details');
  fs.mkdirSync(detailsDir, { recursive: true });

  const generatedAt = new Date().toISOString();

  // 1. Sanitize overview, categories, subjects (strip starred counts & local change history)
  const rawOverview = getOverview(db, config);
  const categories: CategorySummary[] = getCategories(db, config).map((c) => ({
    ...c,
    starred: 0,
  }));
  const subjects: SubjectSummary[] = getSubjects(db).map((s) => ({
    ...s,
    starred: 0,
  }));

  const overview: OverviewResponse = {
    ...rawOverview,
    kpis: {
      ...rawOverview.kpis,
      starredCount: 0,
      changesLast24h: 0,
    },
    categories,
    topSubjects: rawOverview.topSubjects.map((s) => ({ ...s, starred: 0 })),
    recentChanges: [],
  };

  // 2. Fetch all bills & strip personal notes/stars
  const allBillsRaw = queryBills(
    db,
    { sortBy: 'number', sortDir: 'asc', page: 1, pageSize: 20000 },
    config,
  ).items;
  const bills = allBillsRaw.map(stripPersonalBill);

  // 3. Load statuses, extracted bill texts, and public download URLs for sharded detail payloads
  const statusRows = db
    .prepare(
      `SELECT
         st.id, st.bill_id, st.timestamp, st.status_code, st.status_name, st.chamber,
         st.progress_category, st.standing_committee_id, st.result, cm.name as committee_name
       FROM bill_statuses st
       LEFT JOIN committees cm ON cm.id = st.standing_committee_id
       ORDER BY COALESCE(st.timestamp, '') DESC, st.id DESC`,
    )
    .all() as Array<{
    id: number;
    bill_id: number;
    timestamp: string | null;
    status_code: string | null;
    status_name: string | null;
    chamber: string | null;
    progress_category: string | null;
    standing_committee_id: number | null;
    result: string | null;
    committee_name: string | null;
  }>;

  const statusesByBill = new Map<number, BillStatusEntry[]>();
  const statusIndex: Record<string, CompactStatusTuple[]> = {};
  for (const s of statusRows) {
    let arr = statusesByBill.get(s.bill_id);
    if (!arr) {
      arr = [];
      statusesByBill.set(s.bill_id, arr);
    }
    arr.push({
      id: Number(s.id),
      timestamp: s.timestamp ?? null,
      statusCode: s.status_code ?? null,
      statusName: s.status_name ?? null,
      chamber: s.chamber ?? null,
      progressCategory: s.progress_category ?? null,
      committeeName: s.committee_name ?? null,
      result: s.result ?? null,
    });

    const key = String(s.bill_id);
    if (!statusIndex[key]) statusIndex[key] = [];
    statusIndex[key].push([
      s.status_name ?? null,
      s.progress_category ?? null,
      s.standing_committee_id != null ? Number(s.standing_committee_id) : null,
      s.timestamp ? s.timestamp.slice(0, 10) : null,
    ]);
  }

  const textRows = db
    .prepare(
      `SELECT
         b.id as bill_id,
         b.text_download_url,
         bt.text_content,
         bt.page_count,
         bt.extracted_at
       FROM bills b
       LEFT JOIN bill_texts bt ON bt.bill_id = b.id
       WHERE bt.bill_id IS NOT NULL OR b.text_download_url IS NOT NULL`,
    )
    .all() as Array<{
    bill_id: number;
    text_download_url: string | null;
    text_content: string | null;
    page_count: number | null;
    extracted_at: string | null;
  }>;

  const textByBill = new Map(textRows.map((r) => [Number(r.bill_id), r]));
  const textIndex: Record<string, string> = {};
  for (const r of textRows) {
    if (r.text_content && r.text_content.trim().length > 0) {
      textIndex[String(r.bill_id)] = r.text_content.replace(/\s+/g, ' ').trim();
    }
  }

  const filterOptions = getFilterOptions(db);

  const shards: Array<Record<string, BillDetail>> = Array.from({ length: STATIC_SHARD_COUNT }, () => ({}));
  let withTextCount = 0;

  for (const b of bills) {
    const t = textByBill.get(b.id);
    if (b.hasText) withTextCount++;
    const detail: BillDetail = {
      ...b,
      includeCategories: [],
      excludeCategories: [],
      statuses: statusesByBill.get(b.id) ?? [],
      changes: [],
      textContent: t?.text_content ?? null,
      textPageCount: t?.page_count != null ? Number(t.page_count) : null,
      textExtractedAt: t?.extracted_at ?? null,
      localPdfUrl: null, // Never expose local filesystem paths or localhost API routes in static mode
      textDownloadUrl: t?.text_download_url ?? null,
    };
    const shardIdx = Math.abs(b.id) % STATIC_SHARD_COUNT;
    shards[shardIdx][String(b.id)] = detail;
  }

  // Write JSON artifacts
  fs.writeFileSync(path.join(outDir, 'overview.json'), JSON.stringify(overview));
  fs.writeFileSync(path.join(outDir, 'categories.json'), JSON.stringify(categories));
  fs.writeFileSync(path.join(outDir, 'subjects.json'), JSON.stringify(subjects));
  fs.writeFileSync(path.join(outDir, 'filter-options.json'), JSON.stringify(filterOptions));
  fs.writeFileSync(path.join(outDir, 'status-index.json'), JSON.stringify(statusIndex));
  fs.writeFileSync(path.join(outDir, 'text-index.json'), JSON.stringify(textIndex));
  fs.writeFileSync(path.join(outDir, 'bills.json'), JSON.stringify(bills));
  fs.writeFileSync(
    path.join(outDir, 'meta.json'),
    JSON.stringify({
      generatedAt,
      shardCount: STATIC_SHARD_COUNT,
      totalBills: bills.length,
      withTextCount,
    }),
  );

  for (let i = 0; i < STATIC_SHARD_COUNT; i++) {
    fs.writeFileSync(path.join(detailsDir, `shard-${i}.json`), JSON.stringify(shards[i]));
  }

  return {
    totalBills: bills.length,
    withTextCount,
    shardCount: STATIC_SHARD_COUNT,
    generatedAt,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  let outDir = path.resolve(process.cwd(), 'client/dist-pages/data');
  let dbPath: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i++;
    } else if (args[i] === '--db' && args[i + 1]) {
      dbPath = path.resolve(args[i + 1]);
      i++;
    }
  }

  const db = openDatabase(dbPath);
  const config = loadCategoriesConfig();
  try {
    const stats = buildStaticSnapshot(db, config, outDir);
    console.log(
      `Static Pages snapshot built in ${outDir}: ${stats.totalBills} bills (${stats.withTextCount} with drafted text) across ${stats.shardCount} detail shards.`,
    );
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli();
}
