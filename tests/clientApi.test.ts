import { describe, it, expect } from 'vitest';
import { buildExportUrl, buildBillsQueryString } from '../client/src/api.js';

describe('client api URL builders', () => {
  it('serializes BillFilters cleanly without empty or undefined params', () => {
    const qs = buildBillsQueryString({
      category: 'western-mt-water',
      tier: 'direct',
      subjects: ['WAT', 'RIV'],
      subjectMode: 'all',
      westernMtOnly: true,
      musUmOnly: true,
      hasTextOnly: true,
      starredOnly: false,
      q: 'flathead',
      page: 2,
      pageSize: 50,
    });
    const params = new URLSearchParams(qs);
    expect(params.get('category')).toBe('western-mt-water');
    expect(params.get('tier')).toBe('direct');
    expect(params.get('subjects')).toBe('WAT,RIV');
    expect(params.get('subjectMode')).toBe('all');
    expect(params.get('westernMtOnly')).toBe('true');
    expect(params.get('musUmOnly')).toBe('true');
    expect(params.get('hasTextOnly')).toBe('true');
    expect(params.has('starredOnly')).toBe(false);
    expect(params.get('q')).toBe('flathead');
    expect(params.get('page')).toBe('2');
  });

  it('builds filtered and workbook export URLs', () => {
    expect(buildExportUrl('xlsx', {}, 'workbook')).toBe('/api/export/xlsx?scope=workbook');
    const csvUrl = buildExportUrl('csv', { category: 'western-mt-water', westernMtOnly: true });
    expect(csvUrl).toContain('/api/export/csv?');
    expect(csvUrl).toContain('category=western-mt-water');
    expect(csvUrl).toContain('westernMtOnly=true');
  });
});
