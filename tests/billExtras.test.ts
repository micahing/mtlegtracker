import { describe, it, expect } from 'vitest';
import { openDatabase } from '../server/db.js';
import { loadCategoriesConfig } from '../server/configLoader.js';
import { normalizeBill, type MtLegClient, type RawBill } from '../server/mtlegClient.js';
import { SyncManager } from '../server/syncService.js';
import { getBillDetail } from '../server/queryService.js';
import { syncBillExtrasForBill } from '../server/billExtrasService.js';

const config = loadCategoriesConfig();

describe('Phase 3 bill metadata, votes, amendments, and documents', () => {
  it('normalizes richer bill metadata (chapter, version, preIntroRequired, byRequestOf, vote refs)', () => {
    const raw: RawBill = {
      id: 5493,
      sessionId: 3,
      billNumber: 161,
      billType: { id: 4, code: 'SB', description: 'Senate Bill' },
      sponsorId: 160,
      carrierId: 44,
      deadlineCodeId: 3,
      sessionLawChapterNumber: 193,
      versionNumber: 2,
      enrolled: true,
      draft: {
        draftNumber: 'LC0013',
        shortTitle: 'Generally revise water permitting laws',
        description: null,
        date: '2026-09-04T10:34:39',
        fiscalNote: true,
        legalNote: true,
        preIntroRequired: true,
        byRequestOfs: [{ name: 'Department of Natural Resources and Conservation' }],
        requesterId: 160,
        requesterType: 'LEGISLATOR',
        subjects: [],
        billStatuses: [
          {
            id: 109022,
            timeStamp: '2027-01-24T14:17:00',
            standingCommitteeId: 12,
            scheduledBillHearingId: 88,
            result: 'BILL_PASSED',
            vote: { id: 284, motion: 'Do Pass', dateTime: '2027-01-24T14:17:31' },
            billStatusCode: { code: '556', name: '(S) 2nd Reading', chamber: 'SENATE' },
            billProgressCategory: { id: 7, description: 'First Chamber 2nd Reading Process' },
          },
        ],
      },
    };

    const norm = normalizeBill(raw);
    expect(norm.chapterNumber).toBe(193);
    expect(norm.deadlineCodeId).toBe(3);
    expect(norm.versionNumber).toBe(2);
    expect(norm.preIntroRequired).toBe(true);
    expect(norm.byRequestOf).toEqual(['Department of Natural Resources and Conservation']);
    expect(norm.statuses[0].voteId).toBe(284);
    expect(norm.statuses[0].voteMotion).toBe('Do Pass');
    expect(norm.statuses[0].hearingId).toBe(88);
  });

  it('syncs and returns votes, amendments, and bill version documents in getBillDetail', async () => {
    const db = openDatabase(':memory:');
    try {
      const bills: RawBill[] = [
        {
          id: 5493,
          sessionId: 3,
          billNumber: 161,
          billType: { id: 4, code: 'SB', description: 'Senate Bill' },
          sponsorId: 160,
          deadlineCodeId: 3,
          versionNumber: 1,
          draft: {
            draftNumber: 'LC0013',
            shortTitle: 'Generally revise water permitting laws',
            date: '2026-09-04T10:34:39',
            fiscalNote: true,
            legalNote: false,
            preIntroRequired: true,
            byRequestOfs: [{ description: 'Water Policy Interim Committee' }],
            requesterId: 160,
            requesterType: 'LEGISLATOR',
            subjects: [],
            billStatuses: [
              {
                id: 109022,
                timeStamp: '2027-01-24T14:17:00',
                result: 'BILL_PASSED',
                vote: { id: 284, motion: 'Do Pass' },
                billStatusCode: { code: '556', name: '(S) 2nd Reading', chamber: 'SENATE' },
                billProgressCategory: { id: 7, description: 'First Chamber 2nd Reading Process' },
              },
            ],
          },
        },
      ];

      const mockClient = {
        getActiveSession: async () => ({ id: 2, sessionId: 3 }),
        getSessions: async () => [
          {
            id: 3,
            ordinals: '20271',
            type: 'REGULAR',
            active: true,
            startDate: '2027-01-04T07:00:00',
            legislature: { id: 3, ordinals: '70' },
          },
        ],
        getSubjectCodes: async () => [],
        getLegislators: async () => [
          {
            id: 160,
            firstName: 'Alex',
            lastName: 'Stream',
            displayName: 'Alex Stream',
            chamber: 'SENATE',
            politicalParty: { code: 'R', name: 'Republican' },
            district: { chamber: 'SENATE', number: 45, name: 'SENATE DISTRICT 45' },
          },
        ],
        getCommittees: async () => [],
        fetchAllSessionBills: async () => bills,
        fetchBillVotes: async () => [
          {
            id: 284,
            dateTime: '2027-01-24T14:17:31',
            motion: 'Do Pass',
            amendmentNumber: null,
            systemId: { chamber: 'SENATE', sequence: 202 },
            billStatus: { id: 109022, result: 'BILL_PASSED' },
            legislatorVotes: [
              { legislatorId: 1, voteType: 'YES' },
              { legislatorId: 2, voteType: 'YES' },
              { legislatorId: 3, voteType: 'NO' },
              { legislatorId: 4, voteType: 'EXCUSED' },
            ],
          },
        ],
        fetchBillAmendments: async () => [
          {
            id: 105,
            billVersion: 1,
            number: 1,
            type: 'COMMITTEE',
            requestorId: 160,
            section: 'Section 2',
          },
        ],
        fetchBillVersionDocuments: async () => [
          {
            id: 17042087,
            fileName: 'SB0161_1.pdf',
            date: '2026-12-30 19:20:57 -0700',
            attributes: [
              { name: 'DocumentLink', stringValue: 'https://docs.legmt.gov/download-ticket?ticketId=abc' },
            ],
          },
        ],
      } as unknown as MtLegClient;

      const mgr = new SyncManager();
      await mgr.runSync(db, mockClient, config);
      await syncBillExtrasForBill(db, mockClient, 5493);

      const detail = getBillDetail(db, 5493, config)!;
      expect(detail.preIntroRequired).toBe(true);
      expect(detail.versionNumber).toBe(1);
      expect(detail.byRequestOf).toEqual(['Water Policy Interim Committee']);
      expect(detail.voteHistoryUrl).toBe('https://votes.legmt.gov/#/vote-history/5493');

      expect(detail.votes).toHaveLength(1);
      expect(detail.votes[0].yesCount).toBe(2);
      expect(detail.votes[0].noCount).toBe(1);
      expect(detail.votes[0].otherCount).toBe(1);
      expect(detail.votes[0].motion).toBe('Do Pass');

      expect(detail.statuses[0].voteId).toBe(284);
      expect(detail.statuses[0].yesCount).toBe(2);
      expect(detail.statuses[0].noCount).toBe(1);

      expect(detail.amendments).toHaveLength(1);
      expect(detail.amendments[0].type).toBe('COMMITTEE');
      expect(detail.amendments[0].requestorName).toBe('Alex Stream');

      expect(detail.documents).toHaveLength(1);
      expect(detail.documents[0].fileName).toBe('SB0161_1.pdf');
      expect(detail.documents[0].downloadUrl).toContain('download-ticket');
    } finally {
      db.close();
    }
  });
});
