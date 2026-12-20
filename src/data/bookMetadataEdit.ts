import { applyBookUpdate } from '../core/bookUpdate';
import { parseLegacyJson } from '../core/legacyJson';
import { normalizeReadRecord, renameReadRecordGroup } from '../core/readRecord';
import type { Book, Bookmark, Highlight } from '../types';
import { getLibrarySnapshot, LIBRARY_KEY } from './library';
import { appStorage } from './storage';

/** Commit the shelf last so its subscribers see a consistent record and annotation snapshot. */
export function saveEditedBook(before: Book, next: Book, synchronize: boolean) {
  const { books, error } = getLibrarySnapshot();
  if (error) throw error;
  const current = books.find(book => book.id === before.id);
  if (
    !current ||
    current.name !== before.name ||
    current.author !== before.author
  )
    throw new Error('书籍信息已更改，请重新打开编辑页');
  const edited = applyBookUpdate(current, before, next);
  const changed =
    before.name !== edited.name || before.author !== edited.author;
  const writes = new Map<string, { old: string | undefined; value: string }>();
  const plan = (key: string, raw: string | undefined, value: unknown) => {
    const text = JSON.stringify(value);
    if (raw !== text) writes.set(key, { old: raw, value: text });
  };
  const transform = <T>(key: string, change: (items: T[]) => unknown[]) => {
    const raw = appStorage.getString(key);
    if (raw === undefined) return;
    const items: unknown = parseLegacyJson(raw);
    if (!Array.isArray(items)) throw new Error('无法读取原有数据');
    const updated = change(items);
    if (updated.some((row, index) => row !== items[index]))
      plan(key, raw, updated);
  };
  if (changed) {
    transform<Highlight>('annotations.highlights.v1', items =>
      items.map(mark =>
        mark.bookId === before.id
          ? { ...mark, bookName: edited.name, bookAuthor: edited.author }
          : mark,
      ),
    );
    transform<Bookmark>('annotations.bookmarks.v1', items =>
      items.map(mark => {
        const belongs =
          mark.bookName === undefined
            ? mark.bookId === before.id
            : mark.bookName === before.name &&
              mark.bookAuthor === before.author;
        if (!belongs) return mark;
        // Legacy HTYF marks carried only bookId. Freeze the old label if sync is off.
        if (!synchronize && mark.bookName !== undefined) return mark;
        const owner = synchronize ? edited : before;
        return { ...mark, bookName: owner.name, bookAuthor: owner.author };
      }),
    );
    if (synchronize)
      transform<unknown>('reading.records.v1', items => {
        const rows = items.map(item => {
          const row = normalizeReadRecord(item);
          if (!row) throw new Error('阅读记录损坏');
          return row;
        });
        const renamed = renameReadRecordGroup(
          rows,
          { bookName: before.name, author: before.author },
          { bookName: edited.name, author: edited.author },
        );
        return renamed.map((row, index) =>
          row === rows[index] ? items[index] : row,
        );
      });
  }
  plan(
    LIBRARY_KEY,
    appStorage.getString(LIBRARY_KEY),
    books.map(book => (book.id === before.id ? edited : book)),
  );
  const committed: string[] = [];
  try {
    for (const [key, { value }] of writes) {
      appStorage.set(key, value);
      committed.push(key);
    }
  } catch (e) {
    for (const key of committed.reverse()) {
      const old = writes.get(key)!.old;
      if (old === undefined) appStorage.remove(key);
      else appStorage.set(key, old);
    }
    throw e;
  }
}
