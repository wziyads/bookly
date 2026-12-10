import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { BusinessSummary } from '@/data/types';
import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';
import { colors } from '@/theme/tokens';

import { BusinessCard } from './BusinessCard';

const base: BusinessSummary = { id: 'x', nameAr: 'صالون الأناقة', nameEn: 'Al Anaqa', categorySlug: 'barber', cityId: 'c', district: 'حي الصفراء', districtEn: '', serves: 'both', minPrice: 200, hasFemaleStaff: true, coverPath: null };

test('shows the Arabic name, category, district, badge, price and female staff tag', async () => {
  const onPress = jest.fn();
  await renderWithProviders(<BusinessCard business={base} onPress={onPress} />);
  expect(await screen.findByText('حلاق')).toBeTruthy();
  expect(screen.getByText('صالون الأناقة')).toBeTruthy();
  expect(screen.getByText('حي الصفراء')).toBeTruthy();
  expect(screen.getByText(ar.serves.both)).toBeTruthy();
  expect(screen.getByText(/٢٠٠ ر\.س/)).toBeTruthy();
  expect(screen.getByText(ar.card.vat)).toBeTruthy();
  expect(screen.getByText(ar.card.femaleStaff)).toBeTruthy();
  await fireEvent.press(screen.getByText('صالون الأناقة'));
  expect(onPress).toHaveBeenCalled();
});

test('in English the English name is shown, and the Arabic one when it is empty', async () => {
  await renderWithProviders(<BusinessCard business={base} onPress={jest.fn()} />, { lang: 'en' });
  await screen.findByText('Barber');
  expect(screen.getByText('Al Anaqa')).toBeTruthy();
});

test('an empty English name falls back to the Arabic name', async () => {
  await renderWithProviders(<BusinessCard business={{ ...base, nameEn: '' }} onPress={jest.fn()} />, { lang: 'en' });
  await screen.findByText('Barber');
  expect(screen.getByText('صالون الأناقة')).toBeTruthy();
});

test('no price, no tag when there is nothing to say', async () => {
  await renderWithProviders(<BusinessCard business={{ ...base, minPrice: null, hasFemaleStaff: false, coverPath: null }} onPress={jest.fn()} />);
  await screen.findByText('حلاق');
  expect(screen.queryByText(ar.card.vat)).toBeNull();
  expect(screen.queryByText(ar.card.femaleStaff)).toBeNull();
});

test('the accessible label carries every fact on the card', async () => {
  await renderWithProviders(<BusinessCard business={base} onPress={jest.fn()} />);
  await screen.findByText('حلاق');
  const label = screen.getByRole('button').props.accessibilityLabel as string;
  for (const part of ['صالون الأناقة', 'حلاق', 'حي الصفراء', ar.serves.both, ar.card.femaleStaff, '٢٠٠\u00a0ر.س', ar.card.vat]) expect(label).toContain(part);
});

test('the earliest free time is named in the accessible label', async () => {
  await renderWithProviders(<BusinessCard business={base} onPress={jest.fn()} nextSlot="اليوم ٤:٠٠ م" />);
  await screen.findByText('حلاق');
  expect(screen.getByRole('button').props.accessibilityLabel).toContain(ar.card.nextSlot.replace('{{when}}', 'اليوم ٤:٠٠ م'));
});

test('a business with reviews shows its rating', async () => {
  await renderWithProviders(<BusinessCard business={base} onPress={jest.fn()} rating={{ average: 4.6, reviews: 12 }} />);
  // The number is in the ordinary text colour; only the star is gold.
  const number = await screen.findByText('٤٫٦ (١٢)');
  expect(StyleSheet.flatten(number.props.style).color).toBe(colors.light.text);
  expect(StyleSheet.flatten(screen.getByText('★').props.style).color).toBe(colors.light.gold);
});

test('a pet clinic shows neither who it serves nor a female staff tag', async () => {
  await renderWithProviders(<BusinessCard business={{ ...base, categorySlug: 'pet_clinic' }} onPress={jest.fn()} />);
  await screen.findByText('صالون الأناقة');
  expect(screen.queryByText(ar.serves.both)).toBeNull();
  expect(screen.queryByText(ar.card.femaleStaff)).toBeNull();
  const label = screen.getByRole('button').props.accessibilityLabel as string;
  expect(label).not.toContain(ar.serves.both);
  expect(label).not.toContain(ar.card.femaleStaff);
});

// Plan 52 (0063): the district in English where the business gave it.
describe('the district in English', () => {
  const withEn = { ...base, districtEn: 'Al Safra' };
  test('in English the search card shows the English district', async () => {
    await renderWithProviders(<BusinessCard business={withEn} onPress={jest.fn()} />, { lang: 'en' });
    await screen.findByText('Barber');
    expect(screen.getByText('Al Safra')).toBeTruthy();
    expect(screen.queryByText('حي الصفراء')).toBeNull();
    expect(screen.getByRole('button').props.accessibilityLabel).toContain('Al Safra');
  });
  test('in English with no English district the Arabic one shows', async () => {
    await renderWithProviders(<BusinessCard business={base} onPress={jest.fn()} />, { lang: 'en' });
    await screen.findByText('Barber');
    expect(screen.getByText('حي الصفراء')).toBeTruthy();
  });
  test('in Arabic the Arabic district shows even when English exists', async () => {
    await renderWithProviders(<BusinessCard business={withEn} onPress={jest.fn()} />);
    await screen.findByText('حلاق');
    expect(screen.getByText('حي الصفراء')).toBeTruthy();
    expect(screen.queryByText('Al Safra')).toBeNull();
  });
});
