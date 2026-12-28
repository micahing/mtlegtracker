import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { loadCategoriesConfig } from '../server/configLoader.js';

describe('loadCategoriesConfig', () => {
  it('loads the default config/categories.json with 9 categories, western MT districts, and MUS/UM rules', () => {
    const cfg = loadCategoriesConfig();
    expect(cfg.categories).toHaveLength(9);
    expect(cfg.categories[0].id).toBe('western-mt-water');
    expect(cfg.categories.some((c) => c.id === 'mus-university-of-montana')).toBe(true);
    expect(cfg.westernMt.houseDistricts).toContain(1);
    expect(cfg.westernMt.houseDistricts).toContain(71);
    expect(cfg.westernMt.houseDistricts).toContain(96);
    expect(cfg.westernMt.senateDistricts).toContain(48);
    expect(cfg.westernMt.keywords).toContain('flathead');
    expect(cfg.musUm.subjectCodes).toContain('UNIV');
    expect(cfg.musUm.umKeywords).toContain('university of montana');
  });

  it('throws on duplicate category IDs', () => {
    const tmp = path.join(os.tmpdir(), `dup-cat-${Date.now()}.json`);
    fs.writeFileSync(
      tmp,
      JSON.stringify({
        westernMt: { houseDistricts: [1], senateDistricts: [1], keywords: ['flathead'] },
        categories: [
          {
            id: 'dup',
            name: 'A',
            description: '',
            color: '#000',
            directSubjectCodes: [],
            directKeywords: [],
            indirectSubjectCodes: [],
            indirectKeywords: [],
          },
          {
            id: 'dup',
            name: 'B',
            description: '',
            color: '#000',
            directSubjectCodes: [],
            directKeywords: [],
            indirectSubjectCodes: [],
            indirectKeywords: [],
          },
        ],
      }),
    );
    expect(() => loadCategoriesConfig(tmp)).toThrow(/duplicate/i);
    fs.unlinkSync(tmp);
  });
});
