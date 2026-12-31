import { describe, it, expect } from 'vitest';
import {
  parseSearchQuery,
  matchesSearchQuery,
  extractTextSnippet,
  findHighlightSegments,
  sanitizeExternalHttpsUrl,
} from '../shared/searchQuery.js';
import {
  serializeViewStateToSearchParams,
  parseViewStateFromSearchParams,
} from '../shared/filterUrl.js';

describe('shared/searchQuery', () => {
  it('normalizes bill numbers and LC draft numbers regardless of spaces or leading zeros', () => {
    expect(parseSearchQuery('hb1').billNumberToken).toBe('HB 1');
    expect(parseSearchQuery('HB 0012').billNumberToken).toBe('HB 12');
    expect(parseSearchQuery('sb42').billNumberToken).toBe('SB 42');
    expect(parseSearchQuery('hj 3').billNumberToken).toBe('HJ 3');
    expect(parseSearchQuery('lc123').lcNumberToken).toBe('LC0123');
    expect(parseSearchQuery('LC 37').lcNumberToken).toBe('LC0037');
    expect(parseSearchQuery('LC0001').lcNumberToken).toBe('LC0001');
  });

  it('parses multi-word AND terms, quoted phrases, and negative exclusions', () => {
    const parsed = parseSearchQuery('flathead "beneficial use" -tax -"property tax"');
    expect(parsed.includeTerms).toEqual(['flathead', 'beneficial use']);
    expect(parsed.excludeTerms).toEqual(['tax', 'property tax']);
  });

  it('matches across scopes, normalized numbers, AND terms, phrases, and exclusions', () => {
    const doc = {
      displayNumber: 'HB 12',
      draftNumber: 'LC0037',
      shortTitle: 'Protect Flathead Basin water quality',
      description: 'Instream flow protection',
      sponsorName: 'Jane River',
      sponsorDistrict: 'HD 96',
      carrierName: 'Sam Creek',
      committeeName: 'House Natural Resources',
      subjectsText: 'WAT Water ENVP Environmental Protection',
      billText: 'Section 1. Amending 85-2-436 MCA regarding beneficial use of groundwater.',
    };

    // Normalized Bill / LC matching
    expect(matchesSearchQuery(doc, parseSearchQuery('hb12'), 'all')).toBe(true);
    expect(matchesSearchQuery(doc, parseSearchQuery('HB0012'), 'all')).toBe(true);
    expect(matchesSearchQuery(doc, parseSearchQuery('lc37'), 'all')).toBe(true);
    expect(matchesSearchQuery(doc, parseSearchQuery('hb1'), 'all')).toBe(false);

    // Multi-word AND across title + bill text
    expect(matchesSearchQuery(doc, parseSearchQuery('flathead 85-2-436'), 'all')).toBe(true);
    expect(matchesSearchQuery(doc, parseSearchQuery('flathead 85-2-436'), 'meta')).toBe(false);
    expect(matchesSearchQuery(doc, parseSearchQuery('"beneficial use" groundwater'), 'text')).toBe(true);
    expect(matchesSearchQuery(doc, parseSearchQuery('"use beneficial"'), 'text')).toBe(false);

    // Exclusions
    expect(matchesSearchQuery(doc, parseSearchQuery('flathead -groundwater'), 'all')).toBe(false);
    expect(matchesSearchQuery(doc, parseSearchQuery('flathead -taxation'), 'all')).toBe(true);

    // Sponsor scope
    expect(matchesSearchQuery(doc, parseSearchQuery('river'), 'sponsor')).toBe(true);
    expect(matchesSearchQuery(doc, parseSearchQuery('creek'), 'sponsor')).toBe(true);
    expect(matchesSearchQuery(doc, parseSearchQuery('flathead'), 'sponsor')).toBe(false);
  });

  it('extracts a contextual bill-text snippet and safe highlight segments', () => {
    const body =
      'A BILL FOR AN ACT ENTITLED: "AN ACT REVISING WATER RIGHTS IN MONTANA; ' +
      'AMENDING SECTION 85-2-436, MCA, TO PROTECT BENEFICIAL USE AND INSTREAM FLOW IN THE CLARK FORK BASIN."';
    const parsed = parseSearchQuery('"beneficial use" -tax');
    const snippet = extractTextSnippet(body, parsed, 90);
    expect(snippet).not.toBeNull();
    expect(snippet!.toLowerCase()).toContain('beneficial use');

    const segments = findHighlightSegments('Protect beneficial use and water', '"beneficial use" water -tax');
    const matchedTexts = segments.filter((s) => s.match).map((s) => s.text.toLowerCase());
    expect(matchedTexts).toEqual(['beneficial use', 'water']);
    expect(segments.map((s) => s.text).join('')).toBe('Protect beneficial use and water');
  });

  it('sanitizes external document URLs to https:// only', () => {
    expect(sanitizeExternalHttpsUrl('https://docs.legmt.gov/download-ticket?ticketId=abc')).toBe(
      'https://docs.legmt.gov/download-ticket?ticketId=abc',
    );
    expect(sanitizeExternalHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalHttpsUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeExternalHttpsUrl('http://insecure.example.com/a.pdf')).toBeNull();
    expect(sanitizeExternalHttpsUrl('not a url')).toBeNull();
  });
});

describe('shared/filterUrl', () => {
  it('round-trips tab, collection, granular filters, dates, and search query through URLSearchParams', () => {
    const params = serializeViewStateToSearchParams({
      tab: 'all',
      q: 'flathead "water rights"',
      searchScope: 'text',
      billTypes: ['HB', 'SB'],
      chambers: ['HOUSE'],
      parties: ['R', 'D'],
      stages: ['Drafting', 'First Chamber Committee Process'],
      statuses: ['(H) Introduced'],
      statusDateFrom: '2027-01-01',
      statusDateTo: '2027-02-15',
      committeeIds: [12, 18],
      sponsorIds: [33],
      carrierIds: [44],
      subjects: ['WAT', 'ENVP'],
      subjectMode: 'all',
      westernMtOnly: true,
      musUmOnly: false,
      hasTextOnly: true,
      introducedOnly: true,
      fiscalNoteOnly: true,
      legalNoteOnly: true,
      enrolledOnly: false,
      sortBy: 'updated',
      sortDir: 'desc',
    });

    const parsed = parseViewStateFromSearchParams(params.toString());
    expect(parsed.tab).toBe('all');
    expect(parsed.q).toBe('flathead "water rights"');
    expect(parsed.searchScope).toBe('text');
    expect(parsed.billTypes).toEqual(['HB', 'SB']);
    expect(parsed.chambers).toEqual(['HOUSE']);
    expect(parsed.parties).toEqual(['R', 'D']);
    expect(parsed.stages).toEqual(['Drafting', 'First Chamber Committee Process']);
    expect(parsed.statuses).toEqual(['(H) Introduced']);
    expect(parsed.statusDateFrom).toBe('2027-01-01');
    expect(parsed.statusDateTo).toBe('2027-02-15');
    expect(parsed.committeeIds).toEqual([12, 18]);
    expect(parsed.sponsorIds).toEqual([33]);
    expect(parsed.carrierIds).toEqual([44]);
    expect(parsed.subjects).toEqual(['WAT', 'ENVP']);
    expect(parsed.subjectMode).toBe('all');
    expect(parsed.westernMtOnly).toBe(true);
    expect(parsed.hasTextOnly).toBe(true);
    expect(parsed.introducedOnly).toBe(true);
    expect(parsed.fiscalNoteOnly).toBe(true);
    expect(parsed.legalNoteOnly).toBe(true);
    expect(parsed.sortBy).toBe('updated');
    expect(parsed.sortDir).toBe('desc');
  });
});
