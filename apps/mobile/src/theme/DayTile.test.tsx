import { screen } from '@testing-library/react-native';
import * as RN from 'react-native';
import { StyleSheet } from 'react-native';

import type { VenueBooking } from '@/data/types';
import { VenueBookingRow } from '@/features/venue/VenueBookingRow';
import { categoryPalette } from '@/lib/categoryLook';
import { renderWithProviders } from '@/test/render';

import { DayTile } from './DayTile';
import { colors } from './tokens';

const tile = () => StyleSheet.flatten(screen.getByTestId('day-tile').props.style);
const text = () => StyleSheet.flatten(screen.getByTestId('day-tile-day').props.style);

test('a category booking draws its date in the category colors', async () => {
  await renderWithProviders(<DayTile day="2026-11-25" categorySlug="spa" passed={false} />);
  const p = categoryPalette('spa', false);
  expect(tile().backgroundColor).toBe(p.bg);
  expect(text().color).toBe(p.fg);
  expect(tile().width).toBe(64);
});

test('a passed booking keeps the muted look', async () => {
  await renderWithProviders(<DayTile day="2026-11-25" categorySlug="spa" passed />);
  expect(tile().backgroundColor).toBe(colors.light.border);
  expect(text().color).toBe(colors.light.primary);
});

test('no category keeps the barber tint with brand text', async () => {
  await renderWithProviders(<DayTile day="2026-11-25" categorySlug={null} passed={false} />);
  expect(tile().backgroundColor).toBe(colors.light.tileBarber);
  expect(text().color).toBe(colors.light.primary);
});

test('dark scheme uses the dark palette', async () => {
  const spy = jest.spyOn(RN, 'useColorScheme').mockReturnValue('dark');
  await renderWithProviders(<DayTile day="2026-11-25" categorySlug="spa" passed={false} />);
  expect(tile().backgroundColor).toBe(categoryPalette('spa', true).bg);
  expect(text().color).toBe(categoryPalette('spa', true).fg);
  spy.mockRestore();
});

test('VenueBookingRow uses the venue palette', async () => {
  const b = {
    id: 'v1', businessId: 'b', businessNameAr: 'قاعة', businessNameEn: 'Hall', businessPhone: null, district: '', districtEn: '', venueType: null,
    cancelFreeHours: 0, sessionId: 's', sessionNameAr: 'مساء', sessionNameEn: 'Evening', day: '2030-01-10', start: '2030-01-10T15:00:00Z',
    end: '2030-01-10T18:00:00Z', status: 'confirmed', guests: 1, priceLines: [], total: 0, notes: '', termsId: null, termsVersion: null,
    termsAcceptedAt: null, lateCancel: false, cancelledAt: null, createdAt: '2029-12-01T00:00:00Z',
  } as VenueBooking;
  await renderWithProviders(<VenueBookingRow booking={b} />);
  expect(tile().backgroundColor).toBe(categoryPalette('venue', false).bg);
});
