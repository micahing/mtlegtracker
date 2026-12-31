import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CustomBillList, SavedFilterPreset } from '../shared/types.js';
import { withTransaction } from './db.js';

export function listSavedFilters(db: DatabaseSync): SavedFilterPreset[] {
  const rows = db
    .prepare('SELECT id, name, payload_json, created_at FROM saved_filters ORDER BY created_at DESC')
    .all() as Array<{ id: string; name: string; payload_json: string; created_at: string }>;
  return rows.map((r) => {
    let filters: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(r.payload_json);
      if (parsed && typeof parsed === 'object') filters = parsed as Record<string, unknown>;
    } catch {
      filters = {};
    }
    return {
      id: String(r.id),
      name: String(r.name),
      filters,
      createdAt: String(r.created_at),
    };
  });
}

export function createSavedFilter(
  db: DatabaseSync,
  name: string,
  filters: Record<string, unknown>,
): SavedFilterPreset {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Saved filter name is required');
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare('INSERT INTO saved_filters (id, name, payload_json, created_at) VALUES (?, ?, ?, ?)').run(
    id,
    cleanName,
    JSON.stringify(filters ?? {}),
    createdAt,
  );
  return { id, name: cleanName, filters: filters ?? {}, createdAt };
}

export function deleteSavedFilter(db: DatabaseSync, id: string): boolean {
  const res = db.prepare('DELETE FROM saved_filters WHERE id = ?').run(id);
  return Number(res.changes ?? 0) > 0;
}

function hydrateCustomLists(
  db: DatabaseSync,
  rows: Array<{ id: string; name: string; description: string; created_at: string; updated_at: string }>,
): CustomBillList[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const billRows = db
    .prepare(
      `SELECT list_id, bill_id FROM custom_list_bills WHERE list_id IN (${ph}) ORDER BY added_at ASC, bill_id ASC`,
    )
    .all(...ids) as Array<{ list_id: string; bill_id: number }>;

  const billsByList = new Map<string, number[]>();
  for (const br of billRows) {
    let arr = billsByList.get(br.list_id);
    if (!arr) {
      arr = [];
      billsByList.set(br.list_id, arr);
    }
    arr.push(Number(br.bill_id));
  }

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    billIds: billsByList.get(r.id) ?? [],
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function listCustomLists(db: DatabaseSync): CustomBillList[] {
  const rows = db
    .prepare('SELECT id, name, description, created_at, updated_at FROM custom_lists ORDER BY updated_at DESC, name ASC')
    .all() as Array<{ id: string; name: string; description: string; created_at: string; updated_at: string }>;
  return hydrateCustomLists(db, rows);
}

export function getCustomList(db: DatabaseSync, id: string): CustomBillList | null {
  const row = db
    .prepare('SELECT id, name, description, created_at, updated_at FROM custom_lists WHERE id = ?')
    .get(id) as
    | { id: string; name: string; description: string; created_at: string; updated_at: string }
    | undefined;
  if (!row) return null;
  return hydrateCustomLists(db, [row])[0];
}

export function createCustomList(
  db: DatabaseSync,
  name: string,
  description = '',
): CustomBillList {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('List name is required');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO custom_lists (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, cleanName, description.trim(), now, now);
  return {
    id,
    name: cleanName,
    description: description.trim(),
    billIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function renameCustomList(
  db: DatabaseSync,
  id: string,
  name: string,
  description?: string,
): CustomBillList | null {
  const existing = getCustomList(db, id);
  if (!existing) return null;
  const cleanName = name.trim();
  if (!cleanName) throw new Error('List name is required');
  const now = new Date().toISOString();
  db.prepare('UPDATE custom_lists SET name = ?, description = ?, updated_at = ? WHERE id = ?').run(
    cleanName,
    description !== undefined ? description.trim() : existing.description,
    now,
    id,
  );
  return getCustomList(db, id);
}

export function deleteCustomList(db: DatabaseSync, id: string): boolean {
  return withTransaction(db, () => {
    db.prepare('DELETE FROM custom_list_bills WHERE list_id = ?').run(id);
    const res = db.prepare('DELETE FROM custom_lists WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  });
}

export function addBillToCustomList(
  db: DatabaseSync,
  listId: string,
  billId: number,
): CustomBillList | null {
  const existing = getCustomList(db, listId);
  if (!existing) return null;
  const now = new Date().toISOString();
  withTransaction(db, () => {
    db.prepare(
      'INSERT OR IGNORE INTO custom_list_bills (list_id, bill_id, added_at) VALUES (?, ?, ?)',
    ).run(listId, billId, now);
    db.prepare('UPDATE custom_lists SET updated_at = ? WHERE id = ?').run(now, listId);
  });
  return getCustomList(db, listId);
}

export function removeBillFromCustomList(
  db: DatabaseSync,
  listId: string,
  billId: number,
): CustomBillList | null {
  const existing = getCustomList(db, listId);
  if (!existing) return null;
  const now = new Date().toISOString();
  withTransaction(db, () => {
    db.prepare('DELETE FROM custom_list_bills WHERE list_id = ? AND bill_id = ?').run(listId, billId);
    db.prepare('UPDATE custom_lists SET updated_at = ? WHERE id = ?').run(now, listId);
  });
  return getCustomList(db, listId);
}
