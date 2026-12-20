import { useState } from 'react';
import { Image, View } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import type { Book } from '../types';
import type { ReadRecordShow } from '../core/readRecord';
import { displayBookCover } from '../core/bookCover';
import { useCoverPreferences } from '../hooks/useCoverPreferences';
import { useBookCoverRequest } from '../hooks/useBookCoverRequest';
import { useAppTheme } from '../theme/AppTheme';

/** Try the current shelf, the history snapshot, then the day/night history fallback. */
export function ReadRecordCover({
  record,
  book,
  width = 48,
  height = 64,
}: {
  record: ReadRecordShow;
  book?: Book;
  width?: number;
  height?: number;
}) {
  const { dark } = useAppTheme(),
    preferences = useCoverPreferences(),
    network = useNetInfo();
  const primary = book ? displayBookCover(book) : undefined;
  const fallback = dark
    ? preferences.readRecordCoverDark
    : preferences.readRecordCover;
  const candidates = [
    ...new Set(
      [primary, record.coverUrl, fallback].filter(
        (item): item is string =>
          !!item?.trim() &&
          (!preferences.loadOnlyWifi ||
            !/^https?:/i.test(item) ||
            network.type === 'wifi' ||
            network.type === 'ethernet'),
      ),
    ),
  ];
  const key = JSON.stringify([candidates, book?.origin]);
  const [failed, setFailed] = useState({ key, index: 0 });
  const index = failed.key === key ? failed.index : 0;
  const uri = candidates[index];
  const source = useBookCoverRequest(uri, uri === primary ? book : undefined);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={record.bookName}
      style={{
        width,
        height,
        backgroundColor: '#ffffff',
        borderRadius: 4,
        borderColor: '#1a000000',
        borderWidth: 1,
      }}
    >
      {source ? (
        <Image
          key={uri}
          accessible={false}
          source={source}
          style={{
            position: 'absolute',
            left: -1,
            top: -1,
            width,
            height,
            borderRadius: 4,
          }}
          resizeMode="cover"
          onError={() => setFailed({ key, index: index + 1 })}
        />
      ) : null}
    </View>
  );
}
