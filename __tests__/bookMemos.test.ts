import {
  memoOwner,
  editBookMemo,
  mergeBookMemos,
  parseBookMemos,
  reconcileBookMemos,
  MEMOS_KEY,
} from '../src/core/bookMemos';
import { getLibrarySnapshot, saveLibrary } from '../src/data/library';
import { saveBookMemo, readBookMemo } from '../src/data/bookMemos';
import { memoPreview } from '../src/core/bookMemoPreview';
import type { Book } from '../src/types';
const mockData = new Map<string, string>();
let mockFailure = false;
jest.mock('../src/data/storage', () => ({
  appStorage: {
    getString: (key: string) => mockData.get(key),
    set: (key: string, value: string) => {
      if (mockFailure && key === 'library.v1') throw new Error('disk');
      mockData.set(key, value);
    },
  },
}));
const book = {
  id: 'a',
  bookUrl: 'source-A',
  name: '春雨',
  author: '作者',
} as Book;
const local = { ...book, id: 'local:1', bookUrl: undefined };
const memo = { bookUrl: 'source-A', content: 'note', updatedAt: 100 };
beforeEach(() => {
  mockData.clear();
  mockFailure = false;
});
test('save requires a live book, follows a source switch and deletes only on real removal', async () => {
  expect(() => saveBookMemo('source-A', 'n')).toThrow(/exists/);
  await saveLibrary([book, local]);
  saveBookMemo('source-A', '# First');
  saveBookMemo(memoOwner(local), 'local');
  const moved = { ...book, bookUrl: 'source-B' };
  await saveLibrary([moved, local]);
  expect(readBookMemo('source-A')).toBeUndefined();
  expect(readBookMemo('source-B')?.content).toBe('# First');
  await saveLibrary([moved]);
  expect(readBookMemo('local:1')).toBeUndefined();
  await saveLibrary([]);
  expect(readBookMemo('source-B')).toBeUndefined();
});
test('import replacement moves only a newer memo and honors explicit clears', () => {
  const next = { ...book, id: 'new', bookUrl: 'source-B' };
  expect(reconcileBookMemos([memo], [book], [next])).toEqual([
    { ...memo, bookUrl: 'source-B' },
  ]);
  const cleared = { ...memo, bookUrl: 'source-B', updatedAt: 101, content: '' };
  expect(reconcileBookMemos([memo, cleared], [book, next], [next])).toEqual([
    cleared,
  ]);
  expect(
    reconcileBookMemos([memo], [book], [{ ...next, author: 'another' }]),
  ).toEqual([]);
});
test('clear survives clock rollback and an older, equal or unrelated restore', () => {
  const empty = editBookMemo([memo], memo.bookUrl, '', 20);
  expect(empty).toEqual([{ ...memo, updatedAt: 101, content: '' }]);
  const allowed = new Set([memo.bookUrl]);
  expect(
    mergeBookMemos(
      empty,
      [memo, { ...memo, updatedAt: 101 }, { ...memo, bookUrl: 'orphan' }],
      allowed,
    ),
  ).toEqual(empty);
  expect(
    mergeBookMemos(empty, [{ ...memo, updatedAt: 102 }], allowed)[0].content,
  ).toBe('note');
  const huge = parseBookMemos(
    '[{"bookUrl":"url","content":"memo","updatedAt":9007199254740993}]',
  );
  expect(editBookMemo(huge, 'url', '', 5)[0].updatedAt).toBe(
    '9007199254740994',
  );
  expect(() => parseBookMemos('[{"bookUrl":"url","content":null}]')).toThrow();
});
test('a failed shelf commit retains the previous memo', async () => {
  await saveLibrary([book]);
  saveBookMemo('source-A', 'draft');
  const previous = mockData.get(MEMOS_KEY);
  mockFailure = true;
  await expect(saveLibrary([])).rejects.toThrow('disk');
  expect(mockData.get(MEMOS_KEY)).toEqual(previous);
  expect(getLibrarySnapshot().books[0].bookUrl).toBe('source-A');
});
test('preview never interpolates user markup directly into the page', () => {
  const page = memoPreview(
    '</script><img src="file:///docs" onerror="document.title=1">\n# Title',
    false,
  );
  expect(page).not.toContain('</script><img');
  expect(page).toContain('\\u003c/script>');
  expect(page).toContain("default-src 'none'");
  expect(page).toContain('template.content.childNodes');
});
