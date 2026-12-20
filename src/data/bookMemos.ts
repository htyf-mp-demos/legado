import {
  editBookMemo,
  MEMOS_KEY,
  memoOwner,
  parseBookMemos,
} from '../core/bookMemos';
import { appStorage } from './storage';
import { getLibrarySnapshot } from './library';

function load() {
  return parseBookMemos(appStorage.getString(MEMOS_KEY) ?? '[]');
}
export function readBookMemo(url: string) {
  return load().find(row => row.bookUrl === url);
}
export function saveBookMemo(url: string, content: string) {
  const { books, error } = getLibrarySnapshot();
  if (error) throw error;
  if (!books.some(book => memoOwner(book) === url))
    throw new Error('The memo’s book no longer exists');
  const rows = editBookMemo(load(), url, content);
  appStorage.set(MEMOS_KEY, JSON.stringify(rows));
  return rows.find(row => row.bookUrl === url)!;
}
