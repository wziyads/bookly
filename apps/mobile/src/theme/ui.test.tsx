import { fireEvent, render, screen } from '@testing-library/react-native';
import { I18nManager, StyleSheet } from 'react-native';

import { ar } from '@/i18n/ar';
import type { AppErrorCode } from '@/lib/errors';

import { Button, ErrorState, Field } from './ui';

// The app's own direction (Arabic sets it right-to-left), which can differ from the phone's language.
let appIsRTL = false;
Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => appIsRTL });
afterEach(() => { appIsRTL = false; });

test('a loading button cannot be pressed', async () => {
  const onPress = jest.fn();
  await render(<Button label="x" onPress={onPress} loading />);
  await fireEvent.press(screen.getByRole('button'));
  expect(onPress).not.toHaveBeenCalled();
});

test('ErrorState shows the translated message for its code', async () => {
  await render(<ErrorState code="network" />);
  expect(screen.getByText(ar.errors.network)).toBeTruthy();
});

test('ErrorState falls back to the unknown message for a code without a string', async () => {
  await render(<ErrorState code={'not_a_code' as AppErrorCode} />);
  expect(screen.getByText(ar.errors.unknown)).toBeTruthy();
});

test('a Field for a name or code turns autocorrect and spell check off; other fields keep the keyboard defaults', async () => {
  await render(<><Field label="name" value="" onChangeText={() => {}} noAutocorrect /><Field label="note" value="" onChangeText={() => {}} /></>);
  expect(screen.getByLabelText('name').props).toMatchObject({ autoCorrect: false, spellCheck: false });
  expect(screen.getByLabelText('note').props.autoCorrect).toBeUndefined();
  expect(screen.getByLabelText('note').props.spellCheck).toBeUndefined();
});

test("a Field's typed text lines up with the app's direction", async () => {
  // On iOS React Native turns 'auto' in a text input into left even in Arabic, so the side is set explicitly.
  appIsRTL = true;
  await render(<Field label="rtl" value="" onChangeText={() => {}} />);
  expect(StyleSheet.flatten(screen.getByLabelText('rtl').props.style).textAlign).toBe('right');
  appIsRTL = false;
  await render(<Field label="ltr" value="" onChangeText={() => {}} />);
  expect(StyleSheet.flatten(screen.getByLabelText('ltr').props.style).textAlign).toBe('left');
});
