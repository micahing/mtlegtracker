import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { extractText } from 'unpdf';
import type { MtLegClient, RawDocument } from './mtlegClient.js';

const DEFAULT_PDF_DIR = process.env.MTLEG_PDF_DIR
  ? path.resolve(process.env.MTLEG_PDF_DIR)
  : path.resolve(process.cwd(), 'data/pdfs');

export interface ExtractedPdf {
  text: string;
  pageCount: number;
}

export interface SyncBillTextsOptions {
  pdfDir?: string;
  delayMs?: number;
  concurrency?: number;
  onProgress?: (p: { processed: number; total: number; downloaded: number; failed: number }) => void;
}

export interface SyncBillTextsResult {
  totalWithText: number;
  downloaded: number;
  skipped: number;
  failed: number;
}

export interface LocalBillTextRecord {
  billId: number;
  documentId: number;
  fileName: string;
  docDate: string | null;
  pdfPath: string | null;
  textContent: string;
  pageCount: number;
  extractedAt: string;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function extractPdfText(pdfBuffer: Buffer): Promise<ExtractedPdf> {
  const { totalPages, text } = await extractText(new Uint8Array(pdfBuffer), { mergePages: true });
  const cleaned = (typeof text === 'string' ? text : '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .trim();
  return { text: cleaned, pageCount: totalPages ?? 0 };
}

function pickLatestBillVersion(docs: RawDocument[]): RawDocument | null {
  const pdfs = docs.filter((d) => d && d.id != null && d.fileName?.toLowerCase().endsWith('.pdf'));
  if (pdfs.length === 0) return null;
  // Prefer highest version number suffix (e.g. HB0012_2.pdf over HB0012_1.pdf; ignore _x fiscal/marked if normal exists)
  const sorted = [...pdfs].sort((a, b) => {
    const fa = (a.fileName ?? '').toLowerCase();
    const fb = (b.fileName ?? '').toLowerCase();
    const ax = fa.includes('_x');
    const bx = fb.includes('_x');
    if (ax !== bx) return ax ? 1 : -1;
    return fb.localeCompare(fa, undefined, { numeric: true });
  });
  return sorted[0];
}

interface BillForTextSync {
  id: number;
  session_id: number;
  draft_number: string;
  bill_type_code: string | null;
  bill_number: number | null;
  is_introduced: number;
  has_text: number;
  text_doc_id: number | null;
  text_file_name: string | null;
  text_doc_date: string | null;
  existing_doc_id: number | null;
  existing_doc_date: string | null;
  existing_pdf_path: string | null;
}

async function fetchAndStoreSingleBillText(
  db: DatabaseSync,
  client: MtLegClient,
  bill: BillForTextSync,
  sessionMeta: { legislatureOrdinal: string; sessionOrdinal: string } | null,
  pdfDir: string,
): Promise<LocalBillTextRecord | null> {
  let docId = bill.text_doc_id;
  let fileName = bill.text_file_name ?? `${bill.draft_number}.pdf`;
  let docDate = bill.text_doc_date;
  let downloadUrl: string | null = null;

  // For introduced bills, prefer the official introduced/amended bill version PDF if available
  if (bill.is_introduced === 1 && bill.bill_type_code && bill.bill_number != null && sessionMeta) {
    try {
      const versions = await client.getBillVersions(
        sessionMeta.legislatureOrdinal,
        sessionMeta.sessionOrdinal,
        bill.bill_type_code,
        bill.bill_number,
      );
      const latest = pickLatestBillVersion(versions);
      if (latest) {
        docId = latest.id;
        fileName = latest.fileName ?? fileName;
        docDate = latest.date ?? latest.creation ?? docDate;
        const linkAttr = (latest.attributes ?? []).find((a) => a?.name === 'DocumentLink');
        downloadUrl = linkAttr?.stringValue ?? null;
      }
    } catch {
      // Fall back to LC draft PDF if getBillVersions fails
    }
  }

  // Fallback to lookup LC doc if docId still missing
  if (docId == null && sessionMeta) {
    try {
      const lcs = await client.getBillLcs(
        sessionMeta.legislatureOrdinal,
        sessionMeta.sessionOrdinal,
        bill.draft_number,
      );
      const first = lcs.find((d) => d && d.id != null);
      if (first) {
        docId = first.id;
        fileName = first.fileName ?? fileName;
        docDate = first.date ?? first.creation ?? docDate;
      }
    } catch {
      return null;
    }
  }

  if (docId == null) {
    return null;
  }

  // Skip re-download if already cached for this exact documentId + docDate
  if (
    bill.existing_doc_id === docId &&
    (bill.existing_doc_date ?? null) === (docDate ?? null) &&
    bill.existing_pdf_path &&
    fs.existsSync(bill.existing_pdf_path)
  ) {
    const cached = db
      .prepare('SELECT * FROM bill_texts WHERE bill_id = ?')
      .get(bill.id) as Record<string, unknown> | undefined;
    if (cached) {
      return {
        billId: Number(cached.bill_id),
        documentId: Number(cached.document_id),
        fileName: String(cached.file_name),
        docDate: cached.doc_date ? String(cached.doc_date) : null,
        pdfPath: cached.pdf_path ? String(cached.pdf_path) : null,
        textContent: String(cached.text_content),
        pageCount: Number(cached.page_count ?? 0),
        extractedAt: String(cached.extracted_at),
      };
    }
  }

  const pdfBuffer = await client.downloadDocumentPdf(docId);
  const extracted = await extractPdfText(pdfBuffer);

  const sessionFolder = path.join(pdfDir, String(bill.session_id));
  fs.mkdirSync(sessionFolder, { recursive: true });
  const safeFileName = fileName.replace(/[^a-z0-9._-]/gi, '_') || `${bill.draft_number}.pdf`;
  const pdfPath = path.join(sessionFolder, safeFileName);
  fs.writeFileSync(pdfPath, pdfBuffer);

  const extractedAt = new Date().toISOString();

  db.prepare(
    `UPDATE bills
     SET has_text = 1,
         text_doc_id = ?,
         text_file_name = ?,
         text_doc_date = ?,
         text_download_url = COALESCE(?, text_download_url)
     WHERE id = ?`,
  ).run(docId, fileName, docDate ?? null, downloadUrl, bill.id);

  db.prepare(
    `INSERT INTO bill_texts (bill_id, document_id, file_name, doc_date, pdf_path, text_content, page_count, extracted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(bill_id) DO UPDATE SET
       document_id = excluded.document_id,
       file_name = excluded.file_name,
       doc_date = excluded.doc_date,
       pdf_path = excluded.pdf_path,
       text_content = excluded.text_content,
       page_count = excluded.page_count,
       extracted_at = excluded.extracted_at`,
  ).run(bill.id, docId, fileName, docDate ?? null, pdfPath, extracted.text, extracted.pageCount, extractedAt);

  return {
    billId: bill.id,
    documentId: docId,
    fileName,
    docDate: docDate ?? null,
    pdfPath,
    textContent: extracted.text,
    pageCount: extracted.pageCount,
    extractedAt,
  };
}

function getSessionOrdinals(
  db: DatabaseSync,
  sessionId: number,
): { legislatureOrdinal: string; sessionOrdinal: string } | null {
  const row = db
    .prepare('SELECT ordinals, legislature_ordinal FROM sessions WHERE id = ?')
    .get(sessionId) as { ordinals: string; legislature_ordinal: string } | undefined;
  if (!row || !row.ordinals || !row.legislature_ordinal) return null;
  return {
    legislatureOrdinal: row.legislature_ordinal,
    sessionOrdinal: row.ordinals,
  };
}

export async function syncBillTexts(
  db: DatabaseSync,
  client: MtLegClient,
  options: SyncBillTextsOptions = {},
): Promise<SyncBillTextsResult> {
  const pdfDir = options.pdfDir ?? DEFAULT_PDF_DIR;
  const delayMs = options.delayMs ?? 80;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, 6));

  const candidates = db
    .prepare(
      `SELECT
         b.id, b.session_id, b.draft_number, b.bill_type_code, b.bill_number,
         b.is_introduced, b.has_text, b.text_doc_id, b.text_file_name, b.text_doc_date,
         bt.document_id as existing_doc_id, bt.doc_date as existing_doc_date, bt.pdf_path as existing_pdf_path
       FROM bills b
       LEFT JOIN bill_texts bt ON bt.bill_id = b.id
       WHERE b.has_text = 1 OR b.is_introduced = 1
       ORDER BY b.is_introduced DESC, b.id ASC`,
    )
    .all() as unknown as BillForTextSync[];

  const toDownload: BillForTextSync[] = [];
  let skipped = 0;

  for (const c of candidates) {
    const alreadyCurrent =
      c.existing_doc_id != null &&
      c.text_doc_id != null &&
      c.existing_doc_id === c.text_doc_id &&
      (c.existing_doc_date ?? null) === (c.text_doc_date ?? null) &&
      c.existing_pdf_path != null &&
      fs.existsSync(c.existing_pdf_path);
    if (alreadyCurrent) {
      skipped++;
    } else {
      toDownload.push(c);
    }
  }

  let downloaded = 0;
  let failed = 0;
  let processed = 0;
  const sessionMetaCache = new Map<number, { legislatureOrdinal: string; sessionOrdinal: string } | null>();

  let cursor = 0;
  async function worker() {
    while (cursor < toDownload.length) {
      const idx = cursor++;
      const bill = toDownload[idx];
      let meta = sessionMetaCache.get(bill.session_id);
      if (meta === undefined) {
        meta = getSessionOrdinals(db, bill.session_id);
        sessionMetaCache.set(bill.session_id, meta);
      }
      try {
        const stored = await fetchAndStoreSingleBillText(db, client, bill, meta, pdfDir);
        if (stored) {
          downloaded++;
        }
      } catch {
        failed++;
      }
      processed++;
      options.onProgress?.({
        processed,
        total: toDownload.length,
        downloaded,
        failed,
      });
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, toDownload.length)) }, () => worker());
  await Promise.all(workers);

  return {
    totalWithText: candidates.length,
    downloaded,
    skipped,
    failed,
  };
}

export async function ensureBillText(
  db: DatabaseSync,
  client: MtLegClient,
  billId: number,
  options: { pdfDir?: string; forceRefresh?: boolean } = {},
): Promise<LocalBillTextRecord | null> {
  const pdfDir = options.pdfDir ?? DEFAULT_PDF_DIR;
  const bill = db
    .prepare(
      `SELECT
         b.id, b.session_id, b.draft_number, b.bill_type_code, b.bill_number,
         b.is_introduced, b.has_text, b.text_doc_id, b.text_file_name, b.text_doc_date,
         bt.document_id as existing_doc_id, bt.doc_date as existing_doc_date, bt.pdf_path as existing_pdf_path
       FROM bills b
       LEFT JOIN bill_texts bt ON bt.bill_id = b.id
       WHERE b.id = ?`,
    )
    .get(billId) as BillForTextSync | undefined;

  if (!bill) return null;

  if (!options.forceRefresh && bill.existing_doc_id != null && bill.existing_pdf_path && fs.existsSync(bill.existing_pdf_path)) {
    const cached = db
      .prepare('SELECT * FROM bill_texts WHERE bill_id = ?')
      .get(billId) as Record<string, unknown> | undefined;
    if (cached) {
      return {
        billId: Number(cached.bill_id),
        documentId: Number(cached.document_id),
        fileName: String(cached.file_name),
        docDate: cached.doc_date ? String(cached.doc_date) : null,
        pdfPath: cached.pdf_path ? String(cached.pdf_path) : null,
        textContent: String(cached.text_content),
        pageCount: Number(cached.page_count ?? 0),
        extractedAt: String(cached.extracted_at),
      };
    }
  }

  const meta = getSessionOrdinals(db, bill.session_id);
  return fetchAndStoreSingleBillText(db, client, bill, meta, pdfDir);
}
