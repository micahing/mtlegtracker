import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type EffectiveTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'color-scheme';
const THEME_CHANGE_EVENT = 'mtleg:theme-change';

export function normalizeThemePreference(raw: string | null | undefined): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

export function getMetaColorSchemeContent(pref: ThemePreference): 'light dark' | 'light' | 'dark' {
  if (pref === 'light') return 'light';
  if (pref === 'dark') return 'dark';
  return 'light dark';
}

export function resolveEffectiveTheme(
  pref: ThemePreference,
  systemPrefersDark: boolean,
): EffectiveTheme {
  if (pref === 'light') return 'light';
  if (pref === 'dark') return 'dark';
  return systemPrefersDark ? 'dark' : 'light';
}

export function readStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return normalizeThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function applyThemePreference(pref: ThemePreference, persist = true): void {
  if (typeof document !== 'undefined') {
    const content = getMetaColorSchemeContent(pref);
    let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'color-scheme';
      document.head.appendChild(meta);
    }
    meta.content = content;
  }

  if (persist && typeof window !== 'undefined') {
    try {
      if (pref === 'system') {
        window.localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, pref);
      }
    } catch {
      // Ignore storage errors (e.g. private mode restrictions)
    }
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: pref }));
  }
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function useTheme(): {
  preference: ThemePreference;
  effectiveTheme: EffectiveTheme;
  systemTheme: EffectiveTheme;
  setPreference: (next: ThemePreference) => void;
} {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readStoredThemePreference());
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemPrefersDark());

  useEffect(() => {
    applyThemePreference(preference, false);
  }, [preference]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;

    const onMediaChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY || e.key === null) {
        const next = readStoredThemePreference();
        setPreferenceState(next);
        applyThemePreference(next, false);
      }
    };
    const onCustomChange = (e: Event) => {
      const next = normalizeThemePreference((e as CustomEvent<string>).detail);
      setPreferenceState(next);
    };

    mql?.addEventListener('change', onMediaChange);
    window.addEventListener('storage', onStorage);
    window.addEventListener(THEME_CHANGE_EVENT, onCustomChange);
    return () => {
      mql?.removeEventListener('change', onMediaChange);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(THEME_CHANGE_EVENT, onCustomChange);
    };
  }, []);

  function setPreference(next: ThemePreference) {
    setPreferenceState(next);
    applyThemePreference(next, true);
  }

  return {
    preference,
    effectiveTheme: resolveEffectiveTheme(preference, systemDark),
    systemTheme: systemDark ? 'dark' : 'light',
    setPreference,
  };
}
