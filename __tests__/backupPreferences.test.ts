jest.mock('../src/core/backupArchive', () => ({ saveAutomaticArchive: jest.fn(async () => '/local/backup.zip') }));
import { saveAutomaticArchive } from '../src/core/backupArchive';
jest.mock('../src/core/remoteBackupArchive', () => ({
  uploadSavedArchive: (config: unknown, backup: unknown, name?: unknown) =>
    mockUpload(config, backup, name),
}));
import {
  automaticBackupDue,
  automaticBackupFileName,
  runDueAutomaticBackup,
} from '../src/core/automaticBackup';
import {
  backupCount,
  backupCategoryForKey,
  defaultBackupPreferences,
  loadBackupPreferences,
  saveBackupPreferences,
  shouldIncludeBackupKey,
} from '../src/data/backupPreferences';

let mockDavUrl = 'https://dav.test/';
const mockUpload = jest.fn(
  async (_config: unknown, _backup: unknown, _name?: unknown) => undefined,
);
jest.mock('../src/data/storage', () => {
  const values = new Map<string, string>();
  return {
    APP_STORAGE_ID: 'io.legado.htyf.application-storage',
    SENSITIVE_STORAGE_KEYS: new Set<string>(),
    ENCRYPTED_BACKUP_KEY_PREFIXES: ['source-cookie.v1.'],
    appStorage: {
      getAllKeys: () => [...values.keys()],
      getString: (key: string) => values.get(key),
      getNumber: () => undefined,
      getBoolean: () => undefined,
      set: (key: string, value: unknown) => values.set(key, String(value)),
      remove: (key: string) => values.delete(key),
      clearAll: () => values.clear(),
    },
  };
});
jest.mock('../src/data/remoteBackup', () => ({
  loadWebDavConfig: () => ({
    url: mockDavUrl,
    username: '',
    password: '',
    directory: 'legado',
  }),
  uploadWebDavBackup: (config: unknown, backup: unknown, name?: unknown) =>
    mockUpload(config, backup, name),
}));
jest.mock('../src/data/appLog', () => ({ addAppLog: jest.fn() }));
jest.mock('../src/data/localPassword', () => ({ loadLocalPassword: () => '' }));
jest.mock('../src/data/backup', () => ({
  createBackup: () => '{"backup":true}',
}));

test('backup keys map to user-visible Android content groups', () => {
  expect(backupCategoryForKey('library.v1')).toBe('bookshelf');
  expect(backupCategoryForKey('source-cookie.v1.a')).toBe('cookies');
  expect(backupCategoryForKey('reader.preferences.v1')).toBe('settings');
  const preferences = saveBackupPreferences({
    ...defaultBackupPreferences,
    categories: { ...defaultBackupPreferences.categories, cookies: false },
  });
  expect(loadBackupPreferences()).toEqual(preferences);
  expect(shouldIncludeBackupKey('source-cookie.v1.a', preferences)).toBe(false);
});
test('automatic backup observes the daily interval and persists success', async () => {
  saveBackupPreferences({
    ...defaultBackupPreferences,
    lastBackup: 0,
    deviceName: 'phone',
    onlyLatest: false,
  });
  expect(automaticBackupDue(1000, 1000 + 24 * 60 * 60 * 1000)).toBe(true);
  const now = new Date(2026, 7, 29).getTime();
  expect(automaticBackupFileName('phone', now)).toBe(
    'backup2026-08-29-phone.zip',
  );
  expect(await runDueAutomaticBackup(now)).toBe('uploaded');
  expect(mockUpload).toHaveBeenCalledWith(
    expect.anything(),
    '/local/backup.zip',
    'backup2026-08-29-phone.zip',
  );
  expect(loadBackupPreferences().lastBackup).toBe(now);
  expect(await runDueAutomaticBackup(now + 1)).toBe('not-due');
});

test('latest-only applies locally and retains dated remote archives', () => {
  saveBackupPreferences({ ...defaultBackupPreferences, onlyLatest: true });
  expect(automaticBackupFileName('phone', new Date(2026, 10, 2).getTime())).toBe('backup2026-11-02-phone.zip');
});

test('reading history exclusion uses the actual records key and device-local sorting stays unexported', () => {
  expect(backupCategoryForKey('reading.records.v1')).toBe('history');
  const preferences = {
    ...defaultBackupPreferences,
    categories: { ...defaultBackupPreferences.categories, history: false },
  };
  expect(shouldIncludeBackupKey('reading.records.v1', preferences)).toBe(false);
  expect(shouldIncludeBackupKey('reading.record-sort.v1')).toBe(false);
});

test('local-only schedule observes the inclusive interval without contacting WebDAV', async () => {
  mockUpload.mockClear();
  saveBackupPreferences({ ...defaultBackupPreferences, autoBackupIntervalDays: 3, autoBackupWebDav: false });
  const now = 3 * 86400000;
  expect(await runDueAutomaticBackup(now - 1)).toBe('not-due');
  expect(await runDueAutomaticBackup(now)).toBe('saved');
  expect(saveAutomaticArchive).toHaveBeenCalledWith('{"backup":true}', 'backup-htyf.zip');
  expect(mockUpload).not.toHaveBeenCalled();
  expect(loadBackupPreferences().lastBackup).toBe(now);
});
test('defaults never delete or upload local books and match Kotlin Int bounds', () => {
  expect(defaultBackupPreferences).toMatchObject({ webDavBackupKeepCount: 0, webDavBookAutoUpload: false });
  for (const value of ['-1', '1.5', '1e2', '2147483648', '', null]) expect(backupCount(value)).toBe(0);
  expect(backupCount(' 12 ')).toBe(12);
});

test('a missing server never rewrites a successful local ZIP on each foreground', async () => {
  mockDavUrl = '';
  mockUpload.mockClear();
  saveBackupPreferences({ ...defaultBackupPreferences, lastBackup: 0, autoBackupWebDav: true });
  const now = 5 * 86400000;
  expect(await runDueAutomaticBackup(now)).toBe('unconfigured');
  expect(await runDueAutomaticBackup(now + 1)).toBe('not-due');
  expect(mockUpload).not.toHaveBeenCalled();
  mockDavUrl = 'https://dav.test/';
});
