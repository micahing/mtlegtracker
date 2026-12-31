import type { DatabaseSync } from 'node:sqlite';
import { sanitizeExternalHttpsUrl } from '../shared/searchQuery.js';
import { withTransaction } from './db.js';
import type { MtLegClient, RawBillAmendment, RawBillVote, RawDocument } from './mtlegClient.js';

function classifyDocType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.includes('veto')) return 'Veto Letter';
  if (lower.includes('fiscal') || lower.includes('fn')) return 'Fiscal Note';
  if (lower.includes('legal')) return 'Legal Review';
  if (/^lc\d+/i.test(fileName)) return 'LC Draft';
  return 'Bill Version';
}

function extractDocumentLink(doc: RawDocument): string | null {
  const attr = (doc.attributes ?? []).find((a) => a?.name === 'DocumentLink');
  return sanitizeExternalHttpsUrl(attr?.stringValue ?? null);
}

export async function syncBillExtrasForBill(
  db: DatabaseSync,
  client: MtLegClient,
  billId: number,
): Promise<{ votes: number; amendments: number; documents: number }> {
  const bill = db
    .prepare(
      `SELECT b.id, b.session_id, b.is_introduced, b.bill_type_code, b.bill_number,
              s.legislature_ordinal, s.ordinals as session_ordinal
       FROM bills b
       LEFT JOIN sessions s ON s.id = b.session_id
       WHERE b.id = ?`,
    )
    .get(billId) as
    | {
        id: number;
        session_id: number;
        is_introduced: number;
        bill_type_code: string | null;
        bill_number: number | null;
        legislature_ordinal: string | null;
        session_ordinal: string | null;
      }
    | undefined;

  if (!bill) {
    return { votes: 0, amendments: 0, documents: 0 };
  }

  let rawVotes: RawBillVote[] = [];
  let rawAmendments: RawBillAmendment[] = [];
  let rawDocs: RawDocument[] = [];

  if (typeof client.fetchBillVotes === 'function') {
    try {
      rawVotes = await client.fetchBillVotes(billId);
    } catch {
      rawVotes = [];
    }
  }

  if (typeof client.fetchBillAmendments === 'function') {
    try {
      rawAmendments = await client.fetchBillAmendments(billId);
    } catch {
      rawAmendments = [];
    }
  }

  if (
    bill.is_introduced &&
    bill.bill_type_code &&
    bill.bill_number != null &&
    bill.legislature_ordinal &&
    bill.session_ordinal &&
    typeof client.fetchBillVersionDocuments === 'function'
  ) {
    try {
      rawDocs = await client.fetchBillVersionDocuments(
        bill.legislature_ordinal,
        bill.session_ordinal,
        bill.bill_type_code,
        bill.bill_number,
      );
    } catch {
      rawDocs = [];
    }
  }

  const legRows = db
    .prepare('SELECT id, display_name FROM legislators')
    .all() as Array<{ id: number; display_name: string }>;
  const legMap = new Map(legRows.map((l) => [Number(l.id), String(l.display_name)]));

  withTransaction(db, () => {
    db.prepare('DELETE FROM bill_votes WHERE bill_id = ?').run(billId);
    const insertVote = db.prepare(
      `INSERT INTO bill_votes (
         id, bill_id, bill_status_id, date_time, chamber, sequence, motion,
         amendment_number, yes_count, no_count, other_count, result
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const v of rawVotes) {
      if (v?.id == null) continue;
      let yesCount = 0;
      let noCount = 0;
      let otherCount = 0;
      for (const lv of v.legislatorVotes ?? []) {
        const vt = (lv?.voteType ?? '').toUpperCase();
        if (vt === 'YES' || vt === 'YEA' || vt === 'AYE') yesCount++;
        else if (vt === 'NO' || vt === 'NAY') noCount++;
        else if (vt) otherCount++;
      }
      insertVote.run(
        v.id,
        billId,
        v.billStatus?.id ?? null,
        v.dateTime ?? null,
        v.systemId?.chamber ?? null,
        v.systemId?.sequence ?? null,
        v.motion ?? null,
        v.amendmentNumber ?? null,
        yesCount,
        noCount,
        otherCount,
        v.billStatus?.result ?? null,
      );
    }

    db.prepare('DELETE FROM bill_amendments WHERE bill_id = ?').run(billId);
    const insertAmend = db.prepare(
      `INSERT INTO bill_amendments (
         id, bill_id, bill_version, number, type, requestor_id, requestor_name, section
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const a of rawAmendments) {
      if (a?.id == null) continue;
      const reqId = a.requestorId ?? null;
      const reqName = reqId != null ? legMap.get(reqId) ?? null : null;
      insertAmend.run(
        a.id,
        billId,
        a.billVersion ?? null,
        a.number ?? null,
        a.type ?? null,
        reqId,
        reqName,
        a.section ?? null,
      );
    }

    db.prepare('DELETE FROM bill_documents WHERE bill_id = ?').run(billId);
    const insertDoc = db.prepare(
      `INSERT INTO bill_documents (id, bill_id, file_name, doc_type, doc_date, download_url)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const d of rawDocs) {
      if (d?.id == null || !d.fileName) continue;
      insertDoc.run(
        d.id,
        billId,
        d.fileName,
        classifyDocType(d.fileName),
        d.date ?? d.creation ?? null,
        extractDocumentLink(d),
      );
    }
  });

  return {
    votes: rawVotes.length,
    amendments: rawAmendments.length,
    documents: rawDocs.length,
  };
}

export async function syncIntroducedBillExtras(
  db: DatabaseSync,
  client: MtLegClient,
  options: {
    sessionId: number;
    concurrency?: number;
    onlyBillIds?: Set<number>;
    onProgress?: (p: { completed: number; total: number }) => void;
  },
): Promise<{ processed: number }> {
  if (typeof client.fetchBillVotes !== 'function') {
    return { processed: 0 };
  }
  const rows = db
    .prepare(
      `SELECT id FROM bills
       WHERE session_id = ? AND is_introduced = 1
       ORDER BY bill_type_code ASC, bill_number ASC`,
    )
    .all(options.sessionId) as Array<{ id: number }>;

  const targets = options.onlyBillIds
    ? rows.map((r) => Number(r.id)).filter((id) => options.onlyBillIds!.has(id))
    : rows.map((r) => Number(r.id));

  if (targets.length === 0) return { processed: 0 };

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 6, 12));
  let idx = 0;
  let completed = 0;

  async function worker() {
    while (true) {
      const currentIdx = idx++;
      if (currentIdx >= targets.length) break;
      const billId = targets[currentIdx];
      try {
        await syncBillExtrasForBill(db, client, billId);
      } catch {
        // Resilient per-bill enrichment
      }
      completed++;
      options.onProgress?.({ completed, total: targets.length });
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
  return { processed: completed };
}
