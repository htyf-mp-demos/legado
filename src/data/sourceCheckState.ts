import { isLocalBook } from '../core/bookKinds';
import type { SourceCheckResult } from '../core/sourceCheck';
import type { Book, BookSource } from '../types';
import { appStorage } from './storage';

/** BookDao.flowBookshelfSourceOrigins excludes local files and non-shelf previews. */
export function bookshelfCounts(books: Book[]) {
  const counts = new Map<string, number>();
  for (const book of books) {
    if (!book.origin || book.notShelf || isLocalBook(book)) continue;
    counts.set(book.origin, (counts.get(book.origin) ?? 0) + 1);
  }
  return counts;
}

export const checkLabels = {
  ALL: 'checkAllStates',
  NEEDS_CHECK: 'checkNeeded',
  PASSED: 'checkPassed',
  FAILED: 'checkFailed',
  UNCHECKABLE: 'checkUnavailable',
} as const;
export type CheckFilter = keyof typeof checkLabels;
type CheckState = {
  status: Exclude<CheckFilter, 'ALL'>;
  detail: string;
  checkedAt: number;
};
const prefix = 'device.source-check.v1.';
const pending = new Map<string, symbol>();

/** Match BookSource.checkContent. Display-only sorting, enable flags and timing do not invalidate results. */
function checkContent(source: BookSource) {
  const normalized = {
    ...source,
    customOrder: 0,
    enabled: true,
    enabledExplore: true,
    lastUpdateTime: 0,
    respondTime: 0,
    weight: 0,
  };
  // An editor may add optional defaults or serialize existing rules in a different key order.
  return JSON.stringify(normalized, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, value[key]]),
        )
      : value,
  );
}

/** Source deletion or a rule edit invalidates both stored and in-flight checks. */
export function invalidateEditedChecks(
  previous: BookSource[],
  next: BookSource[],
) {
  const incoming = new Map(next.map(source => [source.bookSourceUrl, source]));
  for (const old of previous) {
    const url = old.bookSourceUrl,
      replacement = incoming.get(url);
    if (replacement && checkContent(old) === checkContent(replacement))
      continue;
    pending.delete(url);
    appStorage.remove(prefix + url);
  }
}

/** Device-local status is deliberately absent from source export and backup JSON. */
export function readCheck(url: string): CheckState {
  try {
    const value = JSON.parse(appStorage.getString(prefix + url) ?? 'null');
    if (
      value &&
      ['PASSED', 'FAILED', 'UNCHECKABLE'].includes(value.status) &&
      typeof value.detail === 'string'
    )
      return value;
  } catch {
    // A damaged status must allow a fresh check.
  }
  return { status: 'NEEDS_CHECK', detail: '', checkedAt: 0 };
}

/** Reset the full queue first. A stale result cannot finish an edited, deleted or requeued source. */
export function beginSourceChecks(sources: BookSource[]) {
  const run = Symbol();
  for (const { bookSourceUrl } of sources) {
    pending.set(bookSourceUrl, run);
    appStorage.remove(prefix + bookSourceUrl);
  }
  return (result: SourceCheckResult) => {
    const url = result.sourceUrl;
    if (pending.get(url) !== run) return false;
    pending.delete(url);
    const status =
      result.status === 'success'
        ? /^https?:\/\/[^/?#\s]+/i.test(url)
          ? 'PASSED'
          : 'UNCHECKABLE'
        : result.status === 'unsupported'
          ? 'UNCHECKABLE'
          : 'FAILED';
    const detail =
      status === 'PASSED'
        ? ''
        : result.status === 'success'
          ? '无法校验:源地址不是http链接'
          : result.message;
    appStorage.set(
      prefix + url,
      JSON.stringify({ status, detail, checkedAt: Date.now() }),
    );
    return true;
  };
}
