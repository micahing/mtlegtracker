import type { CategoriesConfig, CategoryRule, CategoryTier } from '../shared/types.js';

export interface CategorizableBill {
  id: number;
  shortTitle: string;
  description: string | null;
  subjectCodes: Array<{ code: string; description: string }>;
}

export type SponsorRegionInfo = {
  displayName: string;
  districtChamber: string | null;
  districtNumber: number | null;
} | null;

export type BillOverrideInput = {
  includeCategories: string[];
  excludeCategories: string[];
} | null;

export interface WesternMtResult {
  isWesternMt: boolean;
  reasons: string[];
}

export interface MusUmResult {
  isMusUm: boolean;
  reasons: string[];
}

export interface CategoryMatchResult {
  categoryId: string;
  tier: CategoryTier;
  score: number;
  reasons: string[];
}

const regexCache = new Map<string, RegExp>();

function escapeRegex(phrase: string): string {
  return phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getWordBoundaryRegex(phrase: string): RegExp {
  const key = phrase.toLowerCase();
  let re = regexCache.get(key);
  if (!re) {
    re = new RegExp(`(?<![a-z0-9])${escapeRegex(key)}(?![a-z0-9])`, 'i');
    regexCache.set(key, re);
  }
  return re;
}

function matchKeywords(text: string, keywords: string[]): string[] {
  const matched: string[] = [];
  for (const kw of keywords) {
    if (getWordBoundaryRegex(kw).test(text)) {
      matched.push(kw);
    }
  }
  return matched;
}

export function isWesternMtDistrict(
  chamber: string | null,
  districtNumber: number | null,
  config: CategoriesConfig,
): boolean {
  if (!chamber || districtNumber == null) return false;
  const upper = chamber.toUpperCase();
  if (upper === 'HOUSE') {
    return config.westernMt.houseDistricts.includes(districtNumber);
  }
  if (upper === 'SENATE') {
    return config.westernMt.senateDistricts.includes(districtNumber);
  }
  return false;
}

export function evaluateWesternMtSignal(
  bill: CategorizableBill,
  sponsor: SponsorRegionInfo,
  config: CategoriesConfig,
): WesternMtResult {
  const reasons: string[] = [];
  const text = `${bill.shortTitle ?? ''} ${bill.description ?? ''}`;

  const matchedGeo = matchKeywords(text, config.westernMt.keywords);
  for (const kw of matchedGeo) {
    reasons.push(`Location: ${kw}`);
  }

  if (sponsor && isWesternMtDistrict(sponsor.districtChamber, sponsor.districtNumber, config)) {
    const prefix = sponsor.districtChamber?.toUpperCase() === 'SENATE' ? 'SD' : 'HD';
    reasons.push(`Sponsor: ${sponsor.displayName} (${prefix} ${sponsor.districtNumber})`);
  }

  return {
    isWesternMt: reasons.length > 0,
    reasons,
  };
}

export const MUS_UM_CATEGORY_ID = 'mus-university-of-montana';

export function evaluateMusUmSignal(
  bill: CategorizableBill,
  override: BillOverrideInput,
  config: CategoriesConfig,
): MusUmResult {
  if (override?.excludeCategories.includes(MUS_UM_CATEGORY_ID)) {
    return { isMusUm: false, reasons: [] };
  }
  if (override?.includeCategories.includes(MUS_UM_CATEGORY_ID)) {
    return { isMusUm: true, reasons: ['Manually tagged MUS / University of Montana'] };
  }

  const musUm = config.musUm;
  if (!musUm) return { isMusUm: false, reasons: [] };

  const reasons: string[] = [];
  const text = `${bill.shortTitle ?? ''} ${bill.description ?? ''}`;
  const subjectMap = new Map<string, string>();
  for (const s of bill.subjectCodes) {
    subjectMap.set(s.code.toUpperCase(), s.description);
  }

  for (const code of musUm.subjectCodes) {
    const desc = subjectMap.get(code.toUpperCase());
    if (desc !== undefined) {
      reasons.push(`Subject: ${desc} (${code.toUpperCase()})`);
    }
  }

  for (const kw of matchKeywords(text, musUm.umKeywords)) {
    reasons.push(`UM Specific: ${kw}`);
  }

  for (const kw of matchKeywords(text, musUm.directKeywords)) {
    reasons.push(`MUS / Higher Ed: ${kw}`);
  }

  if (reasons.length === 0) {
    const matchedIndirectKw = matchKeywords(text, musUm.indirectKeywords);
    if (matchedIndirectKw.length > 0) {
      const matchedIndirectSubjs = musUm.indirectSubjectCodes
        .map((c) => c.toUpperCase())
        .filter((c) => subjectMap.has(c));
      if (matchedIndirectSubjs.length > 0) {
        for (const c of matchedIndirectSubjs) {
          reasons.push(`Related Subject: ${subjectMap.get(c)} (${c})`);
        }
        for (const kw of matchedIndirectKw) {
          reasons.push(`Keyword: ${kw}`);
        }
      } else if (bill.subjectCodes.length === 0) {
        for (const kw of matchedIndirectKw) {
          reasons.push(`Draft keyword (no subjects yet): ${kw}`);
        }
      }
    }
  }

  return {
    isMusUm: reasons.length > 0,
    reasons,
  };
}

function evaluateSingleCategory(
  bill: CategorizableBill,
  text: string,
  subjectMap: Map<string, string>,
  rule: CategoryRule,
  isWesternMt: boolean,
): CategoryMatchResult | null {
  const directReasons: string[] = [];
  let directScore = 0;

  for (const code of rule.directSubjectCodes) {
    const desc = subjectMap.get(code.toUpperCase());
    if (desc !== undefined) {
      directScore += 100;
      directReasons.push(`Subject: ${desc} (${code.toUpperCase()})`);
    }
  }

  const matchedDirectKw = matchKeywords(text, rule.directKeywords);
  for (const kw of matchedDirectKw) {
    directScore += 80;
    directReasons.push(`Keyword: ${kw}`);
  }

  if (directReasons.length > 0) {
    return {
      categoryId: rule.id,
      tier: 'direct',
      score: directScore + (isWesternMt ? 25 : 0),
      reasons: directReasons,
    };
  }

  const matchedIndirectKw = matchKeywords(text, rule.indirectKeywords);
  if (matchedIndirectKw.length === 0) {
    return null;
  }

  const matchedIndirectSubjects: Array<{ code: string; desc: string }> = [];
  for (const code of rule.indirectSubjectCodes) {
    const desc = subjectMap.get(code.toUpperCase());
    if (desc !== undefined) {
      matchedIndirectSubjects.push({ code: code.toUpperCase(), desc });
    }
  }

  if (matchedIndirectSubjects.length > 0) {
    const reasons = [
      ...matchedIndirectSubjects.map((s) => `Related Subject: ${s.desc} (${s.code})`),
      ...matchedIndirectKw.map((kw) => `Keyword: ${kw}`),
    ];
    return {
      categoryId: rule.id,
      tier: 'indirect',
      score: 50 + (isWesternMt ? 25 : 0),
      reasons,
    };
  }

  // Subjectless pre-session LC draft fallback
  if (bill.subjectCodes.length === 0) {
    return {
      categoryId: rule.id,
      tier: 'indirect',
      score: 40 + (isWesternMt ? 25 : 0),
      reasons: matchedIndirectKw.map((kw) => `Draft keyword (no subjects yet): ${kw}`),
    };
  }

  return null;
}

export function evaluateBillCategories(
  bill: CategorizableBill,
  sponsor: SponsorRegionInfo,
  override: BillOverrideInput,
  config: CategoriesConfig,
): { westernMt: WesternMtResult; musUm: MusUmResult; matches: CategoryMatchResult[] } {
  const westernMt = evaluateWesternMtSignal(bill, sponsor, config);
  const musUm = evaluateMusUmSignal(bill, override, config);
  const text = `${bill.shortTitle ?? ''} ${bill.description ?? ''}`;
  const subjectMap = new Map<string, string>();
  for (const s of bill.subjectCodes) {
    subjectMap.set(s.code.toUpperCase(), s.description);
  }

  const includeSet = new Set(override?.includeCategories ?? []);
  const excludeSet = new Set(override?.excludeCategories ?? []);
  const matches: CategoryMatchResult[] = [];

  for (const rule of config.categories) {
    if (excludeSet.has(rule.id)) {
      continue;
    }
    if (includeSet.has(rule.id)) {
      matches.push({
        categoryId: rule.id,
        tier: 'manual',
        score: 1000,
        reasons: ['Manually added to collection'],
      });
      continue;
    }
    const autoMatch = evaluateSingleCategory(bill, text, subjectMap, rule, westernMt.isWesternMt);
    if (autoMatch) {
      matches.push(autoMatch);
    }
  }

  return { westernMt, musUm, matches };
}
