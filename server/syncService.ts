import type { DatabaseSync } from 'node:sqlite';
import type { CategoriesConfig, SyncRunRecord, SyncStatusResponse } from '../shared/types.js';
import { withTransaction } from './db.js';
import {
  evaluateBillCategories,
  isWesternMtDistrict,
  type BillOverrideInput,
  type SponsorRegionInfo,
} from './categorizer.js';
import { MtLegClient, normalizeBill, type LcDocumentInfo, type NormalizedBill } from './mtlegClient.js';
import { syncBillTexts } from './billTextService.js';
import { syncIntroducedBillExtras } from './billExtrasService.js';

export class SyncAlreadyRunningError extends Error {
  constructor() {
    super('A sync job is already in progress');
    this.name = 'SyncAlreadyRunningError';
  }
}

interface ExistingBillSnapshot {
  id: number;
  display_number: string;
  is_introduced: number;
  has_text: number;
  short_title: string;
  latest_status_name: string | null;
  latest_progress_category: string | null;
  first_seen_at: string;
  raw_hash: string;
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

function loadOverridesMap(db: DatabaseSync): Map<number, BillOverrideInput> {
  const rows = db
    .prepare('SELECT bill_id, include_categories_json, exclude_categories_json FROM bill_overrides')
    .all() as Array<{
    bill_id: number;
    include_categories_json: string;
    exclude_categories_json: string;
  }>;
  const map = new Map<number, BillOverrideInput>();
  for (const r of rows) {
    let inc: string[] = [];
    let exc: string[] = [];
    try {
      inc = JSON.parse(r.include_categories_json);
    } catch {
      inc = [];
    }
    try {
      exc = JSON.parse(r.exclude_categories_json);
    } catch {
      exc = [];
    }
    map.set(r.bill_id, { includeCategories: inc, excludeCategories: exc });
  }
  return map;
}

function loadSponsorMap(db: DatabaseSync): Map<number, SponsorRegionInfo> {
  const rows = db
    .prepare('SELECT id, display_name, district_chamber, district_number FROM legislators')
    .all() as Array<{
    id: number;
    display_name: string;
    district_chamber: string | null;
    district_number: number | null;
  }>;
  const map = new Map<number, SponsorRegionInfo>();
  for (const r of rows) {
    map.set(r.id, {
      displayName: r.display_name,
      districtChamber: r.district_chamber,
      districtNumber: r.district_number,
    });
  }
  return map;
}

export function recategorizeSingleBill(
  db: DatabaseSync,
  billId: number,
  config: CategoriesConfig,
): void {
  const bill = db
    .prepare(
      'SELECT id, short_title, description, sponsor_id, requester_id, requester_type FROM bills WHERE id = ?',
    )
    .get(billId) as
    | {
        id: number;
        short_title: string;
        description: string | null;
        sponsor_id: number | null;
        requester_id: number | null;
        requester_type: string | null;
      }
    | undefined;
  if (!bill) return;

  const subjectRows = db
    .prepare('SELECT code, description FROM bill_subjects WHERE bill_id = ?')
    .all(billId) as Array<{ code: string; description: string }>;

  const effectiveSponsorId =
    bill.sponsor_id ?? (bill.requester_type === 'LEGISLATOR' ? bill.requester_id : null);
  let sponsor: SponsorRegionInfo = null;
  if (effectiveSponsorId != null) {
    const leg = db
      .prepare('SELECT display_name, district_chamber, district_number FROM legislators WHERE id = ?')
      .get(effectiveSponsorId) as
      | { display_name: string; district_chamber: string | null; district_number: number | null }
      | undefined;
    if (leg) {
      sponsor = {
        displayName: leg.display_name,
        districtChamber: leg.district_chamber,
        districtNumber: leg.district_number,
      };
    }
  }

  const ovRow = db
    .prepare('SELECT include_categories_json, exclude_categories_json FROM bill_overrides WHERE bill_id = ?')
    .get(billId) as { include_categories_json: string; exclude_categories_json: string } | undefined;
  const override: BillOverrideInput = ovRow
    ? {
        includeCategories: JSON.parse(ovRow.include_categories_json || '[]'),
        excludeCategories: JSON.parse(ovRow.exclude_categories_json || '[]'),
      }
    : null;

  const evaluated = evaluateBillCategories(
    {
      id: bill.id,
      shortTitle: bill.short_title,
      description: bill.description,
      subjectCodes: subjectRows,
    },
    sponsor,
    override,
    config,
  );

  db.prepare(
    'UPDATE bills SET is_western_mt_signal = ?, western_mt_reasons_json = ?, is_mus_um_signal = ?, mus_um_reasons_json = ? WHERE id = ?',
  ).run(
    evaluated.westernMt.isWesternMt ? 1 : 0,
    JSON.stringify(evaluated.westernMt.reasons),
    evaluated.musUm.isMusUm ? 1 : 0,
    JSON.stringify(evaluated.musUm.reasons),
    billId,
  );
  db.prepare('DELETE FROM bill_categories WHERE bill_id = ?').run(billId);
  const insertCat = db.prepare(
    'INSERT INTO bill_categories (bill_id, category_id, tier, score, reasons_json) VALUES (?, ?, ?, ?, ?)',
  );
  for (const m of evaluated.matches) {
    insertCat.run(billId, m.categoryId, m.tier, m.score, JSON.stringify(m.reasons));
  }
}

export function runRecategorize(
  db: DatabaseSync,
  config: CategoriesConfig,
): { billsProcessed: number; categorizedCount: number } {
  return withTransaction(db, () => {
    // Re-evaluate legislator Western MT district flags in case config districts changed
    const legs = db
      .prepare('SELECT id, district_chamber, district_number FROM legislators')
      .all() as Array<{ id: number; district_chamber: string | null; district_number: number | null }>;
    const updateLeg = db.prepare('UPDATE legislators SET is_western_mt = ? WHERE id = ?');
    for (const l of legs) {
      updateLeg.run(isWesternMtDistrict(l.district_chamber, l.district_number, config) ? 1 : 0, l.id);
    }

    const sponsorMap = loadSponsorMap(db);
    const overridesMap = loadOverridesMap(db);

    const allSubjects = db
      .prepare('SELECT bill_id, code, description FROM bill_subjects')
      .all() as Array<{ bill_id: number; code: string; description: string }>;
    const subjectsByBill = new Map<number, Array<{ code: string; description: string }>>();
    for (const s of allSubjects) {
      let arr = subjectsByBill.get(s.bill_id);
      if (!arr) {
        arr = [];
        subjectsByBill.set(s.bill_id, arr);
      }
      arr.push({ code: s.code, description: s.description });
    }

    const bills = db
      .prepare('SELECT id, short_title, description, sponsor_id, requester_id, requester_type FROM bills')
      .all() as Array<{
      id: number;
      short_title: string;
      description: string | null;
      sponsor_id: number | null;
      requester_id: number | null;
      requester_type: string | null;
    }>;

    db.prepare('DELETE FROM bill_categories').run();
    const updateBillSignal = db.prepare(
      'UPDATE bills SET is_western_mt_signal = ?, western_mt_reasons_json = ?, is_mus_um_signal = ?, mus_um_reasons_json = ? WHERE id = ?',
    );
    const insertCat = db.prepare(
      'INSERT INTO bill_categories (bill_id, category_id, tier, score, reasons_json) VALUES (?, ?, ?, ?, ?)',
    );

    let categorizedCount = 0;
    for (const b of bills) {
      const effectiveSponsorId =
        b.sponsor_id ?? (b.requester_type === 'LEGISLATOR' ? b.requester_id : null);
      const sponsor = effectiveSponsorId != null ? sponsorMap.get(effectiveSponsorId) ?? null : null;
      const override = overridesMap.get(b.id) ?? null;
      const evaluated = evaluateBillCategories(
        {
          id: b.id,
          shortTitle: b.short_title,
          description: b.description,
          subjectCodes: subjectsByBill.get(b.id) ?? [],
        },
        sponsor,
        override,
        config,
      );
      updateBillSignal.run(
        evaluated.westernMt.isWesternMt ? 1 : 0,
        JSON.stringify(evaluated.westernMt.reasons),
        evaluated.musUm.isMusUm ? 1 : 0,
        JSON.stringify(evaluated.musUm.reasons),
        b.id,
      );
      if (evaluated.matches.length > 0) {
        categorizedCount++;
      }
      for (const m of evaluated.matches) {
        insertCat.run(b.id, m.categoryId, m.tier, m.score, JSON.stringify(m.reasons));
      }
    }

    return { billsProcessed: bills.length, categorizedCount };
  });
}

export class SyncManager {
  private running = false;
  private state: SyncStatusResponse['state'] = 'idle';
  private phase: string | null = null;
  private pagesFetched = 0;
  private totalPages = 0;
  private billsFetched = 0;
  private errorMessage: string | null = null;

  isRunning(): boolean {
    return this.running;
  }

  getSyncStatus(db: DatabaseSync): SyncStatusResponse {
    const latestRow = db
      .prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    return {
      state: this.state,
      phase: this.phase,
      pagesFetched: this.pagesFetched,
      totalPages: this.totalPages,
      billsFetched: this.billsFetched,
      errorMessage: this.errorMessage,
      latestRun: mapSyncRunRow(latestRow),
    };
  }

  startBackgroundSync(
    db: DatabaseSync,
    client: MtLegClient,
    config: CategoriesConfig,
    onCompleted?: () => void,
  ): { runStarted: boolean } {
    if (this.running) {
      throw new SyncAlreadyRunningError();
    }
    this.running = true;
    this.state = 'running';
    this.phase = 'Starting sync...';
    this.pagesFetched = 0;
    this.totalPages = 0;
    this.billsFetched = 0;
    this.errorMessage = null;

    void this.executeSyncInternal(db, client, config)
      .then(() => {
        onCompleted?.();
      })
      .catch(() => {
        // Error is captured in sync_runs & status state
      });

    return { runStarted: true };
  }

  async runSync(
    db: DatabaseSync,
    client: MtLegClient,
    config: CategoriesConfig,
  ): Promise<SyncRunRecord> {
    if (this.running) {
      throw new SyncAlreadyRunningError();
    }
    this.running = true;
    this.state = 'running';
    this.phase = 'Starting sync...';
    this.pagesFetched = 0;
    this.totalPages = 0;
    this.billsFetched = 0;
    this.errorMessage = null;

    return this.executeSyncInternal(db, client, config);
  }

  private async executeSyncInternal(
    db: DatabaseSync,
    client: MtLegClient,
    config: CategoriesConfig,
  ): Promise<SyncRunRecord> {
    const startedAt = new Date().toISOString();
    let syncRunId: number | null = null;

    try {
      this.phase = 'Fetching active session & reference tables...';
      const active = await client.getActiveSession();
      const sessionId = active.sessionId;

      const existingCountRow = db
        .prepare('SELECT COUNT(*) as c FROM bills WHERE session_id = ?')
        .get(sessionId) as { c: number };
      const isBaseline = existingCountRow.c === 0;

      const insertRun = db
        .prepare(
          `INSERT INTO sync_runs (session_id, started_at, status, is_baseline)
           VALUES (?, ?, 'running', ?)`,
        )
        .run(sessionId, startedAt, isBaseline ? 1 : 0);
      syncRunId = Number(insertRun.lastInsertRowid);

      const [sessions, subjectCodes, legislators, committees] = await Promise.all([
        client.getSessions(),
        client.getSubjectCodes(),
        client.getLegislators(sessionId),
        client.getCommittees(sessionId),
      ]);

      this.phase = 'Fetching session bills & drafts...';
      const rawBills = await client.fetchAllSessionBills(sessionId, (p) => {
        this.pagesFetched = p.pagesFetched;
        this.totalPages = p.totalPages;
        this.billsFetched = p.billsFetched;
        this.phase = `Fetching bills (page ${p.pagesFetched} of ${p.totalPages})...`;
      });

      this.phase = 'Checking which bills & drafts have published PDF text...';
      const normalizedBills: NormalizedBill[] = rawBills.map(normalizeBill);
      const activeSessionObj = sessions.find((s) => s.id === sessionId);
      const legOrd = activeSessionObj?.legislature?.ordinals ?? '';
      const sessOrd = activeSessionObj?.ordinals ?? '';
      let lcDocsMap = new Map<string, LcDocumentInfo>();
      if (typeof client.fetchSessionLcDocuments === 'function' && legOrd && sessOrd) {
        try {
          const allLcNumbers = normalizedBills.map((b) => b.draftNumber).filter((d) => /^LC\d+$/i.test(d));
          lcDocsMap = await client.fetchSessionLcDocuments(legOrd, sessOrd, allLcNumbers);
        } catch {
          // Non-fatal: continue bill metadata sync even if docs service is temporarily unreachable
        }
      }

      this.phase = 'Normalizing, diffing, and categorizing locally...';
      const nowIso = new Date().toISOString();

      let newCount = 0;
      let updatedCount = 0;
      let introducedCount = 0;

      withTransaction(db, () => {
        // 1. Upsert sessions
        const upsertSession = db.prepare(
          `INSERT INTO sessions (id, ordinals, legislature_ordinal, type, start_date, sine_die_date, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             ordinals = excluded.ordinals,
             legislature_ordinal = excluded.legislature_ordinal,
             type = excluded.type,
             start_date = excluded.start_date,
             sine_die_date = excluded.sine_die_date,
             is_active = excluded.is_active`,
        );
        for (const s of sessions) {
          upsertSession.run(
            s.id,
            s.ordinals ?? '',
            s.legislature?.ordinals ?? '',
            s.type ?? 'REGULAR',
            s.startDate ?? null,
            s.sineDieDate ?? null,
            s.id === sessionId || s.active ? 1 : 0,
          );
        }

        // 2. Upsert official subject codes (all 156)
        const upsertSubject = db.prepare(
          `INSERT INTO subject_codes (id, code, description)
           VALUES (?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             code = excluded.code,
             description = excluded.description`,
        );
        for (const sc of subjectCodes) {
          if (sc.id != null && sc.code) {
            upsertSubject.run(sc.id, sc.code.trim().toUpperCase(), (sc.description ?? sc.code).trim());
          }
        }

        // 3. Upsert legislators
        const upsertLeg = db.prepare(
          `INSERT INTO legislators (
             id, session_id, first_name, last_name, display_name, chamber,
             party_code, party_name, district_chamber, district_number, district_name,
             is_western_mt, email
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             session_id = excluded.session_id,
             first_name = excluded.first_name,
             last_name = excluded.last_name,
             display_name = excluded.display_name,
             chamber = excluded.chamber,
             party_code = excluded.party_code,
             party_name = excluded.party_name,
             district_chamber = excluded.district_chamber,
             district_number = excluded.district_number,
             district_name = excluded.district_name,
             is_western_mt = excluded.is_western_mt,
             email = excluded.email`,
        );
        for (const l of legislators) {
          const firstName = (l.firstName ?? '').trim();
          const lastName = (l.lastName ?? '').trim();
          const displayName = (l.displayName ?? `${firstName} ${lastName}`).trim() || `Legislator #${l.id}`;
          const distChamber = l.district?.chamber ?? l.chamber ?? null;
          const distNumber = l.district?.number ?? null;
          const isWestern = isWesternMtDistrict(distChamber, distNumber, config) ? 1 : 0;
          upsertLeg.run(
            l.id,
            sessionId,
            firstName,
            lastName,
            displayName,
            l.chamber ?? null,
            l.politicalParty?.code ?? null,
            l.politicalParty?.name ?? null,
            distChamber,
            distNumber,
            l.district?.name ?? null,
            isWestern,
            l.emailAddress ?? null,
          );
        }

        // 4. Upsert standing committees
        const upsertComm = db.prepare(
          `INSERT INTO committees (id, session_id, chamber, code, name)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             session_id = excluded.session_id,
             chamber = excluded.chamber,
             code = excluded.code,
             name = excluded.name`,
        );
        for (const c of committees) {
          const code = c.committeeDetails?.committeeCode?.code ?? null;
          const name = c.committeeDetails?.committeeCode?.name ?? `Committee #${c.id}`;
          upsertComm.run(c.id, c.sessionId ?? sessionId, c.chamber ?? null, code, name);
        }

        // 5. Snapshot existing bills & subjects for diffing
        const existingBillsMap = new Map<number, ExistingBillSnapshot>();
        const existingSubjectsMap = new Map<number, string[]>();
        if (!isBaseline) {
          const prevRows = db
            .prepare(
              `SELECT id, display_number, is_introduced, has_text, short_title, latest_status_name,
                      latest_progress_category, first_seen_at, raw_hash
               FROM bills WHERE session_id = ?`,
            )
            .all(sessionId) as unknown as ExistingBillSnapshot[];
          for (const r of prevRows) {
            existingBillsMap.set(r.id, r);
          }

          const prevSubjRows = db
            .prepare(
              `SELECT bs.bill_id, bs.code FROM bill_subjects bs
               JOIN bills b ON b.id = bs.bill_id
               WHERE b.session_id = ?
               ORDER BY bs.code ASC`,
            )
            .all(sessionId) as Array<{ bill_id: number; code: string }>;
          for (const sr of prevSubjRows) {
            let arr = existingSubjectsMap.get(sr.bill_id);
            if (!arr) {
              arr = [];
              existingSubjectsMap.set(sr.bill_id, arr);
            }
            arr.push(sr.code);
          }
        }

        const sponsorMap = loadSponsorMap(db);
        const overridesMap = loadOverridesMap(db);

        const upsertBill = db.prepare(
          `INSERT INTO bills (
             id, session_id, draft_number, bill_type_code, bill_number, display_number,
             short_title, description, draft_date, sponsor_id, requester_id, requester_type,
             carrier_id, latest_status_id, latest_status_name, latest_status_date,
             latest_progress_category_id, latest_progress_category, latest_committee_id,
             is_introduced, fiscal_note, legal_note, enrolled,
             chapter_number, deadline_code_id, version_number, preintro_required, by_request_of_json,
             official_url,
             is_western_mt_signal, western_mt_reasons_json, is_mus_um_signal, mus_um_reasons_json,
             has_text, text_doc_id, text_file_name, text_doc_date, text_download_url,
             raw_hash, first_seen_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             session_id = excluded.session_id,
             draft_number = excluded.draft_number,
             bill_type_code = excluded.bill_type_code,
             bill_number = excluded.bill_number,
             display_number = excluded.display_number,
             short_title = excluded.short_title,
             description = excluded.description,
             draft_date = excluded.draft_date,
             sponsor_id = excluded.sponsor_id,
             requester_id = excluded.requester_id,
             requester_type = excluded.requester_type,
             carrier_id = excluded.carrier_id,
             latest_status_id = excluded.latest_status_id,
             latest_status_name = excluded.latest_status_name,
             latest_status_date = excluded.latest_status_date,
             latest_progress_category_id = excluded.latest_progress_category_id,
             latest_progress_category = excluded.latest_progress_category,
             latest_committee_id = excluded.latest_committee_id,
             is_introduced = excluded.is_introduced,
             fiscal_note = excluded.fiscal_note,
             legal_note = excluded.legal_note,
             enrolled = excluded.enrolled,
             chapter_number = excluded.chapter_number,
             deadline_code_id = excluded.deadline_code_id,
             version_number = excluded.version_number,
             preintro_required = excluded.preintro_required,
             by_request_of_json = excluded.by_request_of_json,
             official_url = excluded.official_url,
             is_western_mt_signal = excluded.is_western_mt_signal,
             western_mt_reasons_json = excluded.western_mt_reasons_json,
             is_mus_um_signal = excluded.is_mus_um_signal,
             mus_um_reasons_json = excluded.mus_um_reasons_json,
             has_text = excluded.has_text,
             text_doc_id = COALESCE(excluded.text_doc_id, bills.text_doc_id),
             text_file_name = COALESCE(excluded.text_file_name, bills.text_file_name),
             text_doc_date = COALESCE(excluded.text_doc_date, bills.text_doc_date),
             text_download_url = COALESCE(excluded.text_download_url, bills.text_download_url),
             raw_hash = excluded.raw_hash,
             updated_at = excluded.updated_at`,
        );

        const deleteSubjects = db.prepare('DELETE FROM bill_subjects WHERE bill_id = ?');
        const insertBillSubject = db.prepare(
          'INSERT INTO bill_subjects (bill_id, subject_code_id, code, description) VALUES (?, ?, ?, ?)',
        );
        const deleteStatuses = db.prepare('DELETE FROM bill_statuses WHERE bill_id = ?');
        const insertStatus = db.prepare(
          `INSERT INTO bill_statuses (
             id, bill_id, timestamp, status_code, status_name, chamber,
             progress_category_id, progress_category, standing_committee_id, result,
             vote_id, vote_motion, hearing_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const deleteCats = db.prepare('DELETE FROM bill_categories WHERE bill_id = ?');
        const insertCat = db.prepare(
          'INSERT INTO bill_categories (bill_id, category_id, tier, score, reasons_json) VALUES (?, ?, ?, ?, ?)',
        );
        const insertChange = db.prepare(
          `INSERT INTO bill_changes (sync_run_id, bill_id, change_type, summary, old_value, new_value, detected_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );

        for (const nb of normalizedBills) {
          const prev = existingBillsMap.get(nb.id);
          const effectiveSponsorId =
            nb.sponsorId ?? (nb.requesterType === 'LEGISLATOR' ? nb.requesterId : null);
          const sponsor = effectiveSponsorId != null ? sponsorMap.get(effectiveSponsorId) ?? null : null;
          const override = overridesMap.get(nb.id) ?? null;

          const evaluated = evaluateBillCategories(
            {
              id: nb.id,
              shortTitle: nb.shortTitle,
              description: nb.description,
              subjectCodes: nb.subjects.map((s) => ({ code: s.code, description: s.description })),
            },
            sponsor,
            override,
            config,
          );

          const lcDoc = lcDocsMap.get(nb.draftNumber.toUpperCase()) ?? null;
          const hasText = Boolean(lcDoc || nb.isIntroduced);

          const firstSeenAt = prev?.first_seen_at ?? nowIso;
          upsertBill.run(
            nb.id,
            nb.sessionId,
            nb.draftNumber,
            nb.billTypeCode,
            nb.billNumber,
            nb.displayNumber,
            nb.shortTitle,
            nb.description,
            nb.draftDate,
            nb.sponsorId,
            nb.requesterId,
            nb.requesterType,
            nb.carrierId,
            nb.latestStatusId,
            nb.latestStatusName,
            nb.latestStatusDate,
            nb.latestProgressCategoryId,
            nb.latestProgressCategory,
            nb.latestCommitteeId,
            nb.isIntroduced ? 1 : 0,
            nb.fiscalNote ? 1 : 0,
            nb.legalNote ? 1 : 0,
            nb.enrolled ? 1 : 0,
            nb.chapterNumber,
            nb.deadlineCodeId,
            nb.versionNumber,
            nb.preIntroRequired ? 1 : 0,
            JSON.stringify(nb.byRequestOf),
            nb.officialUrl,
            evaluated.westernMt.isWesternMt ? 1 : 0,
            JSON.stringify(evaluated.westernMt.reasons),
            evaluated.musUm.isMusUm ? 1 : 0,
            JSON.stringify(evaluated.musUm.reasons),
            hasText ? 1 : 0,
            lcDoc?.id ?? null,
            lcDoc?.fileName ?? null,
            lcDoc?.date ?? null,
            lcDoc?.downloadUrl ?? null,
            nb.rawHash,
            firstSeenAt,
            nowIso,
          );

          deleteSubjects.run(nb.id);
          for (const s of nb.subjects) {
            insertBillSubject.run(nb.id, s.subjectCodeId, s.code, s.description);
          }

          deleteStatuses.run(nb.id);
          for (const st of nb.statuses) {
            insertStatus.run(
              st.id,
              nb.id,
              st.timestamp,
              st.statusCode,
              st.statusName,
              st.chamber,
              st.progressCategoryId,
              st.progressCategory,
              st.standingCommitteeId,
              st.result,
              st.voteId,
              st.voteMotion,
              st.hearingId,
            );
          }

          deleteCats.run(nb.id);
          for (const m of evaluated.matches) {
            insertCat.run(nb.id, m.categoryId, m.tier, m.score, JSON.stringify(m.reasons));
          }

          if (!isBaseline && syncRunId != null) {
            if (!prev) {
              newCount++;
              insertChange.run(
                syncRunId,
                nb.id,
                'NEW_DRAFT',
                `New ${nb.isIntroduced ? 'bill' : 'draft'} ${nb.displayNumber}: ${nb.shortTitle}`,
                null,
                nb.displayNumber,
                nowIso,
              );
            } else if (prev.raw_hash !== nb.rawHash) {
              updatedCount++;
              if (prev.is_introduced === 0 && nb.isIntroduced) {
                introducedCount++;
                insertChange.run(
                  syncRunId,
                  nb.id,
                  'BILL_INTRODUCED',
                  `${prev.display_number} introduced as ${nb.displayNumber}`,
                  prev.display_number,
                  nb.displayNumber,
                  nowIso,
                );
              }
              if (
                prev.latest_status_name !== nb.latestStatusName ||
                prev.latest_progress_category !== nb.latestProgressCategory
              ) {
                const oldLabel = prev.latest_status_name ?? prev.latest_progress_category ?? 'None';
                const newLabel = nb.latestStatusName ?? nb.latestProgressCategory ?? 'None';
                insertChange.run(
                  syncRunId,
                  nb.id,
                  'STATUS_CHANGED',
                  `Status moved from "${oldLabel}" to "${newLabel}"`,
                  oldLabel,
                  newLabel,
                  nowIso,
                );
              }
              if (prev.short_title !== nb.shortTitle) {
                insertChange.run(
                  syncRunId,
                  nb.id,
                  'TITLE_CHANGED',
                  `Short title updated`,
                  prev.short_title,
                  nb.shortTitle,
                  nowIso,
                );
              }
              const oldSubjs = (existingSubjectsMap.get(nb.id) ?? []).join(', ');
              const newSubjs = nb.subjects.map((s) => s.code).join(', ');
              if (oldSubjs !== newSubjs) {
                insertChange.run(
                  syncRunId,
                  nb.id,
                  'SUBJECTS_CHANGED',
                  `Subjects updated`,
                  oldSubjs || '(none)',
                  newSubjs || '(none)',
                  nowIso,
                );
              }
            }
            if (prev && prev.has_text === 0 && hasText) {
              insertChange.run(
                syncRunId,
                nb.id,
                'TEXT_ADDED',
                `Drafted bill text published (${lcDoc?.fileName ?? nb.displayNumber})`,
                'No text',
                lcDoc?.fileName ?? nb.displayNumber,
                nowIso,
              );
            }
          }
        }

        const completedAt = new Date().toISOString();
        db.prepare(
          `UPDATE sync_runs
           SET completed_at = ?, status = 'completed', bills_fetched = ?,
               new_count = ?, updated_count = ?, introduced_count = ?
           WHERE id = ?`,
        ).run(completedAt, normalizedBills.length, newCount, updatedCount, introducedCount, syncRunId);
      });

      // Download & extract any new/updated drafted bill PDFs locally (incremental: skips unchanged docs)
      if (typeof client.downloadDocumentPdf === 'function') {
        this.phase = 'Downloading new/updated drafted bill texts locally...';
        try {
          await syncBillTexts(db, client, {
            onProgress: (p) => {
              this.phase = `Extracting local bill texts (${p.processed} of ${p.total})...`;
            },
          });
        } catch {
          // Non-fatal: bill metadata sync already succeeded cleanly
        }
      }

      // Enrich introduced bills with roll-call votes, amendments, and bill version documents
      if (typeof client.fetchBillVotes === 'function') {
        this.phase = 'Syncing votes, amendments, and bill versions for introduced bills...';
        try {
          await syncIntroducedBillExtras(db, client, {
            sessionId,
            onProgress: (p) => {
              this.phase = `Syncing votes & amendments (${p.completed} of ${p.total})...`;
            },
          });
        } catch {
          // Non-fatal: bill metadata sync already succeeded cleanly
        }
      }

      this.state = 'completed';
      this.phase = 'Completed';
      const completedRow = db
        .prepare('SELECT * FROM sync_runs WHERE id = ?')
        .get(syncRunId) as Record<string, unknown>;
      return mapSyncRunRow(completedRow)!;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.state = 'failed';
      this.phase = 'Failed';
      this.errorMessage = msg;
      const completedAt = new Date().toISOString();
      if (syncRunId != null) {
        db.prepare(
          `UPDATE sync_runs SET completed_at = ?, status = 'failed', error_message = ? WHERE id = ?`,
        ).run(completedAt, msg, syncRunId);
      } else {
        db.prepare(
          `INSERT INTO sync_runs (session_id, started_at, completed_at, status, error_message)
           VALUES (0, ?, ?, 'failed', ?)`,
        ).run(startedAt, completedAt, msg);
      }
      throw err;
    } finally {
      this.running = false;
    }
  }
}
