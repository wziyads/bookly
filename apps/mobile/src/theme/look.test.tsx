import { fireEvent, screen } from '@testing-library/react-native';
import { processColor, StyleSheet } from 'react-native';

import { categoryIcon, categoryKey, categoryPalette, categoryTint } from '@/lib/categoryLook';
import { renderWithProviders } from '@/test/render';

import { Cover } from './Cover';
import { HeroHeader } from './HeroHeader';
import { SearchBar } from './SearchBar';
import { categoryColors, colors, type CategoryKey } from './tokens';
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

// WCAG contrast ratio between two #RRGGBB colors.
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('each category has its own color family; halls no longer share the events color', () => {
  expect(['barber', 'spa', 'pet_clinic', 'venue', 'event_service'].map(categoryKey)).toEqual(['barber', 'spa', 'pet', 'venue', 'event']);
  expect(categoryKey('something-new')).toBe('event');
  expect(categoryTint('venue', colors.light)).toBe(colors.light.tileVenue);
  expect(categoryTint('venue', colors.light)).not.toBe(categoryTint('event_service', colors.light));
  expect(categoryPalette('pet_clinic', true)).toBe(categoryColors.dark.pet);
});

test('category colors stay readable: white icons on both gradient ends, the accent on its tint, in both schemes', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const key of Object.keys(categoryColors[scheme]) as CategoryKey[]) {
      const c = categoryColors[scheme][key];
      expect(contrast('#FFFFFF', c.from)).toBeGreaterThanOrEqual(3);
      expect(contrast('#FFFFFF', c.to)).toBeGreaterThanOrEqual(3);
      expect(contrast(c.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('a cover without a photo uses its category gradient', async () => {
  await renderWithProviders(<Cover categorySlug="pet_clinic" height={100} />);
  const { from, to } = categoryColors.light.pet;
  // The gradient hands its colors to native code already converted.
  expect(screen.getByTestId('cover-pattern').props.colors).toEqual([processColor(from), processColor(to)]);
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
