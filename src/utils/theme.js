import { DEFAULT_THEME, STORAGE_KEYS } from '../data/constants.js';

/**
 * Always returns Light Mode on startup, ignoring OS color-scheme preferences
 * and any previously stored dark-mode setting in localStorage.
 */
export function getStartupTheme() {
  return DEFAULT_THEME;
}

/**
 * Applies the active theme ('light' | 'dark') onto <html>.
 */
export function applyTheme(theme = DEFAULT_THEME, doc = globalThis.document) {
  const normalized = theme === 'dark' ? 'dark' : DEFAULT_THEME;
  const root = doc?.documentElement;
  if (!root) return normalized;

  if (root.classList && typeof root.classList.toggle === 'function') {
    root.classList.toggle('dark', normalized === 'dark');
  }
  if (root.dataset) {
    root.dataset.theme = normalized;
  }
  if (root.style) {
    root.style.colorScheme = normalized;
  }
  return normalized;
}

/**
 * Clears any stale dark-mode entry in localStorage and applies Light Mode
 * synchronously before the application renders.
 */
export function resetStartupTheme(
  storage = globalThis.localStorage,
  doc = globalThis.document
) {
  const theme = applyTheme(getStartupTheme(), doc);
  try {
    storage?.setItem?.(STORAGE_KEYS.THEME, theme);
  } catch {
    // Ignore storage errors (e.g. private browsing)
  }
  return theme;
}
