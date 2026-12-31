import { describe, it, expect } from 'vitest';
import {
  normalizeThemePreference,
  resolveEffectiveTheme,
  getMetaColorSchemeContent,
} from '../client/src/theme.js';

describe('client/src/theme', () => {
  it('normalizes stored preferences safely with system as default', () => {
    expect(normalizeThemePreference(null)).toBe('system');
    expect(normalizeThemePreference('')).toBe('system');
    expect(normalizeThemePreference('bogus')).toBe('system');
    expect(normalizeThemePreference('light')).toBe('light');
    expect(normalizeThemePreference('dark')).toBe('dark');
    expect(normalizeThemePreference('system')).toBe('system');
  });

  it('maps theme preference to <meta name="color-scheme"> content and effective theme', () => {
    expect(getMetaColorSchemeContent('system')).toBe('light dark');
    expect(getMetaColorSchemeContent('light')).toBe('light');
    expect(getMetaColorSchemeContent('dark')).toBe('dark');

    expect(resolveEffectiveTheme('system', true)).toBe('dark');
    expect(resolveEffectiveTheme('system', false)).toBe('light');
    expect(resolveEffectiveTheme('light', true)).toBe('light');
    expect(resolveEffectiveTheme('dark', false)).toBe('dark');
  });
});
