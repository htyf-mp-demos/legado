import { useEffect, useState, type RefObject } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import {
  readerTitleWeight,
  type ReaderPreferences,
} from '../data/readerPreferences';
import type { ReaderImage } from '../core/readerImages';
import type { ParagraphItem } from '../core/paragraphReading';
import type { ReaderPositionHandle } from './ReaderPositionBridge';
import { ReaderInlineImage } from './ReaderRichContent';
import { useAppTheme } from '../theme/AppTheme';

/** ParagraphReadView shares the parent's live background and chapter position bridge. */
export function ParagraphReader({
  items,
  prefs,
  foreground,
  spoken,
  scroll,
  position,
  menu,
  headers,
  preview,
  openLink,
  titleInset,
}: {
  items: ParagraphItem[];
  prefs: ReaderPreferences;
  foreground: string;
  spoken?: number;
  scroll: RefObject<ScrollViewInstance | null>;
  position: RefObject<ReaderPositionHandle | null>;
  menu: () => void;
  headers: Record<string, string>;
  preview: (image: ReaderImage) => void;
  openLink: (url: string) => void;
  titleInset: number;
}) {
  const { colors, t } = useAppTheme();
  const [viewport, setViewport] = useState(0),
    [lastHeight, setLastHeight] = useState(0);
  useEffect(() => {
    if (spoken === undefined) return;
    const index = items.findIndex(item => item.speechIndex === spoken);
    if (index >= 0) position.current?.followParagraph(index);
  }, [spoken, items, position]);
  const padding = prefs.contentInsetVertical;
  return (
    <ScrollView
      ref={scroll}
      onLayout={event => {
        const height = event.nativeEvent.layout.height;
        setViewport(height);
        position.current?.onViewport(height);
      }}
      onContentSizeChange={(_, height) => position.current?.onExtent(height)}
      onScrollBeginDrag={() => position.current?.onScrollBeginDrag()}
      onMomentumScrollEnd={() => position.current?.flush()}
      onScroll={event =>
        position.current?.onScroll(event.nativeEvent.contentOffset.y)
      }
      scrollEventThrottle={32}
      contentContainerStyle={{
        paddingHorizontal: prefs.contentInsetHorizontal,
        paddingTop: padding,
        paddingBottom: Math.max(padding, viewport - padding - lastHeight),
      }}
    >
      {items.map((item, index) => {
        const active = spoken !== undefined && spoken === item.speechIndex;
        return (
          <View
            key={index}
            accessible={false}
            style={{ paddingBottom: prefs.paragraphSpacing }}
            onLayout={event => {
              const { y, height } = event.nativeEvent.layout;
              if (index === items.length - 1) setLastHeight(height);
              position.current?.onParagraphLayout(index, y);
            }}
          >
            {item.image ? (
              <ReaderInlineImage
                image={item.image}
                mode={prefs.imageClickMode}
                headers={headers}
                onPreview={preview}
                onOpenLink={openLink}
                imageStyle="full"
                menu={menu}
                label={t('paragraphImage', { count: item.imageNumber! })}
              />
            ) : (
              <Text
                accessible
                accessibilityRole={item.title ? 'header' : 'text'}
                accessibilityActions={[
                  { name: 'activate', label: t('paragraphReadMenu') },
                ]}
                onAccessibilityAction={menu}
                onPress={menu}
                style={{
                  color: active ? colors.primary : foreground,
                  textDecorationLine:
                    active && prefs.theme === 'epaper' ? 'underline' : 'none',
                  fontSize: item.title ? prefs.fontSize + 5 : prefs.fontSize,
                  lineHeight: item.title
                    ? Math.max(prefs.fontSize + 7, prefs.lineHeight)
                    : prefs.lineHeight,
                  letterSpacing: prefs.letterSpacing,
                  fontWeight: item.title
                    ? readerTitleWeight(prefs)
                    : prefs.textBold
                      ? '700'
                      : '400',
                  marginRight: item.title
                    ? Math.max(0, titleInset - prefs.contentInsetHorizontal)
                    : 0,
                }}
              >
                {item.text}
              </Text>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

/** The three chapter actions keep equal widths, including at the first and last chapter. */
export function ParagraphControls({
  prefs,
  color,
  progress,
  playing,
  previous,
  toggle,
  next,
}: {
  prefs: ReaderPreferences;
  color: string;
  progress: string;
  playing: boolean;
  previous?: () => void;
  toggle: () => void;
  next?: () => void;
}) {
  const { t } = useAppTheme();
  const actions = [
    [t('previousChapter'), previous],
    [t(playing ? 'pause' : 'play'), toggle],
    [t('nextChapter'), next],
  ] as const;
  return (
    <>
      {prefs.paragraphReadProgress ? (
        <Text
          accessibilityLiveRegion="none"
          style={{
            color,
            textAlign: 'center',
            paddingVertical: 6,
            paddingHorizontal: 8,
          }}
        >
          {progress}
        </Text>
      ) : null}
      {prefs.paragraphReadControls ? (
        <View style={{ flexDirection: 'row' }}>
          {actions.map(([label, press]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled: !press }}
              disabled={!press}
              onPress={press}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 48,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: !press ? 0.38 : pressed ? 0.65 : 1,
              })}
            >
              <Text style={{ color }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}
