export type CategoryTier = 'direct' | 'indirect' | 'manual';

export interface WesternMtConfig {
  houseDistricts: number[];
  senateDistricts: number[];
  keywords: string[];
}

export interface MusUmConfig {
  subjectCodes: string[];
  umKeywords: string[];
  directKeywords: string[];
  indirectSubjectCodes: string[];
  indirectKeywords: string[];
}

export interface CategoryRule {
  id: string;
  name: string;
  description: string;
  color: string;
  directSubjectCodes: string[];
  directKeywords: string[];
  indirectSubjectCodes: string[];
  indirectKeywords: string[];
}

export interface CategoriesConfig {
  westernMt: WesternMtConfig;
  musUm: MusUmConfig;
  categories: CategoryRule[];
}

export interface SubjectRef {
  id: number;
  code: string;
  description: string;
}

export interface CategoryMatchSummary {
  categoryId: string;
  categoryName: string;
  color: string;
  tier: CategoryTier;
  score: number;
  reasons: string[];
}

export type SearchScope = 'all' | 'meta' | 'text' | 'sponsor';

export interface BillListItem {
  id: number;
  sessionId: number;
  draftNumber: string;
  billTypeCode: string | null;
  billNumber: number | null;
  displayNumber: string;
  shortTitle: string;
  description: string | null;
  draftDate: string | null;
  isIntroduced: boolean;
  fiscalNote: boolean;
  legalNote: boolean;
  enrolled: boolean;
  latestStatusCode: string | null;
  latestStatusName: string | null;
  latestStatusDate: string | null;
  latestProgressCategory: string | null;
  latestCommitteeId: number | null;
  latestCommitteeName: string | null;
  sponsorId: number | null;
  sponsorName: string | null;
  sponsorParty: string | null;
  sponsorChamber: string | null;
  sponsorDistrict: string | null;
  carrierId: number | null;
  carrierName: string | null;
  isWesternMtSignal: boolean;
  westernMtReasons: string[];
  isMusUmSignal: boolean;
  musUmReasons: string[];
  hasText: boolean;
  textFileName: string | null;
  textDocDate: string | null;
  hasLocalText: boolean;
  officialUrl: string;
  starred: boolean;
  notes: string;
  subjects: SubjectRef[];
  categories: CategoryMatchSummary[];
  matchedTier?: CategoryTier | null;
  matchedScore?: number | null;
  searchSnippet?: string | null;
  updatedAt: string;
}

export interface BillStatusEntry {
  id: number;
  timestamp: string | null;
  statusCode: string | null;
  statusName: string | null;
  chamber: string | null;
  progressCategory: string | null;
  committeeName: string | null;
  result: string | null;
  voteId?: number | null;
  voteMotion?: string | null;
  hearingId?: number | null;
  yesCount?: number | null;
  noCount?: number | null;
}

export interface BillVoteSummary {
  id: number;
  billStatusId: number | null;
  dateTime: string | null;
  chamber: string | null;
  sequence: number | null;
  motion: string | null;
  amendmentNumber: number | null;
  yesCount: number;
  noCount: number;
  otherCount: number;
  result: string | null;
}

export interface BillAmendmentEntry {
  id: number;
  billVersion: number | null;
  number: number | null;
  type: string | null;
  requestorId: number | null;
  requestorName: string | null;
  section: string | null;
}

export interface BillDocumentEntry {
  id: number;
  fileName: string;
  docType: string;
  docDate: string | null;
  downloadUrl: string | null;
}

export interface BillDetail extends BillListItem {
  chapterNumber: number | null;
  deadlineCodeId: number | null;
  versionNumber: number | null;
  preIntroRequired: boolean;
  byRequestOf: string[];
  voteHistoryUrl: string | null;
  includeCategories: string[];
  excludeCategories: string[];
  statuses: BillStatusEntry[];
  votes: BillVoteSummary[];
  amendments: BillAmendmentEntry[];
  documents: BillDocumentEntry[];
  changes: ChangeItem[];
  textContent: string | null;
  textPageCount: number | null;
  textExtractedAt: string | null;
  localPdfUrl: string | null;
  textDownloadUrl: string | null;
}

export interface BillOverridePatch {
  starred?: boolean;
  notes?: string;
  includeCategories?: string[];
  excludeCategories?: string[];
}

export interface BillFilters {
  category?: string;
  tier?: CategoryTier;
  subjects?: string[];
  subjectMode?: 'any' | 'all';
  westernMtOnly?: boolean;
  musUmOnly?: boolean;
  hasTextOnly?: boolean;
  introducedOnly?: boolean;
  fiscalNoteOnly?: boolean;
  legalNoteOnly?: boolean;
  enrolledOnly?: boolean;
  stage?: string;
  stages?: string[];
  statuses?: string[];
  statusDateFrom?: string;
  statusDateTo?: string;
  billType?: string;
  billTypes?: string[];
  party?: string;
  parties?: string[];
  chamber?: string;
  chambers?: string[];
  committeeIds?: number[];
  sponsorIds?: number[];
  carrierIds?: number[];
  billIds?: number[];
  starredOnly?: boolean;
  changedWindow?: '24h' | '7d' | 'all' | string;
  q?: string;
  searchScope?: SearchScope;
  includeFacets?: boolean;
  sortBy?: 'score' | 'updated' | 'number' | 'title' | 'stage';
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface BillFacets {
  billTypes: Record<string, number>;
  chambers: Record<string, number>;
  parties: Record<string, number>;
  stages: Record<string, number>;
  statuses: Record<string, number>;
  committees: Record<string, number>;
  sponsors: Record<string, number>;
  carriers: Record<string, number>;
  subjects: Record<string, number>;
  flags: {
    westernMt: number;
    musUm: number;
    hasText: number;
    introduced: number;
    fiscalNote: number;
    legalNote: number;
    enrolled: number;
    starred: number;
  };
}

export interface FilterOptionsResponse {
  billTypes: Array<{ code: string; label: string; count: number }>;
  chambers: Array<{ code: string; label: string; count: number }>;
  parties: Array<{ code: string; label: string; count: number }>;
  stages: Array<{ stage: string; count: number }>;
  statuses: Array<{ name: string; count: number }>;
  committees: Array<{ id: number; name: string; chamber: string | null; count: number }>;
  sponsors: Array<{
    id: number;
    name: string;
    party: string | null;
    chamber: string | null;
    district: string | null;
    count: number;
  }>;
  carriers: Array<{
    id: number;
    name: string;
    party: string | null;
    chamber: string | null;
    district: string | null;
    count: number;
  }>;
  subjects: Array<{ code: string; description: string; count: number }>;
}

export interface BillsResponse {
  items: BillListItem[];
  total: number;
  page: number;
  pageSize: number;
  facets?: BillFacets;
}

export interface CategorySummary {
  id: string;
  name: string;
  description: string;
  color: string;
  total: number;
  direct: number;
  indirect: number;
  manual: number;
  westernMtSignal: number;
  musUmSignal: number;
  starred: number;
}

export interface SubjectSummary {
  id: number;
  code: string;
  description: string;
  total: number;
  introduced: number;
  westernMtSignal: number;
  musUmSignal: number;
  starred: number;
}

export type ChangeType =
  | 'NEW_DRAFT'
  | 'BILL_INTRODUCED'
  | 'STATUS_CHANGED'
  | 'TITLE_CHANGED'
  | 'SUBJECTS_CHANGED'
  | 'TEXT_ADDED';

export interface ChangeItem {
  id: number;
  syncRunId: number;
  billId: number;
  displayNumber: string;
  shortTitle: string;
  changeType: ChangeType;
  summary: string;
  oldValue: string | null;
  newValue: string | null;
  detectedAt: string;
  isWesternMtSignal: boolean;
  isMusUmSignal: boolean;
  categories: string[];
}

export interface SyncRunRecord {
  id: number;
  sessionId: number;
  startedAt: string;
  completedAt: string | null;
  status: 'running' | 'completed' | 'failed';
  isBaseline: boolean;
  billsFetched: number;
  newCount: number;
  updatedCount: number;
  introducedCount: number;
  errorMessage: string | null;
}

export interface SyncStatusResponse {
  state: 'idle' | 'running' | 'completed' | 'failed';
  phase: string | null;
  pagesFetched: number;
  totalPages: number;
  billsFetched: number;
  errorMessage: string | null;
  latestRun: SyncRunRecord | null;
}

export interface ChangesResponse {
  runs: SyncRunRecord[];
  items: ChangeItem[];
  total: number;
}

export interface OverviewResponse {
  session: {
    id: number;
    ordinals: string;
    legislatureOrdinal: string;
    type: string;
    startDate: string | null;
  } | null;
  latestSync: SyncRunRecord | null;
  kpis: {
    totalBills: number;
    introducedCount: number;
    draftCount: number;
    hasTextCount: number;
    inCommitteeCount: number;
    fiscalNoteCount: number;
    legalNoteCount: number;
    westernMtWaterCount: number;
    westernMtWaterRegionalCount: number;
    westernMtWaterWithTextCount: number;
    westernMtSignalTotal: number;
    musUmCount: number;
    starredCount: number;
    changesLast24h: number;
  };
  categories: CategorySummary[];
  topSubjects: SubjectSummary[];
  stageBreakdown: Array<{ stage: string; count: number }>;
  chamberPartyBreakdown: Array<{ chamber: string; party: string; count: number }>;
  recentChanges: ChangeItem[];
}

export interface SavedFilterPreset {
  id: string;
  name: string;
  filters: Record<string, unknown>;
  createdAt: string;
}

export interface CustomBillList {
  id: string;
  name: string;
  description: string;
  billIds: number[];
  createdAt: string;
  updatedAt: string;
}
