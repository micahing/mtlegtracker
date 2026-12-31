import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DB_PATH = process.env.MTLEG_DB_PATH
  ? path.resolve(process.env.MTLEG_DB_PATH)
  : path.resolve(process.cwd(), 'data/mtleg.db');

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY,
  ordinals TEXT NOT NULL,
  legislature_ordinal TEXT NOT NULL,
  type TEXT NOT NULL,
  start_date TEXT,
  sine_die_date TEXT,
  is_active INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS legislators (
  id INTEGER PRIMARY KEY,
  session_id INTEGER NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  chamber TEXT,
  party_code TEXT,
  party_name TEXT,
  district_chamber TEXT,
  district_number INTEGER,
  district_name TEXT,
  is_western_mt INTEGER NOT NULL DEFAULT 0,
  email TEXT
);

CREATE TABLE IF NOT EXISTS committees (
  id INTEGER PRIMARY KEY,
  session_id INTEGER NOT NULL,
  chamber TEXT,
  code TEXT,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subject_codes (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY,
  session_id INTEGER NOT NULL,
  draft_number TEXT NOT NULL,
  bill_type_code TEXT,
  bill_number INTEGER,
  display_number TEXT NOT NULL,
  short_title TEXT NOT NULL,
  description TEXT,
  draft_date TEXT,
  sponsor_id INTEGER,
  requester_id INTEGER,
  requester_type TEXT,
  carrier_id INTEGER,
  latest_status_id INTEGER,
  latest_status_name TEXT,
  latest_status_date TEXT,
  latest_progress_category_id INTEGER,
  latest_progress_category TEXT,
  latest_committee_id INTEGER,
  is_introduced INTEGER NOT NULL DEFAULT 0,
  fiscal_note INTEGER NOT NULL DEFAULT 0,
  legal_note INTEGER NOT NULL DEFAULT 0,
  enrolled INTEGER NOT NULL DEFAULT 0,
  chapter_number INTEGER,
  deadline_code_id INTEGER,
  version_number INTEGER,
  preintro_required INTEGER NOT NULL DEFAULT 0,
  by_request_of_json TEXT NOT NULL DEFAULT '[]',
  official_url TEXT NOT NULL,
  is_western_mt_signal INTEGER NOT NULL DEFAULT 0,
  western_mt_reasons_json TEXT NOT NULL DEFAULT '[]',
  is_mus_um_signal INTEGER NOT NULL DEFAULT 0,
  mus_um_reasons_json TEXT NOT NULL DEFAULT '[]',
  has_text INTEGER NOT NULL DEFAULT 0,
  text_doc_id INTEGER,
  text_file_name TEXT,
  text_doc_date TEXT,
  text_download_url TEXT,
  raw_hash TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bill_subjects (
  bill_id INTEGER NOT NULL,
  subject_code_id INTEGER NOT NULL,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  PRIMARY KEY (bill_id, subject_code_id)
);

CREATE TABLE IF NOT EXISTS bill_statuses (
  id INTEGER PRIMARY KEY,
  bill_id INTEGER NOT NULL,
  timestamp TEXT,
  status_code TEXT,
  status_name TEXT,
  chamber TEXT,
  progress_category_id INTEGER,
  progress_category TEXT,
  standing_committee_id INTEGER,
  result TEXT,
  vote_id INTEGER,
  vote_motion TEXT,
  hearing_id INTEGER
);

CREATE TABLE IF NOT EXISTS bill_votes (
  id INTEGER PRIMARY KEY,
  bill_id INTEGER NOT NULL,
  bill_status_id INTEGER,
  date_time TEXT,
  chamber TEXT,
  sequence INTEGER,
  motion TEXT,
  amendment_number INTEGER,
  yes_count INTEGER NOT NULL DEFAULT 0,
  no_count INTEGER NOT NULL DEFAULT 0,
  other_count INTEGER NOT NULL DEFAULT 0,
  result TEXT
);

CREATE TABLE IF NOT EXISTS bill_amendments (
  id INTEGER PRIMARY KEY,
  bill_id INTEGER NOT NULL,
  bill_version INTEGER,
  number INTEGER,
  type TEXT,
  requestor_id INTEGER,
  requestor_name TEXT,
  section TEXT
);

CREATE TABLE IF NOT EXISTS bill_documents (
  id INTEGER PRIMARY KEY,
  bill_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  doc_date TEXT,
  download_url TEXT
);

CREATE TABLE IF NOT EXISTS bill_categories (
  bill_id INTEGER NOT NULL,
  category_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  reasons_json TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (bill_id, category_id)
);

CREATE TABLE IF NOT EXISTS bill_overrides (
  bill_id INTEGER PRIMARY KEY,
  starred INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  include_categories_json TEXT NOT NULL DEFAULT '[]',
  exclude_categories_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bill_texts (
  bill_id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  doc_date TEXT,
  pdf_path TEXT,
  text_content TEXT NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 0,
  extracted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL,
  is_baseline INTEGER NOT NULL DEFAULT 0,
  bills_fetched INTEGER NOT NULL DEFAULT 0,
  new_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  introduced_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS bill_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_run_id INTEGER NOT NULL,
  bill_id INTEGER NOT NULL,
  change_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  detected_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_filters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_list_bills (
  list_id TEXT NOT NULL,
  bill_id INTEGER NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY (list_id, bill_id)
);

CREATE INDEX IF NOT EXISTS idx_bills_session ON bills(session_id);
CREATE INDEX IF NOT EXISTS idx_bills_western ON bills(is_western_mt_signal);
CREATE INDEX IF NOT EXISTS idx_bills_stage ON bills(latest_progress_category);
CREATE INDEX IF NOT EXISTS idx_bills_sponsor ON bills(sponsor_id);
CREATE INDEX IF NOT EXISTS idx_bills_requester ON bills(requester_id);
CREATE INDEX IF NOT EXISTS idx_bill_subjects_code ON bill_subjects(code);
CREATE INDEX IF NOT EXISTS idx_bill_statuses_bill ON bill_statuses(bill_id);
CREATE INDEX IF NOT EXISTS idx_bill_categories_cat_score ON bill_categories(category_id, score DESC);
CREATE INDEX IF NOT EXISTS idx_bill_changes_detected ON bill_changes(detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_bill_changes_sync_run ON bill_changes(sync_run_id);
CREATE INDEX IF NOT EXISTS idx_bill_changes_bill ON bill_changes(bill_id);
`;

function migrateSchema(db: DatabaseSync): void {
  const billCols = new Set(
    (db.prepare('PRAGMA table_info(bills)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!billCols.has('is_mus_um_signal')) {
    db.exec('ALTER TABLE bills ADD COLUMN is_mus_um_signal INTEGER NOT NULL DEFAULT 0;');
  }
  if (!billCols.has('mus_um_reasons_json')) {
    db.exec("ALTER TABLE bills ADD COLUMN mus_um_reasons_json TEXT NOT NULL DEFAULT '[]';");
  }
  if (!billCols.has('has_text')) {
    db.exec('ALTER TABLE bills ADD COLUMN has_text INTEGER NOT NULL DEFAULT 0;');
  }
  if (!billCols.has('text_doc_id')) {
    db.exec('ALTER TABLE bills ADD COLUMN text_doc_id INTEGER;');
  }
  if (!billCols.has('text_file_name')) {
    db.exec('ALTER TABLE bills ADD COLUMN text_file_name TEXT;');
  }
  if (!billCols.has('text_doc_date')) {
    db.exec('ALTER TABLE bills ADD COLUMN text_doc_date TEXT;');
  }
  if (!billCols.has('text_download_url')) {
    db.exec('ALTER TABLE bills ADD COLUMN text_download_url TEXT;');
  }
  if (!billCols.has('chapter_number')) {
    db.exec('ALTER TABLE bills ADD COLUMN chapter_number INTEGER;');
  }
  if (!billCols.has('deadline_code_id')) {
    db.exec('ALTER TABLE bills ADD COLUMN deadline_code_id INTEGER;');
  }
  if (!billCols.has('version_number')) {
    db.exec('ALTER TABLE bills ADD COLUMN version_number INTEGER;');
  }
  if (!billCols.has('preintro_required')) {
    db.exec('ALTER TABLE bills ADD COLUMN preintro_required INTEGER NOT NULL DEFAULT 0;');
  }
  if (!billCols.has('by_request_of_json')) {
    db.exec("ALTER TABLE bills ADD COLUMN by_request_of_json TEXT NOT NULL DEFAULT '[]';");
  }
  const statusCols = new Set(
    (db.prepare('PRAGMA table_info(bill_statuses)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!statusCols.has('vote_id')) {
    db.exec('ALTER TABLE bill_statuses ADD COLUMN vote_id INTEGER;');
  }
  if (!statusCols.has('vote_motion')) {
    db.exec('ALTER TABLE bill_statuses ADD COLUMN vote_motion TEXT;');
  }
  if (!statusCols.has('hearing_id')) {
    db.exec('ALTER TABLE bill_statuses ADD COLUMN hearing_id INTEGER;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_bills_mus_um ON bills(is_mus_um_signal);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_bills_has_text ON bills(has_text);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_bill_votes_bill ON bill_votes(bill_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_bill_amendments_bill ON bill_amendments(bill_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_bill_documents_bill ON bill_documents(bill_id);');

  // Repair legacy bills.legmt.gov URLs on existing databases:
  // - Unintroduced LC drafts live at /#/lc/bill/{sessionId}/{draftNumber}
  // - Introduced bills live at /#/laws/bill/{sessionId}/{draftNumber}?open_tab=sum
  if (billCols.has('is_introduced') && billCols.has('draft_number')) {
    db.exec(`
      UPDATE bills
      SET official_url = CASE
        WHEN is_introduced = 1
          THEN 'https://bills.legmt.gov/#/laws/bill/' || session_id || '/' || draft_number || '?open_tab=sum'
        ELSE 'https://bills.legmt.gov/#/lc/bill/' || session_id || '/' || draft_number
      END
      WHERE official_url != CASE
        WHEN is_introduced = 1
          THEN 'https://bills.legmt.gov/#/laws/bill/' || session_id || '/' || draft_number || '?open_tab=sum'
        ELSE 'https://bills.legmt.gov/#/lc/bill/' || session_id || '/' || draft_number
      END;
    `);
  }
}

export function openDatabase(dbPath: string = DEFAULT_DB_PATH): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  migrateSchema(db);
  return db;
}

export function markInterruptedSyncRuns(db: DatabaseSync): number {
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE sync_runs
       SET status = 'failed',
           completed_at = COALESCE(completed_at, ?),
           error_message = COALESCE(error_message, 'Interrupted (process exited before completion)')
       WHERE status = 'running'`,
    )
    .run(nowIso);
  return Number(res.changes ?? 0);
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error if transaction already aborted
    }
    throw err;
  }
}
