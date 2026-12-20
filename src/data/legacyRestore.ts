import { MEMOS_KEY } from '../core/bookMemos';
import {
  commitRestoreEntries,
  parseBackup,
  type BackupPayload,
  type BackupStorage,
  type BackupValue,
} from './backup';
import { appStorage, SENSITIVE_STORAGE_KEYS } from './storage';
import { readStorageEntries } from './storageValues';
import { loadRestoreIgnore, type RestoreIgnore } from './restorePreferences';
import {
  prepareRestoreEntries,
  restoreBookIdentities,
} from '../core/restoreBackupEntries';
import { parseLegacyJson } from '../core/legacyJson';
const RECORDS = 'reading.records.v1';
const DEVICE = 'reading.record-device.v1';
// Restore.kt mutates these tables before its per-record loop. autoTask.json is prefetched
// before books, but its actual upsert occurs only after preferences and media succeed.
const BEFORE_RECORDS = [
  'library.v1',
  'annotations.bookmarks.v1',
  'annotations.highlights.v1',
  'highlight.rules.v1',
  'bookshelf.groups.v1',
  'sources.v1',
  'rss.sources.v1',
  'rss.articles.v1',
  'replace.rules.v1',
  'rule.subscriptions.v1',
  'txt.toc.rules.v1',
  'http.tts.engines.v1',
  'dictionary.rules.v1',
  'keyboard-assists.v1',
];
const AFTER_RECORDS = ['legacy.servers.v1'];
const AFTER_COOKIES = [
  'legacy.runtime-source-cache.v1',
  'reader.preferences.v1',
  'legacy.read-config.v1',
  'reading.record-layout.v1',
  'reading.record-enabled.v1',
  'rss.record-enabled.v1',
  'general.preferences.v1',
];
const NON_FATAL = new Set([
  'annotations.highlights.v1',
  'highlight.rules.v1',
  'legacy.servers.v1',
  'reader.preferences.v1',
  'legacy.read-config.v1',
]);

/** A source runCatching category failure is logged and later categories still run. */
export type LegacyRestoreWarning = { key: string; error: unknown };
/** A native restore outcome includes the successful units, even when a later unit fails. */
export type LegacyRestoreResult = {
  payload: BackupPayload;
  committedKeys: string[];
  warnings: LegacyRestoreWarning[];
};
let nativeRestoreTail: Promise<void> = Promise.resolve();

/** Native failure retains earlier committed units; callers must refresh visible data and avoid promising rollback. */
export class LegacyRestoreError extends Error {
  readonly committedKeys: string[];
  readonly warnings: LegacyRestoreWarning[];
  constructor(
    error: unknown,
    committedKeys: string[],
    warnings: LegacyRestoreWarning[],
  ) {
    super(error instanceof Error ? error.message : String(error));
    this.name = 'LegacyRestoreError';
    this.committedKeys = [...committedKeys];
    this.warnings = [...warnings];
  }
}

/**
 * Restore an already-decoded native ZIP payload in the source's mutation order.
 * Each record is its own source DAO transaction: an invalid later record retains its
 * committed prefix and stops all later categories. Only a failing storage unit rolls back.
 * `restoreMedia` runs after configuration and before auto tasks, as in Restore.kt.
 * Calls are serialized like Restore.restoreLocked, including asynchronous media activation.
 * This entry point is selected by native archive inspection, never by fields in an HTYF JSON.
 * Invalid converted payloads fail before writing; later failures carry committedKeys in
 * LegacyRestoreError. Callers must refresh visible state when that list is nonempty.
 * Current native file converters and media-copy limitations remain documented in the gaps report.
 */
export function restoreLegacyBackup(
  input: string,
  storage: BackupStorage = appStorage,
  ignore?: Partial<RestoreIgnore>,
  restoreMedia?: () => Promise<void>,
): Promise<LegacyRestoreResult> {
  const run = () =>
    applyLegacyBackup(
      input,
      storage,
      ignore ?? loadRestoreIgnore(),
      restoreMedia,
    );
  const result = nativeRestoreTail.then(run);
  nativeRestoreTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function applyLegacyBackup(
  input: string,
  storage: BackupStorage,
  ignore: Partial<RestoreIgnore>,
  restoreMedia?: () => Promise<void>,
): Promise<LegacyRestoreResult> {
  const payload = parseBackup(input);
  if (payload.encryptedEntries || payload.encryptedSourceVariables)
    throw new Error('旧版恢复只接受已解密的原版条目');
  const incoming = Object.fromEntries(
    Object.entries(payload.entries).filter(
      ([key]) => !SENSITIVE_STORAGE_KEYS.has(key),
    ),
  );
  const known = new Set([
    ...BEFORE_RECORDS,
    MEMOS_KEY,
    RECORDS,
    ...AFTER_RECORDS,
    ...AFTER_COOKIES,
    'legacy.keep-light.v1',
    'legacy.reader-flags.v1',
    'auto.tasks.v1',
  ]);
  for (const key of Object.keys(incoming))
    if (!known.has(key) && !key.startsWith('source-cookie.v1.'))
      throw new Error('旧版备份包含尚未支持的数据');
  let current = readStorageEntries(storage);
  const bookIds = restoreBookIdentities(current, incoming);
  const ownDevice =
    storage.getString(DEVICE) ||
    `htyf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const committedKeys: string[] = [],
    warnings: LegacyRestoreWarning[] = [];
  const commitPrepared = (
    key: string,
    changes: Record<string, BackupValue>,
  ) => {
    if (!Object.keys(changes).length) return;
    if (key === RECORDS && !storage.getString(DEVICE))
      changes[DEVICE] = { type: 'string', value: ownDevice };
    commitRestoreEntries(changes, storage);
    current = readStorageEntries(storage);
    committedKeys.push(key);
  };
  const commit = (key: string, value: BackupValue) =>
    commitPrepared(
      key,
      prepareRestoreEntries(
        current,
        { [key]: value },
        ignore,
        ownDevice,
        bookIds,
      ),
    );
  const category = (key: string) => {
    const value = incoming[key];
    if (!value) return;
    try {
      commit(key, value);
    } catch (error) {
      if (!NON_FATAL.has(key)) throw error;
      warnings.push({ key, error });
    }
  };
  try {
    for (const key of BEFORE_RECORDS) {
      category(key);
      if (key === 'library.v1' && incoming[key] && incoming[MEMOS_KEY]) {
        const prepared = prepareRestoreEntries(
          current,
          { [key]: incoming[key], [MEMOS_KEY]: incoming[MEMOS_KEY] },
          ignore,
          ownDevice,
          bookIds,
        );
        if (prepared[MEMOS_KEY])
          commitPrepared(MEMOS_KEY, { [MEMOS_KEY]: prepared[MEMOS_KEY] });
      }
    }
    const entry = incoming[RECORDS];
    if (entry) {
      if (entry.type !== 'string') throw new Error('旧版阅读记录应为对象数组');
      const records = parseLegacyJson(entry.value);
      if (!Array.isArray(records)) throw new Error('旧版阅读记录应为对象数组');
      for (const row of records) {
        const value = { type: 'string' as const, value: JSON.stringify([row]) };
        // Each physical counter may carry a newer snapshot or display edit even when time is unchanged.
        const changes = prepareRestoreEntries(
          current,
          { [RECORDS]: value },
          ignore,
          ownDevice,
          bookIds,
        );
        commitPrepared(RECORDS, changes);
      }
    }
    for (const key of AFTER_RECORDS) category(key);
    for (const key of Object.keys(incoming))
      if (key.startsWith('source-cookie.v1.')) category(key);
    for (const key of AFTER_COOKIES) category(key);
    // Only mangaRightToLeft belongs to BackupConfig.readPrefKeys. Shared flags
    // survive the ignore-read-config option just like keep_light.
    const shared = incoming['legacy.reader-flags.v1'];
    if (shared) {
      if (shared.type !== 'string') throw new Error('旧版阅读开关无效');
      const values = JSON.parse(shared.value);
      const allowed = [
        'mangaHorizontal',
        'disableHorizontalPageSnap',
        'paragraphReadMode',
        'paragraphReadProgress',
        'paragraphReadControls',
      ];
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.entries(values).some(
          ([key, value]) =>
            !allowed.includes(key) || typeof value !== 'boolean',
        )
      )
        throw new Error('旧版阅读开关无效');
      commitPrepared(
        'reader.preferences.v1',
        prepareRestoreEntries(
          current,
          { 'reader.preferences.v1': shared },
          { ...ignore, readConfig: false },
          ownDevice,
          bookIds,
        ),
      );
    }
    const keepLight = incoming['legacy.keep-light.v1'];
    if (keepLight) {
      if (keepLight.type !== 'string') throw new Error('旧版屏幕超时无效');
      const seconds: unknown = JSON.parse(keepLight.value);
      if (
        seconds !== -1 &&
        seconds !== 0 &&
        seconds !== 60 &&
        seconds !== 300 &&
        seconds !== 600
      )
        throw new Error('旧版屏幕超时无效');
      // BackupConfig.readPrefKeys does not include keep_light: it restores even
      // when the separate readConfig.json restoration is ignored.
      commitPrepared(
        'reader.preferences.v1',
        prepareRestoreEntries(
          current,
          {
            'reader.preferences.v1': {
              type: 'string',
              value: JSON.stringify({ screenTimeoutSeconds: seconds }),
            },
          },
          { ...ignore, readConfig: false },
          ownDevice,
          bookIds,
        ),
      );
    }
    await restoreMedia?.();
    const tasks = incoming['auto.tasks.v1'];
    // Source upsert is conditional on !restoredAutoTasks.isNullOrEmpty().
    if (
      tasks &&
      (tasks.type !== 'string' ||
        (parseLegacyJson(tasks.value) as unknown[]).length !== 0)
    )
      category('auto.tasks.v1');
    return { payload, committedKeys, warnings };
  } catch (error) {
    throw new LegacyRestoreError(error, committedKeys, warnings);
  }
}
