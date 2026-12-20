import { appStorage } from './storage';

const key = 'mine.more-items.v1';
const defaults = ['check_update', 'check_beta_update'];

/** Source preference keys are stable across languages. An empty selection is intentional. */
export function loadMineMoreItems(): string[] {
  try {
    const stored: unknown = JSON.parse(appStorage.getString(key) ?? 'null');
    if (Array.isArray(stored))
      return stored.filter(value => typeof value === 'string');
  } catch {
    // A malformed imported selection falls back to the two update entries.
  }
  return [...defaults];
}

/** Changes apply on confirmation only. The exit and More rows are not movable. */
export function saveMineMoreItems(items: string[]) {
  const selection = [
    ...new Set(items.filter(item => item !== 'exit' && item !== 'myMore')),
  ];
  appStorage.set(key, JSON.stringify(selection));
  return selection;
}
