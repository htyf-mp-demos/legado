import type { Book } from '../src/types';
import { saveEditedBook } from '../src/data/bookMetadataEdit';
import {
  mergeReadRecordRows,
  selectReadRecords,
  renameReadRecordGroup,
  removeLegacyAuthor,
  resolveUnknownAuthor,
} from '../src/core/readRecord';
import { mergeReadRecordAuthors } from '../src/core/readRecordAuthors';
const mockData = new Map<string, string>();
let mockFail = '';
jest.mock('../src/data/storage', () => ({
  appStorage: {
    getString: (key: string) => mockData.get(key),
    set: (key: string, value: string) => {
      if (mockFail === key) throw new Error('disk');
      mockData.set(key, value);
    },
    remove: (key: string) => mockData.delete(key),
  },
}));
const shelf = 'library.v1',
  bookmarks = 'annotations.bookmarks.v1',
  highlights = 'annotations.highlights.v1',
  records = 'reading.records.v1';
const oldBook = {
  id: 'book',
  name: '同名',
  author: '甲',
  progress: 0.2,
  chapterTitle: '一',
  content: '正文',
} as Book;
const next = { ...oldBook, name: '新名', author: '丙' };
const a = { bookName: '同名', author: '甲' },
  b = { ...a, author: '乙' },
  target = { bookName: next.name, author: next.author };
const rows = [
  { ...a, deviceId: '1', readTime: 500, lastRead: 1 },
  { ...a, deviceId: '2', readTime: 300, lastRead: 2 },
  { ...b, deviceId: '2', readTime: 100, lastRead: 3 },
];
const get = (key: string) => JSON.parse(mockData.get(key)!);
beforeEach(() => {
  mockFail = '';
  mockData.clear();
  mockData.set(shelf, JSON.stringify([{ ...oldBook, progress: 0.9 }]));
  mockData.set(
    bookmarks,
    JSON.stringify([
      { bookId: 'book' },
      { bookId: 'other', bookName: '同名', bookAuthor: '乙' },
    ]),
  );
  mockData.set(highlights, JSON.stringify([{ bookId: 'book' }]));
  mockData.set(records, JSON.stringify(rows));
});
test.each([true, false])(
  'sync=%s preserves counters, other authors and newer reading position',
  sync => {
    saveEditedBook(oldBook, next, sync);
    expect(get(shelf)[0]).toMatchObject({
      name: '新名',
      author: '丙',
      progress: 0.9,
    });
    expect(get(highlights)[0]).toMatchObject({
      bookName: '新名',
      bookAuthor: '丙',
    });
    expect(get(bookmarks)[0]).toMatchObject(
      sync
        ? { bookName: '新名', bookAuthor: '丙' }
        : { bookName: '同名', bookAuthor: '甲' },
    );
    expect(get(bookmarks)[1].bookAuthor).toBe('乙');
    expect(get(records)).toMatchObject(rows);
    expect(selectReadRecords(get(records), '', 'duration')).toMatchObject([
      { ...(sync ? target : a), readTime: 800 },
      { ...b, readTime: 100 },
    ]);
  },
);
test('a failed last write rolls back every earlier change and stale editors cannot overwrite the shelf', () => {
  const initial = new Map(mockData);
  mockFail = shelf;
  expect(() => saveEditedBook(oldBook, next, true)).toThrow('disk');
  expect(mockData).toEqual(initial);
  expect(() =>
    saveEditedBook({ ...oldBook, author: '乙' }, next, true),
  ).toThrow(/重新打开/);
  expect(mockData).toEqual(initial);
});
test('edits remain monotonic through clock rollback and merge with a third device on repeated restore', () => {
  const renamed = renameReadRecordGroup(rows, a, target, 30);
  const changed = renameReadRecordGroup(renamed, target, b, 10);
  expect(changed[0].metadataEditedAt).toBe(31);
  const incoming = [...renamed, { ...rows[0], deviceId: '3' }];
  const merged = mergeReadRecordRows(changed, incoming, '1');
  expect(mergeReadRecordRows(merged, incoming, '1')).toEqual(merged);
  expect(selectReadRecords(merged, '', 'name')).toMatchObject([
    { ...b, readTime: 1400 },
  ]);
});
test('legacy combined authors can drop a label without losing time, unknown authors are resolved once', () => {
  const combined = { ...rows[0], author: mergeReadRecordAuthors('甲', '乙') };
  const result = removeLegacyAuthor([combined], combined, '乙');
  expect(selectReadRecords(result, '', 'name')).toMatchObject([
    { ...a, readTime: 500 },
  ]);
  const unknown = { ...rows[0], author: '' };
  const resolved = resolveUnknownAuthor(
    resolveUnknownAuthor([unknown], a.bookName, '甲'),
    a.bookName,
    '乙',
  );
  expect(resolved[0]).toMatchObject({ author: '', resolvedAuthor: '甲' });
});
test('restoring an old local counter repeatedly does not double it', () => {
  const legacy = { ...rows[0], deviceId: '', bookId: 'book' };
  const merged = mergeReadRecordRows([legacy], [legacy], 'own');
  expect(mergeReadRecordRows(merged, [legacy], 'own')).toEqual([
    { ...legacy, deviceId: 'own' },
  ]);
});
