import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test/render';

import { glyphFor, Icon } from './Icon';

test('chevron-forward points the reading direction', () => {
  expect(glyphFor('chevron-forward', false)).toBe('chevron-forward');
  expect(glyphFor('chevron-forward', true)).toBe('chevron-back');
});
test('chevron-back points against the reading direction', () => {
  expect(glyphFor('chevron-back', false)).toBe('chevron-back');
  expect(glyphFor('chevron-back', true)).toBe('chevron-forward');
});
test('other icons are not mirrored', () => expect(glyphFor('home', true)).toBe(glyphFor('home', false)));

test('an icon renders and is hidden from screen readers', async () => {
  await renderWithProviders(<Icon name="search" />);
  expect(screen.toJSON()).not.toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
