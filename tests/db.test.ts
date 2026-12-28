import { describe, it, expect } from 'vitest';
import { openDatabase, withTransaction, markInterruptedSyncRuns } from '../server/db.js';

describe('openDatabase', () => {
  it('creates all 11 spec tables idempotently', () => {
    const db = openDatabase(':memory:');
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const names = tables.map((t) => t.name);
    for (const expected of [
      'sessions',
      'legislators',
      'committees',
      'subject_codes',
      'bills',
      'bill_subjects',
      'bill_statuses',
      'bill_categories',
      'bill_overrides',
      'bill_texts',
      'sync_runs',
      'bill_changes',
    ]) {
      expect(names).toContain(expected);
    }
    db.close();
  });

  it('rolls back withTransaction on error', () => {
    const db = openDatabase(':memory:');
    expect(() =>
      withTransaction(db, () => {
        db.prepare("INSERT INTO subject_codes (id, code, description) VALUES (1, 'WAT', 'Water')").run();
        throw new Error('boom');
      }),
    ).toThrow('boom');
    const row = db.prepare('SELECT COUNT(*) as c FROM subject_codes').get() as { c: number };
    expect(row.c).toBe(0);
    db.close();
  });

  it('marks orphaned running sync_runs as failed on startup cleanup', () => {
    const db = openDatabase(':memory:');
    db.prepare(
      `INSERT INTO sync_runs (session_id, started_at, status) VALUES (3, '2026-12-23T10:00:00Z', 'running')`,
    ).run();
    const cleaned = markInterruptedSyncRuns(db);
    expect(cleaned).toBe(1);
    const run = db.prepare('SELECT status, error_message, completed_at FROM sync_runs WHERE id = 1').get() as {
      status: string;
      error_message: string;
      completed_at: string | null;
    };
    expect(run.status).toBe('failed');
    expect(run.error_message).toMatch(/interrupted/i);
    expect(run.completed_at).not.toBeNull();
    db.close();
  });

  it('migrates an existing bills table missing is_mus_um_signal columns without losing rows', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { DatabaseSync } = await import('node:sqlite');
    const tmpDb = path.join(os.tmpdir(), `mtleg-migrate-${Date.now()}.db`);

    try {
      const legacy = new DatabaseSync(tmpDb);
      legacy.exec(`
        CREATE TABLE bills (
          id INTEGER PRIMARY KEY,
          session_id INTEGER NOT NULL,
          draft_number TEXT NOT NULL,
          display_number TEXT NOT NULL,
          short_title TEXT NOT NULL,
          sponsor_id INTEGER,
          requester_id INTEGER,
          latest_progress_category TEXT,
          is_introduced INTEGER NOT NULL DEFAULT 0,
          official_url TEXT NOT NULL,
          is_western_mt_signal INTEGER NOT NULL DEFAULT 0,
          western_mt_reasons_json TEXT NOT NULL DEFAULT '[]',
          raw_hash TEXT NOT NULL,
          first_seen_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO bills (id, session_id, draft_number, display_number, short_title, is_introduced, official_url, raw_hash, first_seen_at, updated_at)
        VALUES
          (1, 3, 'LC0724', 'LC0724', 'Define historical colors at university of Montana', 0, 'https://bills.legmt.gov/#/laws/bill/3/LC0724', 'h1', '2026-12-23', '2026-12-23'),
          (2, 3, 'LC0037', 'HB 12', 'Revise river access', 1, 'https://bills.legmt.gov/#/laws/bill/3/HB0012', 'h2', '2026-12-23', '2026-12-23');
      `);
      legacy.close();

      const migrated = openDatabase(tmpDb);
      const row1 = migrated
        .prepare('SELECT id, is_mus_um_signal, mus_um_reasons_json, official_url FROM bills WHERE id = 1')
        .get() as { id: number; is_mus_um_signal: number; mus_um_reasons_json: string; official_url: string };
      expect(row1).toEqual({
        id: 1,
        is_mus_um_signal: 0,
        mus_um_reasons_json: '[]',
        official_url: 'https://bills.legmt.gov/#/lc/bill/3/LC0724',
      });
      const row2 = migrated.prepare('SELECT official_url FROM bills WHERE id = 2').get() as { official_url: string };
      expect(row2.official_url).toBe('https://bills.legmt.gov/#/laws/bill/3/LC0037?open_tab=sum');
      migrated.close();
    } finally {
      for (const suffix of ['', '-wal', '-shm']) {
        if (fs.existsSync(tmpDb + suffix)) fs.unlinkSync(tmpDb + suffix);
      }
    }
  });
});
