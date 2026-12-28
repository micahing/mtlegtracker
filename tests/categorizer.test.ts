import { describe, it, expect } from 'vitest';
import { loadCategoriesConfig } from '../server/configLoader.js';
import { evaluateWesternMtSignal, evaluateBillCategories } from '../server/categorizer.js';

const config = loadCategoriesConfig();

describe('categorizer', () => {
  it('matches direct subject code WAT as direct western-mt-water', () => {
    const res = evaluateBillCategories(
      {
        id: 1,
        shortTitle: 'Revise administrative fees',
        description: null,
        subjectCodes: [{ code: 'WAT', description: 'Water' }],
      },
      null,
      null,
      config,
    );
    const water = res.matches.find((m) => m.categoryId === 'western-mt-water');
    expect(water).toBeDefined();
    expect(water!.tier).toBe('direct');
    expect(water!.score).toBeGreaterThanOrEqual(100);
    expect(water!.reasons).toContain('Subject: Water (WAT)');
  });

  it('matches direct keyword lakeshore without WAT subject', () => {
    const res = evaluateBillCategories(
      {
        id: 2,
        shortTitle: 'Revise Montana lakeshore protection laws',
        description: null,
        subjectCodes: [{ code: 'PROP', description: 'Property' }],
      },
      null,
      null,
      config,
    );
    const water = res.matches.find((m) => m.categoryId === 'western-mt-water');
    expect(water).toBeDefined();
    expect(water!.tier).toBe('direct');
    expect(water!.score).toBeGreaterThanOrEqual(80);
    expect(water!.reasons.some((r) => r.toLowerCase().includes('lakeshore'))).toBe(true);
  });

  it('guards against substring keyword false positives (dam/well/mine)', () => {
    const res = evaluateBillCategories(
      {
        id: 3,
        shortTitle: 'Revise property damage and wellness determination laws',
        description: 'Addresses civil damages and determination timelines',
        subjectCodes: [{ code: 'CIV', description: 'Civil Procedure' }],
      },
      null,
      null,
      config,
    );
    expect(res.matches.find((m) => m.categoryId === 'western-mt-water')).toBeUndefined();
    expect(res.matches.find((m) => m.categoryId === 'energy-mining')).toBeUndefined();
  });

  it('matches indirect subject + secondary keyword as indirect', () => {
    const res = evaluateBillCategories(
      {
        id: 4,
        shortTitle: 'Revise municipal sewer permitting rules',
        description: null,
        subjectCodes: [{ code: 'ENVP', description: 'Environmental Protection' }],
      },
      null,
      null,
      config,
    );
    const water = res.matches.find((m) => m.categoryId === 'western-mt-water');
    expect(water).toBeDefined();
    expect(water!.tier).toBe('indirect');
    expect(water!.score).toBe(50);
  });

  it('applies subjectless LC draft fallback for indirect keywords', () => {
    const res = evaluateBillCategories(
      {
        id: 5,
        shortTitle: 'Revise local subdivision drainage standards',
        description: null,
        subjectCodes: [],
      },
      null,
      null,
      config,
    );
    const water = res.matches.find((m) => m.categoryId === 'western-mt-water');
    expect(water).toBeDefined();
    expect(water!.tier).toBe('indirect');
    expect(water!.score).toBe(40);
  });

  it('flags Western MT signal from geographic keyword and adds +25 score boost', () => {
    const res = evaluateBillCategories(
      {
        id: 6,
        shortTitle: 'Protect water quality in Flathead Lake',
        description: null,
        subjectCodes: [{ code: 'WAT', description: 'Water' }],
      },
      null,
      null,
      config,
    );
    expect(res.westernMt.isWesternMt).toBe(true);
    expect(res.westernMt.reasons.some((r) => r.toLowerCase().includes('flathead'))).toBe(true);
    const water = res.matches.find((m) => m.categoryId === 'western-mt-water')!;
    // 100 (WAT) + 80 (water quality) + 80 (flathead lake) + 25 (W.MT boost)
    expect(water.score).toBe(285);
  });

  it('flags Western MT signal from Western MT sponsor district and not Eastern MT sponsor', () => {
    const western = evaluateWesternMtSignal(
      { id: 7, shortTitle: 'Revise tax credits', description: null, subjectCodes: [] },
      { displayName: 'Rep. Jane Doe', districtChamber: 'HOUSE', districtNumber: 96 },
      config,
    );
    expect(western.isWesternMt).toBe(true);
    expect(western.reasons[0]).toContain('HD 96');

    const eastern = evaluateWesternMtSignal(
      { id: 8, shortTitle: 'Revise tax credits', description: null, subjectCodes: [] },
      { displayName: 'Rep. John Smith', districtChamber: 'HOUSE', districtNumber: 40 },
      config,
    );
    expect(eastern.isWesternMt).toBe(false);
    expect(eastern.reasons).toEqual([]);
  });

  it('respects manual include and exclude overrides', () => {
    const res = evaluateBillCategories(
      {
        id: 9,
        shortTitle: 'Revise river access laws',
        description: null,
        subjectCodes: [{ code: 'WAT', description: 'Water' }],
      },
      null,
      {
        includeCategories: ['forests-wildfire'],
        excludeCategories: ['western-mt-water'],
      },
      config,
    );
    expect(res.matches.find((m) => m.categoryId === 'western-mt-water')).toBeUndefined();
    const forests = res.matches.find((m) => m.categoryId === 'forests-wildfire');
    expect(forests).toBeDefined();
    expect(forests!.tier).toBe('manual');
    expect(forests!.score).toBe(1000);
  });

  it('flags MUS / University of Montana bills via UNIV subject or UM/MUS keywords and avoids K-12 false positives', () => {
    // 1. Direct University of Montana mention without any subjects yet (real LC0724)
    const umDraft = evaluateBillCategories(
      {
        id: 10,
        shortTitle: 'Define historical colors at university of Montana',
        description: null,
        subjectCodes: [],
      },
      null,
      null,
      config,
    );
    expect(umDraft.musUm.isMusUm).toBe(true);
    expect(umDraft.musUm.reasons.some((r) => r.toLowerCase().includes('university of montana'))).toBe(true);
    expect(umDraft.matches.find((m) => m.categoryId === 'mus-university-of-montana')?.tier).toBe('direct');

    // 2. UNIV subject (Board of Regents / MUS-RP)
    const musBill = evaluateBillCategories(
      {
        id: 11,
        shortTitle: 'Increase MUS-RP supplemental contribution rate to TRS',
        description: null,
        subjectCodes: [{ code: 'UNIV', description: 'Education - Post-Secondary' }],
      },
      null,
      null,
      config,
    );
    expect(musBill.musUm.isMusUm).toBe(true);
    expect(musBill.musUm.reasons.some((r) => r.includes('UNIV'))).toBe(true);

    // 3. K-12 school finance over-BASE tuition levy (real LC1227) must NOT false-positive as MUS/UM
    const k12Bill = evaluateBillCategories(
      {
        id: 12,
        shortTitle: 'Generally revise school funding laws relating to over-BASE tuition levies',
        description: null,
        subjectCodes: [
          { code: 'SCHF', description: 'Education - School Finance' },
          { code: 'TXPR', description: 'Taxation--Property' },
        ],
      },
      null,
      null,
      config,
    );
    expect(k12Bill.musUm.isMusUm).toBe(false);
    expect(k12Bill.matches.find((m) => m.categoryId === 'mus-university-of-montana')).toBeUndefined();

    // 4. Manual override exclude removes MUS/UM signal; manual include adds it
    const excluded = evaluateBillCategories(
      {
        id: 13,
        shortTitle: 'Require board of regents to adhere to Montana Constitution',
        description: null,
        subjectCodes: [{ code: 'UNIV', description: 'Education - Post-Secondary' }],
      },
      null,
      { includeCategories: [], excludeCategories: ['mus-university-of-montana'] },
      config,
    );
    expect(excluded.musUm.isMusUm).toBe(false);
  });
});
