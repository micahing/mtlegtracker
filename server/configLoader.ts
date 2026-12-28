import fs from 'node:fs';
import path from 'node:path';
import type { CategoriesConfig, CategoryRule, MusUmConfig, WesternMtConfig } from '../shared/types.js';

const DEFAULT_CONFIG_PATH = path.resolve(process.cwd(), 'config/categories.json');

function assertStringArray(value: unknown, fieldName: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
    throw new Error(`Invalid categories config: "${fieldName}" must be an array of strings`);
  }
  return value.map((v) => v.trim()).filter((v) => v.length > 0);
}

function assertNumberArray(value: unknown, fieldName: string): number[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'number' && Number.isInteger(v) && v > 0)) {
    throw new Error(`Invalid categories config: "${fieldName}" must be an array of positive integers`);
  }
  return [...value];
}

function validateWesternMt(raw: unknown): WesternMtConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid categories config: missing "westernMt" object');
  }
  const obj = raw as Record<string, unknown>;
  return {
    houseDistricts: assertNumberArray(obj.houseDistricts, 'westernMt.houseDistricts'),
    senateDistricts: assertNumberArray(obj.senateDistricts, 'westernMt.senateDistricts'),
    keywords: assertStringArray(obj.keywords, 'westernMt.keywords'),
  };
}

function validateMusUm(raw: unknown): MusUmConfig {
  if (raw == null) {
    return {
      subjectCodes: [],
      umKeywords: [],
      directKeywords: [],
      indirectSubjectCodes: [],
      indirectKeywords: [],
    };
  }
  if (typeof raw !== 'object') {
    throw new Error('Invalid categories config: "musUm" must be an object');
  }
  const obj = raw as Record<string, unknown>;
  return {
    subjectCodes: assertStringArray(obj.subjectCodes, 'musUm.subjectCodes').map((c) => c.toUpperCase()),
    umKeywords: assertStringArray(obj.umKeywords, 'musUm.umKeywords'),
    directKeywords: assertStringArray(obj.directKeywords, 'musUm.directKeywords'),
    indirectSubjectCodes: assertStringArray(obj.indirectSubjectCodes, 'musUm.indirectSubjectCodes').map((c) =>
      c.toUpperCase(),
    ),
    indirectKeywords: assertStringArray(obj.indirectKeywords, 'musUm.indirectKeywords'),
  };
}

function validateCategory(raw: unknown, index: number): CategoryRule {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid categories config: categories[${index}] must be an object`);
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) {
    throw new Error(`Invalid categories config: categories[${index}].id must be a non-empty string`);
  }
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    throw new Error(`Invalid categories config: categories[${index}].name must be a non-empty string`);
  }
  return {
    id: obj.id.trim(),
    name: obj.name.trim(),
    description: typeof obj.description === 'string' ? obj.description : '',
    color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : '#0284c7',
    directSubjectCodes: assertStringArray(obj.directSubjectCodes, `${obj.id}.directSubjectCodes`).map((c) =>
      c.toUpperCase(),
    ),
    directKeywords: assertStringArray(obj.directKeywords, `${obj.id}.directKeywords`),
    indirectSubjectCodes: assertStringArray(obj.indirectSubjectCodes, `${obj.id}.indirectSubjectCodes`).map((c) =>
      c.toUpperCase(),
    ),
    indirectKeywords: assertStringArray(obj.indirectKeywords, `${obj.id}.indirectKeywords`),
  };
}

export function loadCategoriesConfig(configPath: string = DEFAULT_CONFIG_PATH): CategoriesConfig {
  const rawText = fs.readFileSync(configPath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`Invalid categories config JSON in ${configPath}: ${(err as Error).message}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid categories config: root must be a JSON object');
  }
  const root = parsed as Record<string, unknown>;
  const westernMt = validateWesternMt(root.westernMt);
  const musUm = validateMusUm(root.musUm);
  if (!Array.isArray(root.categories) || root.categories.length === 0) {
    throw new Error('Invalid categories config: "categories" must be a non-empty array');
  }
  const seen = new Set<string>();
  const categories = root.categories.map((item, idx) => {
    const rule = validateCategory(item, idx);
    if (seen.has(rule.id)) {
      throw new Error(`Invalid categories config: duplicate category id "${rule.id}"`);
    }
    seen.add(rule.id);
    return rule;
  });
  return { westernMt, musUm, categories };
}
