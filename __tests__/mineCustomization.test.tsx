import React from 'react';
import { act, create } from 'react-test-renderer';
import { MineScreen } from '../src/screens/MineScreen';
import { loadMineMoreItems } from '../src/data/minePreferences';

const mockStore = new Map<string, string>();
jest.mock('../src/data/storage', () => ({
  appStorage: {
    getString: (key: string) => mockStore.get(key),
    set: (key: string, value: string) => mockStore.set(key, value),
  },
}));
jest.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: jest.fn() }) },
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  Switch: 'Switch',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@htyf-mp/js-sdk', () => ({}));
jest.mock('../src/components/SourceIcon', () => ({ SourceIcon: () => null }));
jest.mock('../src/components/InTreeSheet', () => ({
  InTreeSheet: ({
    visible,
    children,
  }: {
    visible: boolean;
    children: React.ReactNode;
  }) => (visible ? <>{children}</> : null),
}));
jest.mock('../src/components/PageHeader', () => ({
  PageHeader: ({ action }: { action: React.ReactNode }) => <>{action}</>,
}));
jest.mock('../src/components/LegadoReleaseSheet', () => ({
  LegadoReleaseSheet: () => null,
}));
jest.mock('../src/theme/AppTheme', () => ({
  useAppTheme: () => ({
    preferences: { themeMode: 'system' },
    colors: {},
    t: (key: string) => key,
  }),
}));
jest.mock('../src/core/autoTask', () => ({}));
jest.mock('../src/data/autoTasks', () => ({
  loadAutoTaskServiceEnabled: () => false,
}));
jest.mock('../src/data/localWebService', () => ({
  localWebServiceStatus: async () => ({ running: false, url: '' }),
}));
jest.mock('../src/data/mcpService', () => ({
  mcpServiceStatus: async () => ({ running: false, url: '' }),
}));

test('My moves an entry only on confirmation, then More still navigates to the same screen', async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const navigate = jest.fn();
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<MineScreen navigate={navigate} />);
  });
  const buttons = (accessibilityLabel: string) =>
    tree.root.findAllByProps({
      accessibilityLabel,
      accessibilityRole: 'button',
    });
  const pressText = async (children: string) =>
    act(async () => {
      tree.root.findByProps({ children }).parent!.props.onPress();
    });
  const moveSources = async () => {
    await act(async () => buttons('readerMenuMore')[0].props.onPress());
    await pressText('customizeMy');
    const checkboxes = tree.root.findAllByProps({
      accessibilityRole: 'checkbox',
    });
    expect(checkboxes).toHaveLength(18);
    expect(
      checkboxes.filter(row => row.props.accessibilityState.checked),
    ).toHaveLength(2);
    await act(async () =>
      tree.root
        .findByProps({
          accessibilityLabel: 'sourceManagement',
          accessibilityRole: 'checkbox',
        })
        .props.onPress(),
    );
  };
  expect(buttons('mineCheckBeta')).toHaveLength(0);
  await moveSources();
  await pressText('cancel');
  expect(buttons('sourceManagement')).toHaveLength(1);
  await moveSources();
  await pressText('confirm');
  expect(buttons('sourceManagement')).toHaveLength(0);
  expect(loadMineMoreItems()).toContain('bookSourceManage');
  await act(async () => buttons('readerMenuMore')[1].props.onPress());
  expect(navigate).toHaveBeenCalledWith('MineMore');
  await act(async () => {
    tree.unmount();
  });
  await act(async () => {
    tree = create(<MineScreen more back={jest.fn()} navigate={navigate} />);
  });
  expect(buttons('mineCheckBeta')).toHaveLength(1);
  expect(buttons('mineExit')).toHaveLength(0);
  await act(async () => buttons('sourceManagement')[0].props.onPress());
  expect(navigate).toHaveBeenCalledWith('Sources');
  await act(async () => tree.unmount());
});
