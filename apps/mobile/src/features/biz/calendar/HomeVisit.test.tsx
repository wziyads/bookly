import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { Linking } from 'react-native';

import type { Backend } from '@/data/backend';
import type { BizBooking } from '@/data/bizTypes';
import { ar } from '@/i18n/ar';
import { mapsUrl } from '@/lib/maps';
import { demoOwner, DEMO_USER } from '@/test/biz';
import { renderWithProviders, setMockParams } from '@/test/render';

import { BizGate } from '../BizGate';
import { BizBookingDetail } from './BizBookingDetail';
import { Calendar } from './Calendar';

const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;
const ADDRESS = 'حي الريان، شارع ١٢، بيت ٤';
const HOME = { atHome: true, travelFee: 25, homeAddress: ADDRESS, homeLat: 26.335, homeLng: 43.98 };

/** The demo owner's sample business, with one upcoming app booking turned into a home visit as the server reports it. */
async function setup(home: Partial<BizBooking> = HOME) {
  const { backend, businessId } = await demoOwner();
  const today = await backend.biz.bookings(businessId, ...RANGE);
  const visit = today.find((b) => b.status === 'confirmed' && b.source === 'app' && Date.parse(b.start) > Date.parse('2026-11-22T06:00:00Z'))!;
  const real = backend.biz.bookings.bind(backend.biz);
  jest.spyOn(backend.biz, 'bookings').mockImplementation(async (...args: Parameters<Backend['biz']['bookings']>) =>
    (await real(...args)).map((b) => (b.id === visit.id ? { ...b, ...home } : b)));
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
  expect(screen.queryByRole('button', { name: ar.bizCal.openMap })).toBeNull();
});
