import { backupDeletionCandidates } from '../src/core/backupRetention';
const root = 'https://dav.example/legado/';
const entry = (name: string, url = root + name) => ({
  name,
  url,
  modifiedAt: 0,
});
const first = 'backup2026-10-03-phone.zip',
  second = 'backup2026-10-02-phone.zip',
  oldest = 'backup2026-10-01-phone.zip';
test('reserves the current slot even if PROPFIND is stale and ignores duplicate responses', () => {
  const entries = [entry(oldest), entry(second), entry(second)];
  expect(backupDeletionCandidates(entries, root, first, 0)).toEqual([]);
  expect(backupDeletionCandidates(entries, root, first, 2)).toEqual([
    root + oldest,
  ]);
  expect(
    backupDeletionCandidates([...entries, entry(first)], root, first, 1),
  ).toEqual([root + second, root + oldest]);
});
test('never follows unrelated, nested, escaped or misleading paths for deletion', () => {
  const entries = [
    entry('backup.json'),
    entry('notes.zip'),
    entry(second, root + first),
    entry(oldest, root + 'nested/' + oldest),
    entry(second, 'https://other.example/legado/' + second),
    entry(second, root + second + '?query'),
    entry('backup%2fother.zip'),
  ];
  expect(backupDeletionCandidates(entries, root, first, 1)).toEqual([]);
});
