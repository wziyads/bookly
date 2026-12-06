import { render, screen } from '@testing-library/react-native';
import { I18nManager, StyleSheet } from 'react-native';

import { letterRoom } from '@/theme/tokens';

import { Badge } from './BizStatusBadge';

const at = async (rtl: boolean) => {
  Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => rtl });
  await render(<Badge icon="check" label="مكتمل" color="#0F6B5C" />);
  return screen.getByLabelText('مكتمل');
};

afterEach(() => Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => false }));

// The icon and label are one line of text. A screen reader reads the label (not the icon font's character), and the
// line starts with a direction mark: Android takes the direction from the first strong character, and the icon's
// character counts as left to right.
test('in Arabic the badge reads as its label and starts right to left', async () => {
  const badge = await at(true);
  expect(badge.props.children[0]).toBe('‏');
});

test('in English it starts left to right', async () => {
  const badge = await at(false);
  expect(badge.props.children[0]).toBe('‎');
});

test('the line of text has room for letters that reach past it («ملغي»)', async () => {
  const badge = await at(true);
  expect(StyleSheet.flatten(badge.props.style)).toMatchObject(letterRoom);
});
