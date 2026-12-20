import type { Book } from '../types';
import { localMediaPath } from '../core/backupMediaPaths';
import { Image } from 'react-native';
import { fetch as fetchNetworkInfo } from '@react-native-community/netinfo';
import {
  CachesDirectoryPath,
  DocumentDirectoryPath,
  copyFile,
  downloadFile,
  exists,
  hash,
  mkdir,
  moveFile,
  readDir,
  stat,
  stopDownload,
  unlink,
} from '@dr.pogodin/react-native-fs';
import {
  getLibrarySnapshot,
  loadLibrary,
  updateLibrary,
} from '../data/library';
import { loadSources } from '../data/sources';
import { loadCoverPreferences } from '../data/coverPreferences';
import { addAppLog } from '../data/appLog';
import {
  coverImageUri,
  coverSnapshotMatches,
  networkBookCover,
} from '../core/bookCover';
import { buildBookCoverRequest } from '../core/bookCoverRequest';
export type CoverOperation = 'persist' | 'network' | 'source';
export type CoverOperationResult = {
  saved: number;
  skipped: number;
  failed: number;
};
type CoverDirectory = 'covers' | 'readRecordCovers';
const token = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
function check(signal: AbortSignal) {
  if (signal.aborted) {
    const error = new Error('Cover operation cancelled');
    error.name = 'AbortError';
    throw error;
  }
}
async function removeTemporary(path: string) {
  if (await exists(path)) await unlink(path);
}
export async function installPersistentCover(
  path: string,
  directory: CoverDirectory = 'covers',
  preference = false,
) {
  const root = DocumentDirectoryPath + '/' + directory;
  const info = await stat(path);
  if (!info.isFile() || Number(info.size) <= 0)
    throw new Error('Cover download is empty');
  await mkdir(root);
  const digest = await hash(path, 'md5'),
    target = `${root}/${preference ? 'default-' : ''}${digest}.cover`;
  if (await exists(target)) {
    if ((await stat(target)).isFile()) return target;
    throw new Error('Persistent cover path is not a file');
  }
  const pending = `${root}/.${digest}-${token()}.part`;
  try {
    await copyFile(path, pending);
    try {
      await moveFile(pending, target);
    } catch (cause) {
      if (!(await exists(target)) || !(await stat(target)).isFile())
        throw cause;
    }
    return target;
  } finally {
    await removeTemporary(pending);
  }
}
async function downloadCover(
  uri: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  directoryName: CoverDirectory = 'covers',
) {
  check(signal);
  const directory = `${CachesDirectoryPath}/legado-cover-downloads`,
    path = `${directory}/${token()}.part`;
  await mkdir(directory);
  check(signal);
  const job = downloadFile({
      fromUrl: uri,
      toFile: path,
      headers,
      connectionTimeout: 15000,
      readTimeout: 30000,
      cacheable: true,
    }),
    cancel = () => stopDownload(job.jobId);
  signal.addEventListener('abort', cancel);
  try {
    if (signal.aborted) cancel();
    const response = await job.promise;
    check(signal);
    if (response.statusCode < 200 || response.statusCode >= 300)
      throw new Error(`HTTP ${response.statusCode}`);
    // Decode the real downloaded bytes before installing or changing a book.
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (cause?: unknown) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', abortDecode);
          if (cause) reject(cause);
          else resolve();
        },
        abortDecode = () => {
          try {
            check(signal);
          } catch (cause) {
            finish(cause);
          }
        };
      signal.addEventListener('abort', abortDecode);
      if (signal.aborted) return abortDecode();
      Image.getSize(
        coverImageUri(path),
        (width, height) =>
          finish(
            width > 0 && height > 0
              ? undefined
              : new Error('Invalid cover image'),
          ),
        finish,
      );
    });
    check(signal);
    return await installPersistentCover(path, directoryName);
  } finally {
    signal.removeEventListener('abort', cancel);
    await removeTemporary(path);
  }
}
const pendingRecords = new Map<string, Promise<void>>();
const lanes: Promise<void>[] = [Promise.resolve(), Promise.resolve()];
let nextLane = 0;

/** Limit history downloads, keep the original URL on failure, and let the caller check the row before attaching. */
export function cacheHistoryCover(
  key: string,
  book: Book,
  uri: string,
  attach: (path: string) => void,
) {
  const identity = JSON.stringify([key, uri]);
  const pending = pendingRecords.get(identity);
  if (pending) return pending;
  const lane = nextLane++ % lanes.length;
  const task = lanes[lane]
    .then(async () => {
      if (/^https?:\/\//i.test(uri)) {
        if (
          loadCoverPreferences().loadOnlyWifi &&
          (await fetchNetworkInfo()).type !== 'wifi'
        )
          return;
        const request = buildBookCoverRequest(uri, book, await loadSources());
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const path = await downloadCover(
            request.uri,
            request.headers,
            controller.signal,
            'readRecordCovers',
          );
          if (!controller.signal.aborted) attach(path);
        } finally {
          clearTimeout(timeout);
        }
      } else {
        const path = localMediaPath(uri);
        if (
          !path ||
          path.split('/').includes('..') ||
          !path.startsWith(DocumentDirectoryPath + '/')
        )
          return;
        // A restored record must never turn arbitrary app files into exportable cover snapshots.
        const relative = path.slice(DocumentDirectoryPath.length + 1);
        if (
          !/^(?:Legado(?:Imported|Restored)Media\/[^/]+\/)?covers\/[^/]+$/.test(
            relative,
          )
        )
          return;
        attach(await installPersistentCover(path, 'readRecordCovers'));
      }
    })
    .catch(() => {
      /* Keep original and retry on a later reading session. */
    })
    .finally(() => {
      pendingRecords.delete(identity);
    });
  pendingRecords.set(identity, task);
  lanes[lane] = task;
  return task;
}

// A prune is a barrier between the two download lanes. Never delete imported files or staging files.
export function pruneHistoryCovers(referenced: () => Set<string>) {
  const task = Promise.all(lanes)
    .then(async () => {
      const directory = DocumentDirectoryPath + '/readRecordCovers';
      if (!(await exists(directory))) return;
      const files = await readDir(directory);
      const keep = referenced();
      for (const file of files) {
        if (
          file.isFile() &&
          /^[a-f0-9]{32}\.cover$/.test(file.name) &&
          !keep.has(file.path)
        )
          await unlink(file.path);
      }
    })
    .catch(() => {
      /* Best effort. A later deletion can retry. */
    });
  lanes.fill(task);
  return task;
}

let active: AbortController | undefined;
let queue: Promise<unknown> = Promise.resolve();
/** Starting any cover operation cancels its predecessor; serialized file work cannot race a restore. */
export function startManagedCoverOperation(
  kind: CoverOperation,
  ids: ReadonlySet<string>,
  onProgress: (current: number, total: number) => void = () => undefined,
) {
  active?.abort();
  const snapshot = getLibrarySnapshot();
  const controller = new AbortController(),
    signal = controller.signal,
    selected = [...ids].map(id => {
      const book = snapshot.books.find(value => value.id === id);
      return { id, exists: !!book, bookUrl: book?.bookUrl };
    });
  active = controller;
  const promise = queue
    .catch(() => undefined)
    .then(async () => {
      if (snapshot.error) throw snapshot.error;
      const result: CoverOperationResult = { saved: 0, skipped: 0, failed: 0 };
      for (let index = 0; index < selected.length; index++) {
        check(signal);
        const book = (await loadLibrary()).find(
          value =>
            selected[index].exists &&
            value.id === selected[index].id &&
            value.bookUrl === selected[index].bookUrl,
        );
        check(signal);
        if (!book) {
          result.skipped++;
          continue;
        }
        if (kind !== 'persist') {
          const eligible =
            kind === 'network'
              ? book.persistedCoverUrl !== undefined &&
                book.persistedCoverUrl !== null
              : !!(book.customCoverUrl || book.persistedCoverUrl);
          if (!eligible) {
            result.skipped++;
            continue;
          }
          await updateLibrary(current =>
            current.map(value => {
              if (
                value.id !== book.id ||
                value.bookUrl !== book.bookUrl ||
                (value.persistedCoverUrl ?? null) !==
                  (book.persistedCoverUrl ?? null) ||
                (kind === 'source' &&
                  (value.customCoverUrl ?? null) !==
                    (book.customCoverUrl ?? null))
              )
                return value;
              result.saved++;
              return {
                ...value,
                persistedCoverUrl: undefined,
                ...(kind === 'source' ? { customCoverUrl: undefined } : {}),
              };
            }),
          );
          continue;
        }
        onProgress(index + 1, selected.length);
        const uri = networkBookCover(book);
        if (!uri) {
          result.skipped++;
          continue;
        }
        try {
          if (
            loadCoverPreferences().loadOnlyWifi &&
            (await fetchNetworkInfo()).type !== 'wifi'
          )
            throw new Error('只在wifi加载图片');
          check(signal);
          const request = buildBookCoverRequest(
              uri,
              book,
              await loadSources(),
              false,
            ),
            path = await downloadCover(request.uri, request.headers, signal);
          check(signal);
          let saved = false;
          await updateLibrary(current =>
            current.map(value => {
              if (!coverSnapshotMatches(value, book)) return value;
              saved = true;
              return { ...value, persistedCoverUrl: path };
            }),
          );
          if (saved) result.saved++;
          else result.skipped++;
        } catch (cause) {
          check(signal);
          result.failed++;
          addAppLog(`保存封面失败: ${book.name}`, cause);
        }
      }
      check(signal);
      return result;
    });
  queue = promise;
  void promise
    .finally(() => {
      if (active === controller) active = undefined;
    })
    .catch(() => undefined);
  return { promise, cancel: () => controller.abort() };
}
