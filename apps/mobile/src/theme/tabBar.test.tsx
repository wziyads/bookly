import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Dimensions, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useTabBarStyle } from './tabBar';
import { colors } from './tokens';

/** A phone with Android's gesture bar: 24 points at the bottom. */
const metrics = { frame: { x: 0, y: 0, width: 411, height: 923 }, insets: { top: 54, left: 0, right: 0, bottom: 24 } };
const wrapper = ({ children }: { children: ReactNode }) => <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>;
const textSize = (fontScale: number) => Dimensions.set({ window: { ...Dimensions.get('window'), fontScale } });
const style = async () => (await renderHook(() => useTabBarStyle(), { wrapper })).result.current;

test("the tab bar's colours, and React Navigation's own height at the normal text size", async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  expect(await style()).toEqual({ backgroundColor: colors.light.surface, borderTopColor: colors.light.border });
});

test("Android: in large text the bar grows with the tab names, so they stay above the phone's gesture bar", async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  textSize(2);
  // React Navigation's 49 points, plus the names' line grown from 10 to 20 points (18 more, a line being 1.8 times its size), plus the inset.
  expect((await style()).height).toBe(49 + 18 + 24);
  textSize(1.3);
  expect((await style()).height).toBe(49 + 6 + 24);
  // Android's largest setting is 2 times; a larger value (some phones' own accessibility settings) grows no further.
  textSize(3);
  expect((await style()).height).toBe(49 + 18 + 24);
});

test('iOS: the names keep one size at any text size (a long press shows them magnified), so the bar does too', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  textSize(2);
  expect((await style()).height).toBeUndefined();
});
