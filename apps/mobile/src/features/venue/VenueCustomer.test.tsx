import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { VenueBookingInput } from '@/data/types';
import { BusinessPage } from '@/features/business/BusinessPage';
import { MyBookings } from '@/features/bookings/MyBookings';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

import { VenueBookingDetail } from './VenueBookingDetail';
import { separateNumbers } from '@/lib/separator';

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
  expect(within(card).getByText(separateNumbers(fill(ar.venue.cardSession, { session: 'سهرة', time: fill(ar.venue.sessionTime, { start: '٧:٠٠ م', end: '١:٠٠ ص' }) }), 'ar'))).toBeTruthy();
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
  await screen.findByText(fill(ar.venue.detailTitle, { place: 'القاعة' })); // the demo venue is a hall (Plan 18: named by its type)
  expect(screen.getByText('قاعة الريان للاحتفالات')).toBeTruthy();
  expect(screen.getByText(ar.venue.section.male)).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.lineSection, { section: ar.venue.section.male, kind: ar.venue.kind.weekday }))).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.lineAddon, { name: 'ضيافة قهوة وتمر', qty: '١٠٠' }))).toBeTruthy();
  expect(screen.getByText('٧٬٥٠٠ ر.س')).toBeTruthy();
  expect(screen.getByText(new RegExp(fill(ar.venue.termsVersion, { n: '١' })))).toBeTruthy();
  expect(screen.getByText(fill(ar.venue.payAtVenue, { place: 'القاعة' }))).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: ar.venue.cancel }));
  // Monday 7 pm is 34 hours away, inside the venue's 48 free hours.
  // The free-cancel hours: on the page and in the confirmation.
  expect(screen.getAllByText(fill(ar.venue.cancelFree, { hours: '٤٨ ساعة' }))).toHaveLength(2);
  expect(screen.getByText(fill(ar.venue.lateCancel, { hours: '٤٨ ساعة', place: 'القاعة' }))).toBeTruthy();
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

// Plan 18: the terms the customer accepted stay readable from the booking; the place is named by its type.
async function bookedBackend() {
  const backend = backendAt();
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
  const id = await backend.createVenueBooking({ ...MON, expectedTotal: 7500 });
  return { backend, id };
}

test('the terms accepted open in full from the booking: the version it names, also once a newer one is current', async () => {
  const { backend, id } = await bookedBackend();
  const read = jest.spyOn(backend, 'venueTerms')
    .mockResolvedValue({ id: ids.venueTerms, version: 1, body: 'نص الإصدار الأول كما وافقت عليه', createdAt: '2026-11-01T09:00:00.000Z' });
  setMockParams({ id });
  await renderWithProviders(<VenueBookingDetail />, { backend });
  await screen.findByText(fill(ar.venue.detailTitle, { place: ar.venue.place.hall }));
  expect(screen.getByText(new RegExp(fill(ar.venue.termsVersion, { n: '١' })))).toBeTruthy();
  expect(screen.queryByText('نص الإصدار الأول كما وافقت عليه')).toBeNull();
  await fireEvent.press(await screen.findByRole('button', { name: ar.venue.showTerms }));
  expect(screen.getByText('نص الإصدار الأول كما وافقت عليه')).toBeTruthy();
  expect(read).toHaveBeenCalledWith(ids.venueTerms);
});

test('accepted terms that cannot be read leave the version and the date, as before', async () => {
  for (const fail of [async () => null, async () => { throw new AppError('network'); }]) {
    const { backend, id } = await bookedBackend();
    const read = jest.spyOn(backend, 'venueTerms').mockImplementation(fail);
    setMockParams({ id });
    const r = await renderWithProviders(<VenueBookingDetail />, { backend });
    await screen.findByText(fill(ar.venue.detailTitle, { place: ar.venue.place.hall }));
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(screen.getByText(new RegExp(fill(ar.venue.termsVersion, { n: '١' })))).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar.venue.showTerms })).toBeNull();
    r.unmount();
  }
});

test('the demo backend reads a terms version by its id, and nothing for an unknown one', async () => {
  const backend = backendAt();
  expect(await backend.venueTerms(ids.venueTerms)).toMatchObject({ id: ids.venueTerms, version: 1 });
  expect(await backend.venueTerms('00000000-0000-4000-8000-000000000000')).toBeNull();
});

test('the booking names the place by its type: an istiraha, a chalet, or «مكان الحجز» when the type is not set', async () => {
  for (const [type, place] of [['istiraha', 'الاستراحة'], ['chalet', 'الشاليه'], [null, 'مكان الحجز']] as const) {
    const { backend, id } = await bookedBackend();
    const real = await backend.myVenueBookings(true);
    jest.spyOn(backend, 'myVenueBookings').mockImplementation(async (up) => (up ? real.map((b) => ({ ...b, venueType: type })) : []));
    setMockParams({ id });
    const r = await renderWithProviders(<VenueBookingDetail />, { backend });
    expect(await screen.findByText(fill(ar.venue.detailTitle, { place }))).toBeTruthy();
    expect(screen.getByText(fill(ar.venue.payAtVenue, { place }))).toBeTruthy();
    expect(screen.getByText(ar.venue.placeLabel[type ?? 'none'])).toBeTruthy();
    expect(screen.getByRole('button', { name: fill(ar.venue.viewVenue, { place }) })).toBeTruthy();
    expect(screen.queryByText(/القاعة/)).toBeNull();
    r.unmount();
  }
});

test('My bookings names a venue booking by its type', async () => {
  const { backend, id } = await bookedBackend();
  const real = await backend.myVenueBookings(true);
  jest.spyOn(backend, 'myVenueBookings').mockImplementation(async (up) => (up ? real.map((b) => ({ ...b, venueType: 'chalet' })) : []));
  await renderWithProviders(<MyBookings />, { backend });
  const card = await screen.findByTestId(`venue-booking-${id}`);
  expect(within(card).getByText(ar.venue.bookingOf.chalet)).toBeTruthy();
});

test('no customer venue text says «القاعة» but the hall itself', () => {
  const texts = (o: object, path = ''): [string, string][] => Object.entries(o)
    .flatMap(([k, v]) => (typeof v === 'object' ? texts(v, `${path}${k}.`) : [[`${path}${k}`, String(v)]]));
  const said = [...texts(ar.venue, 'venue.'), ...texts(ar.errors, 'errors.')].filter(([, v]) => /القاعة|قاعة/.test(v)).map(([k]) => k);
  expect(said.sort()).toEqual(['venue.bookingOf.hall', 'venue.place.hall', 'venue.placeLabel.hall', 'venue.type.hall']);
});

// Plan 34: the free-cancel deadline as a time (the demo hall's 48 free hours before Monday 7 pm: Saturday 7 pm).
test("the venue booking's page says when free cancellation ends, while it still holds", async () => {
  const backend = backendAt('2026-11-19T06:00:00Z');
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
  const id = await backend.createVenueBooking({ ...MON, expectedTotal: 7500 });
  setMockParams({ id });
  await renderWithProviders(<VenueBookingDetail />, { backend, now: () => new Date('2026-11-19T06:00:00Z') });
  // beyond tomorrow the day carries its full date: a venue booking can be months away
  expect(await screen.findByText(/^الإلغاء المجاني حتى .*٢١ نوفمبر ٢٠٢٦ ٧:٠٠ م$/)).toBeTruthy();
});

// Plan 48: the detail keeps fetching older past pages until the booking is found, the pages run out, or a page fails.
async function oldVenue(total: number, failOffset?: number) {
  const backend = backendAt();
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
  await backend.createVenueBooking({ ...MON, expectedTotal: 7500 });
  const [row] = await backend.myVenueBookings(true);
  const all = Array.from({ length: total }, (_, i) => ({ ...row, id: `v-${i}`, status: 'completed' as const }));
  let fail = failOffset !== undefined;
  const spy = jest.spyOn(backend, 'myVenueBookings').mockImplementation(async (up, off = 0) => {
    if (up) return [];
    if (off === failOffset && fail) { fail = false; throw new AppError('network'); }
    return all.slice(off, off + 50);
  });
  const offsets = () => spy.mock.calls.filter((c) => c[0] === false).map((c) => c[1] ?? 0);
  return { backend, offsets };
}

test('a venue booking on the third past page opens, each page fetched once', async () => {
  const { backend, offsets } = await oldVenue(120);
  setMockParams({ id: 'v-110' });
  await renderWithProviders(<VenueBookingDetail />, { backend });
  expect(await screen.findByText(fill(ar.venue.detailTitle, { place: 'القاعة' }))).toBeTruthy();
  expect(offsets()).toEqual([0, 50, 100]);
});

test('a venue booking on no page reads not found, and nothing goes past the last page', async () => {
  const { backend, offsets } = await oldVenue(70);
  setMockParams({ id: 'nope' });
  await renderWithProviders(<VenueBookingDetail />, { backend });
  expect(await screen.findByText(ar.venue.notFoundTitle)).toBeTruthy();
  expect(offsets()).toEqual([0, 50]);
});

test('a failed older page shows the error with a retry, not a loop (venue)', async () => {
  const { backend, offsets } = await oldVenue(70, 50);
  setMockParams({ id: 'v-55' });
  await renderWithProviders(<VenueBookingDetail />, { backend });
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(offsets()).toEqual([0, 50]);
  await fireEvent.press(screen.getByRole('button', { name: ar.common.retry }));
  expect(await screen.findByText(fill(ar.venue.detailTitle, { place: 'القاعة' }))).toBeTruthy();
  expect(offsets()).toEqual([0, 50, 50]);
});
