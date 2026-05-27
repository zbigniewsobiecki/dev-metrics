/*
 * FOUC-prevention theme bootstrap.
 *
 * Runs synchronously before React mounts. Reads the user's stored preference
 * from localStorage, falls back to the OS `prefers-color-scheme` media query,
 * and stamps `data-theme` on <html>. CSS tokens (see styles/tokens.css) key
 * off this attribute so the correct palette is in effect for the first paint.
 *
 * Pure, testable functions — the only DOM side effect lives in applyTheme and
 * initTheme; the rest are deterministic.
 */

export type Theme = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'dev-metrics-theme';

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

/**
 * Deterministically resolve the theme given a stored choice (or null) and a
 * detected system preference (or null). Returns 'light' as the final default
 * when every signal is absent.
 */
export function resolveTheme(
  stored: string | null,
  systemPref: ResolvedTheme | null,
): ResolvedTheme {
  if (stored === 'dark' || stored === 'light') return stored;
  // 'system' or null or anything invalid → system preference.
  if (systemPref === 'dark' || systemPref === 'light') return systemPref;
  return 'light';
}

/** Write the resolved theme to `<html data-theme="...">`. */
export function applyTheme(resolved: ResolvedTheme): void {
  document.documentElement.setAttribute('data-theme', resolved);
}

/** Read the raw stored theme preference from localStorage. Returns 'system' when unset or invalid. */
export function readStoredTheme(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isTheme(value) ? value : 'system';
  } catch {
    // Some environments (sandboxed iframes, private-mode Safari) throw on access.
    return 'system';
  }
}

/** Persist a theme choice to localStorage. */
export function storeTheme(t: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, t);
  } catch {
    /* best-effort */
  }
}

/** Read the current OS color-scheme preference. Returns null when matchMedia is unavailable. */
export function detectSystemPref(): ResolvedTheme | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * The entry point invoked from main.tsx before React mounts. Resolves the
 * theme, stamps the attribute, and stores the storage-key default so the
 * provider boots with a consistent state.
 */
export function initTheme(): void {
  const stored = readStoredTheme();
  const systemPref = detectSystemPref();
  const resolved = resolveTheme(stored, systemPref);
  applyTheme(resolved);
}
