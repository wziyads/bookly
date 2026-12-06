import { screen } from '@testing-library/react-native';
import { I18nManager, StyleSheet } from 'react-native';

import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import { Stars } from './Stars';

const shown = async () => {
  await renderWithProviders(<Stars rating={4} />);
  const text = screen.getByLabelText(ar.reviews.starOf.replace('{{n}}', '4'));
  return { text: text.props.children, direction: StyleSheet.flatten(text.props.style).writingDirection };
};

afterEach(() => { jest.restoreAllMocks(); });

test('in Arabic the stars fill from the right, so the empty one is last on the left', async () => {
  jest.replaceProperty(I18nManager, 'isRTL', true);
  expect(await shown()).toEqual({ text: '‏★★★★☆', direction: 'rtl' });
});

test('in English they fill from the left', async () => {
  jest.replaceProperty(I18nManager, 'isRTL', false);
  expect(await shown()).toEqual({ text: '‎★★★★☆', direction: 'ltr' });
});
