import type { SearchScope } from './types.js';

export interface ParsedSearchQuery {
  raw: string;
  /** Positive terms / quoted phrases (lowercased) that MUST all match */
  includeTerms: string[];
  /** Negated terms / phrases (lowercased) that MUST NOT match */
  excludeTerms: string[];
  /** If the entire query looks like a bill number (e.g. "hb1", "HB 0012"), canonical "HB 12" */
  billNumberToken: string | null;
  /** If the entire query looks like an LC draft number (e.g. "lc37", "LC 123"), canonical "LC0037" */
  lcNumberToken: string | null;
}

export interface SearchableBillDocument {
  displayNumber: string;
  draftNumber: string;
  shortTitle: string;
  description?: string | null;
  sponsorName?: string | null;
  sponsorDistrict?: string | null;
  carrierName?: string | null;
  committeeName?: string | null;
  subjectsText?: string | null;
  billText?: string | null;
}

const BILL_NUM_RE = /^(HB|HJ|HR|SB|SJ|SR|LC)\s*0*(\d+)$/i;

export function normalizeBillOrLcIdentifier(raw: string): {
  billNumberToken: string | null;
  lcNumberToken: string | null;
} {
  const trimmed = raw.trim();
  const match = BILL_NUM_RE.exec(trimmed);
  if (!match) return { billNumberToken: null, lcNumberToken: null };
  const prefix = match[1].toUpperCase();
  const num = Number.parseInt(match[2], 10);
  if (!Number.isFinite(num) || num <= 0) return { billNumberToken: null, lcNumberToken: null };
  if (prefix === 'LC') {
    return {
      billNumberToken: null,
      lcNumberToken: `LC${String(num).padStart(4, '0')}`,
    };
  }
  return {
    billNumberToken: `${prefix} ${num}`,
    lcNumberToken: null,
  };
}

export function parseSearchQuery(rawInput: string): ParsedSearchQuery {
  const raw = rawInput.trim().slice(0, 500);
  if (!raw) {
    return {
      raw: '',
      includeTerms: [],
      excludeTerms: [],
      billNumberToken: null,
      lcNumberToken: null,
    };
  }

  const { billNumberToken, lcNumberToken } = normalizeBillOrLcIdentifier(raw);
  const includeTerms: string[] = [];
  const excludeTerms: string[] = [];

  // Tokenize quoted phrases, negated phrases/terms, and plain whitespace-separated words
  const tokenRe = /(-?)"([^"]+)"|(-?)(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(raw)) !== null) {
    const isNegated = (m[1] === '-' || m[3] === '-');
    const token = (m[2] ?? m[4] ?? '').trim().toLowerCase();
    if (!token) continue;
    if (isNegated) {
      if (!excludeTerms.includes(token)) excludeTerms.push(token);
    } else {
      if (!includeTerms.includes(token)) includeTerms.push(token);
    }
  }

  return {
    raw,
    includeTerms,
    excludeTerms,
    billNumberToken,
    lcNumberToken,
  };
}

function buildSearchHaystack(doc: SearchableBillDocument, scope: SearchScope): string {
  switch (scope) {
    case 'meta':
      return [
        doc.displayNumber,
        doc.draftNumber,
        doc.shortTitle,
        doc.description ?? '',
        doc.committeeName ?? '',
        doc.subjectsText ?? '',
      ]
        .join('\n')
        .toLowerCase();
    case 'text':
      return (doc.billText ?? '').toLowerCase();
    case 'sponsor':
      return [doc.sponsorName ?? '', doc.sponsorDistrict ?? '', doc.carrierName ?? '']
        .join('\n')
        .toLowerCase();
    case 'all':
    default:
      return [
        doc.displayNumber,
        doc.draftNumber,
        doc.shortTitle,
        doc.description ?? '',
        doc.sponsorName ?? '',
        doc.sponsorDistrict ?? '',
        doc.carrierName ?? '',
        doc.committeeName ?? '',
        doc.subjectsText ?? '',
        doc.billText ?? '',
      ]
        .join('\n')
        .toLowerCase();
  }
}

export function matchesSearchQuery(
  doc: SearchableBillDocument,
  parsed: ParsedSearchQuery,
  scope: SearchScope = 'all',
): boolean {
  if (!parsed.raw) return true;

  // Direct bill / LC identifier match (only when searching all or meta)
  if (scope === 'all' || scope === 'meta') {
    if (parsed.billNumberToken) {
      if (doc.displayNumber.trim().toUpperCase() === parsed.billNumberToken) {
        return true;
      }
      // Also allow bill number to appear inside bill text when scope === 'all'
      if (scope === 'all' && doc.billText) {
        const lowerText = doc.billText.toLowerCase();
        if (lowerText.includes(parsed.billNumberToken.toLowerCase())) {
          return true;
        }
      }
      return false;
    }
    if (parsed.lcNumberToken) {
      if (doc.draftNumber.trim().toUpperCase() === parsed.lcNumberToken) {
        return true;
      }
      if (scope === 'all' && doc.billText) {
        if (doc.billText.toLowerCase().includes(parsed.lcNumberToken.toLowerCase())) {
          return true;
        }
      }
      return false;
    }
  }

  const haystack = buildSearchHaystack(doc, scope);
  if (!haystack) return false;

  for (const term of parsed.includeTerms) {
    // Allow inline bill/LC identifiers inside multi-term queries (e.g. "hb12 water")
    const idNorm = normalizeBillOrLcIdentifier(term);
    if ((scope === 'all' || scope === 'meta') && idNorm.billNumberToken) {
      if (
        doc.displayNumber.trim().toUpperCase() !== idNorm.billNumberToken &&
        !haystack.includes(term)
      ) {
        return false;
      }
      continue;
    }
    if ((scope === 'all' || scope === 'meta') && idNorm.lcNumberToken) {
      if (
        doc.draftNumber.trim().toUpperCase() !== idNorm.lcNumberToken &&
        !haystack.includes(term)
      ) {
        return false;
      }
      continue;
    }
    if (!haystack.includes(term)) {
      return false;
    }
  }

  for (const excl of parsed.excludeTerms) {
    if (haystack.includes(excl)) {
      return false;
    }
  }

  return true;
}

export function extractTextSnippet(
  text: string | null | undefined,
  parsed: ParsedSearchQuery,
  maxLen = 180,
): string | null {
  if (!text || !parsed.raw) return null;
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const lower = clean.toLowerCase();
  const candidates = parsed.includeTerms.length > 0 ? parsed.includeTerms : [parsed.raw.toLowerCase()];
  let bestIdx = -1;
  let bestTermLen = 0;

  // Prefer longest matching positive term/phrase for highest signal snippet
  const sortedTerms = [...candidates].sort((a, b) => b.length - a.length);
  for (const term of sortedTerms) {
    const idx = lower.indexOf(term);
    if (idx >= 0) {
      bestIdx = idx;
      bestTermLen = term.length;
      break;
    }
  }
  if (bestIdx < 0) return null;

  const half = Math.max(20, Math.floor((maxLen - bestTermLen) / 2));
  let start = Math.max(0, bestIdx - half);
  let end = Math.min(clean.length, bestIdx + bestTermLen + half);

  // Snap to word boundaries when reasonable
  if (start > 0) {
    const spaceAfter = clean.indexOf(' ', start);
    if (spaceAfter > start && spaceAfter < bestIdx) {
      start = spaceAfter + 1;
    }
  }
  if (end < clean.length) {
    const spaceBefore = clean.lastIndexOf(' ', end);
    if (spaceBefore > bestIdx + bestTermLen) {
      end = spaceBefore;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findHighlightSegments(text: string, rawQuery: string): HighlightSegment[] {
  if (!text) return [];
  const parsed = parseSearchQuery(rawQuery);
  const terms = [...parsed.includeTerms]
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length)
    .slice(0, 20);

  if (terms.length === 0) {
    return [{ text, match: false }];
  }

  const re = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const segments: HighlightSegment[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIdx) {
      segments.push({ text: text.slice(lastIdx, m.index), match: false });
    }
    segments.push({ text: m[0], match: true });
    lastIdx = m.index + m[0].length;
    if (m[0].length === 0) break;
  }
  if (lastIdx < text.length) {
    segments.push({ text: text.slice(lastIdx), match: false });
  }
  return segments;
}

/**
 * Only allows safe external https:// URLs (rejects javascript:, data:, file:, http:, etc.).
 */
export function sanitizeExternalHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
