import type { SearchScope } from '../core/contentSearchAnchor';
import { appStorage } from './storage';

const key = 'reader.content-search.v1';
export type SearchOptions = {
  scope: SearchScope;
  regex: boolean;
  replace: boolean;
};

/** Global per-install options, independent of the book and transient result session. */
export function loadSearchOptions(): SearchOptions {
  const raw = appStorage.getString(key);
  if (raw) {
    try {
      const value = JSON.parse(raw);
      return {
        scope:
          value.scope === 'up' || value.scope === 'down' ? value.scope : 'all',
        regex: value.regex === true,
        replace: value.replace === true,
      };
    } catch {
      // Malformed backup values use first-install defaults.
    }
  }
  return { scope: 'all', regex: false, replace: false };
}

/** Persist all three toggles atomically in the application's MMKV namespace. */
export function saveSearchOptions(options: SearchOptions) {
  appStorage.set(key, JSON.stringify(options));
}
