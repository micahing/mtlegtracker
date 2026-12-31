import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  BillDetail,
  BillFilters,
  BillListItem,
  BillOverridePatch,
  BillsResponse,
  CategoriesConfig,
  CategoryMatchSummary,
  CategorySummary,
  CategoryTier,
  ChangeItem,
  ChangesResponse,
  ChangeType,
  FilterOptionsResponse,
  OverviewResponse,
  SubjectRef,
  SubjectSummary,
  SyncRunRecord,
} from '../shared/types.js';
import {
  BILL_TYPE_LABELS,
  BILL_TYPE_ORDER,
  filterAndFacetBills,
  type CompactStatusTuple,
} from '../shared/billFilterEngine.js';
import { loadCategoriesConfig } from './configLoader.js';
import { withTransaction } from './db.js';
import { recategorizeSingleBill } from './syncService.js';

function safeJsonArray<T = string>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapSyncRunRow(row: Record<string, unknown> | undefined): SyncRunRecord | null {
  if (!row) return null;
  return {
    id: Number(row.id),
    sessionId: Number(row.session_id),
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
    status: String(row.status) as SyncRunRecord['status'],
    isBaseline: Boolean(row.is_baseline),
    billsFetched: Number(row.bills_fetched ?? 0),
    newCount: Number(row.new_count ?? 0),
    updatedCount: Number(row.updated_count ?? 0),
    introducedCount: Number(row.introduced_count ?? 0),
    errorMessage: row.error_message ? String(row.error_message) : null,
  };
}

function formatDistrictLabel(chamber: string | null, num: number | null): string | null {
  if (num == null) return null;
  const prefix = chamber?.toUpperCase() === 'SENATE' ? 'SD' : 'HD';
  return `${prefix} ${num}`;
}

export function getCategories(db: DatabaseSync, config: CategoriesConfig = loadCategoriesConfig()): CategorySummary[] {
  const rows = db
    .prepare(
      `SELECT
         bc.category_id,
         COUNT(*) as total,
         SUM(CASE WHEN bc.tier = 'direct' THEN 1 ELSE 0 END) as direct_count,
         SUM(CASE WHEN bc.tier = 'indirect' THEN 1 ELSE 0 END) as indirect_count,
         SUM(CASE WHEN bc.tier = 'manual' THEN 1 ELSE 0 END) as manual_count,
         SUM(CASE WHEN b.is_western_mt_signal = 1 THEN 1 ELSE 0 END) as western_count,
         SUM(CASE WHEN b.is_mus_um_signal = 1 THEN 1 ELSE 0 END) as mus_um_count,
         SUM(CASE WHEN COALESCE(ov.starred, 0) = 1 THEN 1 ELSE 0 END) as starred_count
       FROM bill_categories bc
       JOIN bills b ON b.id = bc.bill_id
       LEFT JOIN bill_overrides ov ON ov.bill_id = b.id
       GROUP BY bc.category_id`,
    )
    .all() as Array<{
    category_id: string;
    total: number;
    direct_count: number;
    indirect_count: number;
    manual_count: number;
    western_count: number;
    mus_um_count: number;
    starred_count: number;
  }>;

  const byId = new Map(rows.map((r) => [r.category_id, r]));
  return config.categories.map((cat) => {
    const agg = byId.get(cat.id);
    return {
      id: cat.id,
      name: cat.name,
      description: cat.description,
      color: cat.color,
      total: Number(agg?.total ?? 0),
      direct: Number(agg?.direct_count ?? 0),
      indirect: Number(agg?.indirect_count ?? 0),
      manual: Number(agg?.manual_count ?? 0),
      westernMtSignal: Number(agg?.western_count ?? 0),
      musUmSignal: Number(agg?.mus_um_count ?? 0),
      starred: Number(agg?.starred_count ?? 0),
    };
  });
}

export function getSubjects(db: DatabaseSync): SubjectSummary[] {
  const rows = db
    .prepare(
      `SELECT
         sc.id,
         sc.code,
         sc.description,
         COUNT(bs.bill_id) as total,
         SUM(CASE WHEN b.is_introduced = 1 THEN 1 ELSE 0 END) as introduced_count,
         SUM(CASE WHEN b.is_western_mt_signal = 1 THEN 1 ELSE 0 END) as western_count,
         SUM(CASE WHEN b.is_mus_um_signal = 1 THEN 1 ELSE 0 END) as mus_um_count,
         SUM(CASE WHEN COALESCE(ov.starred, 0) = 1 THEN 1 ELSE 0 END) as starred_count
       FROM subject_codes sc
       LEFT JOIN bill_subjects bs ON bs.subject_code_id = sc.id
       LEFT JOIN bills b ON b.id = bs.bill_id
       LEFT JOIN bill_overrides ov ON ov.bill_id = b.id
       GROUP BY sc.id, sc.code, sc.description
       ORDER BY total DESC, sc.description ASC`,
    )
    .all() as Array<{
    id: number;
    code: string;
    description: string;
    total: number;
    introduced_count: number | null;
    western_count: number | null;
    mus_um_count: number | null;
    starred_count: number | null;
  }>;

  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    description: String(r.description),
    total: Number(r.total ?? 0),
    introduced: Number(r.introduced_count ?? 0),
    westernMtSignal: Number(r.western_count ?? 0),
    musUmSignal: Number(r.mus_um_count ?? 0),
    starred: Number(r.starred_count ?? 0),
  }));
}

export function getFilterOptions(db: DatabaseSync): FilterOptionsResponse {
  const billTypeRows = db
    .prepare(
      `SELECT
         CASE WHEN is_introduced = 1 AND bill_type_code IS NOT NULL THEN UPPER(bill_type_code) ELSE 'DRAFT' END as code,
         COUNT(*) as count
       FROM bills
       GROUP BY code`,
    )
    .all() as Array<{ code: string; count: number }>;
  const btMap = new Map(billTypeRows.map((r) => [r.code, Number(r.count)]));
  const extraBt = [...btMap.keys()].filter((k) => !BILL_TYPE_ORDER.includes(k)).sort();
  const billTypes = [...BILL_TYPE_ORDER, ...extraBt]
    .filter((code) => (btMap.get(code) ?? 0) > 0 || BILL_TYPE_ORDER.includes(code))
    .map((code) => ({
      code,
      label: BILL_TYPE_LABELS[code] ?? code,
      count: btMap.get(code) ?? 0,
    }));

  const chamberRows = db
    .prepare(
      `SELECT UPPER(l.chamber) as code, COUNT(*) as count
       FROM bills b
       JOIN legislators l
         ON l.id = COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END)
       WHERE l.chamber IS NOT NULL
       GROUP BY UPPER(l.chamber)
       ORDER BY code ASC`,
    )
    .all() as Array<{ code: string; count: number }>;
  const chambers = chamberRows.map((r) => ({
    code: r.code,
    label: r.code === 'HOUSE' ? 'House' : r.code === 'SENATE' ? 'Senate' : r.code,
    count: Number(r.count),
  }));

  const partyRows = db
    .prepare(
      `SELECT UPPER(l.party_code) as code, COALESCE(MAX(l.party_name), UPPER(l.party_code)) as label, COUNT(*) as count
       FROM bills b
       JOIN legislators l
         ON l.id = COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END)
       WHERE l.party_code IS NOT NULL
       GROUP BY UPPER(l.party_code)
       ORDER BY count DESC, code ASC`,
    )
    .all() as Array<{ code: string; label: string; count: number }>;
  const parties = partyRows.map((r) => ({
    code: r.code,
    label: r.code === 'R' ? 'Republican (R)' : r.code === 'D' ? 'Democrat (D)' : `${r.label} (${r.code})`,
    count: Number(r.count),
  }));

  const stageRows = db
    .prepare(
      `SELECT COALESCE(latest_progress_category, 'Unassigned') as stage, COUNT(*) as count
       FROM bills
       GROUP BY stage
       ORDER BY count DESC, stage ASC`,
    )
    .all() as Array<{ stage: string; count: number }>;
  const stages = stageRows.map((r) => ({ stage: String(r.stage), count: Number(r.count) }));

  const statusRows = db
    .prepare(
      `SELECT status_name as name, COUNT(DISTINCT bill_id) as count
       FROM bill_statuses
       WHERE status_name IS NOT NULL AND TRIM(status_name) != ''
       GROUP BY status_name
       ORDER BY count DESC, status_name ASC`,
    )
    .all() as Array<{ name: string; count: number }>;
  const statuses = statusRows.map((r) => ({ name: String(r.name), count: Number(r.count) }));

  const committeeRows = db
    .prepare(
      `SELECT
         c.id,
         c.name,
         c.chamber,
         (
           SELECT COUNT(DISTINCT bill_id) FROM (
             SELECT id as bill_id FROM bills WHERE latest_committee_id = c.id
             UNION
             SELECT bill_id FROM bill_statuses WHERE standing_committee_id = c.id
           )
         ) as count
       FROM committees c
       ORDER BY count DESC, c.name ASC`,
    )
    .all() as Array<{ id: number; name: string; chamber: string | null; count: number }>;
  const committees = committeeRows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    chamber: r.chamber ? String(r.chamber) : null,
    count: Number(r.count ?? 0),
  }));

  const sponsorRows = db
    .prepare(
      `SELECT
         l.id,
         l.display_name as name,
         l.party_code as party,
         l.chamber,
         l.district_chamber,
         l.district_number,
         COUNT(b.id) as count
       FROM legislators l
       LEFT JOIN bills b
         ON l.id = COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END)
       GROUP BY l.id
       ORDER BY count DESC, l.last_name ASC, l.first_name ASC`,
    )
    .all() as Array<{
    id: number;
    name: string;
    party: string | null;
    chamber: string | null;
    district_chamber: string | null;
    district_number: number | null;
    count: number;
  }>;
  const sponsors = sponsorRows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    party: r.party ? String(r.party) : null,
    chamber: r.chamber ? String(r.chamber) : null,
    district: formatDistrictLabel(r.district_chamber, r.district_number),
    count: Number(r.count ?? 0),
  }));

  const carrierRows = db
    .prepare(
      `SELECT
         l.id,
         l.display_name as name,
         l.party_code as party,
         l.chamber,
         l.district_chamber,
         l.district_number,
         COUNT(b.id) as count
       FROM legislators l
       LEFT JOIN bills b ON b.carrier_id = l.id
       GROUP BY l.id
       HAVING count > 0
       ORDER BY count DESC, l.last_name ASC, l.first_name ASC`,
    )
    .all() as Array<{
    id: number;
    name: string;
    party: string | null;
    chamber: string | null;
    district_chamber: string | null;
    district_number: number | null;
    count: number;
  }>;
  const carriers = carrierRows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    party: r.party ? String(r.party) : null,
    chamber: r.chamber ? String(r.chamber) : null,
    district: formatDistrictLabel(r.district_chamber, r.district_number),
    count: Number(r.count ?? 0),
  }));

  const subjects = getSubjects(db).map((s) => ({
    code: s.code,
    description: s.description,
    count: s.total,
  }));

  return {
    billTypes,
    chambers,
    parties,
    stages,
    statuses,
    committees,
    sponsors,
    carriers,
    subjects,
  };
}

export function getChanges(
  db: DatabaseSync,
  params: {
    window?: '24h' | '7d' | 'all';
    syncRunId?: number;
    category?: string;
    subject?: string;
    limit?: number;
  } = {},
): ChangesResponse {
  const runsRows = db
    .prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 30')
    .all() as Array<Record<string, unknown>>;
  const runs = runsRows.map((r) => mapSyncRunRow(r)!);

  const conditions: string[] = [];
  const sqlParams: SQLInputValue[] = [];

  if (params.syncRunId != null) {
    conditions.push('ch.sync_run_id = ?');
    sqlParams.push(params.syncRunId);
  } else {
    const win = params.window ?? '24h';
    if (win === '24h') {
      conditions.push('ch.detected_at >= ?');
      sqlParams.push(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    } else if (win === '7d') {
      conditions.push('ch.detected_at >= ?');
      sqlParams.push(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString());
    }
  }

  if (params.category) {
    conditions.push('EXISTS (SELECT 1 FROM bill_categories bc WHERE bc.bill_id = ch.bill_id AND bc.category_id = ?)');
    sqlParams.push(params.category);
  }
  if (params.subject) {
    conditions.push('EXISTS (SELECT 1 FROM bill_subjects bs WHERE bs.bill_id = ch.bill_id AND bs.code = ?)');
    sqlParams.push(params.subject.toUpperCase());
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) as c FROM bill_changes ch ${whereClause}`)
    .get(...sqlParams) as { c: number };

  const limit = Math.min(Math.max(params.limit ?? 200, 1), 1000);
  const rows = db
    .prepare(
      `SELECT
         ch.id, ch.sync_run_id, ch.bill_id, ch.change_type, ch.summary,
         ch.old_value, ch.new_value, ch.detected_at,
         b.display_number, b.short_title, b.is_western_mt_signal, b.is_mus_um_signal
       FROM bill_changes ch
       JOIN bills b ON b.id = ch.bill_id
       ${whereClause}
       ORDER BY ch.detected_at DESC, ch.id DESC
       LIMIT ?`,
    )
    .all(...sqlParams, limit) as Array<{
    id: number;
    sync_run_id: number;
    bill_id: number;
    change_type: ChangeType;
    summary: string;
    old_value: string | null;
    new_value: string | null;
    detected_at: string;
    display_number: string;
    short_title: string;
    is_western_mt_signal: number;
    is_mus_um_signal: number;
  }>;

  const billIds = [...new Set(rows.map((r) => r.bill_id))];
  const catsByBill = new Map<number, string[]>();
  if (billIds.length > 0) {
    const placeholders = billIds.map(() => '?').join(',');
    const catRows = db
      .prepare(`SELECT bill_id, category_id FROM bill_categories WHERE bill_id IN (${placeholders})`)
      .all(...billIds) as Array<{ bill_id: number; category_id: string }>;
    for (const cr of catRows) {
      let arr = catsByBill.get(cr.bill_id);
      if (!arr) {
        arr = [];
        catsByBill.set(cr.bill_id, arr);
      }
      arr.push(cr.category_id);
    }
  }

  const items: ChangeItem[] = rows.map((r) => ({
    id: Number(r.id),
    syncRunId: Number(r.sync_run_id),
    billId: Number(r.bill_id),
    displayNumber: String(r.display_number),
    shortTitle: String(r.short_title),
    changeType: r.change_type,
    summary: String(r.summary),
    oldValue: r.old_value ?? null,
    newValue: r.new_value ?? null,
    detectedAt: String(r.detected_at),
    isWesternMtSignal: Boolean(r.is_western_mt_signal),
    isMusUmSignal: Boolean(r.is_mus_um_signal),
    categories: catsByBill.get(r.bill_id) ?? [],
  }));

  return { runs, items, total: Number(totalRow.c) };
}

export function getOverview(db: DatabaseSync, config: CategoriesConfig = loadCategoriesConfig()): OverviewResponse {
  const sessionRow = db
    .prepare('SELECT * FROM sessions ORDER BY is_active DESC, id DESC LIMIT 1')
    .get() as
    | {
        id: number;
        ordinals: string;
        legislature_ordinal: string;
        type: string;
        start_date: string | null;
      }
    | undefined;

  const latestSyncRow = db
    .prepare("SELECT * FROM sync_runs WHERE status = 'completed' ORDER BY id DESC LIMIT 1")
    .get() as Record<string, unknown> | undefined;

  const billTotals = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN is_introduced = 1 THEN 1 ELSE 0 END) as introduced_count,
         SUM(CASE WHEN has_text = 1 THEN 1 ELSE 0 END) as has_text_count,
         SUM(CASE WHEN latest_committee_id IS NOT NULL THEN 1 ELSE 0 END) as in_committee_count,
         SUM(CASE WHEN fiscal_note = 1 THEN 1 ELSE 0 END) as fiscal_note_count,
         SUM(CASE WHEN legal_note = 1 THEN 1 ELSE 0 END) as legal_note_count,
         SUM(CASE WHEN is_western_mt_signal = 1 THEN 1 ELSE 0 END) as western_total,
         SUM(CASE WHEN is_mus_um_signal = 1 THEN 1 ELSE 0 END) as mus_um_total,
         SUM(CASE WHEN COALESCE(ov.starred, 0) = 1 THEN 1 ELSE 0 END) as starred_count
       FROM bills b
       LEFT JOIN bill_overrides ov ON ov.bill_id = b.id`,
    )
    .get() as {
    total: number;
    introduced_count: number | null;
    has_text_count: number | null;
    in_committee_count: number | null;
    fiscal_note_count: number | null;
    legal_note_count: number | null;
    western_total: number | null;
    mus_um_total: number | null;
    starred_count: number | null;
  };

  const categories = getCategories(db, config);
  const water = categories.find((c) => c.id === 'western-mt-water');
  const waterWithTextRow = db
    .prepare(
      `SELECT COUNT(*) as c FROM bill_categories bc
       JOIN bills b ON b.id = bc.bill_id
       WHERE bc.category_id = 'western-mt-water' AND b.has_text = 1`,
    )
    .get() as { c: number };

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const changes24hCount = (
    db.prepare('SELECT COUNT(*) as c FROM bill_changes WHERE detected_at >= ?').get(since24h) as { c: number }
  ).c;

  const allSubjects = getSubjects(db);
  const topSubjects = allSubjects.filter((s) => s.total > 0).slice(0, 15);

  const stageRows = db
    .prepare(
      `SELECT COALESCE(latest_progress_category, 'Unassigned') as stage, COUNT(*) as count
       FROM bills
       GROUP BY stage
       ORDER BY count DESC`,
    )
    .all() as Array<{ stage: string; count: number }>;

  const chamberPartyRows = db
    .prepare(
      `SELECT
         COALESCE(l.chamber, 'Unknown') as chamber,
         COALESCE(l.party_code, 'Other') as party,
         COUNT(*) as count
       FROM bills b
       LEFT JOIN legislators l
         ON l.id = COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END)
       GROUP BY chamber, party
       ORDER BY chamber ASC, count DESC`,
    )
    .all() as Array<{ chamber: string; party: string; count: number }>;

  const recentChanges = getChanges(db, { window: '24h', limit: 10 }).items;

  const totalBills = Number(billTotals.total ?? 0);
  const introducedCount = Number(billTotals.introduced_count ?? 0);

  return {
    session: sessionRow
      ? {
          id: Number(sessionRow.id),
          ordinals: String(sessionRow.ordinals),
          legislatureOrdinal: String(sessionRow.legislature_ordinal),
          type: String(sessionRow.type),
          startDate: sessionRow.start_date ?? null,
        }
      : null,
    latestSync: mapSyncRunRow(latestSyncRow),
    kpis: {
      totalBills,
      introducedCount,
      draftCount: totalBills - introducedCount,
      hasTextCount: Number(billTotals.has_text_count ?? 0),
      inCommitteeCount: Number(billTotals.in_committee_count ?? 0),
      fiscalNoteCount: Number(billTotals.fiscal_note_count ?? 0),
      legalNoteCount: Number(billTotals.legal_note_count ?? 0),
      westernMtWaterCount: water?.total ?? 0,
      westernMtWaterRegionalCount: water?.westernMtSignal ?? 0,
      westernMtWaterWithTextCount: Number(waterWithTextRow.c ?? 0),
      westernMtSignalTotal: Number(billTotals.western_total ?? 0),
      musUmCount: Number(billTotals.mus_um_total ?? 0),
      starredCount: Number(billTotals.starred_count ?? 0),
      changesLast24h: Number(changes24hCount ?? 0),
    },
    categories,
    topSubjects,
    stageBreakdown: stageRows.map((r) => ({ stage: String(r.stage), count: Number(r.count) })),
    chamberPartyBreakdown: chamberPartyRows.map((r) => ({
      chamber: String(r.chamber),
      party: String(r.party),
      count: Number(r.count),
    })),
    recentChanges,
  };
}

function hydrateBillRows(
  db: DatabaseSync,
  rows: Array<Record<string, unknown>>,
  config: CategoriesConfig,
): BillListItem[] {
  if (rows.length === 0) return [];
  const billIds = rows.map((r) => Number(r.id));
  const placeholders = billIds.map(() => '?').join(',');

  const subjRows = db
    .prepare(
      `SELECT bill_id, subject_code_id, code, description
       FROM bill_subjects
       WHERE bill_id IN (${placeholders})
       ORDER BY description ASC`,
    )
    .all(...billIds) as Array<{
    bill_id: number;
    subject_code_id: number;
    code: string;
    description: string;
  }>;
  const subjectsByBill = new Map<number, SubjectRef[]>();
  for (const s of subjRows) {
    let arr = subjectsByBill.get(s.bill_id);
    if (!arr) {
      arr = [];
      subjectsByBill.set(s.bill_id, arr);
    }
    arr.push({ id: Number(s.subject_code_id), code: s.code, description: s.description });
  }

  const catMeta = new Map(config.categories.map((c) => [c.id, { name: c.name, color: c.color }]));
  const catRows = db
    .prepare(
      `SELECT bill_id, category_id, tier, score, reasons_json
       FROM bill_categories
       WHERE bill_id IN (${placeholders})
       ORDER BY score DESC`,
    )
    .all(...billIds) as Array<{
    bill_id: number;
    category_id: string;
    tier: CategoryTier;
    score: number;
    reasons_json: string;
  }>;
  const catsByBill = new Map<number, CategoryMatchSummary[]>();
  for (const c of catRows) {
    let arr = catsByBill.get(c.bill_id);
    if (!arr) {
      arr = [];
      catsByBill.set(c.bill_id, arr);
    }
    const meta = catMeta.get(c.category_id);
    arr.push({
      categoryId: c.category_id,
      categoryName: meta?.name ?? c.category_id,
      color: meta?.color ?? '#0284c7',
      tier: c.tier,
      score: Number(c.score),
      reasons: safeJsonArray<string>(c.reasons_json),
    });
  }

  return rows.map((r) => {
    const id = Number(r.id);
    return {
      id,
      sessionId: Number(r.session_id),
      draftNumber: String(r.draft_number),
      billTypeCode: r.bill_type_code ? String(r.bill_type_code) : null,
      billNumber: r.bill_number != null ? Number(r.bill_number) : null,
      displayNumber: String(r.display_number),
      shortTitle: String(r.short_title),
      description: r.description ? String(r.description) : null,
      draftDate: r.draft_date ? String(r.draft_date) : null,
      isIntroduced: Boolean(r.is_introduced),
      fiscalNote: Boolean(r.fiscal_note),
      legalNote: Boolean(r.legal_note),
      enrolled: Boolean(r.enrolled),
      latestStatusCode: r.latest_status_code ? String(r.latest_status_code) : null,
      latestStatusName: r.latest_status_name ? String(r.latest_status_name) : null,
      latestStatusDate: r.latest_status_date ? String(r.latest_status_date) : null,
      latestProgressCategory: r.latest_progress_category ? String(r.latest_progress_category) : null,
      latestCommitteeId: r.latest_committee_id != null ? Number(r.latest_committee_id) : null,
      latestCommitteeName: r.committee_name ? String(r.committee_name) : null,
      sponsorId: r.effective_sponsor_id != null ? Number(r.effective_sponsor_id) : null,
      sponsorName: r.sponsor_name ? String(r.sponsor_name) : null,
      sponsorParty: r.sponsor_party ? String(r.sponsor_party) : null,
      sponsorChamber: r.sponsor_chamber ? String(r.sponsor_chamber) : null,
      sponsorDistrict: formatDistrictLabel(
        r.sponsor_district_chamber ? String(r.sponsor_district_chamber) : null,
        r.sponsor_district_number != null ? Number(r.sponsor_district_number) : null,
      ),
      carrierId: r.carrier_id != null ? Number(r.carrier_id) : null,
      carrierName: r.carrier_name ? String(r.carrier_name) : null,
      isWesternMtSignal: Boolean(r.is_western_mt_signal),
      westernMtReasons: safeJsonArray<string>(r.western_mt_reasons_json),
      isMusUmSignal: Boolean(r.is_mus_um_signal),
      musUmReasons: safeJsonArray<string>(r.mus_um_reasons_json),
      hasText: Boolean(r.has_text),
      textFileName: r.text_file_name ? String(r.text_file_name) : null,
      textDocDate: r.text_doc_date ? String(r.text_doc_date) : null,
      hasLocalText: Boolean(r.has_local_text),
      officialUrl: String(r.official_url),
      starred: Boolean(r.starred),
      notes: r.notes ? String(r.notes) : '',
      subjects: subjectsByBill.get(id) ?? [],
      categories: catsByBill.get(id) ?? [],
      matchedTier: r.matched_tier ? (String(r.matched_tier) as CategoryTier) : null,
      matchedScore: r.matched_score != null ? Number(r.matched_score) : null,
      updatedAt: String(r.updated_at),
    };
  });
}

export function queryBills(
  db: DatabaseSync,
  filters: BillFilters = {},
  config: CategoriesConfig = loadCategoriesConfig(),
): BillsResponse {
  const conditions: string[] = [];
  const params: SQLInputValue[] = [];

  if (filters.changedWindow) {
    if (filters.changedWindow === '24h') {
      conditions.push('EXISTS (SELECT 1 FROM bill_changes ch WHERE ch.bill_id = b.id AND ch.detected_at >= ?)');
      params.push(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    } else if (filters.changedWindow === '7d') {
      conditions.push('EXISTS (SELECT 1 FROM bill_changes ch WHERE ch.bill_id = b.id AND ch.detected_at >= ?)');
      params.push(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString());
    } else if (filters.changedWindow.startsWith('sync:')) {
      const runId = Number(filters.changedWindow.slice(5));
      if (Number.isInteger(runId) && runId > 0) {
        conditions.push('EXISTS (SELECT 1 FROM bill_changes ch WHERE ch.bill_id = b.id AND ch.sync_run_id = ?)');
        params.push(runId);
      }
    }
  }

  let catJoin = '';
  let selectMatched = ', NULL as matched_tier, NULL as matched_score';
  if (filters.category) {
    catJoin = 'INNER JOIN bill_categories bc_filter ON bc_filter.bill_id = b.id AND bc_filter.category_id = ?';
    params.unshift(filters.category);
    selectMatched = ', bc_filter.tier as matched_tier, bc_filter.score as matched_score';
    if (filters.tier) {
      conditions.push('bc_filter.tier = ?');
      params.push(filters.tier);
    }
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT
         b.*,
         COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END) as effective_sponsor_id,
         l.display_name as sponsor_name,
         l.party_code as sponsor_party,
         l.chamber as sponsor_chamber,
         l.district_chamber as sponsor_district_chamber,
         l.district_number as sponsor_district_number,
         cl.display_name as carrier_name,
         cm.name as committee_name,
         ls.status_code as latest_status_code,
         COALESCE(ov.starred, 0) as starred,
         COALESCE(ov.notes, '') as notes,
         CASE WHEN bt.bill_id IS NOT NULL THEN 1 ELSE 0 END as has_local_text
         ${selectMatched}
       FROM bills b
       ${catJoin}
       LEFT JOIN legislators l ON l.id = COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END)
       LEFT JOIN legislators cl ON cl.id = b.carrier_id
       LEFT JOIN committees cm ON cm.id = b.latest_committee_id
       LEFT JOIN bill_statuses ls ON ls.id = b.latest_status_id
       LEFT JOIN bill_overrides ov ON ov.bill_id = b.id
       LEFT JOIN bill_texts bt ON bt.bill_id = b.id
       ${whereSql}`,
    )
    .all(...params) as Array<Record<string, unknown>>;

  const hydrated = hydrateBillRows(db, rows, config);

  const needsStatusHistory = Boolean(
    filters.includeFacets ||
      (filters.statuses && filters.statuses.length > 0) ||
      (filters.committeeIds && filters.committeeIds.length > 0) ||
      filters.statusDateFrom ||
      filters.statusDateTo,
  );
  let statusHistoryByBill: Map<number, CompactStatusTuple[]> | undefined;
  if (needsStatusHistory && hydrated.length > 0) {
    statusHistoryByBill = new Map();
    const stRows = db
      .prepare(
        `SELECT bill_id, status_name, progress_category, standing_committee_id, SUBSTR(timestamp, 1, 10) as ymd
         FROM bill_statuses`,
      )
      .all() as Array<{
      bill_id: number;
      status_name: string | null;
      progress_category: string | null;
      standing_committee_id: number | null;
      ymd: string | null;
    }>;
    for (const s of stRows) {
      let arr = statusHistoryByBill.get(s.bill_id);
      if (!arr) {
        arr = [];
        statusHistoryByBill.set(s.bill_id, arr);
      }
      arr.push([
        s.status_name ?? null,
        s.progress_category ?? null,
        s.standing_committee_id != null ? Number(s.standing_committee_id) : null,
        s.ymd ?? null,
      ]);
    }
  }

  const scope = filters.searchScope ?? 'all';
  const needsText = Boolean(
    filters.q && filters.q.trim().length > 0 && (scope === 'all' || scope === 'text'),
  );
  let billTextByBill: Map<number, string> | undefined;
  if (needsText && hydrated.length > 0) {
    billTextByBill = new Map();
    const textRows = db
      .prepare('SELECT bill_id, text_content FROM bill_texts')
      .all() as Array<{ bill_id: number; text_content: string }>;
    for (const t of textRows) {
      billTextByBill.set(Number(t.bill_id), String(t.text_content));
    }
  }

  return filterAndFacetBills(hydrated, filters, {
    statusHistoryByBill,
    billTextByBill,
  });
}

export function getBillDetail(
  db: DatabaseSync,
  billId: number,
  config: CategoriesConfig = loadCategoriesConfig(),
): BillDetail | null {
  const row = db
    .prepare(
      `SELECT
         b.*,
         COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END) as effective_sponsor_id,
         l.display_name as sponsor_name,
         l.party_code as sponsor_party,
         l.chamber as sponsor_chamber,
         l.district_chamber as sponsor_district_chamber,
         l.district_number as sponsor_district_number,
         cl.display_name as carrier_name,
         cm.name as committee_name,
         ls.status_code as latest_status_code,
         COALESCE(ov.starred, 0) as starred,
         COALESCE(ov.notes, '') as notes,
         COALESCE(ov.include_categories_json, '[]') as include_categories_json,
         COALESCE(ov.exclude_categories_json, '[]') as exclude_categories_json,
         CASE WHEN bt.bill_id IS NOT NULL THEN 1 ELSE 0 END as has_local_text,
         bt.text_content as text_content,
         bt.page_count as text_page_count,
         bt.extracted_at as text_extracted_at,
         bt.pdf_path as text_pdf_path
       FROM bills b
       LEFT JOIN legislators l
         ON l.id = COALESCE(b.sponsor_id, CASE WHEN b.requester_type = 'LEGISLATOR' THEN b.requester_id ELSE NULL END)
       LEFT JOIN legislators cl ON cl.id = b.carrier_id
       LEFT JOIN committees cm ON cm.id = b.latest_committee_id
       LEFT JOIN bill_statuses ls ON ls.id = b.latest_status_id
       LEFT JOIN bill_overrides ov ON ov.bill_id = b.id
       LEFT JOIN bill_texts bt ON bt.bill_id = b.id
       WHERE b.id = ?`,
    )
    .get(billId) as Record<string, unknown> | undefined;

  if (!row) return null;

  const base = hydrateBillRows(db, [row], config)[0];

  const statusRows = db
    .prepare(
      `SELECT
         st.id, st.timestamp, st.status_code, st.status_name, st.chamber,
         st.progress_category, st.result, st.vote_id, st.vote_motion, st.hearing_id,
         cm.name as committee_name
       FROM bill_statuses st
       LEFT JOIN committees cm ON cm.id = st.standing_committee_id
       WHERE st.bill_id = ?
       ORDER BY COALESCE(st.timestamp, '') DESC, st.id DESC`,
    )
    .all(billId) as Array<{
    id: number;
    timestamp: string | null;
    status_code: string | null;
    status_name: string | null;
    chamber: string | null;
    progress_category: string | null;
    result: string | null;
    vote_id: number | null;
    vote_motion: string | null;
    hearing_id: number | null;
    committee_name: string | null;
  }>;

  const voteRows = db
    .prepare(
      `SELECT id, bill_status_id, date_time, chamber, sequence, motion, amendment_number,
              yes_count, no_count, other_count, result
       FROM bill_votes
       WHERE bill_id = ?
       ORDER BY COALESCE(date_time, '') DESC, id DESC`,
    )
    .all(billId) as Array<{
    id: number;
    bill_status_id: number | null;
    date_time: string | null;
    chamber: string | null;
    sequence: number | null;
    motion: string | null;
    amendment_number: number | null;
    yes_count: number;
    no_count: number;
    other_count: number;
    result: string | null;
  }>;
  const voteById = new Map(voteRows.map((v) => [Number(v.id), v]));
  const voteByStatusId = new Map(
    voteRows
      .filter((v) => v.bill_status_id != null)
      .map((v) => [Number(v.bill_status_id), v]),
  );

  const amendRows = db
    .prepare(
      `SELECT id, bill_version, number, type, requestor_id, requestor_name, section
       FROM bill_amendments
       WHERE bill_id = ?
       ORDER BY COALESCE(bill_version, 0) DESC, COALESCE(number, 0) ASC, id ASC`,
    )
    .all(billId) as Array<{
    id: number;
    bill_version: number | null;
    number: number | null;
    type: string | null;
    requestor_id: number | null;
    requestor_name: string | null;
    section: string | null;
  }>;

  const docRows = db
    .prepare(
      `SELECT id, file_name, doc_type, doc_date, download_url
       FROM bill_documents
       WHERE bill_id = ?
       ORDER BY COALESCE(doc_date, '') DESC, id DESC`,
    )
    .all(billId) as Array<{
    id: number;
    file_name: string;
    doc_type: string;
    doc_date: string | null;
    download_url: string | null;
  }>;

  const changeRows = db
    .prepare(
      `SELECT id, sync_run_id, bill_id, change_type, summary, old_value, new_value, detected_at
       FROM bill_changes
       WHERE bill_id = ?
       ORDER BY detected_at DESC, id DESC
       LIMIT 30`,
    )
    .all(billId) as Array<{
    id: number;
    sync_run_id: number;
    bill_id: number;
    change_type: ChangeType;
    summary: string;
    old_value: string | null;
    new_value: string | null;
    detected_at: string;
  }>;

  return {
    ...base,
    chapterNumber: row.chapter_number != null ? Number(row.chapter_number) : null,
    deadlineCodeId: row.deadline_code_id != null ? Number(row.deadline_code_id) : null,
    versionNumber: row.version_number != null ? Number(row.version_number) : null,
    preIntroRequired: Boolean(row.preintro_required),
    byRequestOf: safeJsonArray<string>(row.by_request_of_json),
    voteHistoryUrl: base.isIntroduced ? `https://votes.legmt.gov/#/vote-history/${base.id}` : null,
    includeCategories: safeJsonArray<string>(row.include_categories_json),
    excludeCategories: safeJsonArray<string>(row.exclude_categories_json),
    statuses: statusRows.map((s) => {
      const matchedVote =
        (s.vote_id != null ? voteById.get(Number(s.vote_id)) : undefined) ??
        voteByStatusId.get(Number(s.id));
      return {
        id: Number(s.id),
        timestamp: s.timestamp ?? null,
        statusCode: s.status_code ?? null,
        statusName: s.status_name ?? null,
        chamber: s.chamber ?? null,
        progressCategory: s.progress_category ?? null,
        committeeName: s.committee_name ?? null,
        result: s.result ?? null,
        voteId: s.vote_id != null ? Number(s.vote_id) : matchedVote ? Number(matchedVote.id) : null,
        voteMotion: s.vote_motion ?? matchedVote?.motion ?? null,
        hearingId: s.hearing_id != null ? Number(s.hearing_id) : null,
        yesCount: matchedVote ? Number(matchedVote.yes_count) : null,
        noCount: matchedVote ? Number(matchedVote.no_count) : null,
      };
    }),
    votes: voteRows.map((v) => ({
      id: Number(v.id),
      billStatusId: v.bill_status_id != null ? Number(v.bill_status_id) : null,
      dateTime: v.date_time ?? null,
      chamber: v.chamber ?? null,
      sequence: v.sequence != null ? Number(v.sequence) : null,
      motion: v.motion ?? null,
      amendmentNumber: v.amendment_number != null ? Number(v.amendment_number) : null,
      yesCount: Number(v.yes_count ?? 0),
      noCount: Number(v.no_count ?? 0),
      otherCount: Number(v.other_count ?? 0),
      result: v.result ?? null,
    })),
    amendments: amendRows.map((a) => ({
      id: Number(a.id),
      billVersion: a.bill_version != null ? Number(a.bill_version) : null,
      number: a.number != null ? Number(a.number) : null,
      type: a.type ?? null,
      requestorId: a.requestor_id != null ? Number(a.requestor_id) : null,
      requestorName: a.requestor_name ?? null,
      section: a.section ?? null,
    })),
    documents: docRows.map((d) => ({
      id: Number(d.id),
      fileName: String(d.file_name),
      docType: String(d.doc_type),
      docDate: d.doc_date ?? null,
      downloadUrl: d.download_url ?? null,
    })),
    changes: changeRows.map((c) => ({
      id: Number(c.id),
      syncRunId: Number(c.sync_run_id),
      billId: Number(c.bill_id),
      displayNumber: base.displayNumber,
      shortTitle: base.shortTitle,
      changeType: c.change_type,
      summary: c.summary,
      oldValue: c.old_value ?? null,
      newValue: c.new_value ?? null,
      detectedAt: c.detected_at,
      isWesternMtSignal: base.isWesternMtSignal,
      isMusUmSignal: base.isMusUmSignal,
      categories: base.categories.map((cat) => cat.categoryId),
    })),
    textContent: row.text_content ? String(row.text_content) : null,
    textPageCount: row.text_page_count != null ? Number(row.text_page_count) : null,
    textExtractedAt: row.text_extracted_at ? String(row.text_extracted_at) : null,
    localPdfUrl: base.hasText || row.text_pdf_path ? `/api/bills/${billId}/pdf` : null,
    textDownloadUrl: row.text_download_url ? String(row.text_download_url) : null,
  };
}

export function upsertBillOverride(
  db: DatabaseSync,
  billId: number,
  patch: BillOverridePatch,
  config: CategoriesConfig = loadCategoriesConfig(),
): BillDetail | null {
  const exists = db.prepare('SELECT id FROM bills WHERE id = ?').get(billId);
  if (!exists) return null;

  withTransaction(db, () => {
    const current = db
      .prepare('SELECT starred, notes, include_categories_json, exclude_categories_json FROM bill_overrides WHERE bill_id = ?')
      .get(billId) as
      | {
          starred: number;
          notes: string;
          include_categories_json: string;
          exclude_categories_json: string;
        }
      | undefined;

    const starred = patch.starred !== undefined ? (patch.starred ? 1 : 0) : (current?.starred ?? 0);
    const notes = patch.notes !== undefined ? patch.notes : (current?.notes ?? '');
    const prevInclude = safeJsonArray<string>(current?.include_categories_json);
    const prevExclude = safeJsonArray<string>(current?.exclude_categories_json);
    const hasNewInclude = patch.includeCategories !== undefined;
    const hasNewExclude = patch.excludeCategories !== undefined;

    let cleanInclude = hasNewInclude ? [...new Set(patch.includeCategories)] : prevInclude;
    let cleanExclude = hasNewExclude ? [...new Set(patch.excludeCategories)] : prevExclude;

    // Explicit patch values take precedence over pre-existing opposite overrides
    if (hasNewInclude && !hasNewExclude) {
      cleanExclude = cleanExclude.filter((c) => !cleanInclude.includes(c));
    } else if (hasNewExclude && !hasNewInclude) {
      cleanInclude = cleanInclude.filter((c) => !cleanExclude.includes(c));
    } else {
      cleanInclude = cleanInclude.filter((c) => !cleanExclude.includes(c));
    }

    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO bill_overrides (bill_id, starred, notes, include_categories_json, exclude_categories_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(bill_id) DO UPDATE SET
         starred = excluded.starred,
         notes = excluded.notes,
         include_categories_json = excluded.include_categories_json,
         exclude_categories_json = excluded.exclude_categories_json,
         updated_at = excluded.updated_at`,
    ).run(billId, starred, notes, JSON.stringify(cleanInclude), JSON.stringify(cleanExclude), nowIso);

    if (patch.includeCategories !== undefined || patch.excludeCategories !== undefined) {
      recategorizeSingleBill(db, billId, config);
    }
  });

  return getBillDetail(db, billId, config);
}
