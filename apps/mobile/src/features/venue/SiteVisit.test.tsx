import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import type { ProfilePatch } from '@/data/types';
import { BookingFlow } from '@/features/booking/BookingFlow';
import { BookingDetail } from '@/features/bookings/BookingDetail';
import { MyBookings } from '@/features/bookings/MyBookings';
import { BusinessPage } from '@/features/business/BusinessPage';
import { ar } from '@/i18n/ar';
import { memoryStorage, mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';

// Plan 19: a customer books a free site visit from the venue's page with the ordinary slot flow (a day, then a time, then
// confirm), sees it in My bookings as «زيارة معاينة · {{venue}}» and can cancel it from its page.
const { ids } = SEED;
const fill = (s: string, vars: Record<string, string>) => Object.entries(vars).reduce((x, [k, v]) => x.replace(`{{${k}}}`, v), s);
const WOMAN: ProfilePatch = { fullName: 'نورة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' };
const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

test("the venue's page offers «احجز زيارة معاينة», which opens the visit's slots", async () => {
  setMockParams({ id: ids.venue });
  await renderWithProviders(<BusinessPage />);
  expect(await screen.findByText(ar.visit.title)).toBeTruthy();
  expect(screen.getByText(fill(ar.visit.hint, { place: ar.venue.place.hall }))).toBeTruthy();
  await press(ar.visit.book);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/book/[serviceId]', params: { serviceId: ids.venueVisit, businessId: ids.venue } });
});

test('no visit button where the venue takes no visits (or the database has none yet)', async () => {
  const backend = newBackend();
  const original = backend.getBusiness.bind(backend);
  jest.spyOn(backend, 'getBusiness').mockImplementation(async (id) => ({ ...(await original(id)), siteVisits: [] }));
  setMockParams({ id: ids.venue });
  await renderWithProviders(<BusinessPage />, { backend });
  await screen.findByText(ar.venue.sessions);
  expect(screen.queryByText(ar.visit.title)).toBeNull();
  expect(screen.queryByRole('button', { name: ar.visit.book })).toBeNull();
});

test('a visit with two halls offering it: one button per hall', async () => {
  const backend = newBackend();
  const original = backend.getBusiness.bind(backend);
  jest.spyOn(backend, 'getBusiness').mockImplementation(async (id) => {
    const b = await original(id);
    const men = b.siteVisits![0];
    return { ...b, siteVisits: [men, { ...men, id: 'women-visit', sectionId: ids.venueWomen, gender: 'female' }] };
  });
  setMockParams({ id: ids.venue });
  await renderWithProviders(<BusinessPage />, { backend });
  await fireEvent.press(await screen.findByRole('button', { name: fill(ar.visit.bookIn, { section: ar.venue.section.female }) }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/book/[serviceId]', params: { serviceId: 'women-visit', businessId: ids.venue } });
  expect(screen.getByRole('button', { name: fill(ar.visit.bookIn, { section: ar.venue.section.male }) })).toBeTruthy();
});

test('booking a visit: a day and a time (no who or staff step), then «زيارة مجانية» and confirm', async () => {
  const backend = newBackend();
  const create = jest.spyOn(backend, 'createBooking');
  setMockParams({ serviceId: ids.venueVisit, businessId: ids.venue });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: true, profile: WOMAN });
  // a woman books the men's hall's visit: no section question, no "who", no staff
  expect(await screen.findByText(ar.booking.steps.time)).toBeTruthy();
  expect(screen.queryByText(ar.booking.steps.who)).toBeNull();
  await press(ar.booking.today);
  await fireEvent.press(await screen.findByRole('button', { name: '٤:٠٠ م' }));
  await press(ar.booking.continue);
  expect(await screen.findByText(ar.booking.steps.confirm)).toBeTruthy();
  expect(screen.getByText(ar.visit.title)).toBeTruthy();
  expect(screen.getByText(ar.visit.free)).toBeTruthy();
  expect(screen.queryByText(ar.booking.summary.staff)).toBeNull();
  expect(screen.queryByText(ar.booking.payAtBusiness)).toBeNull();
  expect(screen.queryByText(/إلغاء مجاني حتى/)).toBeNull(); // the venue's session cancel window is not a visit's
  await press(ar.booking.confirm);
  expect(await screen.findByText(ar.booking.doneTitle)).toBeTruthy();
  expect(create).toHaveBeenCalledWith({ serviceId: ids.venueVisit, start: '2026-11-22T13:00:00.000Z' });
  expect((await backend.myBookings(true))[0]).toMatchObject({ siteVisit: true, price: 0 });
});

test('the visit is in My bookings as «زيارة معاينة · {{venue}}»; its page says it is free and cancels it', async () => {
  const backend = newBackend();
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile(WOMAN);
  const [slot] = await backend.slotsOnDate({ serviceId: ids.venueVisit, day: '2026-11-23', gender: 'female' });
  const id = await backend.createBooking({ serviceId: ids.venueVisit, start: slot.start });
  await renderWithProviders(<MyBookings />, { backend });
  const title = fill(ar.visit.cardTitle, { venue: 'قاعة الريان للاحتفالات' });
  expect(await screen.findByText(title)).toBeTruthy();
  expect(screen.queryByText('زيارة معاينة')).toBeNull(); // the title says it; no service line under it
  await fireEvent.press(screen.getByText(title));
  expect(mockRouter.push).toHaveBeenCalledWith(`/booking/${id}`);

  setMockParams({ id });
  await renderWithProviders(<BookingDetail />, { backend });
  expect(await screen.findByText(ar.visit.free)).toBeTruthy();
  expect(screen.getByText(ar.visit.title)).toBeTruthy();
  expect(screen.queryByText(ar.bookings.payAtBusiness)).toBeNull();
  await press(ar.bookings.cancel);
  // tomorrow's visit is inside the venue's 48 free-cancel hours, yet cancelling a free visit is never late
  expect(screen.queryByText(/إلغاء متأخر/)).toBeNull();
  await fireEvent.press(await screen.findByRole('button', { name: ar.bookings.cancelConfirm }));
  await waitFor(async () => expect((await backend.myBookings(false))[0]).toMatchObject({ id, status: 'cancelled_by_customer', lateCancel: false }));
});
