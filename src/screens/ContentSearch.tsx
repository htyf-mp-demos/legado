import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import type { Book, LocalChapter } from '../types';
import { PageHeader } from '../components/PageHeader';
import { InTreeSheet } from '../components/InTreeSheet';
import { useAppTheme } from '../theme/AppTheme';
import { loadReaderPreferences } from '../data/readerPreferences';
import { loadGeneralPreferences } from '../data/generalPreferences';
import { loadReplaceRules } from '../data/replaceRules';
import { addAppLog } from '../data/appLog';
import { automaticBookReplacementEnabled } from '../core/readerReplacement';
import { runBookContentSearch } from '../core/contentSearchProcessor';
import {
  contentSearchSnippetParts,
  trimContentSearchQuery,
  type ContentMatch,
  type ContentSearchSession,
} from '../core/contentSearch';

import {
  loadSearchOptions,
  saveSearchOptions,
} from '../data/contentSearchOptions';
import {
  SearchAnchorUnavailable,
  type SearchAnchor,
} from '../core/contentSearchAnchor';

/** Search the cached chapters, retaining only completed batches when cancelled. */
export function ContentSearch({
  book,
  anchor,
  initialSession,
  back,
  select,
}: {
  book?: Book;
  anchor?: SearchAnchor;
  initialSession?: ContentSearchSession;
  back: () => void;
  select: (session: ContentSearchSession) => void;
}) {
  const { colors, t } = useAppTheme();
  const [query, setQuery] = useState(initialSession?.query ?? '');
  const [options, setOptions] = useState(loadSearchOptions),
    [optionsOpen, setOptionsOpen] = useState(false);
  const [results, setResults] = useState<ContentMatch[]>(
    initialSession?.results ?? [],
  );
  const [running, setRunning] = useState(false),
    [submitted, setSubmitted] = useState(!!initialSession);
  const [lastQuery, setLastQuery] = useState(initialSession?.query ?? ''),
    [lastRegex, setLastRegex] = useState(initialSession?.regex ?? false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | undefined>(undefined);
  const input = useRef<TextInputInstance>(null),
    list = useRef<FlatList<ContentMatch>>(null);
  const [restoredIndex, setRestoredIndex] = useState(initialSession?.selected);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const restoreAttempts = useRef(0);
  useEffect(
    () => () => {
      controller.current?.abort();
      clearTimeout(retry.current);
    },
    [],
  );
  useEffect(() => {
    if (
      restoredIndex !== undefined &&
      restoredIndex > 0 &&
      restoredIndex < results.length
    )
      list.current?.scrollToIndex({
        index: restoredIndex,
        viewPosition: 0.5,
        animated: false,
      });
  }, [restoredIndex, results.length]);
  const stop = () => {
    controller.current?.abort();
    setRunning(false);
  };
  const start = async (submittedText = query, snapshot = options) => {
    const key = trimContentSearchQuery(submittedText);
    if (!key || !book) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    clearTimeout(retry.current);
    setRestoredIndex(undefined);
    Keyboard.dismiss();
    setResults([]);
    setSubmitted(true);
    setRunning(true);
    setLastQuery(key);
    setLastRegex(snapshot.regex);
    setError('');
    try {
      const preferences = await loadReaderPreferences();
      if (request.signal.aborted) return;
      const chapters: LocalChapter[] = book.chapters?.length
        ? book.chapters
        : [
            {
              id: `${book.id}-legacy`,
              title: book.chapterTitle,
              content: book.content,
            },
          ];
      await runBookContentSearch({
        book,
        chapters,
        scope: snapshot.scope,
        anchor,
        query: key,
        regex: snapshot.regex,
        preferences,
        rules: loadReplaceRules(),
        replaceEnabled:
          snapshot.replace &&
          automaticBookReplacementEnabled(
            book,
            loadGeneralPreferences().replaceEnableDefault,
          ),
        signal: request.signal,
        onChapter: items => {
          if (!request.signal.aborted && items.length)
            setResults(current => [...current, ...items]);
        },
      });
    } catch (reason) {
      if (request.signal.aborted) return;
      if (reason instanceof SearchAnchorUnavailable)
        setError(t('contentSearchAnchorUnavailable'));
      else {
        setError(reason instanceof Error ? reason.message : String(reason));
        addAppLog('[content-search] failed', reason);
      }
    } finally {
      if (controller.current === request) setRunning(false);
    }
  };
  const choose = (selected: number) => {
    stop();
    select({ query: lastQuery, regex: lastRegex, results, selected });
  };
  return (
    <View style={[s.flex, { backgroundColor: colors.background }]}>
      <PageHeader
        title={t('contentSearchTitle')}
        onBack={() => {
          stop();
          back();
        }}
        sourceTone
        titleContent={
          <View style={s.search}>
            <TextInput
              ref={input}
              accessibilityLabel={t('searchBody')}
              value={query}
              onChangeText={setQuery}
              placeholder={t('searchKeywordPlaceholder')}
              placeholderTextColor={colors.muted}
              returnKeyType="search"
              onSubmitEditing={() => void start()}
              autoFocus={!initialSession}
              autoCapitalize="none"
              autoCorrect={false}
              style={[s.input, { color: colors.toolbarText }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('search')}
              style={s.touch}
              onPress={() => void start()}
            >
              <Text style={[s.icon, { color: colors.toolbarText }]}>⌕</Text>
            </Pressable>
          </View>
        }
        action={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('contentSearchOptions')}
            style={s.touch}
            onPress={() => setOptionsOpen(true)}
          >
            <Text style={[s.icon, { color: colors.toolbarText }]}>⋮</Text>
          </Pressable>
        }
      />
      {running ? (
        <ActivityIndicator color={colors.primary} style={s.progress} />
      ) : null}
      <FlatList
        ref={list}
        data={results}
        keyExtractor={item => `${item.chapterId}:${item.ordinal}`}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          if (index !== restoredIndex || restoreAttempts.current++ >= 3) return;
          list.current?.scrollToOffset({
            offset: averageItemLength * index,
            animated: false,
          });
          retry.current = setTimeout(
            () =>
              list.current?.scrollToIndex({
                index,
                viewPosition: 0.5,
                animated: false,
              }),
            80,
          );
        }}
        onScrollBeginDrag={() => clearTimeout(retry.current)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.results}
        ListEmptyComponent={
          submitted && !running ? (
            <Text style={[s.empty, { color: colors.muted }]}>
              {error || t('contentSearchEmpty')}
            </Text>
          ) : undefined
        }
        renderItem={({ item, index }) => {
          const parts = contentSearchSnippetParts(item);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.chapterTitle}: ${item.excerpt}`}
              accessibilityState={{ selected: restoredIndex === index }}
              style={[
                s.result,
                { borderBottomColor: colors.border },
                restoredIndex === index && { backgroundColor: colors.surface },
              ]}
              onPress={() => choose(index)}
            >
              <Text style={[s.chapter, { color: colors.primary }]}>
                {item.chapterTitle}
              </Text>
              <Text style={[s.excerpt, { color: colors.text }]}>
                {parts.before}
                <Text style={{ color: colors.primary }}>{parts.match}</Text>
                {parts.after}
              </Text>
            </Pressable>
          );
        }}
      />
      <View style={[s.footer, { backgroundColor: colors.surface }]}>
        <Pressable
          accessibilityRole="button"
          style={s.count}
          onPress={() => input.current?.focus()}
        >
          <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>
            {t('searchResultCount', { count: results.length })}
          </Text>
        </Pressable>
        {running ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('stopSearch')}
            style={s.touch}
            onPress={stop}
          >
            <Text style={{ color: colors.primary }}>■</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('contentSearchTop')}
          style={s.touch}
          onPress={() => list.current?.scrollToOffset({ offset: 0 })}
        >
          <Text style={{ color: colors.text }}>▲</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('contentSearchBottom')}
          style={s.touch}
          onPress={() => {
            if (results.length) list.current?.scrollToEnd();
          }}
        >
          <Text style={{ color: colors.text }}>▼</Text>
        </Pressable>
      </View>
      <InTreeSheet
        visible={optionsOpen}
        onDismiss={() => setOptionsOpen(false)}
      >
        {[
          ['replace', t('contentSearchReplace')],
          ['regex', t('useRegex')],
        ].map(([key, label]) => {
          const option = key as 'regex' | 'replace';
          return (
            <Pressable
              key={key}
              accessibilityRole="checkbox"
              accessibilityLabel={label}
              accessibilityState={{ checked: options[option] }}
              style={s.option}
              onPress={() => {
                const next = { ...options, [option]: !options[option] };
                saveSearchOptions(next);
                setOptions(next);
              }}
            >
              <Text style={{ color: colors.text }}>
                {options[option] ? '☑︎' : '☐'}　{label}
              </Text>
            </Pressable>
          );
        })}
        {(['all', 'down', 'up'] as const).map(scope => {
          const label = t(
            (
              {
                all: 'contentSearchAll',
                down: 'contentSearchDown',
                up: 'contentSearchUp',
              } as const
            )[scope],
          );
          const checked = options.scope === scope;
          return (
            <Pressable
              key={scope}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked }}
              style={s.option}
              onPress={() => {
                const next = { ...options, scope };
                saveSearchOptions(next);
                setOptions(next);
                setOptionsOpen(false);
                if (lastQuery) void start(lastQuery, next);
              }}
            >
              <Text style={{ color: colors.text }}>
                {checked ? '◉' : '○'}　{label}
              </Text>
            </Pressable>
          );
        })}
      </InTreeSheet>
    </View>
  );
}
const s = StyleSheet.create({
  flex: { flex: 1 },
  search: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  input: { minHeight: 44, paddingHorizontal: 4, flex: 1, fontSize: 17 },
  touch: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { fontSize: 27 },
  progress: { height: 3 },
  results: { paddingHorizontal: 16 },
  result: {
    minHeight: 70,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chapter: { fontSize: 15, marginBottom: 4 },
  excerpt: { fontSize: 15, lineHeight: 22 },
  empty: { marginVertical: 24, textAlign: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  count: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  option: { minHeight: 48, justifyContent: 'center' },
});
