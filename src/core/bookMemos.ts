import type { Book } from '../types';
import { parseLegacyJson } from './legacyJson';

export const MEMOS_KEY = 'library.memos.v1';
export type BookMemo = {
  bookUrl: string;
  content: string;
  updatedAt: number | string;
};
type Owner = Pick<Book, 'id' | 'bookUrl' | 'name' | 'author'>;
export const memoOwner = (book: Pick<Book, 'id' | 'bookUrl'>) =>
  book.bookUrl || book.id;
const maxTime = (1n << 63n) - 1n;
const timestamp = (value: bigint) =>
  value > BigInt(Number.MAX_SAFE_INTEGER) ||
  value < BigInt(Number.MIN_SAFE_INTEGER)
    ? String(value)
    : Number(value);

/** Android Long timestamps must survive a JSON backup even beyond the safe JS integer range. */
export function parseBookMemos(raw: string): BookMemo[] {
  const values = parseLegacyJson(raw);
  if (!Array.isArray(values)) throw new Error('备忘列表无效');
  return values.map(item => {
    if (
      !item ||
      typeof item.bookUrl !== 'string' ||
      !item.bookUrl ||
      typeof item.content !== 'string' ||
      !['number', 'string'].includes(typeof item.updatedAt) ||
      !/^-?\d+$/.test(String(item.updatedAt))
    )
      throw new Error('备忘数据无效');
    const time = BigInt(item.updatedAt);
    if (time > maxTime || time < -maxTime - 1n)
      throw new Error('备忘时间超出范围');
    return {
      bookUrl: item.bookUrl,
      content: item.content,
      updatedAt: timestamp(time),
    };
  });
}

/** A dated empty memo is a deletion. Older or equal backups must never resurrect its text. */
export function mergeBookMemos(
  current: BookMemo[],
  incoming: BookMemo[],
  allowed: ReadonlySet<string>,
) {
  const rows = new Map(current.map(row => [row.bookUrl, row]));
  for (const row of incoming)
    if (
      allowed.has(row.bookUrl) &&
      BigInt(row.updatedAt) > BigInt(rows.get(row.bookUrl)?.updatedAt ?? -1)
    )
      rows.set(row.bookUrl, row);
  return [...rows.values()];
}

export function editBookMemo(
  rows: BookMemo[],
  bookUrl: string,
  content: string,
  now = Date.now(),
) {
  const previous = BigInt(
    rows.find(row => row.bookUrl === bookUrl)?.updatedAt ?? 0,
  );
  if (previous === maxTime) throw new RangeError('备忘时间超出范围');
  const updatedAt = timestamp(
    BigInt(now) > previous ? BigInt(now) : previous + 1n,
  );
  return mergeBookMemos(
    rows,
    [{ bookUrl, content, updatedAt }],
    new Set([bookUrl]),
  );
}

/** Preserve an import replacement or a source switch, but delete the memo on actual removal. */
export function reconcileBookMemos(
  rows: BookMemo[],
  before: Owner[],
  after: Owner[],
) {
  const next = new Set(after.map(memoOwner));
  const byId = new Map(after.map(book => [book.id, book]));
  const previous = new Map(before.map(book => [memoOwner(book), book]));
  const retained = rows.filter(row => next.has(row.bookUrl));
  const moved: BookMemo[] = [];
  for (const row of rows) {
    const old = previous.get(row.bookUrl);
    if (!old || next.has(row.bookUrl)) continue;
    const same = after.filter(
      book => book.name === old.name && book.author === old.author,
    );
    const replacement =
      byId.get(old.id) ?? (same.length === 1 ? same[0] : undefined);
    if (replacement) moved.push({ ...row, bookUrl: memoOwner(replacement) });
  }
  return mergeBookMemos(retained, moved, next);
}
