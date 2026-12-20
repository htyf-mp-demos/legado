import { searchText, SearchAnchorUnavailable, type SearchAnchor, type SearchScope } from './contentSearchAnchor';
import { formatReaderParagraphs } from './htmlFormatter';
import type { Book, LocalChapter, ReplaceRule } from '../types';
import type { ReaderPreferences } from '../data/readerPreferences';
import { applyReplaceRules, replacementContextForBook } from '../data/replaceRules';
import { convertChinese, displayChapterTitle } from './chineseConversion';
import { chapterTitleRemovalKey } from './chapterTitlePolicy';
import { processChapterTitle } from './chapterTitle';
import { applyReaderTagPreferences } from './readerImages';
import { decodeReaderContent, protectNativeReaderHtml, renderNativeReaderContent } from './readerNativeContent';
import { prepareReaderText } from './readerText';
import { runReaderContentRules } from './readerReplacement';
import { contentSearchPositions, contentSearchResult, trimContentSearchQuery, type ContentMatch } from './contentSearch';

export type SearchTextPreferences = Pick<ReaderPreferences, 'chineseConverterType' | 'adaptSpecialStyle' | 'paragraphIndent'>;
export function prepareContentSearchChapter(
  book: Book, chapter: LocalChapter, chapterIndex: number, preferences: SearchTextPreferences,
  rules: ReplaceRule[], replaceEnabled: boolean, random?: () => number,
) {
  // SearchContentViewModel converts the chapter's title before calling getContent.
  const title = convertChinese(chapter.title, preferences.chineseConverterType);
  const context = replacementContextForBook(book);
  const activeRules = replaceEnabled ? rules : [];
  const replaceTitle = (input: string) => applyReplaceRules(input, activeRules, 'title', context);
  const displayTitle = displayChapterTitle(title, preferences.chineseConverterType, replaceTitle);
  const native = decodeReaderContent(chapter.content, chapter.url ?? chapter.baseUrl ?? book.bookUrl ?? '');
  const removal = processChapterTitle(native.content, {
    title, bookName: book.name, displayTitle: displayChapterTitle(title, 0, replaceTitle),
    replaceEnabled, skipRemoval: book.keepDuplicateTitleKeys?.includes(chapterTitleRemovalKey(chapterIndex, title)),
  });
  const prepared = prepareReaderText(removal.content, title, book.reSegment === true, preferences.chineseConverterType, random);
  const protectedValue = protectNativeReaderHtml(prepared, preferences.adaptSpecialStyle);
  const replaced = runReaderContentRules(protectedValue.text, activeRules, context, replaceEnabled);
  const body = protectedValue.restore(replaced.value);
  const content = `${displayTitle}\n${body}`.split(/\r\n|[\r\n]/)
    .map(line => line.replace(/^[\x00-\x20\u3000]+|[\x00-\x20\u3000]+$/g, '')).filter(Boolean)
    .map((line, index) => index === 0 ? line : preferences.paragraphIndent + line).join('\n');
  return { title, content, displayTitle, body, native };
}

/** Directional offsets and TTS prefetch use the same rendered chapter as the reader. */
export function renderedSearchBody(book: Book, prepared: ReturnType<typeof prepareContentSearchChapter>, preferences: SearchTextPreferences) {
  const tagged = applyReaderTagPreferences(prepared.body, book.deleteRubyTag, book.deleteHeadingTag);
  return renderNativeReaderContent(formatReaderParagraphs(tagged, preferences.paragraphIndent), prepared.native, preferences.adaptSpecialStyle);
}

/** Search only available chapter caches; publish a chapter atomically and yield during large scans. */
export async function runBookContentSearch({
  book, chapters, query, regex, preferences, rules, replaceEnabled, signal, onChapter,
  scope = 'all', anchor,
  yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0)),
}: {
  book: Book; chapters: LocalChapter[]; query: string; regex: boolean; preferences: SearchTextPreferences;
  rules: ReplaceRule[]; replaceEnabled: boolean; signal: AbortSignal;
  onChapter: (results: ContentMatch[], chapterIndex: number) => void;
  scope?: SearchScope; anchor?: SearchAnchor;
  yieldTask?: () => Promise<void>;
}) {
  const key = trimContentSearchQuery(query);
  if (!key) return;
  const startChapter = scope === 'all' ? 0 : anchor?.chapterIndex ?? -1;
  if (scope !== 'all' && !chapters[startChapter]?.content) throw new SearchAnchorUnavailable();
  const step = scope === 'up' ? -1 : 1;
  for (let chapterIndex = startChapter; chapterIndex >= 0 && chapterIndex < chapters.length; chapterIndex += step) {
    if (signal.aborted) return;
    const chapter = chapters[chapterIndex];
    if (!chapter.content) continue;
    const prepared = prepareContentSearchChapter(book, chapter, chapterIndex, preferences, rules, replaceEnabled);
    const directional = scope === 'all' ? undefined : searchText(chapterIndex, prepared.displayTitle,
      renderedSearchBody(book, prepared, preferences));
    const content = directional?.text ?? prepared.content;
    const boundary = directional && chapterIndex === startChapter && anchor ? directional.resolve(anchor) : undefined;
    if (directional && chapterIndex === startChapter && boundary === undefined) throw new SearchAnchorUnavailable();
    let ordinal = 0;
    const results: ContentMatch[] = [];
    for (const { start, end } of contentSearchPositions(content, key, regex)) {
      if (signal.aborted) return;
      const occurrence = ordinal++;
      if (ordinal % 256 === 0) { await yieldTask(); if (signal.aborted) return; }
      if (boundary !== undefined && (scope === 'up' ? start > boundary : start < boundary)) continue;
      const hit = contentSearchResult(content, key, regex, start, end,
        { id: chapter.id, title: prepared.title }, chapterIndex, occurrence);
      if (directional) hit.anchor = directional.capture(start);
      results.push(hit);
    }
    onChapter(scope === 'up' ? results.reverse() : results, chapterIndex);
    await yieldTask();
  }
}
