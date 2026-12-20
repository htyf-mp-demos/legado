jest.mock('react-native-quick-crypto', () => require('crypto'));
jest.mock('../src/data/storage', () => ({ appStorage: { getString: jest.fn(), set: jest.fn(), remove: jest.fn() } }));
import type { Book } from '../src/types';
import { defaultReaderPreferences } from '../src/data/readerPreferences';
import { parseReplaceRules } from '../src/data/replaceRules';
import { prepareContentSearchChapter, runBookContentSearch } from '../src/core/contentSearchProcessor';
import { contentSearchPositions, contentSearchResult, contentSearchSnippetParts, locateContentSearchResult } from '../src/core/contentSearch';
import { chapterTitleRemovalKey } from '../src/core/chapterTitlePolicy';
import { convertChinese } from '../src/core/chineseConversion';
import native from './fixtures/contentSearch.native.json';

const book: Book = { id: 'book', name: '参考书', author: '', intro: '', chapterTitle: '第一章', content: '', progress: 0, updatedAt: 1, origin: '源' };
test('matches unchanged native search/getContent/title methods for positions, excerpts and ordinals', () => {
  const plans = native.plans.map(plan => plan.length ? parseReplaceRules(JSON.stringify(plan)) : []);
  for (const item of native.cases) {
    const chapter = { id: 'c', title: item.title, content: item.content };
    const mode = item.mode as 0 | 1 | 2;
    const prepared = item.content ? prepareContentSearchChapter({ ...book, name: item.bookName, reSegment: item.resegment,
      keepDuplicateTitleKeys: item.keepTitle ? [chapterTitleRemovalKey(0, convertChinese(item.title, mode))] : undefined,
    }, chapter, 0, { ...defaultReaderPreferences, chineseConverterType: mode, adaptSpecialStyle: item.adapt, paragraphIndent: item.indent }, plans[item.plan], item.replace && item.bookEnabled, () => 0.5) : undefined;
    const actual = prepared ? [...contentSearchPositions(prepared.content, item.query, item.regex)].map(({ start, end }, ordinal) => {
      const value = contentSearchResult(prepared.content, item.query, item.regex, start, end, { id: chapter.id, title: prepared.title }, 0, ordinal);
      return { ordinal: value.ordinal, start: value.start, queryIndexInResult: value.queryIndexInResult, excerpt: value.excerpt, chapterTitle: value.chapterTitle };
    }) : [];
    expect({ item, actual }).toEqual({ item, actual: item.expected.results });
  }
});

test('searches cached content only, retains all chapter hits and never mutates input records', async () => {
  const chapters = [{ id: 'one', title: '题', content: '甲'.repeat(125) }, { id: 'missing', title: '甲', content: '' }, { id: 'two', title: '二', content: '甲乙' }];
  const before = JSON.stringify(chapters), results: number[] = [];
  await runBookContentSearch({ book, chapters, query: '甲', regex: false, preferences: defaultReaderPreferences, rules: [], replaceEnabled: false, signal: new AbortController().signal,
    onChapter: items => results.push(items.length), yieldTask: async () => {},
  });
  expect(results).toEqual([125, 1]); expect(JSON.stringify(chapters)).toBe(before);
});

test('cancels a large in-progress chapter and keeps completed chapter batches', async () => {
  const controller = new AbortController(), counts: number[] = [];
  let yields = 0;
  await runBookContentSearch({ book, chapters: [{ id: 'one', title: '一', content: '甲' }, { id: 'two', title: '二', content: '甲'.repeat(600) }],
    query: '甲', regex: false, preferences: defaultReaderPreferences, rules: [], replaceEnabled: false, signal: controller.signal,
    onChapter: items => counts.push(items.length), yieldTask: async () => { if (++yields === 2) controller.abort(); },
  });
  expect(counts).toEqual([1]);
});

test('locates the occurrence ordinal in the current reader output rather than using old search offsets', () => {
  const result = contentSearchResult('old位置甲甲', '甲', false, 6, 7, { id: 'one', title: '题' }, 0, 1);
  expect(locateContentSearchResult('题', '　　甲长段。\n　　甲末尾。', result, '　　', false)).toBe(11);
  expect(locateContentSearchResult('题', '　　没有匹配', result, '　　', false)).toBe(0);
});

test('uses native snippet search-from-20 behavior without extending the excerpt', () => {
  expect(contentSearchSnippetParts({ excerpt: '甲'.repeat(41), query: '甲+', regex: true })).toEqual({ before: '甲'.repeat(20), match: '甲'.repeat(21), after: '' });
  expect(contentSearchSnippetParts({ excerpt: '甲', query: '甲', regex: true })).toEqual({ before: '甲', match: '', after: '' });
  expect(contentSearchSnippetParts({ excerpt: '甲甲', query: '甲', regex: false })).toEqual({ before: '', match: '甲', after: '甲' });
});

import { searchText, SearchAnchorUnavailable } from '../src/core/contentSearchAnchor';

test('scans both directions inclusively, retains ordinals and skips only non-anchor cache misses', async () => {
  const chapters = ['甲', '', '甲乙甲丙甲', '甲'].map((content, n) => ({ id: String(n), title: '题', content }));
  const anchor = searchText(2, '题', '　　甲乙甲丙甲').capture(6);
  const scan = async (scope: 'up' | 'down', cursor = anchor) => {
    const hits: string[] = [];
    await runBookContentSearch({ book, chapters, query: '甲', regex: false, preferences: defaultReaderPreferences, rules: [],
      replaceEnabled: false, scope, anchor: cursor, signal: new AbortController().signal, yieldTask: async () => {},
      onChapter: items => items.forEach(hit => {
        hits.push(hit.chapterId + ':' + hit.ordinal);
        expect(locateContentSearchResult('题', '　　' + chapters[hit.chapterIndex].content, hit, '　　', false)).toBe(hit.start);
        expect(locateContentSearchResult('题', '　　变更', hit, '　　', false)).toBeUndefined();
      }) });
    return hits;
  };
  expect(await scan('up')).toEqual(['2:1', '2:0', '0:0']);
  expect(await scan('down')).toEqual(['2:1', '2:2', '3:0']);
  await expect(scan('up', { ...anchor!, chapterIndex: 1 })).rejects.toThrow(SearchAnchorUnavailable);
  await expect(scan('down', searchText(2, '题', '不同').capture(2))).rejects.toThrow(SearchAnchorUnavailable);
});

test('anchors tolerate title changes, layout separators and unique shifts but reject repeated contexts', () => {
  const text = '😀'.repeat(2050);
  const anchor = searchText(3, '旧标题', text + '\n').capture(104)!;
  expect(anchor.before.length + anchor.after.length).toBe(96);
  expect(searchText(3, '', text).resolve(anchor)).toBe(100);
  expect(searchText(3, '', text + '尾').resolve(anchor)).toBeUndefined();
  const unique = searchText(2, '标题', '甲乙').capture(4)!;
  expect(searchText(2, '题', '丙甲乙').resolve(unique)).toBe(4);
  expect(searchText(3, '题', '丙甲乙').resolve(unique)).toBeUndefined();
});
