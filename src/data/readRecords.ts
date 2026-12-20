import { parseLegacyJson } from '../core/legacyJson';
import type { Book } from '../types';
import { appStorage } from './storage';
import {
  coalesceReadRecordRows,
  displayedRecord,
  mergeReadRecordRows,
  recordMatches,
  recordGroup,
  readRecordIdentity,
  resolveUnknownAuthor,
  type RecordName,
  normalizeReadRecord,
  readRecordLong,
  storeReadRecordLong,
  type ReadRecord,
  type ReadRecordSort,
} from '../core/readRecord';
import { localMediaPath } from '../core/backupMediaPaths';
import { displayBookCover } from '../core/bookCover';
export {
  normalizeReadRecord,
  selectReadRecords,
  formatNativeReadDuration,
  formatReadRecordDate,
  totalReadRecordTime,
} from '../core/readRecord';
export type {
  ReadRecord,
  ReadRecordShow,
  ReadRecordSort,
} from '../core/readRecord';

const KEY = 'reading.records.v1';
export const READ_RECORD_SORT_KEY = 'reading.record-sort.v1';
const ENABLED_KEY = 'reading.record-enabled.v1';
const DEVICE = 'reading.record-device.v1';
const OPTIONS = 'reading.record-layout.v1';
/** Use the same private installation identifier as backup restore. Never export it as a setting. */
export function readRecordDevice() {
  let id = appStorage.getString(DEVICE);
  if (!id) {
    id = `htyf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    appStorage.set(DEVICE, id);
  }
  return id;
}
export const defaultRecordLayout = {
  simple: true,
  useDays: false,
  showSeconds: true,
  fixed: true,
};
export type RecordLayout = typeof defaultRecordLayout;
/** Source AppConfig defaults apply independently to missing or malformed keys. */
export function loadRecordLayout(): RecordLayout {
  try {
    const raw = JSON.parse(appStorage.getString(OPTIONS) ?? '{}');
    return {
      simple: raw.simple !== false,
      useDays: raw.useDays === true,
      showSeconds: raw.showSeconds !== false,
      fixed: raw.fixed !== false,
    };
  } catch {
    return { ...defaultRecordLayout };
  }
}
export function saveRecordLayout(layout: RecordLayout) {
  appStorage.set(OPTIONS, JSON.stringify(layout));
  return layout;
}

/** Read existing and native-imported rows without eagerly rewriting legacy bookId records. */
export function loadReadRecords(): ReadRecord[] {
  try {
    const raw = appStorage.getString(KEY),
      parsed: unknown = raw ? parseLegacyJson(raw) : [];
    return Array.isArray(parsed)
      ? parsed
          .map(normalizeReadRecord)
          .filter((row): row is ReadRecord => row !== null)
      : [];
  } catch {
    return [];
  }
}
/** Persist millisecond counters and native device/title identity; optional bookId remains a local hint. */
export function saveReadRecords(records: ReadRecord[]) {
  appStorage.set(KEY, JSON.stringify(records));
  return records;
}
/** Native LocalConfig sorting is device-local and excluded from exported/restored backups. */
export function loadReadRecordSort(): ReadRecordSort {
  const value = appStorage.getString(READ_RECORD_SORT_KEY);
  return value === 'duration' || value === 'recent' ? value : 'name';
}
export function saveReadRecordSort(value: ReadRecordSort) {
  appStorage.set(READ_RECORD_SORT_KEY, value);
  return value;
}
/** Source AppConfig default is enabled. Use a string boolean so its backup type is unambiguous. */
export function readRecordEnabled() {
  return appStorage.getString(ENABLED_KEY) !== 'false';
}
export function saveReadRecordEnabled(value: boolean) {
  appStorage.set(ENABLED_KEY, String(value));
  return value;
}

function snapshot(book: Book, previous?: ReadRecord) {
  const index = book.currentChapterIndex ?? 0;
  const chapter = book.chapters?.[index];
  const title = book.chapterTitle?.trim() ? book.chapterTitle : chapter?.title;
  const cover = displayBookCover(book);
  const position = book.readingPosition;
  return {
    lastChapterIndex: index,
    lastChapterPos:
      position && (!chapter || position.chapterId === chapter.id)
        ? position.position
        : 0,
    lastChapterTitle: title?.trim() ? title : previous?.lastChapterTitle,
    coverUrl: cover?.trim() ? cover : previous?.coverUrl,
  };
}

// Load the host's file and network adapters only when there is a cover to keep.
function requestHistoryCover(book: Book, record: ReadRecord) {
  const uri = record.coverUrl;
  if (
    !uri ||
    uri !== displayBookCover(book) ||
    !/^(?:https?:|file:|\/)/i.test(uri)
  )
    return;
  const key = readRecordIdentity(record);
  const { cacheHistoryCover } =
    require('../services/bookCoverPersistence') as typeof import('../services/bookCoverPersistence');
  void cacheHistoryCover(key, book, uri, path => {
    const current = loadReadRecords();
    const index = current.findIndex(
      row => readRecordIdentity(row) === key && row.coverUrl === uri,
    );
    if (index < 0) return;
    current[index] = { ...current[index], coverUrl: path };
    saveReadRecords(current);
  });
}

/** Accumulate only positive time and preserve a newer chapter when an interval reaches storage late. */
export function recordReadTime(
  book: Book,
  elapsedMs: number,
  now = Date.now(),
) {
  if (!readRecordEnabled() || !Number.isFinite(elapsedMs))
    return loadReadRecords();
  const deviceId = readRecordDevice(),
    author = book.author ?? '';
  const records = resolveUnknownAuthor(
    coalesceReadRecordRows(loadReadRecords(), deviceId),
    book.name,
    author,
  );
  const previous = records.find(
    row =>
      row.deviceId === deviceId &&
      row.bookName === book.name &&
      row.author === author,
  );
  const next: ReadRecord = {
    ...previous,
    deviceId,
    bookId: book.id,
    bookName: book.name,
    author,
    ...snapshot(book, previous),
    readTime: storeReadRecordLong(
      BigInt.asIntN(
        64,
        readRecordLong(previous?.readTime) +
          BigInt(Math.max(0, Math.trunc(elapsedMs))),
      ),
    ),
    lastRead: storeReadRecordLong(readRecordLong(now)),
  };
  const saved = saveReadRecords(mergeReadRecordRows(records, [next]));
  requestHistoryCover(book, next);
  return saved;
}

/** Copy the current position before removing a shelf row. Do not create a read event. */
export function retainReadSnapshots(removed: Book[]) {
  const own = appStorage.getString(DEVICE);
  if (!removed.length || !own) return;
  const books = new Map(
    removed.map(book => [
      recordGroup({ bookName: book.name, author: book.author }),
      book,
    ]),
  );
  let changed = false;
  const records = loadReadRecords().map(row => {
    const book = row.deviceId === own ? books.get(recordGroup(row)) : undefined;
    if (!book) return row;
    changed = true;
    const updated = { ...row, ...snapshot(book, row) };
    requestHistoryCover(book, updated);
    return updated;
  });
  if (changed) saveReadRecords(records);
}

function removeRecords(keep: (row: ReadRecord) => boolean) {
  const current = loadReadRecords();
  const result = saveReadRecords(current.filter(keep));
  if (current.some(row => row.coverUrl)) {
    const { pruneHistoryCovers } =
      require('../services/bookCoverPersistence') as typeof import('../services/bookCoverPersistence');
    void pruneHistoryCovers(
      () =>
        new Set(
          loadReadRecords().map(
            row => localMediaPath(row.coverUrl ?? '') ?? '',
          ),
        ),
    );
  }
  return result;
}
/** Remove only the selected display identity across all devices. */
export function deleteReadRecord(name: RecordName) {
  return removeRecords(row => !recordMatches(row, name));
}
export function clearReadRecords() {
  return removeRecords(() => false);
}

/** Resolve duplicate sources by the most recent chapter time for this exact title and author. */
export function recordShelfIndex(books: Book[]) {
  const result = new Map<string, Book>();
  for (const book of books) {
    if (book.notShelf) continue;
    const key = recordGroup({ bookName: book.name, author: book.author });
    const previous = result.get(key);
    if (
      !previous ||
      (previous.durChapterTime ?? 0) < (book.durChapterTime ?? 0)
    )
      result.set(key, book);
  }
  return result;
}
export function readRecordBookId(record: RecordName, books: Book[]) {
  return recordShelfIndex(books).get(recordGroup(record))?.id;
}

/** Old bookId hints may resolve authorless records. Never select a different known author. */
export function selectLastReadBookId(records: ReadRecord[], books: Book[]) {
  const shelf = recordShelfIndex(books);
  for (const row of [...records].sort((a, b) =>
    Number(readRecordLong(b.lastRead) - readRecordLong(a.lastRead)),
  )) {
    const display = displayedRecord(row);
    const book = shelf.get(recordGroup(display));
    if (book) return book.id;
    if (
      !display.author &&
      row.bookId &&
      books.some(
        item =>
          item.id === row.bookId &&
          item.name === display.bookName &&
          !item.notShelf,
      )
    )
      return row.bookId;
  }
}
