import { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import jssdk from '@htyf-mp/js-sdk';
import { PageHeader } from '../components/PageHeader';
import { LegadoReleaseSheet } from '../components/LegadoReleaseSheet';
import { loadMineMoreItems, saveMineMoreItems } from '../data/minePreferences';
import { SourceIcon, type SourceIconName } from '../components/SourceIcon';
import { InTreeSheet } from '../components/InTreeSheet';
import { useAppTheme } from '../theme/AppTheme';
import type { ThemeMode } from '../data/appPreferences';
import {
  loadAutoTaskServiceEnabled,
  saveAutoTaskServiceEnabled,
} from '../data/autoTasks';
import { runDueAutoTasks } from '../core/autoTask';
import {
  localWebServiceStatus,
  startLocalWebService,
  stopLocalWebService,
} from '../data/localWebService';
import {
  mcpServiceStatus,
  startMcpService,
  stopMcpService,
} from '../data/mcpService';

export type MineDestination =
  | 'AppHelp'
  | 'MineMore'
  | 'Sources'
  | 'AutoTasks'
  | 'TxtTocRules'
  | 'ReplaceRules'
  | 'DictRules'
  | 'Backup'
  | 'Appearance'
  | 'GeneralSettings'
  | 'Annotations'
  | 'ReadRecords'
  | 'FileManager'
  | 'About'
  | 'LocalWebService';

/** pref_main.xml order and view_preference.xml spacing, with real foreground service state. */
export function MineScreen({
  navigate,
  more = false,
  back,
}: {
  more?: boolean;
  back?: () => void;
  navigate: (screen: MineDestination) => void;
}) {
  const { colors, t, preferences, setPreferences } = useAppTheme();
  const focused = useIsFocused();
  const [tasks, setTasks] = useState(loadAutoTaskServiceEnabled);
  const [web, setWeb] = useState({ running: false, url: '' });
  const [mcp, setMcp] = useState({ running: false, url: '' });
  const [pending, setPending] = useState<'web' | 'mcp' | undefined>();
  const [error, setError] = useState('');
  const [selection, setSelection] = useState(loadMineMoreItems);
  const [draft, setDraft] = useState<string[]>();
  const [menu, setMenu] = useState(false);
  const [channel, setChannel] = useState<'release' | 'beta'>();
  const [themeMenu, setThemeMenu] = useState(false);
  const sync = useCallback(async () => {
    const values = await Promise.all([
      localWebServiceStatus(),
      mcpServiceStatus(),
    ]);
    setWeb(values[0]);
    setMcp(values[1]);
    setTasks(loadAutoTaskServiceEnabled());
  }, []);
  useEffect(() => {
    if (!focused) return;
    setSelection(loadMineMoreItems());
    void sync().catch(e => setError(String(e)));
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void sync().catch(e => setError(String(e)));
    });
    return () => listener.remove();
  }, [focused, sync]);
  const toggleServer = async (kind: 'web' | 'mcp', enabled: boolean) => {
    if (pending) return;
    setPending(kind);
    setError('');
    try {
      if (kind === 'web')
        setWeb(
          await (enabled ? startLocalWebService() : stopLocalWebService()),
        );
      else setMcp(await (enabled ? startMcpService() : stopMcpService()));
    } catch (e) {
      setError(
        `${t('mineServiceFailed')}: ${e instanceof Error ? e.message : String(e)}`,
      );
      await sync().catch(() => undefined);
    } finally {
      setPending(undefined);
    }
  };
  const modeChoices: Array<[ThemeMode, string]> = [
    ['system', t('themeSystem')],
    ['light', t('themeLight')],
    ['dark', t('themeDark')],
    ['eink', t('mineThemeEink')],
  ];
  const entry = (
    icon: SourceIconName,
    title: string,
    summary: string,
    destination: MineDestination,
  ) => (
    <PreferenceRow
      key={destination}
      icon={icon}
      title={title}
      summary={summary}
      press={() => navigate(destination)}
    />
  );
  // pref_main.xml order is shared by the selection dialog and both route projections.
  const entries = [
    {
      id: 'bookSourceManage',
      group: 0,
      row: entry(
        'ic_cfg_source',
        t('sourceManagement'),
        t('mineSourceSummary'),
        'Sources',
      ),
    },
    {
      id: 'autoTaskManage',
      group: 0,
      row: entry(
        'ic_auto_page',
        t('autoTasks'),
        t('mineTaskSummary'),
        'AutoTasks',
      ),
    },
    {
      id: 'autoTaskService',
      group: 0,
      row: (
        <PreferenceRow
          icon="ic_auto_page"
          title={t('mineTaskService')}
          summary={t('mineTaskServiceSummary')}
          value={tasks}
          change={enabled => {
            setTasks(saveAutoTaskServiceEnabled(enabled));
            if (enabled) void runDueAutoTasks().catch(e => setError(String(e)));
          }}
        />
      ),
    },
    {
      id: 'txtTocRuleManage',
      group: 0,
      row: entry(
        'ic_cfg_source',
        t('txtTocRules'),
        t('mineTocSummary'),
        'TxtTocRules',
      ),
    },
    {
      id: 'replaceManage',
      group: 0,
      row: entry(
        'ic_cfg_replace',
        t('mineReplaceTitle'),
        t('mineReplaceSummary'),
        'ReplaceRules',
      ),
    },
    {
      id: 'dictRuleManage',
      group: 0,
      row: entry(
        'ic_translate',
        t('mineDictTitle'),
        t('mineDictSummary'),
        'DictRules',
      ),
    },
    {
      id: 'themeMode',
      group: 0,
      row: (
        <PreferenceRow
          icon="ic_cfg_theme"
          title={t('mineThemeTitle')}
          summary={t('mineThemeSummary')}
          press={() => setThemeMenu(true)}
        />
      ),
    },
    {
      id: 'webService',
      group: 0,
      row: (
        <PreferenceRow
          icon="ic_cfg_web"
          title={t('localWebService')}
          summary={
            web.running
              ? `${web.url}\n${t('mineLocalServiceScope')}`
              : t('mineWebSummary')
          }
          value={web.running}
          disabled={!!pending}
          change={value => void toggleServer('web', value)}
          longPress={() => navigate('LocalWebService')}
        />
      ),
    },
    {
      id: 'mcpService',
      group: 0,
      row: (
        <PreferenceRow
          icon="ic_cfg_web"
          title={t('mcpService')}
          summary={
            mcp.running
              ? `${mcp.url}\n${t('mineLocalServiceScope')}`
              : t('mineMcpSummary')
          }
          value={mcp.running}
          disabled={!!pending}
          change={value => void toggleServer('mcp', value)}
          longPress={() => navigate('LocalWebService')}
        />
      ),
    },
    {
      id: 'web_dav_setting',
      group: 1,
      row: entry(
        'ic_cfg_backup',
        t('backupRestore'),
        t('mineBackupSummary'),
        'Backup',
      ),
    },
    {
      id: 'theme_setting',
      group: 1,
      row: entry(
        'ic_cfg_theme',
        t('mineThemeSettings'),
        t('mineThemeSettingsSummary'),
        'Appearance',
      ),
    },
    {
      id: 'setting',
      group: 1,
      row: entry(
        'ic_cfg_other',
        t('mineOtherSettings'),
        t('mineOtherSettingsSummary'),
        'GeneralSettings',
      ),
    },
    {
      id: 'bookmark',
      group: 2,
      row: entry(
        'ic_bookmark',
        t('mineBookmarks'),
        t('mineBookmarksSummary'),
        'Annotations',
      ),
    },
    {
      id: 'readRecord',
      group: 2,
      row: entry(
        'ic_history',
        t('readRecords'),
        t('mineReadSummary'),
        'ReadRecords',
      ),
    },
    {
      id: 'fileManage',
      group: 2,
      row: entry(
        'ic_folder_outline',
        t('fileManager'),
        t('mineFilesSummary'),
        'FileManager',
      ),
    },
    {
      id: 'about',
      group: 2,
      row: entry('ic_cfg_about', t('about'), '', 'About'),
    },
    {
      id: 'check_update',
      group: 2,
      row: (
        <PreferenceRow
          icon="ic_download"
          title={t('mineCheckUpdate')}
          press={() => setChannel('release')}
        />
      ),
    },
    {
      id: 'check_beta_update',
      group: 2,
      row: (
        <PreferenceRow
          icon="ic_download"
          title={t('mineCheckBeta')}
          press={() => setChannel('beta')}
        />
      ),
    },
  ];
  const visible = entries.filter(item => selection.includes(item.id) === more);
  return (
    <View style={s.flex}>
      <PageHeader
        sourceTone
        title={t(more ? 'readerMenuMore' : 'mine')}
        onBack={back}
        action={
          more ? undefined : (
            <View style={{ flexDirection: 'row' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mineHelpTitle')}
                style={s.headerAction}
                onPress={() => navigate('AppHelp')}
              >
                <SourceIcon name="ic_help" color={colors.toolbarText} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('readerMenuMore')}
                style={s.headerAction}
                onPress={() => setMenu(true)}
              >
                <SourceIcon name="ic_more_vert" color={colors.toolbarText} />
              </Pressable>
            </View>
          )
        }
      />
      <ScrollView contentContainerStyle={s.content}>
        {visible.map(({ id, group, row }, index) => (
          <View key={id}>
            {group > 0 && visible[index - 1]?.group !== group ? (
              <Category title={t(group === 1 ? 'settings' : 'mineOthers')} />
            ) : null}
            {row}
          </View>
        ))}
        {error ? (
          <Text
            accessibilityRole="alert"
            style={[s.error, { color: colors.danger }]}
          >
            {error}
          </Text>
        ) : null}
        {!more ? (
          <>
            <PreferenceRow
              icon="ic_exit"
              title={t('mineExit')}
              press={() => {
                void jssdk
                  .closeApp()
                  .then(closed => {
                    if (!closed) setError(t('mineExitUnavailable'));
                  })
                  .catch(() => setError(t('mineExitUnavailable')));
              }}
            />
            <PreferenceRow
              icon="ic_more_vert"
              title={t('readerMenuMore')}
              press={() => navigate('MineMore')}
            />
          </>
        ) : null}
      </ScrollView>
      <LegadoReleaseSheet
        channel={channel}
        dismiss={() => setChannel(undefined)}
      />
      <InTreeSheet visible={menu} onDismiss={() => setMenu(false)}>
        <Pressable
          accessibilityRole="button"
          style={s.themeChoice}
          onPress={() => {
            setMenu(false);
            setDraft(selection);
          }}
        >
          <Text style={{ color: colors.text }}>{t('customizeMy')}</Text>
        </Pressable>
      </InTreeSheet>
      <InTreeSheet visible={!!draft} onDismiss={() => setDraft(undefined)}>
        <Text
          accessibilityRole="header"
          style={[s.menuTitle, { color: colors.text }]}
        >
          {t('myMoreItems')}
        </Text>
        {draft &&
          entries.map(({ id, row }) => {
            const checked = draft.includes(id);
            return (
              <Pressable
                key={id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={row.props.title}
                style={s.themeChoice}
                onPress={() =>
                  setDraft(
                    checked ? draft.filter(key => key !== id) : [...draft, id],
                  )
                }
              >
                <Text style={{ color: colors.accent }}>
                  {checked ? '☑' : '☐'}
                </Text>
                <Text style={{ color: colors.text }}>{row.props.title}</Text>
              </Pressable>
            );
          })}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityRole="button"
            style={s.themeChoice}
            onPress={() => setDraft(undefined)}
          >
            <Text style={{ color: colors.primary }}>{t('cancel')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={s.themeChoice}
            onPress={() => {
              if (draft) setSelection(saveMineMoreItems(draft));
              setDraft(undefined);
            }}
          >
            <Text style={{ color: colors.primary }}>{t('confirm')}</Text>
          </Pressable>
        </View>
      </InTreeSheet>
      <InTreeSheet visible={themeMenu} onDismiss={() => setThemeMenu(false)}>
        <Text
          accessibilityRole="header"
          style={[s.menuTitle, { color: colors.text }]}
        >
          {t('mineThemeTitle')}
        </Text>
        {modeChoices.map(([mode, label]) => (
          <Pressable
            key={mode}
            accessibilityLabel={label}
            accessibilityRole="radio"
            accessibilityState={{ selected: preferences.themeMode === mode }}
            style={s.themeChoice}
            onPress={() => {
              setPreferences({ ...preferences, themeMode: mode });
              setThemeMenu(false);
            }}
          >
            <Text style={{ color: colors.accent }}>
              {preferences.themeMode === mode ? '◉' : '○'}
            </Text>
            <Text style={{ color: colors.text, fontSize: 16 }}>{label}</Text>
          </Pressable>
        ))}
      </InTreeSheet>
    </View>
  );
}
function Category({ title }: { title: string }) {
  const { colors } = useAppTheme();
  return (
    <Text
      accessibilityRole="header"
      style={[s.category, { color: colors.accent }]}
    >
      {title}
    </Text>
  );
}
function PreferenceRow({
  icon,
  title,
  summary,
  press,
  longPress,
  value,
  change,
  disabled,
}: {
  icon: SourceIconName;
  title: string;
  summary?: string;
  press?: () => void;
  longPress?: () => void;
  value?: boolean;
  change?: (value: boolean) => void;
  disabled?: boolean;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole={change ? 'switch' : 'button'}
      accessibilityLabel={title}
      accessibilityHint={summary}
      accessibilityState={change ? { checked: value, disabled } : undefined}
      disabled={disabled}
      style={({ pressed }) => [s.row, pressed && s.pressed]}
      onPress={change ? () => change(!value) : press}
      onLongPress={longPress}
    >
      <View style={s.icon}>
        <SourceIcon name={icon} color={colors.accent} />
      </View>
      <View style={s.text}>
        <Text style={[s.title, { color: colors.text }]}>{title}</Text>
        {summary ? (
          <Text style={[s.summary, { color: colors.muted }]}>{summary}</Text>
        ) : null}
      </View>
      {change ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Switch
            accessibilityLabel={title}
            accessible={false}
            value={value}
            trackColor={{ true: colors.accent }}
            disabled={disabled}
          />
        </View>
      ) : null}
    </Pressable>
  );
}
const s = StyleSheet.create({
  headerAction: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  flex: { flex: 1 },
  content: { paddingBottom: 16 },
  row: {
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pressed: { backgroundColor: '#ACACAC63' },
  icon: { width: 24, height: 24, marginRight: 16 },
  text: { flex: 1, paddingRight: 8 },
  title: { fontSize: 16 },
  summary: { fontSize: 14, marginTop: 8 },
  category: {
    paddingTop: 24,
    paddingBottom: 8,
    paddingHorizontal: 16,
    fontSize: 14,
  },
  error: { padding: 16 },
  menuTitle: { fontSize: 20, marginBottom: 8 },
  themeChoice: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
});
