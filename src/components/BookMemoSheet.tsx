import { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { InTreeSheet } from './InTreeSheet';
import { useAppTheme } from '../theme/AppTheme';
import { MEMOS_KEY, type BookMemo } from '../core/bookMemos';
import { memoPreview } from '../core/bookMemoPreview';
import { readBookMemo, saveBookMemo } from '../data/bookMemos';
import { appStorage } from '../data/storage';

/** Mounted for one reader at a time. External restores update the preview, never an active draft. */
export function BookMemoSheet({
  url,
  close,
  openLink,
}: {
  url: string;
  close: () => void;
  openLink: (url: string) => void;
}) {
  const { colors, t, dark } = useAppTheme();
  const { width, height } = useWindowDimensions(),
    landscape = width > height;
  const insets = useSafeAreaInsets();
  const [memo, setMemo] = useState<BookMemo>();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<string>();
  const [confirm, setConfirm] = useState<'discard' | 'clear'>();
  const editing = draft !== undefined;
  useEffect(() => {
    function refresh() {
      try {
        setMemo(readBookMemo(url));
        setLoaded(true);
        setError('');
      } catch (e) {
        setLoaded(false);
        setError(String(e));
      }
    }
    refresh();
    const sub = appStorage.addOnValueChangedListener(key => {
      if (key === MEMOS_KEY) refresh();
    });
    return () => sub.remove();
  }, [url]);
  const source = useMemo(
    () => ({ html: memoPreview(memo?.content ?? '', dark) }),
    [memo?.content, dark],
  );
  const cancel = () => {
    Keyboard.dismiss();
    setDraft(undefined);
    setConfirm(undefined);
    setError('');
  };
  const save = (text: string) => {
    try {
      setMemo(saveBookMemo(url, text));
      cancel();
    } catch (e) {
      setConfirm(undefined);
      setError(
        t('bookMemoSaveFailed', {
          value: e instanceof Error ? e.message : String(e),
        }),
      );
    }
  };
  const button = (label: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={s.button}
      onPress={onPress}
    >
      <Text style={{ color: colors.primary, opacity: disabled ? 0.4 : 1 }}>
        {label}
      </Text>
    </Pressable>
  );
  const actions = (
    <View style={s.actions}>
      {button(
        t(editing ? 'cancel' : 'clear'),
        editing ? cancel : () => setConfirm('clear'),
        !loaded || (!editing && !memo?.content),
      )}
      {button(
        t(editing ? 'save' : 'edit'),
        () => (editing ? save(draft) : setDraft(memo?.content ?? '')),
        !loaded,
      )}
    </View>
  );
  return (
    <InTreeSheet
      visible
      onDismiss={close}
      dismissible={!editing && !confirm}
      enableContentPanningGesture={false}
    >
      <View
        style={{
          height: Math.max(
            150,
            height * 0.5 - 28 - Math.max(28, insets.bottom + 20),
          ),
          marginHorizontal: -8,
        }}
      >
        <View style={s.actions}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={[s.title, { color: colors.text }]}
          >
            {t('bookMemo')}
          </Text>
          {button(t('close'), () => {
            if (editing) {
              Keyboard.dismiss();
              setConfirm('discard');
            } else close();
          })}
          {landscape ? actions : null}
        </View>
        {memo ? (
          <Text style={[s.updated, { color: colors.muted }]}>
            {t('bookMemoUpdated', {
              value: new Date(Number(memo.updatedAt)).toLocaleString(),
            })}
          </Text>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}
        {editing ? (
          <BottomSheetTextInput
            autoFocus
            multiline
            textAlignVertical="top"
            value={draft}
            onChangeText={setDraft}
            accessibilityLabel={t('bookMemoHint')}
            placeholder={t('bookMemoHint')}
            placeholderTextColor={colors.muted}
            style={[s.editor, { color: colors.text }]}
          />
        ) : memo?.content ? (
          <WebView
            originWhitelist={['*']}
            source={source}
            style={s.preview}
            containerStyle={s.preview}
            setSupportMultipleWindows={false}
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            onShouldStartLoadWithRequest={request => {
              if (request.url === 'about:blank') return true;
              if (
                request.navigationType === 'click' &&
                /^https?:\/\//i.test(request.url)
              )
                openLink(request.url);
              return false;
            }}
          />
        ) : (
          <Text selectable style={[s.empty, { color: colors.text }]}>
            {loaded ? t('bookMemoEmpty') : ''}
          </Text>
        )}
        {!landscape ? actions : null}
      </View>
      <InTreeSheet visible={!!confirm} onDismiss={() => setConfirm(undefined)}>
        <Text style={{ color: colors.text }}>
          {t(
            confirm === 'discard' ? 'bookMemoDiscard' : 'bookMemoClearConfirm',
          )}
        </Text>
        <View style={s.actions}>
          {button(t('cancel'), () => setConfirm(undefined))}
          {button(t('confirm'), () =>
            confirm === 'discard' ? close() : save(''),
          )}
        </View>
      </InTreeSheet>
    </InTreeSheet>
  );
}
const s = StyleSheet.create({
  title: { flex: 1, fontWeight: 'bold', fontSize: 18 },
  updated: { paddingBottom: 8, fontSize: 12 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  button: {
    minHeight: 48,
    minWidth: 64,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  empty: { flex: 1, paddingVertical: 8, fontSize: 16 },
  editor: { flex: 1, padding: 8, fontSize: 16 },
  preview: { flex: 1, backgroundColor: 'transparent' },
});
