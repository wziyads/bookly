import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { Linking } from 'react-native';

import type { Backend } from '@/data/backend';
import type { BizBooking } from '@/data/bizTypes';
import { ar } from '@/i18n/ar';
import { formatTime } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { mapsUrl } from '@/lib/maps';
import { formatSar } from '@/lib/money';
import { demoOwner, DEMO_USER } from '@/test/biz';
import { renderWithProviders, setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { BizBookingDetail } from './BizBookingDetail';
import { Calendar } from './Calendar';
import { separateNumbers } from '@/lib/separator';

const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;
const ADDRESS = 'حي الريان، شارع ١٢، بيت ٤';
const HOME = { atHome: true, travelFee: 25, homeAddress: ADDRESS, homeLat: 26.335, homeLng: 43.98 };

/** «يغادر …»: when the staff member leaves (30 minutes' travel before the start). */
const leaveText = (start: string) => ar.bizCal.leaveAt.replace('{{time}}', formatTime(new Date(Date.parse(start) - 30 * 60_000).toISOString(), 'ar'));

/**
 * The demo owner's sample business, with one upcoming app booking turned into a home visit as the server reports it
 * (busy from 30 minutes before the start).
 */
async function setup(home: Partial<BizBooking> = HOME) {
  const { backend, businessId } = await demoOwner();
  const today = await backend.biz.bookings(businessId, ...RANGE);
  const visit = today.find((b) => b.status === 'confirmed' && b.source === 'app' && Date.parse(b.start) > Date.parse('2026-11-22T06:00:00Z'))!;
  const real = backend.biz.bookings.bind(backend.biz);
  jest.spyOn(backend.biz, 'bookings').mockImplementation(async (...args: Parameters<Backend['biz']['bookings']>) =>
    (await real(...args)).map((b) => (b.id === visit.id
      ? { ...b, ...(home.atHome ? { busyFrom: new Date(Date.parse(b.start) - 30 * 60_000).toISOString() } : null), ...home }
      : b)));
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  return { backend, visit };
}

beforeEach(() => { jest.restoreAllMocks(); });

test('the calendar card marks a home visit and shows the address', async () => {
  const { backend, visit } = await setup();
  await renderWithProviders(<BizGate><Calendar /></BizGate>, { backend });
  const card = await screen.findByTestId(`booking-${visit.id}`);
  expect(within(card).getByText(ar.bizCal.homeVisit)).toBeTruthy();
  expect(within(card).getByText(ADDRESS)).toBeTruthy();
  expect(card.props.accessibilityLabel).toContain(ar.bizCal.homeVisit);
  expect(screen.getAllByText(ar.bizCal.homeVisit)).toHaveLength(1);
  // the travel time is on the card: when the staff member leaves
  expect(within(card).getByText(leaveText(visit.start))).toBeTruthy();
  expect(card.props.accessibilityLabel).toContain(leaveText(visit.start));
  expect(screen.getAllByText(new RegExp(ar.bizCal.leaveAt.replace('{{time}}', '')))).toHaveLength(1);
});

test('the detail shows the home visit, the address, the travel fee, and opens the map at the customer', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const { backend, visit } = await setup();
  setMockParams({ id: visit.id, day: '2026-11-22' });
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  await screen.findByText(visit.serviceNameAr);
  expect(screen.getByText(ar.bizCal.homeVisit)).toBeTruthy();
  expect(screen.getByText(ar.bizCal.address)).toBeTruthy();
  expect(screen.getByText(ADDRESS)).toBeTruthy();
  expect(screen.getByText(ar.bizCal.travelFee)).toBeTruthy();
  expect(screen.getByText('٢٥ ر.س')).toBeTruthy();
  expect(screen.getByText(leaveText(visit.start))).toBeTruthy();
  // the total with the travel fee
  expect(screen.getByText(ar.bizCal.total)).toBeTruthy();
  expect(screen.getByText(formatSar(visit.price + 25, 'ar'))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.openMap }));
  // A generic label: the customer's name does not go to the maps provider with their home location.
  expect(openURL).toHaveBeenCalledWith(mapsUrl(26.335, 43.98, ar.bizCal.homeVisit));
});

test('without the address and location (not theirs to see), the detail still says home visit but offers no map', async () => {
  const { backend, visit } = await setup({ atHome: true, travelFee: 25, homeAddress: null, homeLat: null, homeLng: null });
  setMockParams({ id: visit.id, day: '2026-11-22' });
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  await screen.findByText(visit.serviceNameAr);
  expect(screen.getByText(ar.bizCal.homeVisit)).toBeTruthy();
  expect(screen.queryByText(ar.bizCal.address)).toBeNull();
  expect(screen.queryByRole('button', { name: ar.bizCal.openMap })).toBeNull();
});

test('a visit at the business shows none of it', async () => {
  const { backend, visit } = await setup({});
  setMockParams({ id: visit.id, day: '2026-11-22' });
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  await screen.findByText(visit.serviceNameAr);
  expect(screen.queryByText(ar.bizCal.homeVisit)).toBeNull();
  expect(screen.queryByText(ar.bizCal.travelFee)).toBeNull();
  expect(screen.queryByText(ar.bizCal.total)).toBeNull();
  expect(screen.queryByText(new RegExp(ar.bizCal.leaveAt.replace('{{time}}', '')))).toBeNull();
  expect(screen.queryByRole('button', { name: ar.bizCal.openMap })).toBeNull();
});

test('a card at the business says nothing about leaving', async () => {
  const { backend, visit } = await setup({});
  await renderWithProviders(<BizGate><Calendar /></BizGate>, { backend });
  await screen.findByTestId(`booking-${visit.id}`);
  expect(screen.queryByText(new RegExp(ar.bizCal.leaveAt.replace('{{time}}', '')))).toBeNull();
});

test('the day\'s income counts the travel fee of a completed home visit', async () => {
  const { backend, businessId } = await demoOwner();
  const today = await backend.biz.bookings(businessId, ...RANGE);
  const done = today.filter((b) => b.status === 'completed');
  expect(done.length).toBeGreaterThan(0);
  const real = backend.biz.bookings.bind(backend.biz);
  jest.spyOn(backend.biz, 'bookings').mockImplementation(async (...args: Parameters<Backend['biz']['bookings']>) =>
    (await real(...args)).map((b) => (b.id === done[0].id ? { ...b, atHome: true, travelFee: 25 } : b)));
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><Calendar /></BizGate>, { backend });
  const total = done.reduce((sum, b) => sum + b.price, 0) + 25;
  expect(await screen.findByText(separateNumbers(ar.bizCal.completedToday
    .replace('{{count}}', localDigits(String(done.length), 'ar')).replace('{{total}}', formatSar(total, 'ar')), 'ar'))).toBeTruthy();
});
