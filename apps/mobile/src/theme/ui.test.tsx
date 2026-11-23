import { fireEvent, render, screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import type { AppErrorCode } from '@/lib/errors';

import { Button, ErrorState, Field } from './ui';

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
