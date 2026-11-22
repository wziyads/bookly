import { fireEvent, screen } from '@testing-library/react-native';

import { categoryIcon } from '@/lib/categoryLook';
import { renderWithProviders } from '@/test/render';

import { Cover } from './Cover';
import { SearchBar } from './SearchBar';
import { colors } from './tokens';

test('every light-mode color has a dark-mode value', () => {
  expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  for (const k of ['heroStart', 'heroEnd', 'gold', 'onGold', 'onHero', 'tileBarber', 'tileSpa', 'tileEvent', 'shadow']) {
    expect(colors.light).toHaveProperty(k);
  }
});

test('categories have their own icon, with a fallback', () => {
  expect(categoryIcon('barber')).toBe('cut');
  expect(categoryIcon('spa')).toBe('leaf');
  expect(categoryIcon('event_service')).toBe('sparkles');
  expect(categoryIcon('something-new')).toBe('sparkles');
});

test('a cover without a photo shows the pattern and the category icon, not an image', async () => {
  await renderWithProviders(<Cover categorySlug="spa" height={100} badge="اليوم ٤:٠٠ م" />);
  expect(screen.getByTestId('cover-pattern')).toBeTruthy();
  expect(screen.getByTestId('cover-icon-leaf')).toBeTruthy();
  expect(screen.queryByTestId('cover-image')).toBeNull();
  expect(screen.getByText('اليوم ٤:٠٠ م')).toBeTruthy();
});

test('a cover with a photo shows the photo', async () => {
  await renderWithProviders(<Cover url="file:///a.jpg" categorySlug="barber" height={100} />);
  expect(screen.getByTestId('cover-image').props.source).toEqual({ uri: 'file:///a.jpg' });
  expect(screen.queryByTestId('cover-pattern')).toBeNull();
});

test('the search bar is a labelled button', async () => {
  const onPress = jest.fn();
  await renderWithProviders(<SearchBar placeholder="ابحث" onPress={onPress} />);
  await fireEvent.press(screen.getByRole('button', { name: 'ابحث' }));
  expect(onPress).toHaveBeenCalled();
});
