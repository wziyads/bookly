import { fireEvent, screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { renderWithProviders, shownOpacity } from '@/test/render';
import { Chip } from '@/theme/ui';

import { DateInput } from './DateInput';

const LABEL = 'التاريخ';
const VALUE = { day: '23', month: '11', year: '2026' };
const parts = () => [ar.records.day, ar.records.month, ar.records.year]
  .map((part) => screen.getByLabelText(ar.records.part.replace('{{field}}', LABEL).replace('{{part}}', part)));

const renderDate = (disabled: boolean, onPress = () => {}) => renderWithProviders(
  <DateInput label={LABEL} value={VALUE} onChange={() => {}} disabled={disabled}>
    <Chip label="اليوم" selected={false} onPress={onPress} />
  </DateInput>,
);

test('a disabled DateInput is dimmed: each field once (not twice), and its quick choices (Plan 29)', async () => {
  await renderDate(true);
  for (const field of parts()) expect(shownOpacity(field)).toBe(0.5);
  expect(shownOpacity(screen.getByRole('button', { name: 'اليوم' }))).toBe(0.5);
});

test('an enabled DateInput is not dimmed (Plan 29)', async () => {
  await renderDate(false);
  for (const field of parts()) expect(shownOpacity(field)).toBe(1);
  expect(shownOpacity(screen.getByRole('button', { name: 'اليوم' }))).toBe(1);
});

test("a disabled DateInput's quick choices do not fire; an enabled one's do (Plan 29)", async () => {
  const locked = jest.fn();
  const { unmount } = await renderDate(true, locked);
  await fireEvent.press(screen.getByRole('button', { name: 'اليوم' }));
  expect(locked).not.toHaveBeenCalled();
  await unmount();
  const open = jest.fn();
  await renderDate(false, open);
  await fireEvent.press(screen.getByRole('button', { name: 'اليوم' }));
  expect(open).toHaveBeenCalledTimes(1);
});
