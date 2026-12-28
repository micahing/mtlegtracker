import { describe, it, expect } from 'vitest';
import { MtLegClient, buildOfficialUrl, normalizeBill } from '../server/mtlegClient.js';

describe('mtlegClient', () => {
  it('formats official legmt.gov URLs for LC drafts and introduced bills', () => {
    expect(buildOfficialUrl(3, null, null, 'LC0037')).toBe('https://bills.legmt.gov/#/lc/bill/3/LC0037');
    expect(buildOfficialUrl(3, null, null, 'LC2214')).toBe('https://bills.legmt.gov/#/lc/bill/3/LC2214');
    expect(buildOfficialUrl(3, 'HB', 12, 'LC0037')).toBe(
      'https://bills.legmt.gov/#/laws/bill/3/LC0037?open_tab=sum',
    );
    expect(buildOfficialUrl(3, 'SB', 1234, 'LC0100')).toBe(
      'https://bills.legmt.gov/#/laws/bill/3/LC0100?open_tab=sum',
    );
  });

  it('paginates fetchAllSessionBills across multiple pages and reports progress', async () => {
    const pages = [
      { content: [{ id: 1 }, { id: 2 }], totalElements: 5, totalPages: 3, last: false, number: 0 },
      { content: [{ id: 3 }, { id: 4 }], totalElements: 5, totalPages: 3, last: false, number: 1 },
      { content: [{ id: 5 }], totalElements: 5, totalPages: 3, last: true, number: 2 },
    ];
    let callIdx = 0;
    const seenUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      seenUrls.push(String(input));
      const payload = pages[callIdx++];
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = new MtLegClient({ fetchImpl: mockFetch, pageDelayMs: 0, pageSize: 2 });
    const progressEvents: Array<{ pagesFetched: number; totalPages: number; billsFetched: number }> = [];
    const bills = await client.fetchAllSessionBills(3, (p) => progressEvents.push(p));

    expect(bills).toHaveLength(5);
    expect(seenUrls).toHaveLength(3);
    expect(seenUrls[0]).toContain('offset=0');
    expect(seenUrls[1]).toContain('offset=1');
    expect(seenUrls[2]).toContain('offset=2');
    expect(progressEvents).toEqual([
      { pagesFetched: 1, totalPages: 3, billsFetched: 2 },
      { pagesFetched: 2, totalPages: 3, billsFetched: 4 },
      { pagesFetched: 3, totalPages: 3, billsFetched: 5 },
    ]);
  });

  it('retries transient HTTP 429 and 503 responses and succeeds', async () => {
    let attempts = 0;
    const mockFetch: typeof fetch = async () => {
      attempts++;
      if (attempts === 1) return new Response('rate limited', { status: 429 });
      if (attempts === 2) return new Response('unavailable', { status: 503 });
      return new Response(JSON.stringify({ id: 2, sessionId: 3 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = new MtLegClient({ fetchImpl: mockFetch, pageDelayMs: 0, retryBaseDelayMs: 1, maxRetries: 3 });
    const active = await client.getActiveSession();
    expect(active).toEqual({ id: 2, sessionId: 3 });
    expect(attempts).toBe(3);
  });

  it('normalizes early pre-session LC drafts with null billType, sponsorId, and empty arrays', () => {
    const normalized = normalizeBill({
      id: 5483,
      sessionId: 3,
      billType: null,
      billNumber: null,
      sponsorId: null,
      carrierId: null,
      enrolled: false,
      draft: {
        id: 5483,
        draftNumber: 'LC0001',
        shortTitle: 'Revise water laws',
        description: null,
        date: '2026-09-03T08:45:26',
        fiscalNote: false,
        legalNote: false,
        requesterId: 33,
        requesterType: 'LEGISLATOR',
        subjects: [],
        billStatuses: [],
      },
    });

    expect(normalized.id).toBe(5483);
    expect(normalized.displayNumber).toBe('LC0001');
    expect(normalized.isIntroduced).toBe(false);
    expect(normalized.latestStatusName).toBeNull();
    expect(normalized.officialUrl).toBe('https://bills.legmt.gov/#/lc/bill/3/LC0001');
    expect(normalized.subjects).toEqual([]);
    expect(normalized.statuses).toEqual([]);
  });

  it('aborts and fails cleanly when a request exceeds requestTimeoutMs', async () => {
    const mockFetch: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason ?? new Error('Aborted'));
        });
      });

    const client = new MtLegClient({
      fetchImpl: mockFetch,
      requestTimeoutMs: 25,
      maxRetries: 0,
      pageDelayMs: 0,
    });
    await expect(client.getActiveSession()).rejects.toThrow();
  });

  it('fetches session LC documents via searchBillLcs + listByFolder and downloads PDF bytes', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/docs/v1/documents/searchBillLcs')) {
        return new Response(
          JSON.stringify([
            {
              id: 16742084,
              fileName: 'LC0346.pdf',
              folderId: 7857706,
              date: '2026-11-16 14:57:52 -0700',
              attributes: [{ name: 'DocumentLink', stringValue: 'https://docs.legmt.gov/download-ticket?ticketId=abc' }],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/docs/v1/documents/listByFolder?folderId=7857706')) {
        return new Response(
          JSON.stringify([
            {
              id: 16742084,
              fileName: 'LC0346.pdf',
              folderId: 7857706,
              date: '2026-11-16 14:57:52 -0700',
              attributes: [{ name: 'DocumentLink', stringValue: 'https://docs.legmt.gov/download-ticket?ticketId=abc' }],
            },
            {
              id: 16614560,
              fileName: 'LC0001.pdf',
              folderId: 7857706,
              date: '2026-12-07 13:24:40 -0700',
              attributes: [],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/docs/v1/documents/getContent?documentId=16742084')) {
        return new Response(Buffer.from('%PDF-1.5 sample'), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const client = new MtLegClient({ fetchImpl: mockFetch, pageDelayMs: 0 });
    const docsMap = await client.fetchSessionLcDocuments('70', '20271', ['LC0346', 'LC2214']);
    expect(docsMap.size).toBe(2);
    expect(docsMap.get('LC0346')?.id).toBe(16742084);
    expect(docsMap.get('LC0346')?.downloadUrl).toContain('download-ticket');
    expect(docsMap.get('LC0001')?.id).toBe(16614560);

    const pdfBytes = await client.downloadDocumentPdf(16742084);
    expect(pdfBytes.toString('utf8')).toBe('%PDF-1.5 sample');
  });
});
