import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { categoryIcon } from '@/lib/categoryLook';
import { renderWithProviders } from '@/test/render';

import { Cover } from './Cover';
import { HeroHeader } from './HeroHeader';
import { SearchBar } from './SearchBar';
import { colors } from './tokens';
import { Chip, Field, Segmented, Txt } from './ui';

jest.mock('expo-status-bar', () => ({
  StatusBar: ({ style }: { style?: string }) => {
    const { View: V } = jest.requireActual('react-native');
    return <V testID={`status-bar-${style ?? 'auto'}`} />;
  },
}));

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

test('chips and switch options on the green header are at least 44 points tall', async () => {
  await renderWithProviders(
    <>
      <Chip tone="hero" label="بريدة" selected={false} onPress={() => {}} />
      <Segmented tone="hero" options={[{ value: 'male', label: 'رجال' }, { value: 'female', label: 'نساء' }]} value="male" onChange={() => {}} />
    </>,
  );
  const tall = (role: 'button' | 'radio', label: string) => (StyleSheet.flatten(screen.getByRole(role, { name: label }).props.style).minHeight ?? 0) >= 44;
  expect(tall('button', 'بريدة')).toBe(true);
  expect(tall('radio', 'رجال')).toBe(true);
});

test('a photo that fails to load falls back to the pattern, and a new photo is tried again', async () => {
  const r = await renderWithProviders(<Cover url="https://x/a.jpg" categorySlug="barber" height={100} />);
  await fireEvent(screen.getByTestId('cover-image'), 'error');
  expect(screen.getByTestId('cover-pattern')).toBeTruthy();
  expect(screen.getByTestId('cover-icon-cut')).toBeTruthy();
  await r.rerender(<Cover url="https://x/b.jpg" categorySlug="barber" height={100} />);
  expect(screen.getByTestId('cover-image')).toBeTruthy();
});

test('the green header asks for light status bar text while its screen is in focus', async () => {
  await renderWithProviders(<HeroHeader><Txt>x</Txt></HeroHeader>);
  expect(screen.getByTestId('status-bar-light')).toBeTruthy();
});

test('a text field turns gold while it has focus', async () => {
  await renderWithProviders(<Field label="الاسم" value="" onChangeText={() => {}} />);
  const border = () => StyleSheet.flatten(screen.getByLabelText('الاسم').props.style).borderColor;
  const before = border();
  await fireEvent(screen.getByLabelText('الاسم'), 'focus');
  expect(border()).toBe(colors.light.gold);
  await fireEvent(screen.getByLabelText('الاسم'), 'blur');
  expect(border()).toBe(before);
});
