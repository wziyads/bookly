/* eslint-disable @typescript-eslint/no-require-imports -- each platform needs its own fresh load of the tokens */
import type { Platform as PlatformType } from 'react-native';

/** The tokens as each platform loads them: the size is fixed when the module loads. */
const minTouchOn = (os: 'ios' | 'android'): number => {
  let value = 0;
  jest.isolateModules(() => {
    const { Platform } = require('react-native') as { Platform: typeof PlatformType };
    jest.replaceProperty(Platform, 'OS', os);
    value = (require('./tokens') as typeof import('./tokens')).minTouch;
  });
  return value;
};

test("anything tappable is at least each platform's own minimum: 44 points on iPhone, 48 on Android", () => {
  expect(minTouchOn('ios')).toBe(44);
  expect(minTouchOn('android')).toBe(48);
});
