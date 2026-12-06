import { act, render, screen } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';

import { resetRouterMock, setMockFocused } from '@/test/expoRouterMock';

import { LightStatusBar, useStatusBarOptions } from './LightStatusBar';

function Root({ headers }: { headers: number }) {
  const { statusBarStyle } = useStatusBarOptions();
  return (
    <>
      <Text>{statusBarStyle ?? 'not set'}</Text>
      {Array.from({ length: headers }, (_, i) => <LightStatusBar key={i} />)}
    </>
  );
}

// Jest's Expo setup looks like Expo Go; the app on a phone is a build of its own.
const expoGo = (yes: boolean) => jest.spyOn(jest.requireMock('expo'), 'isRunningInExpoGo').mockReturnValue(yes);
beforeEach(() => { expoGo(false); });
afterEach(() => {
  resetRouterMock();
  jest.restoreAllMocks();
});

test('a dark header in front makes the status bar light; without one it follows the theme', async () => {
  const view = await render(<Root headers={0} />);
  expect(screen.getByText('auto')).toBeTruthy();
  await view.rerender(<Root headers={1} />);
  expect(screen.getByText('light')).toBeTruthy();
  await view.rerender(<Root headers={0} />);
  expect(screen.getByText('auto')).toBeTruthy();
});

test('a header behind another screen lets go, and takes over again when it is back in front', async () => {
  await render(<Root headers={1} />);
  expect(screen.getByText('light')).toBeTruthy();
  await act(async () => setMockFocused(false));
  expect(screen.getByText('auto')).toBeTruthy();
  await act(async () => setMockFocused(true));
  expect(screen.getByText('light')).toBeTruthy();
});

test('one dark header replacing another stays light', async () => {
  const view = await render(<Root headers={2} />);
  await view.rerender(<Root headers={1} />);
  expect(screen.getByText('light')).toBeTruthy();
});

test('Android and Expo Go get no option', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  const view = await render(<Root headers={1} />);
  expect(screen.getByText('not set')).toBeTruthy();
  os.restore();
  await view.unmount();
  expoGo(true);
  await render(<Root headers={1} />);
  expect(screen.getByText('not set')).toBeTruthy();
});
