import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.js';
import type { MtLegClient } from '../server/mtlegClient.js';
import { extractPdfText, syncBillTexts, ensureBillText } from '../server/billTextService.js';

// Minimal valid 1-page PDF containing the text "Section 1. Section 85-2-436 MCA"
function makeMinimalPdfBuffer(textLine: string): Buffer {
  const escaped = textLine.replace(/([()\\])/g, '\\$1');
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;
  const objs: string[] = [];
  objs.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objs.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objs.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
  );
  objs.push(`4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream\nendobj\n`);
  objs.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  let out = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += obj;
  }
  const xrefPos = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

describe('billTextService', () => {
  it('extracts text and page count from a PDF buffer', async () => {
    const buf = makeMinimalPdfBuffer('Section 1. Section 85-2-436 MCA instream flow');
    const extracted = await extractPdfText(buf);
    expect(extracted.pageCount).toBe(1);
    expect(extracted.text).toContain('85-2-436');
    expect(extracted.text).toContain('instream flow');
  });

  it('downloads, caches locally, extracts text, and skips unchanged documents on repeat sync', async () => {
    const db = openDatabase(':memory:');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtleg-pdfs-'));
    try {
      db.prepare(
        `INSERT INTO sessions (id, ordinals, legislature_ordinal, type, is_active) VALUES (3, '20271', '70', 'REGULAR', 1)`,
      ).run();
      db.prepare(
        `INSERT INTO bills (
           id, session_id, draft_number, display_number, short_title, is_introduced,
           official_url, has_text, text_doc_id, text_file_name, text_doc_date,
           raw_hash, first_seen_at, updated_at
         ) VALUES (
           100, 3, 'LC0346', 'LC0346', 'Revise instream flows', 0,
           'https://bills.legmt.gov/#/lc/bill/3/LC0346', 1, 16742084, 'LC0346.pdf', '2026-11-16',
           'h1', '2026-12-23', '2026-12-23'
         )`,
      ).run();

      let downloads = 0;
      const samplePdf = makeMinimalPdfBuffer('AN ACT REVISING INSTREAM FLOWS 85-2-436');
      const mockClient = {
        downloadDocumentPdf: async () => {
          downloads++;
          return samplePdf;
        },
        getBillVersions: async () => [],
      } as unknown as MtLegClient;

      const res1 = await syncBillTexts(db, mockClient, { pdfDir: tmpDir, delayMs: 0, concurrency: 2 });
      expect(res1.downloaded).toBe(1);
      expect(res1.skipped).toBe(0);
      expect(downloads).toBe(1);

      const saved = db.prepare('SELECT text_content, page_count, pdf_path FROM bill_texts WHERE bill_id = 100').get() as {
        text_content: string;
        page_count: number;
        pdf_path: string;
      };
      expect(saved.text_content).toContain('85-2-436');
      expect(saved.page_count).toBe(1);
      expect(fs.existsSync(saved.pdf_path)).toBe(true);

      // Second run with unchanged document_id + doc_date must skip re-download
      const res2 = await syncBillTexts(db, mockClient, { pdfDir: tmpDir, delayMs: 0, concurrency: 2 });
      expect(res2.downloaded).toBe(0);
      expect(res2.skipped).toBe(1);
      expect(downloads).toBe(1);

      // On-demand ensureBillText returns cached record without extra download
      const ensured = await ensureBillText(db, mockClient, 100, { pdfDir: tmpDir });
      expect(ensured?.textContent).toContain('85-2-436');
      expect(downloads).toBe(1);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
