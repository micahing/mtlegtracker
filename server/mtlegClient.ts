import crypto from 'node:crypto';
import { sanitizeExternalHttpsUrl } from '../shared/searchQuery.js';

export interface RawDocument {
  id: number;
  date?: string | null;
  creation?: string | null;
  fileName?: string | null;
  folderId?: number | null;
  attributes?: Array<{ name?: string | null; stringValue?: string | null }> | null;
}

export interface LcDocumentInfo {
  id: number;
  lcNumber: string;
  fileName: string;
  date: string | null;
  folderId: number | null;
  downloadUrl: string | null;
}

export interface RawSession {
  id: number;
  ordinals: string;
  type: string;
  active: boolean;
  startDate?: string | null;
  sineDieDate?: string | null;
  legislature?: {
    id: number;
    ordinals: string;
  } | null;
}

export interface RawSubjectCode {
  id: number;
  code: string;
  description: string;
}

export interface RawLegislator {
  id: number;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  chamber?: string | null;
  emailAddress?: string | null;
  politicalParty?: {
    code?: string | null;
    name?: string | null;
  } | null;
  district?: {
    chamber?: string | null;
    number?: number | null;
    name?: string | null;
  } | null;
}

export interface RawCommittee {
  id: number;
  sessionId?: number;
  chamber?: string | null;
  committeeDetails?: {
    committeeCode?: {
      code?: string | null;
      name?: string | null;
    } | null;
  } | null;
}

export interface RawBillStatus {
  id: number;
  timeStamp?: string | null;
  standingCommitteeId?: number | null;
  scheduledBillHearingId?: number | null;
  result?: string | null;
  vote?: {
    id?: number | null;
    motion?: string | null;
    dateTime?: string | null;
  } | null;
  billStatusCode?: {
    code?: string | null;
    name?: string | null;
    chamber?: string | null;
    billProgressCategory?: {
      id?: number | null;
      description?: string | null;
    } | null;
  } | null;
  billProgressCategory?: {
    id?: number | null;
    description?: string | null;
  } | null;
}

export interface RawBillVote {
  id: number;
  dateTime?: string | null;
  motion?: string | null;
  amendmentNumber?: number | null;
  systemId?: {
    chamber?: string | null;
    sequence?: number | null;
  } | null;
  billStatus?: {
    id?: number | null;
    result?: string | null;
  } | null;
  legislatorVotes?: Array<{
    legislatorId?: number | null;
    voteType?: string | null;
  }> | null;
}

export interface RawBillAmendment {
  id: number;
  billVersion?: number | null;
  number?: number | null;
  type?: string | null;
  requestorId?: number | null;
  section?: string | null;
}

export interface RawBillSubject {
  id?: number;
  subjectCode?: {
    id: number;
    code: string;
    description: string;
  } | null;
}

export interface RawBill {
  id: number;
  sessionId: number;
  billNumber?: number | null;
  billType?: {
    id?: number;
    code?: string | null;
    description?: string | null;
  } | null;
  sponsorId?: number | null;
  carrierId?: number | null;
  deadlineCodeId?: number | null;
  sessionLawChapterNumber?: number | null;
  versionNumber?: number | null;
  enrolled?: boolean | null;
  draft?: {
    id?: number;
    draftNumber?: string | null;
    shortTitle?: string | null;
    description?: string | null;
    date?: string | null;
    fiscalNote?: boolean | null;
    legalNote?: boolean | null;
    preIntroRequired?: boolean | null;
    byRequestOfs?: Array<Record<string, unknown>> | null;
    requesterId?: number | null;
    requesterType?: string | null;
    subjects?: RawBillSubject[] | null;
    billStatuses?: RawBillStatus[] | null;
  } | null;
}

export interface NormalizedBill {
  id: number;
  sessionId: number;
  draftNumber: string;
  billTypeCode: string | null;
  billNumber: number | null;
  displayNumber: string;
  shortTitle: string;
  description: string | null;
  draftDate: string | null;
  sponsorId: number | null;
  requesterId: number | null;
  requesterType: string | null;
  carrierId: number | null;
  latestStatusId: number | null;
  latestStatusName: string | null;
  latestStatusDate: string | null;
  latestProgressCategoryId: number | null;
  latestProgressCategory: string | null;
  latestCommitteeId: number | null;
  isIntroduced: boolean;
  fiscalNote: boolean;
  legalNote: boolean;
  enrolled: boolean;
  chapterNumber: number | null;
  deadlineCodeId: number | null;
  versionNumber: number | null;
  preIntroRequired: boolean;
  byRequestOf: string[];
  officialUrl: string;
  rawHash: string;
  subjects: Array<{ subjectCodeId: number; code: string; description: string }>;
  statuses: Array<{
    id: number;
    timestamp: string | null;
    statusCode: string | null;
    statusName: string | null;
    chamber: string | null;
    progressCategoryId: number | null;
    progressCategory: string | null;
    standingCommitteeId: number | null;
    result: string | null;
    voteId: number | null;
    voteMotion: string | null;
    hearingId: number | null;
  }>;
}

interface SpringPage<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  last: boolean;
  number: number;
}

export interface MtLegClientOptions {
  baseUrl?: string;
  pageDelayMs?: number;
  pageSize?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_BASE_URL = 'https://api-public.legmt.gov';

export function buildOfficialUrl(
  sessionId: number,
  billTypeCode: string | null,
  billNumber: number | null,
  draftNumber: string,
): string {
  if (billTypeCode && billNumber != null) {
    return `https://bills.legmt.gov/#/laws/bill/${sessionId}/${draftNumber}?open_tab=sum`;
  }
  return `https://bills.legmt.gov/#/lc/bill/${sessionId}/${draftNumber}`;
}

export function normalizeBill(raw: RawBill): NormalizedBill {
  const draft = raw.draft ?? {};
  const draftNumber = (draft.draftNumber ?? `ID-${raw.id}`).trim();
  const billTypeCode = raw.billType?.code ? raw.billType.code.trim().toUpperCase() : null;
  const billNumber = raw.billNumber ?? null;
  const isIntroduced = Boolean(billTypeCode && billNumber != null);
  const displayNumber = isIntroduced ? `${billTypeCode} ${billNumber}` : draftNumber;
  const shortTitle = (draft.shortTitle ?? '').trim() || '(Untitled draft)';
  const description = draft.description ? draft.description.trim() : null;

  const subjectDedup = new Map<number, { subjectCodeId: number; code: string; description: string }>();
  for (const s of draft.subjects ?? []) {
    if (s?.subjectCode?.id != null && s.subjectCode.code) {
      subjectDedup.set(s.subjectCode.id, {
        subjectCodeId: s.subjectCode.id,
        code: s.subjectCode.code.trim().toUpperCase(),
        description: (s.subjectCode.description ?? s.subjectCode.code).trim(),
      });
    }
  }
  const subjects = Array.from(subjectDedup.values()).sort((a, b) => a.code.localeCompare(b.code));

  const statuses = (draft.billStatuses ?? [])
    .filter((st): st is RawBillStatus => Boolean(st && st.id != null))
    .map((st) => {
      const prog = st.billProgressCategory ?? st.billStatusCode?.billProgressCategory ?? null;
      return {
        id: st.id,
        timestamp: st.timeStamp ?? null,
        statusCode: st.billStatusCode?.code ?? null,
        statusName: st.billStatusCode?.name ?? null,
        chamber: st.billStatusCode?.chamber ?? null,
        progressCategoryId: prog?.id ?? null,
        progressCategory: prog?.description ?? null,
        standingCommitteeId: st.standingCommitteeId ?? null,
        result: st.result ?? null,
        voteId: st.vote?.id ?? null,
        voteMotion: st.vote?.motion ?? null,
        hearingId: st.scheduledBillHearingId ?? null,
      };
    })
    .sort((a, b) => {
      const ta = a.timestamp ?? '';
      const tb = b.timestamp ?? '';
      if (ta !== tb) return ta.localeCompare(tb);
      return a.id - b.id;
    });

  const latest = statuses.length > 0 ? statuses[statuses.length - 1] : null;
  const latestCommittee = [...statuses].reverse().find((s) => s.standingCommitteeId != null);

  const officialUrl = buildOfficialUrl(raw.sessionId, billTypeCode, billNumber, draftNumber);

  const hashPayload = JSON.stringify({
    draftNumber,
    billTypeCode,
    billNumber,
    shortTitle,
    description,
    sponsorId: raw.sponsorId ?? null,
    requesterId: draft.requesterId ?? null,
    latestStatusId: latest?.id ?? null,
    latestStatusName: latest?.statusName ?? null,
    latestProgressCategory: latest?.progressCategory ?? null,
    subjects: subjects.map((s) => s.code),
    fiscalNote: Boolean(draft.fiscalNote),
    legalNote: Boolean(draft.legalNote),
    enrolled: Boolean(raw.enrolled),
  });
  const rawHash = crypto.createHash('sha256').update(hashPayload).digest('hex');

  const byRequestOf: string[] = [];
  for (const entry of draft.byRequestOfs ?? []) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate =
      (typeof entry.name === 'string' && entry.name) ||
      (typeof entry.description === 'string' && entry.description) ||
      (typeof entry.displayName === 'string' && entry.displayName) ||
      (typeof entry.entityName === 'string' && entry.entityName) ||
      (typeof entry.standingCommitteeName === 'string' && entry.standingCommitteeName) ||
      null;
    if (candidate && candidate.trim() && !byRequestOf.includes(candidate.trim())) {
      byRequestOf.push(candidate.trim());
    }
  }

  return {
    id: raw.id,
    sessionId: raw.sessionId,
    draftNumber,
    billTypeCode,
    billNumber,
    displayNumber,
    shortTitle,
    description,
    draftDate: draft.date ?? null,
    sponsorId: raw.sponsorId ?? null,
    requesterId: draft.requesterId ?? null,
    requesterType: draft.requesterType ?? null,
    carrierId: raw.carrierId ?? null,
    latestStatusId: latest?.id ?? null,
    latestStatusName: latest?.statusName ?? null,
    latestStatusDate: latest?.timestamp ?? null,
    latestProgressCategoryId: latest?.progressCategoryId ?? null,
    latestProgressCategory: latest?.progressCategory ?? null,
    latestCommitteeId: latestCommittee?.standingCommitteeId ?? null,
    isIntroduced,
    fiscalNote: Boolean(draft.fiscalNote),
    legalNote: Boolean(draft.legalNote),
    enrolled: Boolean(raw.enrolled),
    chapterNumber: raw.sessionLawChapterNumber ?? null,
    deadlineCodeId: raw.deadlineCodeId ?? null,
    versionNumber: raw.versionNumber ?? null,
    preIntroRequired: Boolean(draft.preIntroRequired),
    byRequestOf,
    officialUrl,
    rawHash,
    subjects,
    statuses,
  };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MtLegClient {
  private readonly baseUrl: string;
  private readonly pageDelayMs: number;
  private readonly pageSize: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly requestTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: MtLegClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.pageDelayMs = options.pageDelayMs ?? 150;
    this.pageSize = options.pageSize ?? 150;
    this.maxRetries = options.maxRetries ?? 4;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const signal = AbortSignal.timeout(this.requestTimeoutMs);
        const res = await this.fetchImpl(url, { ...init, signal });
        if (res.ok) {
          return (await res.json()) as T;
        }
        const retryable = res.status === 429 || (res.status >= 500 && res.status < 600);
        const bodySnippet = await res.text().catch(() => '');
        lastError = new Error(`HTTP ${res.status} for ${url}: ${bodySnippet.slice(0, 200)}`);
        if (!retryable || attempt === this.maxRetries) {
          throw lastError;
        }
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt === this.maxRetries) {
          throw lastError;
        }
        // Only swallow & retry network errors or retryable HTTP errors already caught above
        if (lastError.message.startsWith('HTTP ') && !/HTTP (429|5\d\d)/.test(lastError.message)) {
          throw lastError;
        }
      }
      const delay = this.retryBaseDelayMs * Math.pow(2, attempt);
      await sleep(delay);
    }
    throw lastError ?? new Error(`Failed request to ${url}`);
  }

  private async requestBinary(url: string, init?: RequestInit): Promise<Buffer> {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const signal = AbortSignal.timeout(this.requestTimeoutMs);
        const res = await this.fetchImpl(url, { ...init, signal });
        if (res.ok) {
          const ab = await res.arrayBuffer();
          return Buffer.from(ab);
        }
        const retryable = res.status === 429 || (res.status >= 500 && res.status < 600);
        lastError = new Error(`HTTP ${res.status} for ${url}`);
        if (!retryable || attempt === this.maxRetries) {
          throw lastError;
        }
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt === this.maxRetries) {
          throw lastError;
        }
        if (lastError.message.startsWith('HTTP ') && !/HTTP (429|5\d\d)/.test(lastError.message)) {
          throw lastError;
        }
      }
      const delay = this.retryBaseDelayMs * Math.pow(2, attempt);
      await sleep(delay);
    }
    throw lastError ?? new Error(`Failed binary request to ${url}`);
  }

  private parseLcDocument(doc: RawDocument): LcDocumentInfo | null {
    if (!doc || doc.id == null || !doc.fileName) return null;
    const match = doc.fileName.match(/^(LC\d+)\.pdf$/i);
    const lcNumber = match ? match[1].toUpperCase() : doc.fileName.replace(/\.pdf$/i, '').toUpperCase();
    const linkAttr = (doc.attributes ?? []).find((a) => a?.name === 'DocumentLink');
    return {
      id: doc.id,
      lcNumber,
      fileName: doc.fileName,
      date: doc.date ?? doc.creation ?? null,
      folderId: doc.folderId ?? null,
      downloadUrl: sanitizeExternalHttpsUrl(linkAttr?.stringValue ?? null),
    };
  }

  async getActiveSession(): Promise<{ id: number; sessionId: number }> {
    return this.requestJson(`${this.baseUrl}/bills/v1/activeSessions/getActiveSession`);
  }

  async getSessions(): Promise<RawSession[]> {
    return this.requestJson(`${this.baseUrl}/legislators/v1/sessions`);
  }

  async getSubjectCodes(): Promise<RawSubjectCode[]> {
    return this.requestJson(`${this.baseUrl}/bills/v1/subjectCodes`);
  }

  async getLegislators(sessionId: number): Promise<RawLegislator[]> {
    return this.requestJson(`${this.baseUrl}/legislators/v1/legislators/findBySessionId?sessionId=${sessionId}`);
  }

  async getCommittees(sessionId: number): Promise<RawCommittee[]> {
    return this.requestJson(
      `${this.baseUrl}/committees/v1/standingCommittees/findBySessionId?sessionId=${sessionId}`,
    );
  }

  async fetchAllSessionBills(
    sessionId: number,
    onProgress?: (p: { pagesFetched: number; totalPages: number; billsFetched: number }) => void,
  ): Promise<RawBill[]> {
    const all: RawBill[] = [];
    // Montana Legislature Spring API treats the `offset` query param as a 0-indexed page number (pageNumber)
    let pageIndex = 0;
    let pagesFetched = 0;

    while (true) {
      const url = `${this.baseUrl}/bills/v1/bills/search?limit=${this.pageSize}&offset=${pageIndex}&sort=id,asc`;
      const page = await this.requestJson<SpringPage<RawBill>>(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionIds: [sessionId] }),
      });

      const items = Array.isArray(page.content) ? page.content : [];
      all.push(...items);
      pagesFetched++;

      const totalPages = page.totalPages || pagesFetched;
      onProgress?.({
        pagesFetched,
        totalPages,
        billsFetched: all.length,
      });

      if (page.last || items.length < this.pageSize || pagesFetched >= totalPages) {
        break;
      }

      pageIndex += 1;
      await sleep(this.pageDelayMs);
    }

    return all;
  }

  async fetchSessionLcDocuments(
    legislatureOrdinal: string,
    sessionOrdinal: string,
    lcNumbers: string[],
  ): Promise<Map<string, LcDocumentInfo>> {
    const map = new Map<string, LcDocumentInfo>();
    if (!legislatureOrdinal || !sessionOrdinal || lcNumbers.length === 0) {
      return map;
    }

    // Probe searchBillLcs in batches of 150 until we discover the session's LC folderId,
    // then list the whole folder in one fast request.
    let folderId: number | null = null;
    for (let i = 0; i < lcNumbers.length; i += 150) {
      const batch = lcNumbers.slice(i, i + 150);
      try {
        const found = await this.requestJson<RawDocument[]>(`${this.baseUrl}/docs/v1/documents/searchBillLcs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            legislatureOrdinal,
            sessionOrdinal,
            lcNumbers: batch,
          }),
        });
        if (Array.isArray(found)) {
          for (const rawDoc of found) {
            const parsed = this.parseLcDocument(rawDoc);
            if (parsed) {
              map.set(parsed.lcNumber, parsed);
              if (parsed.folderId != null && folderId == null) {
                folderId = parsed.folderId;
              }
            }
          }
        }
        if (folderId != null) {
          break;
        }
      } catch (err) {
        // 404 means none of this batch has PDFs yet; continue probing next batch
        if (err instanceof Error && err.message.startsWith('HTTP 404')) {
          continue;
        }
        throw err;
      }
      await sleep(this.pageDelayMs);
    }

    if (folderId != null) {
      try {
        const allInFolder = await this.requestJson<RawDocument[]>(
          `${this.baseUrl}/docs/v1/documents/listByFolder?folderId=${folderId}`,
        );
        if (Array.isArray(allInFolder)) {
          for (const rawDoc of allInFolder) {
            const parsed = this.parseLcDocument(rawDoc);
            if (parsed && parsed.fileName.toLowerCase().endsWith('.pdf')) {
              map.set(parsed.lcNumber, parsed);
            }
          }
        }
      } catch {
        // Keep whatever searchBillLcs already found
      }
    }

    return map;
  }

  async getBillVersions(
    legislatureOrdinal: string,
    sessionOrdinal: string,
    billType: string,
    billNumber: number,
  ): Promise<RawDocument[]> {
    const qs = new URLSearchParams({
      legislatureOrdinal,
      sessionOrdinal,
      billType: billType.toUpperCase(),
      billNumber: String(billNumber),
    });
    try {
      const res = await this.requestJson<RawDocument[]>(
        `${this.baseUrl}/docs/v1/documents/getBillVersions?${qs.toString()}`,
      );
      return Array.isArray(res) ? res : [];
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('HTTP 404')) {
        return [];
      }
      throw err;
    }
  }

  async getBillLcs(
    legislatureOrdinal: string,
    sessionOrdinal: string,
    lcNumber: string,
  ): Promise<RawDocument[]> {
    const qs = new URLSearchParams({
      legislatureOrdinal,
      sessionOrdinal,
      lcnumber: lcNumber,
    });
    try {
      const res = await this.requestJson<RawDocument[]>(
        `${this.baseUrl}/docs/v1/documents/getBillLcs?${qs.toString()}`,
      );
      return Array.isArray(res) ? res : [];
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('HTTP 404')) {
        return [];
      }
      throw err;
    }
  }

  async fetchBillVotes(billId: number): Promise<RawBillVote[]> {
    try {
      const res = await this.requestJson<RawBillVote[]>(
        `${this.baseUrl}/bills/v1/votes/findByBillId?billId=${billId}`,
      );
      return Array.isArray(res) ? res : [];
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('HTTP 404')) return [];
      throw err;
    }
  }

  async fetchBillAmendments(billId: number): Promise<RawBillAmendment[]> {
    try {
      const res = await this.requestJson<RawBillAmendment[]>(
        `${this.baseUrl}/bills/v1/amendments/findByBillId?billId=${billId}`,
      );
      return Array.isArray(res) ? res : [];
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('HTTP 404')) return [];
      throw err;
    }
  }

  async fetchBillVersionDocuments(
    legislatureOrdinal: string,
    sessionOrdinal: string,
    billType: string,
    billNumber: number,
  ): Promise<RawDocument[]> {
    return this.getBillVersions(legislatureOrdinal, sessionOrdinal, billType, billNumber);
  }

  async downloadDocumentPdf(documentId: number): Promise<Buffer> {
    return this.requestBinary(`${this.baseUrl}/docs/v1/documents/getContent?documentId=${documentId}`);
  }
}
