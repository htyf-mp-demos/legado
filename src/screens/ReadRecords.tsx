import { useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { InTreeSheet } from '../components/InTreeSheet';
import type { Book } from '../types';
import { ReadRecordCover } from '../components/ReadRecordCover';
import {
  recordGroup,
  renameReadRecordGroup,
  removeLegacyAuthor,
} from '../core/readRecord';
import {
  READ_RECORD_AUTHOR_PREFIX,
  decodeReadRecordAuthors,
} from '../core/readRecordAuthors';
import { PageHeader } from '../components/PageHeader';
import { SourceIcon } from '../components/SourceIcon';
import {
  clearReadRecords,
  formatNativeReadDuration,
  formatReadRecordDate,
  loadReadRecords,
  loadReadRecordSort,
  readRecordEnabled,
  deleteReadRecord,
  saveReadRecords,
  loadRecordLayout,
  saveRecordLayout,
  recordShelfIndex,
  saveReadRecordEnabled,
  saveReadRecordSort,
  selectReadRecords,
  totalReadRecordTime,
  type ReadRecordShow,
  type ReadRecordSort,
} from '../data/readRecords';
import { useAppTheme } from '../theme/AppTheme';
import { useCapsule } from '../hooks/useCapsule';
import { readRecordMenuFrame } from '../layout/readRecordMenu';

/** Source reading records: display identities, compact/enhanced layouts, and per-author actions. */
export function ReadRecords({
  back,
  open,
  books = [],
  onFocus,
}: {
  books?: Book[];
  onFocus?: (refresh: () => void) => () => void;
  back: () => void;
  open: (record: ReadRecordShow) => void;
}) {
  const { colors, t, dark } = useAppTheme(),
    { header, capsule, window, insets } = useCapsule();
  const [records, setRecords] = useState(loadReadRecords),
    [query, setQuery] = useState(''),
    [layout, setLayout] = useState(loadRecordLayout);
  const [edit, setEdit] = useState<{
    record: ReadRecordShow;
    name: string;
    author: string;
    error?: string;
  }>();
  const [authorDialog, setAuthorDialog] = useState<{
    record: ReadRecordShow;
    removed?: string;
  }>();
  useEffect(
    () =>
      onFocus?.(() => {
        setRecords(loadReadRecords());
        setLayout(loadRecordLayout());
      }),
    [onFocus],
  );
  const [sort, setSort] = useState(loadReadRecordSort),
    [enabled, setEnabled] = useState(readRecordEnabled);
  const [remove, setRemove] = useState<ReadRecordShow | null>(null),
    [clear, setClear] = useState(false),
    [menu, setMenu] = useState<'sort' | 'more' | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const shelf = useMemo(() => recordShelfIndex(books), [books]);
  const total = useMemo(() => totalReadRecordTime(records), [records]);
  const top = useMemo(
    () => selectReadRecords(records, '', 'duration'),
    [records],
  );
  const visible = useMemo(
    () => selectReadRecords(records, query, sort),
    [records, query, sort],
  );
  const duration = (time: ReadRecordShow['readTime']) =>
    formatNativeReadDuration(time, layout.useDays, layout.showSeconds);
  const editRecord = (record: ReadRecordShow) =>
    setEdit({ record, name: record.bookName, author: record.displayAuthor });
  const saveEdit = () => {
    if (!edit) return;
    const name = edit.name.trim(),
      author = edit.author.trim();
    if (!name) {
      setEdit({ ...edit, error: t('bookNameRequired') });
      return;
    }
    try {
      const changed = renameReadRecordGroup(loadReadRecords(), edit.record, {
        bookName: name,
        author:
          author === edit.record.displayAuthor ? edit.record.author : author,
      });
      setRecords(saveReadRecords(changed));
      setEdit(undefined);
    } catch (e) {
      setEdit({ ...edit, error: String(e) });
    }
  };
  const positions = [
    { width: 60, height: 80, left: 46, top: 8, rotate: '8deg' },
    { width: 54, height: 72, left: 28, top: 20, rotate: '-3deg' },
    { width: 48, height: 64, left: 4, top: 30, rotate: '-10deg' },
  ];
  const count = String(top.length);
  const [before, after] = t('historyCount', { count: top.length }).split(count);
  const summary = !layout.simple ? (
    <View style={[s.card, { backgroundColor: colors.background }]}>
      {dark ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: '#ffffff14', borderRadius: 16 },
          ]}
        />
      ) : null}
      <View style={s.textColumn}>
        <Text style={{ fontSize: 13, color: colors.muted }}>
          {t('historyAchievement')}
        </Text>
        <Text style={{ fontSize: 18, marginTop: 12, color: colors.text }}>
          {before}
          <Text style={{ fontSize: 25.2, color: colors.primary }}>{count}</Text>
          {after}
        </Text>
        <Text style={{ fontSize: 13, marginTop: 8, color: colors.muted }}>
          {t('historyTotal', { time: duration(total) })}
        </Text>
      </View>
      <View
        style={{ width: 112, height: 108, marginLeft: 8, alignSelf: 'center' }}
      >
        {top
          .slice(0, 3)
          .map((record, index) => {
            const { rotate, ...bounds } = positions[index];
            return (
              <View
                key={recordGroup(record)}
                style={{
                  position: 'absolute',
                  ...bounds,
                  transform: [{ rotate }],
                }}
              >
                <ReadRecordCover
                  record={record}
                  book={shelf.get(recordGroup(record))}
                  width={bounds.width}
                  height={bounds.height}
                />
              </View>
            );
          })
          .reverse()}
      </View>
    </View>
  ) : null;
  useEffect(() => {
    if (!menu) return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setMenu(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [menu]);
  const [menuSize, setMenuSize] = useState<{
    type: 'sort' | 'more' | null;
    height: number;
  }>({ type: null, height: 0 });
  const closeMenu = () => setMenu(null);
  const chooseSort = (value: ReadRecordSort) => {
    setSort(saveReadRecordSort(value));
    setRecords(loadReadRecords());

    closeMenu();
  };
  const menuFrame = readRecordMenuFrame(
    window,
    header.bottom,
    insets.bottom,
    capsule,
    menuSize.type === menu ? menuSize.height : 0,
  );
  return (
    <View style={[s.flex, { backgroundColor: colors.background }]}>
      <PageHeader
        title={t('readRecords')}
        onBack={back}
        action={
          <View style={s.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('sort')}
              style={s.touch}
              onPress={() => {
                Keyboard.dismiss();
                setMenu('sort');
              }}
            >
              <SourceIcon name="ic_baseline_sort_24" color={colors.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('moreSourceActions')}
              style={s.touch}
              onPress={() => {
                Keyboard.dismiss();
                setEnabled(readRecordEnabled());
                setMenu('more');
              }}
            >
              <SourceIcon name="ic_more_vert" color={colors.text} />
            </Pressable>
          </View>
        }
      />
      <View style={[s.searchRow, { backgroundColor: colors.surface }]}>
        <TextInput
          accessibilityLabel={t('searchReadRecords')}
          value={query}
          onChangeText={value => {
            setQuery(value);
            setRecords(loadReadRecords());
          }}
          returnKeyType="search"
          onSubmitEditing={() => Keyboard.dismiss()}
          placeholder={t('search')}
          placeholderTextColor="transparent"
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          hitSlop={{ top: 7, bottom: 7 }}
          style={[
            s.input,
            {
              color: colors.text,
              backgroundColor: dark ? '#ffffff10' : '#00000010',
            },
          ]}
        />
        {!query ? (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            style={s.searchHint}
          >
            <SourceIcon
              name="ic_search_hint"
              size={14 * (window.fontScale ?? 1)}
              color={colors.muted}
            />
            <Text style={{ color: colors.muted, fontSize: 14, marginLeft: 4 }}>
              {t('search')}
            </Text>
          </View>
        ) : null}
        {query || searchFocused ? (
          <View style={s.searchActions}>
            {query ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('clearReadRecordSearch')}
                style={s.touch}
                onPress={() => {
                  setQuery('');
                  setRecords(loadReadRecords());
                }}
              >
                <SourceIcon
                  name="ic_baseline_close"
                  size={20}
                  color={colors.muted}
                />
              </Pressable>
            ) : null}
            {searchFocused ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('search')}
                style={s.touch}
                onPress={() => Keyboard.dismiss()}
              >
                <SourceIcon name="ic_search" size={20} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      {layout.simple ? (
        <View style={s.summary}>
          <View style={s.textColumn}>
            <Text style={[s.cell, { color: colors.text }]}>
              {t('totalReadingTime')}
            </Text>
            <Text style={[s.cell, { color: colors.muted }]}>
              {duration(total)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('clearReadRecords')}
            style={s.touch}
            onPress={() => setClear(true)}
          >
            <Text style={{ color: colors.text }}>{t('readRecordClear')}</Text>
          </Pressable>
        </View>
      ) : layout.fixed ? (
        summary
      ) : null}
      <FlatList
        ListHeaderComponent={!layout.fixed && summary ? summary : undefined}
        ListEmptyComponent={
          <Text
            style={{
              textAlign: 'center',
              color: colors.muted,
              paddingVertical: 32,
            }}
          >
            {t('historyEmpty')}
          </Text>
        }
        data={visible}
        keyExtractor={recordGroup}
        contentContainerStyle={{ paddingBottom: insets.bottom }}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const book = shelf.get(recordGroup(item));
          const author = item.author.startsWith(READ_RECORD_AUTHOR_PREFIX)
            ? t('historyCombined', { author: item.displayAuthor })
            : item.displayAuthor || t('historyNoAuthor');
          const chapter = book?.chapterTitle?.trim()
            ? book.chapterTitle
            : item.lastChapterTitle?.trim()
              ? item.lastChapterTitle
              : t('historyNoChapter');
          return (
            <Pressable
              key={recordGroup(item)}
              accessibilityRole="button"
              accessibilityLabel={t('openReadRecord', { name: item.bookName })}
              accessibilityValue={{
                text: [
                  t('readRecordAuthor', { author }),
                  layout.simple ? '' : chapter,
                  `${t('readRecordDurationLabel')}${duration(item.readTime)}`,
                  `${t('readRecordLastReadLabel')}${formatReadRecordDate(item.lastRead)}`,
                ]
                  .filter(Boolean)
                  .join(', '),
              }}
              accessibilityActions={[
                { name: 'edit', label: t('historyEdit') },
                {
                  name: 'delete',
                  label: t('deleteNamed', { name: item.bookName }),
                },
              ]}
              onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === 'delete') setRemove(item);
                if (nativeEvent.actionName === 'edit') editRecord(item);
              }}
              style={layout.simple ? s.item : s.enhanced}
              onLongPress={() => editRecord(item)}
              onPress={() => open(item)}
            >
              {layout.simple ? (
                <>
                  <View style={s.textColumn}>
                    <Text
                      numberOfLines={1}
                      style={[s.cell, { color: colors.text }]}
                    >
                      {item.bookName}
                    </Text>
                    {author ? (
                      <Text
                        numberOfLines={1}
                        style={[s.cell, { color: colors.muted }]}
                      >
                        {t('readRecordAuthor', { author })}
                      </Text>
                    ) : null}
                    <View style={s.detailRow}>
                      <Text
                        numberOfLines={1}
                        style={[s.cell, { color: colors.muted }]}
                      >
                        {t('readRecordDurationLabel')}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[s.cell, s.flex, { color: colors.muted }]}
                      >
                        {duration(item.readTime)}
                      </Text>
                    </View>
                    <View style={s.detailRow}>
                      <Text
                        numberOfLines={1}
                        style={[s.cell, { color: colors.muted }]}
                      >
                        {t('readRecordLastReadLabel')}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[s.cell, s.flex, { color: colors.muted }]}
                      >
                        {formatReadRecordDate(item.lastRead)}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('deleteNamed', {
                      name: item.bookName,
                    })}
                    style={s.touch}
                    onPress={() => setRemove(item)}
                  >
                    <Text style={{ color: colors.text }}>
                      {t('readRecordClear')}
                    </Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <ReadRecordCover record={item} book={book} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <View style={{ flexDirection: 'row' }}>
                      <Text
                        numberOfLines={2}
                        style={{
                          flex: 1,
                          fontWeight: 'bold',
                          fontSize: 17,
                          marginRight: 4,
                          color: colors.text,
                        }}
                      >
                        {item.bookName}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('deleteNamed', {
                          name: item.bookName,
                        })}
                        style={[s.touch, { marginTop: -10, marginRight: -10 }]}
                        onPress={() => setRemove(item)}
                      >
                        <SourceIcon
                          name="ic_outline_delete"
                          size={20}
                          color={colors.muted}
                        />
                      </Pressable>
                    </View>
                    <View style={{ flexDirection: 'row' }}>
                      <View style={s.textColumn}>
                        <Text
                          numberOfLines={1}
                          style={[s.detail, { color: colors.muted }]}
                        >
                          {author}
                        </Text>
                        <Text
                          numberOfLines={2}
                          style={[s.detail, { color: colors.muted }]}
                        >
                          {chapter}
                        </Text>
                      </View>
                      <View style={{ width: '40%', marginLeft: 8 }}>
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: 'bold',
                            textAlign: 'right',
                            color: colors.text,
                            marginTop: 4,
                          }}
                        >
                          {duration(item.readTime)}
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            textAlign: 'right',
                            color: colors.muted,
                            marginTop: 4,
                          }}
                        >
                          {formatReadRecordDate(item.lastRead)}
                        </Text>
                      </View>
                    </View>
                  </View>
                </>
              )}
            </Pressable>
          );
        }}
      />
      {menu ? (
        <View
          style={s.overlay}
          accessibilityViewIsModal
          onAccessibilityEscape={closeMenu}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={t('close')}
            onPress={closeMenu}
          />
          <View
            style={[
              s.popup,
              {
                ...menuFrame,
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <ScrollView
              contentContainerStyle={s.popupContent}
              onContentSizeChange={(_width, height) =>
                setMenuSize({ type: menu, height })
              }
            >
              {menu === 'sort' ? (
                (['name', 'duration', 'recent'] as const).map(value => (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityLabel={t(
                      value === 'name'
                        ? 'readRecordSortName'
                        : value === 'duration'
                          ? 'readRecordSortDuration'
                          : 'readRecordSortRecent',
                    )}
                    accessibilityState={{ checked: sort === value }}
                    style={s.menuItem}
                    onPress={() => chooseSort(value)}
                  >
                    <Text style={{ color: colors.primary, width: 24 }}>
                      {sort === value ? '●' : '○'}
                    </Text>
                    <Text style={[s.flex, { color: colors.text }]}>
                      {t(
                        value === 'name'
                          ? 'readRecordSortName'
                          : value === 'duration'
                            ? 'readRecordSortDuration'
                            : 'readRecordSortRecent',
                      )}
                    </Text>
                  </Pressable>
                ))
              ) : (
                <>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={t('enableReadRecord')}
                    accessibilityState={{ checked: enabled }}
                    style={s.menuItem}
                    onPress={() => {
                      setEnabled(saveReadRecordEnabled(!enabled));
                      closeMenu();
                    }}
                  >
                    <Text style={{ color: colors.primary, width: 24 }}>
                      {enabled ? '✓' : ''}
                    </Text>
                    <Text style={{ color: colors.text }}>
                      {t('enableReadRecord')}
                    </Text>
                  </Pressable>
                  {(
                    [
                      ['simple', 'historySimple'],
                      ['useDays', 'historyDays'],
                      ['showSeconds', 'historySeconds'],
                      ['fixed', 'historyFixed'],
                    ] as const
                  ).map(([key, label]) => (
                    <Pressable
                      key={key}
                      accessibilityRole="checkbox"
                      accessibilityLabel={t(label)}
                      accessibilityState={{ checked: layout[key] }}
                      style={s.menuItem}
                      onPress={() => {
                        setLayout(
                          saveRecordLayout({ ...layout, [key]: !layout[key] }),
                        );
                        closeMenu();
                      }}
                    >
                      <Text style={{ color: colors.primary, width: 24 }}>
                        {layout[key] ? '✓' : ''}
                      </Text>
                      <Text style={{ color: colors.text }}>{t(label)}</Text>
                    </Pressable>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('historyClear')}
                    style={s.menuItem}
                    onPress={() => {
                      closeMenu();
                      setClear(true);
                    }}
                  >
                    <Text style={{ color: colors.text, marginLeft: 24 }}>
                      {t('historyClear')}
                    </Text>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      ) : null}
      <InTreeSheet visible={!!remove} onDismiss={() => setRemove(null)}>
        <Text style={[s.sheetTitle, { color: colors.text }]}>
          {t('deleteReadRecordTitle', {
            name: remove
              ? remove.bookName +
                ' · ' +
                (remove.displayAuthor || t('historyNoAuthor'))
              : '',
          })}
        </Text>
        {remove &&
        remove.author.startsWith(READ_RECORD_AUTHOR_PREFIX) &&
        decodeReadRecordAuthors(remove.author).length > 1 ? (
          <Pressable
            accessibilityRole="button"
            style={s.sheetButton}
            onPress={() => {
              setAuthorDialog({ record: remove });
              setRemove(null);
            }}
          >
            <Text style={{ color: colors.primary }}>
              {t('historyRemoveAuthor')}
            </Text>
          </Pressable>
        ) : null}
        <View style={s.sheetActions}>
          <Pressable
            accessibilityRole="button"
            style={s.sheetButton}
            onPress={() => setRemove(null)}
          >
            <Text style={{ color: colors.text }}>{t('cancel')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={[s.sheetButton, { backgroundColor: colors.danger }]}
            onPress={() => {
              if (remove) {
                setRecords(deleteReadRecord(remove));
              }
              setRemove(null);
            }}
          >
            <Text style={s.dangerText}>{t('delete')}</Text>
          </Pressable>
        </View>
      </InTreeSheet>
      <InTreeSheet visible={!!edit} onDismiss={() => setEdit(undefined)}>
        {edit ? (
          <View>
            <Text
              accessibilityRole="header"
              style={[s.sheetTitle, { color: colors.text }]}
            >
              {t('historyEdit')}
            </Text>
            <Text style={{ color: colors.muted }}>
              {t('historyEditSummary')}
            </Text>
            {(['name', 'author'] as const).map(field => (
              <View key={field}>
                <Text style={{ color: colors.muted, marginTop: 12 }}>
                  {t(field === 'name' ? 'bookName' : 'author')}
                </Text>
                <TextInput
                  accessibilityLabel={t(
                    field === 'name' ? 'bookName' : 'author',
                  )}
                  value={edit[field]}
                  onChangeText={value =>
                    setEdit({ ...edit, [field]: value, error: undefined })
                  }
                  style={{
                    minHeight: 44,
                    color: colors.text,
                    borderBottomColor: colors.primary,
                    borderBottomWidth: 1,
                  }}
                />
              </View>
            ))}
            {edit.error ? (
              <Text accessibilityRole="alert" style={{ color: colors.danger }}>
                {edit.error}
              </Text>
            ) : null}
            <View style={s.sheetActions}>
              <Pressable
                accessibilityRole="button"
                style={s.sheetButton}
                onPress={() => setEdit(undefined)}
              >
                <Text style={{ color: colors.text }}>{t('cancel')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={s.sheetButton}
                onPress={saveEdit}
              >
                <Text style={{ color: colors.primary }}>{t('save')}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </InTreeSheet>
      <InTreeSheet
        visible={!!authorDialog}
        onDismiss={() => setAuthorDialog(undefined)}
      >
        {authorDialog ? (
          <View>
            <Text
              accessibilityRole="header"
              style={[s.sheetTitle, { color: colors.text }]}
            >
              {t('historyRemoveAuthor')}
            </Text>
            {authorDialog.removed ? (
              <Text style={{ color: colors.text }}>
                {t('historyRemoveConfirm', { author: authorDialog.removed })}
              </Text>
            ) : (
              decodeReadRecordAuthors(authorDialog.record.author).map(name => (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  style={s.menuItem}
                  onPress={() =>
                    setAuthorDialog({ ...authorDialog, removed: name })
                  }
                >
                  <Text style={{ color: colors.text }}>{name}</Text>
                </Pressable>
              ))
            )}
            <View style={s.sheetActions}>
              <Pressable
                accessibilityRole="button"
                style={s.sheetButton}
                onPress={() => setAuthorDialog(undefined)}
              >
                <Text style={{ color: colors.text }}>{t('cancel')}</Text>
              </Pressable>
              {authorDialog.removed ? (
                <Pressable
                  accessibilityRole="button"
                  style={s.sheetButton}
                  onPress={() => {
                    setRecords(
                      saveReadRecords(
                        removeLegacyAuthor(
                          loadReadRecords(),
                          authorDialog.record,
                          authorDialog.removed!,
                        ),
                      ),
                    );
                    setAuthorDialog(undefined);
                  }}
                >
                  <Text style={{ color: colors.primary }}>{t('confirm')}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </InTreeSheet>
      <InTreeSheet visible={clear} onDismiss={() => setClear(false)}>
        <Text style={[s.sheetTitle, { color: colors.text }]}>
          {t('clearReadRecordsTitle')}
        </Text>
        <Text style={{ color: colors.muted }}>{t('clearReadRecordsHelp')}</Text>
        <View style={s.sheetActions}>
          <Pressable
            accessibilityRole="button"
            style={s.sheetButton}
            onPress={() => setClear(false)}
          >
            <Text style={{ color: colors.text }}>{t('cancel')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={[s.sheetButton, { backgroundColor: colors.danger }]}
            onPress={() => {
              setRecords(clearReadRecords());

              setClear(false);
            }}
          >
            <Text style={s.dangerText}>{t('clear')}</Text>
          </Pressable>
        </View>
      </InTreeSheet>
    </View>
  );
}
const s = StyleSheet.create({
  flex: { flex: 1 },
  actions: { flexDirection: 'row' },
  touch: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  searchRow: { height: 50, justifyContent: 'center' },
  input: {
    height: 30,
    borderRadius: 35,
    paddingVertical: 0,
    paddingLeft: 16,
    paddingRight: 88,
    fontSize: 14,
  },
  searchHint: {
    position: 'absolute',
    left: 20,
    top: 10,
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchActions: {
    position: 'absolute',
    right: 0,
    top: 3,
    flexDirection: 'row',
  },
  card: {
    minHeight: 144,
    padding: 16,
    margin: 16,
    borderRadius: 16,
    flexDirection: 'row',
    elevation: 2,
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
  },
  enhanced: {
    flexDirection: 'row',
    paddingVertical: 16,
    paddingHorizontal: 20,
    minHeight: 112,
  },
  detail: { fontSize: 13, marginTop: 4 },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  textColumn: { flex: 1, minWidth: 0 },
  cell: { padding: 6 },
  item: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  detailRow: { flexDirection: 'row' },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
  },
  popup: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 2,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 3 },
  },
  popupContent: { paddingVertical: 8 },
  menuItem: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  sheetTitle: { fontSize: 19, fontWeight: '700', marginBottom: 8 },
  sheetActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 18,
  },
  sheetButton: {
    minWidth: 86,
    minHeight: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerText: { color: '#fff', fontWeight: '700' },
});
