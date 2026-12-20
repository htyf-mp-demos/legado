jest.mock('@dr.pogodin/react-native-fs', () => ({ unlink: jest.fn() }));
jest.mock('../src/core/remoteBooks', () => ({
  uploadRemoteBookFile: jest.fn(),
}));
jest.mock('../src/core/stageBookFile', () => ({
  stageBookFile: jest.fn(async () => '/tmp/stage'),
}));
jest.mock('../src/data/backupPreferences', () => ({
  loadBackupPreferences: jest.fn(),
}));
jest.mock('../src/data/remoteBackup', () => ({
  loadWebDavConfig: () => ({ url: 'https://dav.test' }),
  ensureWebDavDirectory: jest.fn(),
}));
jest.mock('../src/data/appLog', () => ({ addAppLog: jest.fn() }));
import { unlink } from '@dr.pogodin/react-native-fs';
import { uploadImportedBooks } from '../src/core/importBookUpload';
import { loadBackupPreferences } from '../src/data/backupPreferences';
import { uploadRemoteBookFile } from '../src/core/remoteBooks';
import { addAppLog } from '../src/data/appLog';
import type { Book } from '../src/types';

test('upload is opt-in, excludes online books and never removes originals on failure', async () => {
  const file = {
    origin: 'local',
    originName: 'A B.txt',
    localUri: 'file:///docs/A%20B.txt',
  } as Book;
  (loadBackupPreferences as jest.Mock)
    .mockReturnValueOnce({})
    .mockReturnValue({ webDavBookAutoUpload: true });
  await uploadImportedBooks([file]);
  expect(uploadRemoteBookFile).not.toHaveBeenCalled();
  (uploadRemoteBookFile as jest.Mock)
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(new Error('offline'));
  await uploadImportedBooks([
    { ...file, origin: 'https://books.test' },
    file,
    { ...file, localUri: 'content://picked/1' },
  ]);
  expect(uploadRemoteBookFile).toHaveBeenCalledTimes(2);
  expect(uploadRemoteBookFile).toHaveBeenCalledWith(
    expect.anything(),
    '/docs/A B.txt',
    'A B.txt',
  );
  expect(unlink).toHaveBeenCalledTimes(1);
  expect(unlink).toHaveBeenCalledWith('/tmp/stage');
  expect(addAppLog).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
});
