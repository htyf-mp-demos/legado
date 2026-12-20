import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text } from 'react-native';
import { InTreeSheet } from './InTreeSheet';
import { useAppTheme } from '../theme/AppTheme';

type Release = {
  tag_name: string;
  body?: string;
  prerelease?: boolean;
  draft?: boolean;
};

/** Read the same upstream channels as AppUpdateGitHub. APK versions are unrelated to HTYF versions. */
export function LegadoReleaseSheet({
  channel,
  dismiss,
}: {
  channel?: 'release' | 'beta';
  dismiss: () => void;
}) {
  const { colors, t } = useAppTheme();
  const [release, setRelease] = useState<Release>();
  const [error, setError] = useState('');
  useEffect(() => {
    setRelease(undefined);
    setError('');
    if (!channel) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const endpoint = 'https://api.github.com/repos/LegadoTeam/legado/releases';
    const beta = channel === 'beta';
    void fetch(endpoint + (beta ? '/tags/beta' : '?per_page=30'), {
      signal: controller.signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        const result = beta
          ? data
          : data.find((item: Release) => !item.prerelease && !item.draft);
        if (!result?.tag_name) throw new Error(t('mineUpdateFailed'));
        if (active) setRelease(result);
      })
      .catch(reason => {
        if (active) setError(t('mineUpdateFailed') + ' ' + String(reason));
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [channel, t]);
  // TODO(htyf-native): The embedded app cannot install Android APKs. See docs/htyf-migration-gaps.md.
  return (
    <InTreeSheet visible={!!channel} onDismiss={dismiss}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 20, color: colors.text }}
      >
        {t(channel === 'beta' ? 'mineCheckBeta' : 'mineCheckUpdate')}
      </Text>
      <Text style={{ color: colors.muted, paddingVertical: 12 }}>
        {t('mineUpdateScope')}
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>
          {error}
        </Text>
      ) : release ? (
        <>
          <Text selectable style={{ color: colors.text }}>
            {release.tag_name}
            {'\n'}
            {release.body}
          </Text>
          <Pressable
            accessibilityRole="link"
            style={{ minHeight: 48, justifyContent: 'center' }}
            onPress={() =>
              void Linking.openURL(
                'https://github.com/LegadoTeam/legado/releases/tag/' +
                  encodeURIComponent(release.tag_name),
              ).catch(() => setError(t('cannotOpenLink')))
            }
          >
            <Text style={{ color: colors.primary }}>
              GitHub · {release.tag_name}
            </Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator color={colors.primary} />
      )}
    </InTreeSheet>
  );
}
