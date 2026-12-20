import { unlink } from '@dr.pogodin/react-native-fs';
import { loadBackupPreferences } from '../data/backupPreferences';
import { ensureWebDavDirectory, loadWebDavConfig } from '../data/remoteBackup';
import { addAppLog } from '../data/appLog';
import type { Book } from '../types';
import { stageBookFile } from './stageBookFile';
import { uploadRemoteBookFile } from './remoteBooks';

/** Only called after a successful user file import. Never re-upload remote restores or backup records. */
export async function uploadImportedBooks(books: Book[]) {
  try {
    if (!books.length || !loadBackupPreferences().webDavBookAutoUpload) return;
    const config = loadWebDavConfig();
    if (!/^https?:\/\//i.test(config.url)) return;
    let ready = false;
    for (const book of books) {
      const name = book.originName,
        uri = book.localUri;
      if (
        book.origin !== 'local' ||
        !uri ||
        !name ||
        !/^(?:file|content):\/\//i.test(uri)
      )
        continue;
      if (!ready) {
        await ensureWebDavDirectory(config);
        ready = true;
      }
      // Never unlink the retained user file. Content URIs need a temporary native upload path.
      const staged = !uri.startsWith('file://');
      const path = staged
        ? await stageBookFile(uri, name)
        : decodeURIComponent(uri.slice(7));
      try {
        await uploadRemoteBookFile(config, path, name);
      } finally {
        if (staged) await unlink(path);
      }
    }
  } catch (error) {
    addAppLog('自动上传书籍到 WebDav 失败', error);
  }
}
