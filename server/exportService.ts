import type { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import type { BillListItem, CategoriesConfig } from '../shared/types.js';
import { getChanges, getOverview, getSubjects, queryBills } from './queryService.js';

const CSV_HEADERS = [
  'Bill / Draft',
  'Draft Number',
  'Short Title',
  'Introduced',
  'Has Drafted Text',
  'Stage',
  'Latest Status',
  'Latest Status Date',
  'Sponsor',
  'Party',
  'District',
  'Western MT Signal',
  'Western MT Reasons',
  'MUS / UM Signal',
  'MUS / UM Reasons',
  'Categories',
  'Match Tier',
  'Match Score',
  'Match Reasons',
  'Official Subjects',
  'Starred',
  'Notes',
  'Official URL',
];

function csvEscape(value: unknown): string {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function billToFlatRow(b: BillListItem): Array<string | number> {
  const categoryNames = b.categories.map((c) => `${c.categoryName} (${c.tier})`).join('; ');
  const allReasons = b.categories.flatMap((c) => c.reasons.map((r) => `[${c.categoryName}] ${r}`)).join('; ');
  const subjects = b.subjects.map((s) => `${s.description} (${s.code})`).join('; ');
  return [
    b.displayNumber,
    b.draftNumber,
    b.shortTitle,
    b.isIntroduced ? 'Yes' : 'No',
    b.hasText ? 'Yes' : 'No',
    b.latestProgressCategory ?? 'Unassigned',
    b.latestStatusName ?? '',
    b.latestStatusDate ? b.latestStatusDate.slice(0, 10) : '',
    b.sponsorName ?? '',
    b.sponsorParty ?? '',
    b.sponsorDistrict ?? '',
    b.isWesternMtSignal ? 'Yes' : 'No',
    b.westernMtReasons.join('; '),
    b.isMusUmSignal ? 'Yes' : 'No',
    b.musUmReasons.join('; '),
    categoryNames,
    b.matchedTier ?? b.categories[0]?.tier ?? '',
    b.matchedScore ?? b.categories[0]?.score ?? '',
    allReasons,
    subjects,
    b.starred ? 'Yes' : 'No',
    b.notes ?? '',
    b.officialUrl,
  ];
}

export function generateCsv(rows: BillListItem[]): string {
  const lines = [CSV_HEADERS.map(csvEscape).join(',')];
  for (const b of rows) {
    lines.push(billToFlatRow(b).map(csvEscape).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function generateJson(rows: BillListItem[], meta: Record<string, unknown> = {}): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: rows.length,
      ...meta,
      bills: rows,
    },
    null,
    2,
  );
}

function styleHeaderRow(ws: ExcelJS.Worksheet): void {
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  header.alignment = { vertical: 'middle', horizontal: 'left' };
  header.height = 22;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (ws.columnCount > 0) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: ws.columnCount },
    };
  }
}

function sanitizeWorksheetName(name: string): string {
  const cleaned = name.replace(/[*?:\\/\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Legislation').slice(0, 31);
}

function addBillsWorksheet(wb: ExcelJS.Workbook, sheetName: string, rows: BillListItem[]): void {
  const ws = wb.addWorksheet(sanitizeWorksheetName(sheetName));
  ws.columns = [
    { header: 'Bill / Draft', key: 'displayNumber', width: 14 },
    { header: 'Draft #', key: 'draftNumber', width: 12 },
    { header: 'Short Title', key: 'shortTitle', width: 52 },
    { header: 'Introduced', key: 'introduced', width: 11 },
    { header: 'Has Text', key: 'hasText', width: 10 },
    { header: 'Stage', key: 'stage', width: 26 },
    { header: 'Latest Status', key: 'latestStatus', width: 30 },
    { header: 'Status Date', key: 'statusDate', width: 13 },
    { header: 'Sponsor', key: 'sponsor', width: 22 },
    { header: 'Party', key: 'party', width: 8 },
    { header: 'District', key: 'district', width: 10 },
    { header: 'W. MT Signal', key: 'westernMt', width: 13 },
    { header: 'W. MT Reasons', key: 'westernMtReasons', width: 30 },
    { header: 'MUS / UM', key: 'musUm', width: 11 },
    { header: 'MUS / UM Reasons', key: 'musUmReasons', width: 30 },
    { header: 'Collections', key: 'categories', width: 34 },
    { header: 'Tier', key: 'tier', width: 10 },
    { header: 'Score', key: 'score', width: 9 },
    { header: 'Match Reasons', key: 'reasons', width: 42 },
    { header: 'Official Subjects', key: 'subjects', width: 34 },
    { header: 'Starred', key: 'starred', width: 9 },
    { header: 'Notes', key: 'notes', width: 30 },
    { header: 'Official URL', key: 'officialUrl', width: 42 },
  ];

  styleHeaderRow(ws);

  for (const b of rows) {
    const flat = billToFlatRow(b);
    const added = ws.addRow({
      displayNumber: { text: b.displayNumber, hyperlink: b.officialUrl },
      draftNumber: flat[1],
      shortTitle: flat[2],
      introduced: flat[3],
      hasText: flat[4],
      stage: flat[5],
      latestStatus: flat[6],
      statusDate: flat[7],
      sponsor: flat[8],
      party: flat[9],
      district: flat[10],
      westernMt: flat[11],
      westernMtReasons: flat[12],
      musUm: flat[13],
      musUmReasons: flat[14],
      categories: flat[15],
      tier: flat[16],
      score: flat[17],
      reasons: flat[18],
      subjects: flat[19],
      starred: flat[20],
      notes: flat[21],
      officialUrl: { text: b.officialUrl, hyperlink: b.officialUrl },
    });
    added.getCell(1).font = { color: { argb: 'FF0284C7' }, underline: true };
    added.getCell(23).font = { color: { argb: 'FF0284C7' }, underline: true };
  }
}

export async function generateFilteredXlsx(
  rows: BillListItem[],
  sheetTitle: string = 'Filtered Legislation',
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'mtlegtracker';
  wb.created = new Date();
  addBillsWorksheet(wb, sheetTitle, rows);
  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

export async function generateFullWorkbookXlsx(
  db: DatabaseSync,
  config: CategoriesConfig,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'mtlegtracker';
  wb.created = new Date();

  const overview = getOverview(db, config);

  // Sheet 1: Summary
  const summaryWs = wb.addWorksheet('Summary');
  summaryWs.columns = [
    { header: 'Metric / Collection', key: 'label', width: 36 },
    { header: 'Total Bills', key: 'total', width: 14 },
    { header: 'Direct', key: 'direct', width: 12 },
    { header: 'Indirect', key: 'indirect', width: 12 },
    { header: 'W. MT Signal', key: 'westernMt', width: 15 },
    { header: 'Starred', key: 'starred', width: 12 },
  ];
  styleHeaderRow(summaryWs);
  summaryWs.addRow({
    label: `Session: ${overview.session ? `${overview.session.legislatureOrdinal}th Legislature (${overview.session.ordinals})` : 'Active Session'}`,
    total: overview.kpis.totalBills,
    direct: '',
    indirect: '',
    westernMt: overview.kpis.westernMtSignalTotal,
    starred: overview.kpis.starredCount,
  });
  summaryWs.addRow({
    label: 'Introduced Bills / LC Drafts',
    total: `${overview.kpis.introducedCount} introduced / ${overview.kpis.draftCount} drafts`,
  });
  summaryWs.addRow({
    label: 'Changes Detected (Last 24h)',
    total: overview.kpis.changesLast24h,
  });
  summaryWs.addRow({});
  for (const cat of overview.categories) {
    summaryWs.addRow({
      label: cat.name,
      total: cat.total,
      direct: cat.direct,
      indirect: cat.indirect,
      westernMt: cat.westernMtSignal,
      starred: cat.starred,
    });
  }

  // Sheet 2: Western MT Water
  const waterBills = queryBills(
    db,
    { category: 'western-mt-water', sortBy: 'score', sortDir: 'desc', page: 1, pageSize: 10000 },
    config,
  ).items;
  addBillsWorksheet(wb, 'Western MT Water', waterBills);

  // Sheet 3: MUS & Univ. of Montana
  const musBills = queryBills(
    db,
    { musUmOnly: true, sortBy: 'number', sortDir: 'asc', page: 1, pageSize: 10000 },
    config,
  ).items;
  addBillsWorksheet(wb, 'MUS & Univ. of Montana', musBills);

  // Sheet 4: All Categorized
  const allBills = queryBills(db, { sortBy: 'number', sortDir: 'asc', page: 1, pageSize: 10000 }, config).items;
  const categorizedBills = allBills.filter((b) => b.categories.length > 0);
  addBillsWorksheet(wb, 'All Categorized', categorizedBills);

  // Sheet 4: Official Topics Summary (all 156 subjects)
  const topicsWs = wb.addWorksheet('Official Topics Summary');
  topicsWs.columns = [
    { header: 'Code', key: 'code', width: 10 },
    { header: 'Official Topic', key: 'description', width: 44 },
    { header: 'Total Bills', key: 'total', width: 14 },
    { header: 'Introduced', key: 'introduced', width: 13 },
    { header: 'W. MT Signal', key: 'westernMt', width: 15 },
    { header: 'Starred', key: 'starred', width: 11 },
  ];
  styleHeaderRow(topicsWs);
  for (const subj of getSubjects(db)) {
    topicsWs.addRow({
      code: subj.code,
      description: subj.description,
      total: subj.total,
      introduced: subj.introduced,
      westernMt: subj.westernMtSignal,
      starred: subj.starred,
    });
  }

  // Sheet 5: Recent Changes (24h)
  const changesWs = wb.addWorksheet('Recent Changes (24h)');
  changesWs.columns = [
    { header: 'Detected At', key: 'detectedAt', width: 22 },
    { header: 'Bill / Draft', key: 'displayNumber', width: 14 },
    { header: 'Change Type', key: 'changeType', width: 20 },
    { header: 'Short Title', key: 'shortTitle', width: 46 },
    { header: 'Summary', key: 'summary', width: 42 },
    { header: 'Previous', key: 'oldValue', width: 26 },
    { header: 'New', key: 'newValue', width: 26 },
    { header: 'W. MT Signal', key: 'westernMt', width: 13 },
  ];
  styleHeaderRow(changesWs);
  const recent = getChanges(db, { window: '24h', limit: 1000 }).items;
  for (const ch of recent) {
    changesWs.addRow({
      detectedAt: ch.detectedAt,
      displayNumber: ch.displayNumber,
      changeType: ch.changeType,
      shortTitle: ch.shortTitle,
      summary: ch.summary,
      oldValue: ch.oldValue ?? '',
      newValue: ch.newValue ?? '',
      westernMt: ch.isWesternMtSignal ? 'Yes' : 'No',
    });
  }

  // Sheet 6: All Legislation
  addBillsWorksheet(wb, 'All Legislation', allBills);

  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}
