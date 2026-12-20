import { saveAutomaticArchive } from './backupArchive';
import { uploadSavedArchive } from './remoteBackupArchive';
import { backupArchiveFileName } from './backupArchiveNaming';
import { addAppLog } from '../data/appLog';
import { createBackup } from '../data/backup';
import {
  loadBackupPreferences,
  saveBackupPreferences,
} from '../data/backupPreferences';
import {
  listWebDavBackups,
  loadWebDavConfig,
  type RemoteBackupEntry,
} from '../data/remoteBackup';
const DAY = 24 * 60 * 60 * 1000;
let running:
  | Promise<'uploaded' | 'saved' | 'disabled' | 'not-due' | 'unconfigured'>
  | undefined;
export function automaticBackupDue(
  lastBackup: number,
  now = Date.now(),
  days = 1,
) {
  return now - lastBackup >= Math.max(1, days) * DAY;
}
export function automaticBackupFileName(deviceName: string, now = Date.now()) {
  return backupArchiveFileName(false, deviceName, now);
}
export async function findNewRemoteBackup(): Promise<RemoteBackupEntry | null> {
  const preferences = loadBackupPreferences();
  if (!preferences.autoCheckNewBackup) return null;
  const config = loadWebDavConfig();
  if (!/^https?:\/\//i.test(config.url)) return null;
  const newest = (await listWebDavBackups(config))[0];
  return newest &&
    newest.modifiedAt >
      Math.max(preferences.lastBackup, preferences.lastCheckedRemote) + 60_000
    ? newest
    : null;
}
export async function runDueAutomaticBackup(
  now = Date.now(),
): Promise<'uploaded' | 'saved' | 'disabled' | 'not-due' | 'unconfigured'> {
  if (running) return running;
  running = (async () => {
    const preferences = loadBackupPreferences();
    if (!preferences.autoBackup) return 'disabled';
    if (
      !automaticBackupDue(
        preferences.lastBackup,
        now,
        preferences.autoBackupIntervalDays,
      )
    )
      return 'not-due';
    const config = loadWebDavConfig();
    try {
      const raw = createBackup();
      const path = await saveAutomaticArchive(
        raw,
        backupArchiveFileName(
          preferences.onlyLatest,
          preferences.deviceName,
          now,
        ),
      );
      if (preferences.autoBackupWebDav) {
        if (!/^https?:\/\//i.test(config.url)) {
          saveBackupPreferences({
            ...loadBackupPreferences(),
            lastBackup: now,
          });
          addAppLog(
            'Automatic backup saved locally. WebDAV is not configured.',
          );
          return 'unconfigured';
        }
        await uploadSavedArchive(
          config,
          path,
          automaticBackupFileName(preferences.deviceName, now),
        );
      }
      saveBackupPreferences({ ...loadBackupPreferences(), lastBackup: now });
      addAppLog('Automatic backup completed');
      return preferences.autoBackupWebDav ? 'uploaded' : 'saved';
    } catch (error) {
      addAppLog('Automatic backup failed', error);
      throw error;
    }
  })();
  try {
    return await running;
  } finally {
    running = undefined;
  }
}
