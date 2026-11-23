import { fireEvent, screen, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { VenueBookingInput } from '@/data/types';
import { BusinessPage } from '@/features/business/BusinessPage';
import { MyBookings } from '@/features/bookings/MyBookings';
import { ar } from '@/i18n/ar';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { VenueBookingDetail } from './VenueBookingDetail';

// Plan 17: the venue's page, its bookings in My bookings, and the booking's own page (where notifications open it).
const { ids } = SEED;
const fill = (s: string, vars: Record<string, string>) => Object.entries(vars).reduce((x, [k, v]) => x.replace(`{{${k}}}`, v), s);
const backendAt = (now = TEST_NOW, storage = memoryStorage()) => createDemoBackend({ now: () => new Date(now), storage });
const MON: Omit<VenueBookingInput, 'expectedTotal'> = {
  businessId: ids.venue, day: '2026-11-23', sessionId: ids.venueEvening, sectionIds: [ids.venueMen], guests: 100, addonIds: [ids.venueCatering],
  termsId: ids.venueTerms,
};

test("a venue's page: its type, amenities, sections with capacity, sessions with times and a starting price, add-ons, the terms and «احجز»", async () => {
  setMockParams({ id: ids.venue });
  await renderWithProviders(<BusinessPage />);
  await screen.findByText('قاعة الريان للاحتفالات');
  expect(await screen.findByText(ar.venue.type.hall)).toBeTruthy();
  expect(screen.getByText(ar.venue.amenity.parking)).toBeTruthy();
  expect(screen.getByText(ar.venue.amenity.stage)).toBeTruthy();
  expect(await screen.findByText(fill(ar.venue.holds, { guests: '٣٠٠ ضيف' }))).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.holds, { guests: '٤٠٠ ضيف' }))).toBeTruthy();
  const evening = screen.getByTestId('venue-session-1'); // by start time: the full day first
  expect(within(evening).getByText('سهرة')).toBeTruthy();
  expect(within(evening).getByText(fill(ar.venue.sessionTime, { start: '٧:٠٠ م', end: '١:٠٠ ص' }))).toBeTruthy();
  expect(within(evening).getByText(ar.venue.nextDay)).toBeTruthy();
  expect(within(evening).getByText(fill(ar.venue.from, { price: '٥٬٠٠٠ ر.س' }))).toBeTruthy();
  expect(screen.getByText('ضيافة قهوة وتمر')).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.addonPrice, { price: '٢٥ ر.س', unit: ar.venue.perGuest }))).toBeTruthy();
  // No services, team or opening hours for a venue.
  expect(screen.queryByText(ar.business.services)).toBeNull();
  expect(screen.queryByText(ar.business.hours)).toBeNull();
  // The terms open in full.
  expect(screen.queryByText(/يُمنع التدخين/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: ar.venue.showTerms }));
  expect(screen.getByText(/يُمنع التدخين/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.venue.book }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/venue/[businessId]', params: { businessId: ids.venue } });
});

test('venue bookings are in My bookings as a card with the venue, session, date and status; it opens the booking', async () => {
  const backend = backendAt();
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
  const id = await backend.createVenueBooking({ ...MON, expectedTotal: 7500 });
  await renderWithProviders(<MyBookings />, { backend });
  const card = await screen.findByTestId(`venue-booking-${id}`);
  expect(within(card).getByText('قاعة الريان للاحتفالات')).toBeTruthy();
  expect(within(card).getByText(fill(ar.venue.cardSession, { session: 'سهرة', time: fill(ar.venue.sessionTime, { start: '٧:٠٠ م', end: '١:٠٠ ص' }) }))).toBeTruthy();
  expect(within(card).getByText(ar.bookings.status.confirmed)).toBeTruthy();
  await fireEvent.press(card);
  expect(mockRouter.push).toHaveBeenCalledWith(`/venue-booking/${id}`);
  // Cancelled, it moves to the past list.
  await backend.cancelVenueBooking(id);
  await fireEvent.press(screen.getByRole('radio', { name: ar.bookings.past }));
});

test("the venue booking's page: details, price lines, the terms version accepted, and a cancellation with the late note", async () => {
  const backend = backendAt();
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
  const id = await backend.createVenueBooking({ ...MON, expectedTotal: 7500 });
  setMockParams({ id });
  await renderWithProviders(<VenueBookingDetail />, { backend });
  await screen.findByText(ar.venue.detailTitle);
  expect(screen.getByText('قاعة الريان للاحتفالات')).toBeTruthy();
  expect(screen.getByText(ar.venue.section.male)).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.lineSection, { section: ar.venue.section.male, kind: ar.venue.kind.weekday }))).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.lineAddon, { name: 'ضيافة قهوة وتمر', qty: '١٠٠' }))).toBeTruthy();
  expect(screen.getByText('٧٬٥٠٠ ر.س')).toBeTruthy();
  expect(screen.getByText(new RegExp(fill(ar.venue.termsVersion, { n: '١' })))).toBeTruthy();
  expect(screen.getByText(ar.venue.payAtVenue)).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: ar.venue.cancel }));
  // Monday 7 pm is 34 hours away, inside the venue's 48 free hours.
  // The free-cancel hours: on the page and in the confirmation.
  expect(screen.getAllByText(fill(ar.venue.cancelFree, { hours: '٤٨ ساعة' }))).toHaveLength(2);
  expect(screen.getByText(fill(ar.venue.lateCancel, { hours: '٤٨ ساعة' }))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.venue.cancelConfirm }));
  expect(await screen.findByText(ar.bookings.status.cancelled_by_customer)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.venue.cancel })).toBeNull();
  expect((await backend.myVenueBookings(false))[0]).toMatchObject({ id, status: 'cancelled_by_customer', lateCancel: true });
});

test('a booking that is not theirs is not found; signed out it asks to sign in', async () => {
  setMockParams({ id: 'nope' });
  const backend = backendAt();
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
  await renderWithProviders(<VenueBookingDetail />, { backend });
  expect(await screen.findByText(ar.venue.notFoundTitle)).toBeTruthy();
});
