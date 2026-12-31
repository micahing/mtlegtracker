import type {
  BillFacets,
  BillFilters,
  BillListItem,
  BillsResponse,
  CategoryTier,
  SearchScope,
} from './types.js';
import {
  extractTextSnippet,
  matchesSearchQuery,
  parseSearchQuery,
} from './searchQuery.js';

/** Compact status entry: [statusName, progressCategory, committeeId, dateYmd] */
export type CompactStatusTuple = [
  statusName: string | null,
  progressCategory: string | null,
  committeeId: number | null,
  dateYmd: string | null,
];

export interface FilterEngineContext {
  statusHistoryByBill?: Map<number, CompactStatusTuple[]>;
  billTextByBill?: Map<number, string>;
}

export const BILL_TYPE_LABELS: Record<string, string> = {
  HB: 'House Bill (HB)',
  HJ: 'House Joint Resolution (HJ)',
  HR: 'House Resolution (HR)',
  SB: 'Senate Bill (SB)',
  SJ: 'Senate Joint Resolution (SJ)',
  SR: 'Senate Resolution (SR)',
  DRAFT: "LCs Not Introduced",
};

export const BILL_TYPE_ORDER = ['HB', 'HJ', 'HR', 'SB', 'SJ', 'SR', 'DRAFT'];

export function getEffectiveBillType(bill: BillListItem): string {
  return bill.isIntroduced && bill.billTypeCode ? bill.billTypeCode.toUpperCase() : 'DRAFT';
}

export function compareBillNumbers(a: BillListItem, b: BillListItem, dir: 'asc' | 'desc'): number {
  if (a.isIntroduced !== b.isIntroduced) return a.isIntroduced ? -1 : 1;
  const factor = dir === 'asc' ? 1 : -1;
  if (a.isIntroduced && b.isIntroduced) {
    const typeCmp = (a.billTypeCode ?? '').localeCompare(b.billTypeCode ?? '');
    if (typeCmp !== 0) return typeCmp * factor;
    const numCmp = (a.billNumber ?? 0) - (b.billNumber ?? 0);
    if (numCmp !== 0) return numCmp * factor;
  }
  const draftCmp = a.draftNumber.localeCompare(b.draftNumber, undefined, { numeric: true });
  if (draftCmp !== 0) return draftCmp * factor;
  return a.id - b.id;
}

function dateInRange(dateStr: string | null | undefined, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  if (!dateStr) return false;
  const ymd = dateStr.slice(0, 10);
  if (from && ymd < from) return false;
  if (to && ymd > to) return false;
  return true;
}

function createEmptyFacets(): BillFacets {
  return {
    billTypes: {},
    chambers: {},
    parties: {},
    stages: {},
    statuses: {},
    committees: {},
    sponsors: {},
    carriers: {},
    subjects: {},
    flags: {
      westernMt: 0,
      musUm: 0,
      hasText: 0,
      introduced: 0,
      fiscalNote: 0,
      legalNote: 0,
      enrolled: 0,
      starred: 0,
    },
  };
}

function inc(map: Record<string, number>, key: string | number | null | undefined): void {
  if (key == null || key === '') return;
  const k = String(key);
  map[k] = (map[k] ?? 0) + 1;
}

export function filterAndFacetBills(
  allBills: BillListItem[],
  filters: BillFilters = {},
  context: FilterEngineContext = {},
): BillsResponse {
  const billTypeSet = new Set(
    [...(filters.billTypes ?? []), ...(filters.billType ? [filters.billType] : [])]
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  );
  const chamberSet = new Set(
    [...(filters.chambers ?? []), ...(filters.chamber ? [filters.chamber] : [])]
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  );
  const partySet = new Set(
    [...(filters.parties ?? []), ...(filters.party ? [filters.party] : [])]
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  );
  const stageSet = new Set(
    [...(filters.stages ?? []), ...(filters.stage ? [filters.stage] : [])]
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const statusSet = new Set((filters.statuses ?? []).map((s) => s.trim()).filter(Boolean));
  const committeeSet = new Set((filters.committeeIds ?? []).filter((n) => Number.isInteger(n) && n > 0));
  const sponsorSet = new Set((filters.sponsorIds ?? []).filter((n) => Number.isInteger(n) && n > 0));
  const carrierSet = new Set((filters.carrierIds ?? []).filter((n) => Number.isInteger(n) && n > 0));
  const billIdFilterSet =
    filters.billIds !== undefined
      ? new Set(filters.billIds.filter((n) => Number.isInteger(n) && n > 0))
      : null;
  const subjCodes = (filters.subjects ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean);
  const subjectMode = filters.subjectMode === 'all' ? 'all' : 'any';

  const dateFrom = filters.statusDateFrom?.trim() || undefined;
  const dateTo = filters.statusDateTo?.trim() || undefined;
  const hasDateRange = Boolean(dateFrom || dateTo);

  const searchScope: SearchScope = filters.searchScope ?? 'all';
  const parsedQ = parseSearchQuery(filters.q ?? '');
  const includeFacets = Boolean(filters.includeFacets);
  const facets = includeFacets ? createEmptyFacets() : undefined;

  const matched: BillListItem[] = [];

  for (const bill of allBills) {
    let matchedTier: CategoryTier | null = bill.matchedTier ?? null;
    let matchedScore: number | null = bill.matchedScore ?? null;

    // 1. Non-disjunctive base constraints (category, tier, flags, search query)
    if (filters.category) {
      const cat = bill.categories.find((c) => c.categoryId === filters.category);
      if (!cat) continue;
      if (filters.tier && cat.tier !== filters.tier) continue;
      matchedTier = cat.tier;
      matchedScore = cat.score;
    } else if (filters.tier) {
      if (!bill.categories.some((c) => c.tier === filters.tier)) continue;
    }

    if (billIdFilterSet && !billIdFilterSet.has(bill.id)) continue;

    if (filters.westernMtOnly && !bill.isWesternMtSignal) continue;
    if (filters.musUmOnly && !bill.isMusUmSignal) continue;
    if (filters.hasTextOnly && !bill.hasText) continue;
    if (filters.introducedOnly && !bill.isIntroduced) continue;
    if (filters.fiscalNoteOnly && !bill.fiscalNote) continue;
    if (filters.legalNoteOnly && !bill.legalNote) continue;
    if (filters.enrolledOnly && !bill.enrolled) continue;
    if (filters.starredOnly && !bill.starred) continue;

    // If a date range is set with NO stage or status selected, filter by latestStatusDate / draftDate
    if (hasDateRange && statusSet.size === 0 && stageSet.size === 0) {
      if (!dateInRange(bill.latestStatusDate ?? bill.draftDate, dateFrom, dateTo)) {
        continue;
      }
    }

    const billText = context.billTextByBill?.get(bill.id) ?? null;
    if (parsedQ.raw) {
      const ok = matchesSearchQuery(
        {
          displayNumber: bill.displayNumber,
          draftNumber: bill.draftNumber,
          shortTitle: bill.shortTitle,
          description: bill.description,
          sponsorName: bill.sponsorName,
          sponsorDistrict: bill.sponsorDistrict,
          carrierName: bill.carrierName,
          committeeName: bill.latestCommitteeName,
          subjectsText: bill.subjects.map((s) => `${s.code} ${s.description}`).join(' '),
          billText,
        },
        parsedQ,
        searchScope,
      );
      if (!ok) continue;
    }

    // 2. Evaluate 9 disjunctive facet dimensions in a single pass
    const history = context.statusHistoryByBill?.get(bill.id);
    const effectiveType = getEffectiveBillType(bill);
    const billStage = bill.latestProgressCategory ?? 'Unassigned';

    const okBillType = billTypeSet.size === 0 || billTypeSet.has(effectiveType);
    const okChamber =
      chamberSet.size === 0 ||
      Boolean(bill.sponsorChamber && chamberSet.has(bill.sponsorChamber.toUpperCase()));
    const okParty =
      partySet.size === 0 ||
      Boolean(bill.sponsorParty && partySet.has(bill.sponsorParty.toUpperCase()));

    let okStage = true;
    if (stageSet.size > 0) {
      if (hasDateRange && statusSet.size === 0 && history && history.length > 0) {
        okStage = history.some(
          ([, prog, , dt]) => stageSet.has(prog ?? 'Unassigned') && dateInRange(dt, dateFrom, dateTo),
        );
      } else {
        okStage = stageSet.has(billStage);
      }
    }

    let okStatus = true;
    if (statusSet.size > 0) {
      if (hasDateRange && history && history.length > 0) {
        okStatus = history.some(
          ([stName, , , dt]) => Boolean(stName && statusSet.has(stName) && dateInRange(dt, dateFrom, dateTo)),
        );
      } else if (hasDateRange) {
        okStatus = Boolean(
          bill.latestStatusName &&
            statusSet.has(bill.latestStatusName) &&
            dateInRange(bill.latestStatusDate, dateFrom, dateTo),
        );
      } else {
        okStatus = Boolean(bill.latestStatusName && statusSet.has(bill.latestStatusName));
      }
    }

    let okCommittee = true;
    if (committeeSet.size > 0) {
      if (bill.latestCommitteeId != null && committeeSet.has(bill.latestCommitteeId)) {
        okCommittee = true;
      } else if (history && history.length > 0) {
        okCommittee = history.some(([, , cid]) => cid != null && committeeSet.has(cid));
      } else {
        okCommittee = false;
      }
    }

    const okSponsor =
      sponsorSet.size === 0 || (bill.sponsorId != null && sponsorSet.has(bill.sponsorId));
    const okCarrier =
      carrierSet.size === 0 || (bill.carrierId != null && carrierSet.has(bill.carrierId));

    let okSubjects = true;
    if (subjCodes.length > 0) {
      const billSubjSet = new Set(bill.subjects.map((s) => s.code.toUpperCase()));
      okSubjects =
        subjectMode === 'all'
          ? subjCodes.every((code) => billSubjSet.has(code))
          : subjCodes.some((code) => billSubjSet.has(code));
    }

    const failCount =
      (okBillType ? 0 : 1) +
      (okChamber ? 0 : 1) +
      (okParty ? 0 : 1) +
      (okStage ? 0 : 1) +
      (okStatus ? 0 : 1) +
      (okCommittee ? 0 : 1) +
      (okSponsor ? 0 : 1) +
      (okCarrier ? 0 : 1) +
      (okSubjects ? 0 : 1);

    if (facets && failCount <= 1) {
      if (failCount === 0 || !okBillType) inc(facets.billTypes, effectiveType);
      if (failCount === 0 || !okChamber) inc(facets.chambers, bill.sponsorChamber?.toUpperCase());
      if (failCount === 0 || !okParty) inc(facets.parties, bill.sponsorParty?.toUpperCase());
      if (failCount === 0 || !okStage) {
        if (hasDateRange && statusSet.size === 0 && history && history.length > 0) {
          const seenStages = new Set<string>();
          for (const [, prog, , dt] of history) {
            if (dateInRange(dt, dateFrom, dateTo)) {
              seenStages.add(prog ?? 'Unassigned');
            }
          }
          for (const st of seenStages) inc(facets.stages, st);
        } else {
          inc(facets.stages, billStage);
        }
      }
      if (failCount === 0 || !okStatus) {
        if (hasDateRange && history && history.length > 0) {
          const seenStatuses = new Set<string>();
          for (const [stName, , , dt] of history) {
            if (stName && dateInRange(dt, dateFrom, dateTo)) {
              seenStatuses.add(stName);
            }
          }
          for (const sn of seenStatuses) inc(facets.statuses, sn);
        } else {
          inc(facets.statuses, bill.latestStatusName);
        }
      }
      if (failCount === 0 || !okCommittee) {
        const seenComms = new Set<number>();
        if (bill.latestCommitteeId != null) seenComms.add(bill.latestCommitteeId);
        if (history) {
          for (const [, , cid] of history) {
            if (cid != null) seenComms.add(cid);
          }
        }
        for (const cid of seenComms) inc(facets.committees, cid);
      }
      if (failCount === 0 || !okSponsor) inc(facets.sponsors, bill.sponsorId);
      if (failCount === 0 || !okCarrier) inc(facets.carriers, bill.carrierId);
      if (failCount === 0 || !okSubjects) {
        for (const s of bill.subjects) {
          inc(facets.subjects, s.code.toUpperCase());
        }
      }
    }

    if (failCount > 0) continue;

    if (facets) {
      if (bill.isWesternMtSignal) facets.flags.westernMt++;
      if (bill.isMusUmSignal) facets.flags.musUm++;
      if (bill.hasText) facets.flags.hasText++;
      if (bill.isIntroduced) facets.flags.introduced++;
      if (bill.fiscalNote) facets.flags.fiscalNote++;
      if (bill.legalNote) facets.flags.legalNote++;
      if (bill.enrolled) facets.flags.enrolled++;
      if (bill.starred) facets.flags.starred++;
    }

    let searchSnippet: string | null | undefined;
    if (parsedQ.raw && billText && (searchScope === 'all' || searchScope === 'text')) {
      searchSnippet = extractTextSnippet(billText, parsedQ, 180);
    }

    const item =
      filters.category || searchSnippet !== undefined
        ? {
            ...bill,
            ...(filters.category ? { matchedTier, matchedScore } : {}),
            ...(searchSnippet !== undefined ? { searchSnippet } : {}),
          }
        : bill;

    matched.push(item);
  }

  const sortBy = filters.sortBy ?? (filters.category ? 'score' : 'number');
  const sortDir = filters.sortDir ?? (filters.category ? 'desc' : 'asc');
  const factor = sortDir === 'asc' ? 1 : -1;

  matched.sort((a, b) => {
    switch (sortBy) {
      case 'score': {
        const diff = filters.category
          ? (a.matchedScore ?? 0) - (b.matchedScore ?? 0)
          : (a.isWesternMtSignal ? 1 : 0) - (b.isWesternMtSignal ? 1 : 0);
        if (diff !== 0) return diff * factor;
        if (a.isWesternMtSignal !== b.isWesternMtSignal) return a.isWesternMtSignal ? -1 : 1;
        return compareBillNumbers(a, b, 'asc');
      }
      case 'title':
        return a.shortTitle.localeCompare(b.shortTitle, undefined, { sensitivity: 'base' }) * factor;
      case 'stage': {
        const cmp = (a.latestProgressCategory ?? '').localeCompare(b.latestProgressCategory ?? '');
        if (cmp !== 0) return cmp * factor;
        return compareBillNumbers(a, b, 'asc');
      }
      case 'updated': {
        const da = a.latestStatusDate ?? a.draftDate ?? a.updatedAt ?? '';
        const db = b.latestStatusDate ?? b.draftDate ?? b.updatedAt ?? '';
        const cmp = da.localeCompare(db);
        if (cmp !== 0) return cmp * factor;
        return b.id - a.id;
      }
      case 'number':
      default:
        return compareBillNumbers(a, b, sortDir);
    }
  });

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(Math.max(1, filters.pageSize ?? 50), 20000);
  const start = (page - 1) * pageSize;

  return {
    items: matched.slice(start, start + pageSize),
    total: matched.length,
    page,
    pageSize,
    ...(facets ? { facets } : {}),
  };
}
