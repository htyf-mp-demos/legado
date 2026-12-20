const mockValues = new Map<string, string>();
jest.mock('../src/data/storage', () => ({
  appStorage: {
    getString: (key: string) => mockValues.get(key),
    remove: (key: string) => mockValues.delete(key),
    set: (key: string, value: string) => mockValues.set(key, value),
  },
}));
import {
  beginSourceChecks,
  readCheck,
  bookshelfCounts,
  invalidateEditedChecks,
} from '../src/data/sourceCheckState';
import {
  loadMineMoreItems,
  saveMineMoreItems,
} from '../src/data/minePreferences';
import { rssRecordEnabled, setRssRecordEnabled } from '../src/data/rss';
import { shouldIncludeBackupKey } from '../src/data/backupPreferences';
import type { Book, BookSource } from '../src/types';
const source = {
  bookSourceUrl: 'https://books.test',
  bookSourceName: 'Test',
  enabled: true,
} as BookSource;
const result = {
  sourceUrl: source.bookSourceUrl,
  sourceName: 'Test',
  status: 'success' as const,
  durationMs: 12,
  count: 1,
  message: 'ok',
};
beforeEach(() => mockValues.clear());
test('only counts online books on the shelf and keeps variants distinct', () => {
  const origin = source.bookSourceUrl;
  expect(
    bookshelfCounts([
      { origin },
      { origin },
      { origin, notShelf: true },
      { origin, nativeType: 256 },
      { origin: 'local' },
      { origin: origin + '/b' },
    ] as Book[]),
  ).toEqual(
    new Map([
      [origin, 2],
      [origin + '/b', 1],
    ]),
  );
});
test('check revisions invalidate stale completions and ignore pure display changes', () => {
  const first = beginSourceChecks([source]),
    second = beginSourceChecks([source]);
  expect(first(result)).toBe(false);
  expect(second(result)).toBe(true);
  expect(second(result)).toBe(false);
  invalidateEditedChecks(
    [source],
    [{ ...source, enabled: false, respondTime: 4 }],
  );
  expect(readCheck(result.sourceUrl).status).toBe('PASSED');
  for (const key of mockValues.keys())
    expect(shouldIncludeBackupKey(key)).toBe(false);
  const third = beginSourceChecks([source]);
  invalidateEditedChecks([source], [{ ...source, ruleSearch: { name: 'h1' } }]);
  expect(third(result)).toBe(false);
  expect(readCheck(result.sourceUrl).status).toBe('NEEDS_CHECK');
  const fourth = beginSourceChecks([source]);
  invalidateEditedChecks([source], []);
  expect(fourth(result)).toBe(false);
});
test('non-HTTP sources stay uncheckable after a successful search', () => {
  const url = 'local://script';
  beginSourceChecks([{ ...source, bookSourceUrl: url }])({
    ...result,
    sourceUrl: url,
  });
  expect(readCheck(url).status).toBe('UNCHECKABLE');
});
test('More defaults, explicit empty selection and global RSS history survive re-reading', () => {
  expect(loadMineMoreItems()).toEqual(['check_update', 'check_beta_update']);
  saveMineMoreItems(['exit', 'myMore', 'themeMode', 'themeMode']);
  expect(loadMineMoreItems()).toEqual(['themeMode']);
  saveMineMoreItems([]);
  expect(loadMineMoreItems()).toEqual([]);
  expect(rssRecordEnabled()).toBe(true);
  setRssRecordEnabled(false);
  expect(rssRecordEnabled()).toBe(false);
  setRssRecordEnabled(true);
  expect(rssRecordEnabled()).toBe(true);
});
