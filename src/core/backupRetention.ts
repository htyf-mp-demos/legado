import type { RemoteBackupEntry } from '../data/remoteBackup';

/** A stale PROPFIND may omit the just-uploaded file. Always reserve its slot.
 * Limit destructive requests to direct children with the exact decoded ZIP name.
 */
export function backupDeletionCandidates(
  entries: RemoteBackupEntry[],
  root: string,
  current: string,
  keep: number,
) {
  if (!Number.isInteger(keep) || keep < 1) return [];
  const directory = new URL(root);
  const valid = new Map<string, string>();
  for (const { name, url } of entries) {
    if (name === current || !/^backup[^/\\%\x00-\x1f]*\.zip$/.test(name))
      continue;
    const target = new URL(url);
    if (
      target.origin !== directory.origin ||
      target.search ||
      target.hash ||
      !target.pathname.startsWith(directory.pathname)
    )
      continue;
    const child = target.pathname.slice(directory.pathname.length);
    if (child.includes('/') || decodeURIComponent(child) !== name) continue;
    valid.set(name, root + encodeURIComponent(name));
  }
  return [...valid.keys()]
    .sort()
    .reverse()
    .slice(keep - 1)
    .map(name => valid.get(name)!);
}
