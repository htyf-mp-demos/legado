import { sqliteLike } from './sqliteLike';
import {
  displayReadRecordAuthors,
  mergeReadRecordAuthors,
  readRecordAuthorIsBlank,
  READ_RECORD_AUTHOR_PREFIX,
  decodeReadRecordAuthors,
} from './readRecordAuthors';

/** Milliseconds stored as a number when safe, otherwise an exact decimal Android Long string. */
export type ReadRecordLong = number | string;
type Snapshot = {
  lastChapterTitle?: string | null;
  lastChapterIndex?: number;
  lastChapterPos?: number;
  coverUrl?: string | null;
};
export type RecordName = { bookName: string; author: string };
/** Timing is keyed by device, original title and original author. Display edits never replace these keys. */
export type ReadRecord = Snapshot & {
  resolvedAuthor?: string | null;
  displayBookName?: string;
  displayAuthor?: string;
  metadataEditedAt?: ReadRecordLong;
  deviceId?: string;
  bookId?: string;
  bookName: string;
  author: string;
  readTime: ReadRecordLong;
  lastRead: ReadRecordLong;
};
export type ReadRecordShow = Snapshot & {
  bookName: string;
  author: string;
  displayAuthor: string;
  readTime: ReadRecordLong;
  lastRead: ReadRecordLong;
};
export type ReadRecordSort = 'name' | 'duration' | 'recent';
const MIN = -(1n << 63n),
  MAX = (1n << 63n) - 1n;
/** Parse a bounded native Long without coercing arbitrary JSON or losing decimal-string precision. */
export function readRecordLong(value: unknown, fallback = 0n): bigint {
  try {
    const number =
      typeof value === 'number' && Number.isInteger(value)
        ? BigInt(value)
        : typeof value === 'string' && /^-?\d+$/.test(value)
          ? BigInt(value)
          : fallback;
    return number >= MIN && number <= MAX ? number : fallback;
  } catch {
    return fallback;
  }
}
/** JSON-safe representation of an exact signed Long. */
export const storeReadRecordLong = (value: bigint): ReadRecordLong =>
  value >= BigInt(Number.MIN_SAFE_INTEGER) &&
  value <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(value)
    : value.toString();
const compareLong = (a: ReadRecordLong, b: ReadRecordLong) => {
  const x = readRecordLong(a),
    y = readRecordLong(b);
  return x < y ? -1 : x > y ? 1 : 0;
};
const sum = (a: bigint, b: bigint) => {
  const value = a + b;
  if (value < MIN || value > MAX)
    throw new RangeError('SQLite integer sum overflow');
  return value;
};
export const readRecordIdentity = (
  row: Pick<ReadRecord, 'deviceId' | 'bookName' | 'author'>,
) => JSON.stringify([row.deviceId ?? '', row.bookName, row.author]);

/** Keep legacy target rows readable without rewriting persisted data merely by opening the page. */
export function normalizeReadRecord(value: unknown): ReadRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (
    typeof row.bookName !== 'string' ||
    (row.deviceId !== undefined && typeof row.deviceId !== 'string')
  )
    return null;
  for (const field of [
    'displayBookName',
    'displayAuthor',
    'resolvedAuthor',
    'lastChapterTitle',
    'coverUrl',
  ]) {
    if (row[field] != null && typeof row[field] !== 'string') return null;
  }
  for (const field of ['lastChapterIndex', 'lastChapterPos']) {
    if (row[field] !== undefined && !Number.isInteger(row[field])) return null;
  }
  return {
    ...row,
    bookName: row.bookName,
    author: typeof row.author === 'string' ? row.author : '',
    readTime: storeReadRecordLong(readRecordLong(row.readTime)),
    lastRead: storeReadRecordLong(readRecordLong(row.lastRead)),
    ...(typeof row.bookId === 'string' ? { bookId: row.bookId } : {}),
    ...(typeof row.deviceId === 'string' ? { deviceId: row.deviceId } : {}),
  } as ReadRecord;
}

const editTime = (record: ReadRecord) =>
  readRecordLong(record.metadataEditedAt);
/** A pre-metadata backup resolves its author only when the physical key was blank. */
export function displayedRecord(record: ReadRecord): RecordName {
  const edited = editTime(record) > 0n;
  return {
    bookName: edited
      ? (record.displayBookName ?? record.bookName)
      : record.bookName,
    author: edited
      ? (record.displayAuthor ?? record.author)
      : record.author || record.resolvedAuthor || '',
  };
}
export const recordGroup = ({ bookName, author }: RecordName) =>
  JSON.stringify([bookName, author]);
export function recordMatches(row: ReadRecord, name: RecordName) {
  const display = displayedRecord(row);
  return display.bookName === name.bookName && display.author === name.author;
}

const metadataKey = (row: ReadRecord) =>
  JSON.stringify([
    row.bookName,
    row.author,
    row.author ? '' : (row.resolvedAuthor ?? ''),
  ]);
function copyMetadata(row: ReadRecord, metadata?: ReadRecord): ReadRecord {
  if (
    !metadata ||
    editTime(metadata) <= 0n ||
    editTime(metadata) < editTime(row)
  )
    return row;
  const display = displayedRecord(metadata);
  return {
    ...row,
    displayBookName: display.bookName,
    displayAuthor: display.author,
    metadataEditedAt: metadata.metadataEditedAt,
  };
}
/** Room chooses the most recent snapshot, breaking ties using physical keys in binary order. */
function earlierKey(a: ReadRecord, b: ReadRecord) {
  for (const key of ['deviceId', 'bookName', 'author'] as const) {
    const x = a[key] ?? '',
      y = b[key] ?? '';
    if (x !== y) return x < y;
  }
  return false;
}

export function selectReadRecords(
  records: ReadRecord[],
  query: string,
  sort: ReadRecordSort,
  localized: (a: string, b: string) => number = (a, b) => a.localeCompare(b),
  chinese: (a: string, b: string) => number = (a, b) =>
    a.localeCompare(b, 'zh-Hans-CN'),
): ReadRecordShow[] {
  const groups = new Map<string, { time: bigint; latest: ReadRecord }>();
  for (const row of records) {
    const key = recordGroup(displayedRecord(row));
    const group = groups.get(key) ?? { time: 0n, latest: row };
    group.time = sum(group.time, readRecordLong(row.readTime));
    const cmp = compareLong(row.lastRead, group.latest.lastRead);
    if (cmp > 0 || (cmp === 0 && earlierKey(row, group.latest)))
      group.latest = row;
    groups.set(key, group);
  }
  const result: ReadRecordShow[] = [];
  for (const { time, latest } of groups.values()) {
    const { bookName, author } = displayedRecord(latest);
    if (
      !readRecordAuthorIsBlank(query) &&
      !sqliteLike(bookName, `%${query}%`) &&
      !sqliteLike(author, `%${query}%`)
    )
      continue;
    const {
      lastRead,
      lastChapterTitle,
      lastChapterIndex,
      lastChapterPos,
      coverUrl,
    } = latest;
    result.push({
      bookName,
      author,
      displayAuthor: displayReadRecordAuthors(author),
      readTime: storeReadRecordLong(time),
      lastRead,
      lastChapterTitle,
      lastChapterIndex,
      lastChapterPos,
      coverUrl,
    });
  }
  result.sort(
    (a, b) =>
      localized(a.bookName, b.bookName) || localized(a.author, b.author),
  );
  return result.sort((a, b) =>
    sort === 'duration'
      ? compareLong(b.readTime, a.readTime)
      : sort === 'recent'
        ? compareLong(b.lastRead, a.lastRead)
        : chinese(a.bookName, b.bookName) ||
          chinese(a.displayAuthor, b.displayAuthor),
  );
}

/** Rename the entire displayed group, preserving every device's original timing key. */
export function renameReadRecordGroup(
  records: ReadRecord[],
  from: RecordName,
  to: RecordName,
  now = Date.now(),
) {
  if (!to.bookName.trim()) throw new Error('书名不能为空');
  if (from.bookName === to.bookName && from.author === to.author)
    return records;
  let edited = BigInt(Math.max(1, Math.trunc(now)));
  for (const row of records)
    if (editTime(row) >= edited) edited = editTime(row) + 1n;
  if (edited > MAX) throw new RangeError('阅读记录编辑时间超出范围');
  return records.map(row =>
    recordMatches(row, from)
      ? {
          ...row,
          displayBookName: to.bookName,
          displayAuthor: to.author,
          metadataEditedAt: storeReadRecordLong(edited),
        }
      : row,
  );
}

/** Removing a historical author label does not divide or discard the old counter. */
export function removeLegacyAuthor(
  records: ReadRecord[],
  from: RecordName,
  removed: string,
) {
  const names = decodeReadRecordAuthors(from.author);
  if (
    !from.author.startsWith(READ_RECORD_AUTHOR_PREFIX) ||
    names.length < 2 ||
    !names.includes(removed)
  )
    return records;
  const author = names
    .filter(name => name !== removed)
    .reduce(mergeReadRecordAuthors);
  return renameReadRecordGroup(records, from, {
    bookName: from.bookName,
    author,
  });
}

/** Preserve a blank physical author while assigning its display identity once, across devices. */
export function resolveUnknownAuthor(
  records: ReadRecord[],
  bookName: string,
  author: string,
) {
  if (
    readRecordAuthorIsBlank(author) ||
    author.startsWith(READ_RECORD_AUTHOR_PREFIX)
  )
    return records;
  return records.map(row =>
    row.bookName === bookName && row.author === '' && row.resolvedAuthor == null
      ? { ...row, resolvedAuthor: author }
      : row,
  );
}

/** SQL SUM across every row, independent of the search and displayed groups. */
export function totalReadRecordTime(records: ReadRecord[]): ReadRecordLong {
  return storeReadRecordLong(
    records.reduce(
      (value, row) => sum(value, readRecordLong(row.readTime)),
      0n,
    ),
  );
}

/** Source formatDuring uses total hours, omits zero units and formats negative durations as 0秒. */
export function formatNativeReadDuration(
  value: ReadRecordLong | bigint,
  useDays = false,
  showSeconds = true,
): string {
  const ms = typeof value === 'bigint' ? value : readRecordLong(value),
    hours = ms / 3600000n,
    d = useDays ? hours / 24n : 0n,
    h = useDays ? hours % 24n : hours,
    m = (ms % 3600000n) / 60000n,
    s = (ms % 60000n) / 1000n;
  return (
    `${d > 0n ? `${d}天` : ''}${h > 0n ? `${h}小时` : ''}${m > 0n ? `${m}分钟` : ''}${showSeconds && s > 0n ? `${s}秒` : ''}` ||
    (showSeconds ? '0秒' : '0分钟')
  );
}

const DAY = 86400000n,
  GREGORIAN_CYCLE = 146097n * DAY;
const systemOffset = (epochMs: number) => new Date(epochMs).getTimezoneOffset();
type OffsetReader = (epochMs: number) => number;
type OffsetRules = {
  standard: number;
  saving: number;
  start?: number;
  end?: number;
};
const offsetRules = new WeakMap<OffsetReader, Map<string, OffsetRules>>();
function civilDate(epochMs: bigint) {
  let z = epochMs / DAY;
  if (epochMs < 0n && epochMs % DAY) z--;
  z += 719468n;
  const era = z / 146097n,
    day = z - era * 146097n;
  const yearInEra = (day - day / 1460n + day / 36524n - day / 146096n) / 365n;
  let year = yearInEra + era * 400n;
  const dayInYear =
    day - (365n * yearInEra + yearInEra / 4n - yearInEra / 100n);
  const monthIndex = (5n * dayInYear + 2n) / 153n;
  const date = dayInYear - (153n * monthIndex + 2n) / 5n + 1n;
  const month = monthIndex + (monthIndex < 10n ? 3n : -9n);
  if (month <= 2n) year++;
  return { year, month, date };
}
function futureRules(year: number, offset: OffsetReader): OffsetRules {
  // A 400-year future cycle is representable by Date and uses the host's final
  // recurring timezone rules. Measure transition instants rather than guessing DST months.
  const jan = offset(Date.UTC(year, 0, 1)),
    jul = offset(Date.UTC(year, 6, 1));
  const zone =
    offset === systemOffset
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : '';
  const key = `${zone}/${year}/${jan}/${jul}`;
  let cache = offsetRules.get(offset);
  if (!cache) {
    cache = new Map();
    offsetRules.set(offset, cache);
  }
  const found = cache.get(key);
  if (found) return found;
  const transitions: Array<{ at: number; before: number; after: number }> = [];
  let previous = Date.UTC(year - 1, 11, 30),
    before = offset(previous),
    standard = before,
    minimum = before;
  const end = Date.UTC(year + 1, 0, 2);
  while (previous < end) {
    const next = Math.min(end, previous + Number(DAY)),
      after = offset(next);
    standard = Math.max(standard, after);
    minimum = Math.min(minimum, after);
    if (after !== before) {
      let left = previous,
        right = next;
      while (right - left > 1) {
        const middle = Math.floor((left + right) / 2);
        if (offset(middle) === before) left = middle;
        else right = middle;
      }
      transitions.push({ at: right, before, after });
    }
    previous = next;
    before = after;
  }
  const own = transitions.filter(
    item => new Date(item.at - item.before * 60000).getUTCFullYear() === year,
  );
  const result = {
    standard,
    saving: standard - minimum,
    start: own.find(item => item.before > item.after)?.at,
    end: own.find(item => item.before < item.after)?.at,
  };
  cache.set(key, result);
  return result;
}
function longDateOffset(ms: bigint, offset: OffsetReader): number {
  if (ms < BigInt(Date.UTC(2400, 0, 1))) return offset(Number(ms));
  const utcYear = civilDate(ms).year;
  const initial = futureRules(2400 + Number(utcYear % 400n), offset);
  const localStandard = BigInt.asIntN(
    64,
    ms - BigInt(Math.round(initial.standard * 60000)),
  );
  if (localStandard < 0n) return initial.standard;
  const year = civilDate(localStandard).year,
    representativeYear = 2400 + Number(year % 400n);
  const rules = futureRules(representativeYear, offset);
  if (rules.start === undefined || rules.end === undefined || !rules.saving)
    return rules.standard;
  const delta = ((year - BigInt(representativeYear)) / 400n) * GREGORIAN_CYCLE;
  const project = (value: number | undefined) =>
    value === undefined ? undefined : BigInt.asIntN(64, BigInt(value) + delta);
  const start = project(rules.start)!,
    end = project(rules.end)!;
  // Signed Long transition boundaries can wrap in the final representable year.
  // Build the effective daylight intervals with those same boundaries, not unbounded dates.
  const intervals =
    start <= end
      ? [[start, end]]
      : [
          [project(futureRules(representativeYear - 1, offset).start), end],
          [start, project(futureRules(representativeYear + 1, offset).end)],
        ];
  const daylight = intervals.some(
    ([left, right]) =>
      left !== undefined && right !== undefined && ms >= left && ms < right,
  );
  return rules.standard - (daylight ? rules.saving : 0);
}
/**
 * Source yyyy-MM-dd in the local timezone; nonpositive timestamps have no date label.
 * Retains exact Long days and final-rule/Long-boundary behavior under the recorded JDK
 * Gregorian profiles. Other runtime timezone/calendar versions remain an acceptance boundary.
 * The optional adapter returns minutes west of UTC at representable Unix millisecond instants.
 */
export function formatReadRecordDate(
  value: ReadRecordLong,
  offsetMinutes: OffsetReader = systemOffset,
): string {
  const ms = readRecordLong(value);
  if (ms <= 0n) return '';
  const local =
    ms - BigInt(Math.round(longDateOffset(ms, offsetMinutes) * 60000));
  const { year, month, date } = civilDate(local);
  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${date.toString().padStart(2, '0')}`;
}

/** Legacy local IDs could duplicate a physical counter. Compact only exact triple matches. */
export function coalesceReadRecordRows(
  records: ReadRecord[],
  localDevice?: string,
): ReadRecord[] {
  const rows = new Map<string, ReadRecord>();
  for (const input of records) {
    // Older HTYF rows used bookId without a device. Adopt them once before replaying their backup.
    const row =
      localDevice && input.bookId && !input.deviceId
        ? { ...input, deviceId: localDevice }
        : input;
    const key = readRecordIdentity(row),
      old = rows.get(key);
    if (!old) {
      rows.set(key, row);
      continue;
    }
    const latest = compareLong(old.lastRead, row.lastRead) >= 0 ? old : row;
    rows.set(
      key,
      copyMetadata(
        {
          ...latest,
          readTime: storeReadRecordLong(
            sum(readRecordLong(old.readTime), readRecordLong(row.readTime)),
          ),
        },
        editTime(old) >= editTime(row) ? old : row,
      ),
    );
  }
  return [...rows.values()];
}

function mergeSnapshot(
  old: ReadRecord,
  row: ReadRecord,
  local: boolean,
): ReadRecord {
  const newest = compareLong(row.lastRead, old.lastRead) >= 0 ? row : old;
  const previous = newest === row ? old : row;
  const chapter =
    (newest.lastChapterIndex ?? -1) >= 0 || newest.lastChapterTitle?.trim()
      ? newest
      : previous;
  return copyMetadata(
    {
      ...row,
      bookId: row.bookId ?? old.bookId,
      readTime:
        local && compareLong(old.readTime, row.readTime) > 0
          ? old.readTime
          : row.readTime,
      lastRead: newest.lastRead,
      lastChapterIndex: chapter.lastChapterIndex,
      lastChapterPos: chapter.lastChapterPos,
      lastChapterTitle: chapter.lastChapterTitle,
      coverUrl: newest.coverUrl?.trim() ? newest.coverUrl : previous.coverUrl,
      resolvedAuthor: old.resolvedAuthor ?? row.resolvedAuthor,
    },
    old,
  );
}

/** Restore per physical key. Only the local counter is monotone. Edits propagate to sibling devices. */
export function mergeReadRecordRows(
  current: ReadRecord[],
  incoming: ReadRecord[],
  ownDeviceId?: string,
): ReadRecord[] {
  const rows = new Map<string, ReadRecord>(),
    metadata = new Map<string, ReadRecord>();
  const index = (row: ReadRecord) => {
    const key = metadataKey(row),
      prior = metadata.get(key);
    if (editTime(row) > 0n && (!prior || editTime(row) > editTime(prior)))
      metadata.set(key, row);
    rows.set(readRecordIdentity(row), row);
  };
  for (const row of coalesceReadRecordRows(current, ownDeviceId)) index(row);
  for (const input of incoming) {
    const row =
      ownDeviceId && readRecordAuthorIsBlank(input.deviceId ?? '')
        ? { ...input, deviceId: ownDeviceId }
        : input;
    const old = rows.get(readRecordIdentity(row));
    const next = old
      ? mergeSnapshot(old, row, (row.deviceId ?? '') === ownDeviceId)
      : row;
    index(copyMetadata(next, metadata.get(metadataKey(next))));
  }
  return [...rows.values()].map(row =>
    copyMetadata(row, metadata.get(metadataKey(row))),
  );
}
