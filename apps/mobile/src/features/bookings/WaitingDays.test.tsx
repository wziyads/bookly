import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { dualDate } from '@/lib/dates';
import { AppError } from '@/lib/errors';
import { qk } from '@/state/queries';
import { mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';
import { fullDays } from '@/test/waitingDays';

import { MyBookings } from './MyBookings';

// Plan 57: the days the customer waits for, above the upcoming bookings.
const { ids } = SEED;
const Q = { serviceId: ids.barberHaircut, gender: 'male' as const };
const D1 = '2026-11-23';
const D2 = '2026-11-25';
const profile = { fullName: 'تجربة', gender: 'male' as const, consentedAt: '2026-11-01T00:00:00Z' };

async function setup(o: { mine?: boolean; gate?: boolean; lang?: 'en'; asked?: boolean } = {}) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([D1, D2], o.mine ? 'mine' : 'someone-else') });
  if (o.gate === false) Object.assign(backend, { capabilities: { ...backend.capabilities, waiting: false } });
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile(profile);
  const ids2: string[] = [];
  if (o.asked !== false) {
    ids2.push(await backend.waitForDay({ ...Q, day: D2, forSelf: true }));
    ids2.push(await backend.waitForDay({ ...Q, day: D1, staffId: ids.barberStaff2, forSelf: true }));
  }
  const mine = jest.spyOn(backend, 'myWaiting');
  const stop = jest.spyOn(backend, 'stopWaiting');
  const { backend: _b, ...r } = await renderWithProviders(<MyBookings />, { backend, signedIn: true, profile, lang: o.lang });
  return { backend, mine, stop, ids: ids2, ...r };
}

beforeEach(() => jest.restoreAllMocks());

test('a heading and a card for each day: business, service, staff member when chosen, the day, and "waiting"; the soonest first', async () => {
  await setup();
  expect(await screen.findByText(ar.waiting.heading)).toBeTruthy();
  const days = [dualDate(D1, 'ar', true), dualDate(D2, 'ar', true)];
  for (const d of days) expect(screen.getByText(d)).toBeTruthy();
  expect(screen.getAllByText('صالون الأناقة للرجال').length).toBe(2);
  expect(screen.getAllByText('قص شعر').length).toBe(2);
  expect(screen.getByText('محمد الحربي')).toBeTruthy(); // only the one with a chosen staff member names one
  expect(screen.getAllByText(ar.waiting.waiting).length).toBe(2);
  expect(screen.queryByText(ar.waiting.opened)).toBeNull();
  const stops = screen.getAllByRole('button', { name: new RegExp(`^${ar.waiting.stop}`) }).map((b) => b.props.accessibilityLabel as string);
  expect(stops[0]).toContain(days[0]);
  expect(stops[1]).toContain(days[1]);
});

test('a card opens the day; stopping removes it and only it', async () => {
  const { ids: made, stop } = await setup();
  await fireEvent.press((await screen.findAllByRole('button', { name: new RegExp(`^${ar.waiting.stop}`) }))[0]);
  await waitFor(() => expect(screen.getAllByText(ar.waiting.waiting).length).toBe(1));
  expect(stop).toHaveBeenCalledWith(made[1]); // the soonest day (the one with a staff member)
  expect(screen.queryByText('محمد الحربي')).toBeNull();
  await fireEvent.press(screen.getByText(dualDate(D2, 'ar', true)));
  expect(mockRouter.push).toHaveBeenCalledWith(`/waiting/${made[0]}`);
});

test('a day where a time opened says so in words', async () => {
  const { backend, ids: made } = await setup({ mine: true });
  await backend.cancelBooking(`full-${D2}-${ids.barberStaff1}`);
  await backend.cancelBooking(`full-${D2}-${ids.barberStaff2}`);
  await act(async () => { await backend.myWaiting(); });
  await screen.findByText(ar.waiting.heading);
  expect(screen.getByRole('header', { name: ar.waiting.bookings })).toBeTruthy(); // the bookings below have their own heading
  await fireEvent(screen.getByTestId('bookings-list'), 'refresh');
  expect(await screen.findByText(ar.waiting.opened)).toBeTruthy();
  expect(screen.getAllByText(ar.waiting.waiting).length).toBe(1);
  expect(screen.getAllByText(ar.waiting.choose).length).toBe(1);
  await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${ar.waiting.choose}`) }));
  expect(mockRouter.push).toHaveBeenCalledWith(`/waiting/${made[0]}`);
  // Nothing is left to stop on that one; the other still has its stop button.
  expect(screen.getAllByText(ar.waiting.remove).length).toBe(1);
  expect(screen.getAllByText(ar.waiting.stop).length).toBe(1);
});

test('a stop that fails is said on its card, which stays', async () => {
  const { stop } = await setup();
  stop.mockRejectedValueOnce(new AppError('network'));
  await fireEvent.press((await screen.findAllByRole('button', { name: new RegExp(`^${ar.waiting.stop}`) }))[0]);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.getAllByRole('alert').length).toBe(1);
  expect(screen.getAllByText(ar.waiting.waiting).length).toBe(2);
});

test('they show when there is no booking at all, and not under the past list', async () => {
  await setup();
  expect(await screen.findByText(ar.waiting.heading)).toBeTruthy();
  expect(screen.getByText(ar.bookings.emptyUpcomingTitle)).toBeTruthy();
  expect(screen.queryByText(ar.waiting.bookings)).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: ar.bookings.past }));
  expect(screen.queryByText(ar.waiting.heading)).toBeNull();
});

test('no heading when there is nothing to wait for', async () => {
  await setup({ asked: false });
  expect(await screen.findByText(ar.bookings.emptyUpcomingTitle)).toBeTruthy();
  expect(screen.queryByText(ar.waiting.heading)).toBeNull();
});

test('the list never waits for them, and never fails with them', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([D1]) });
  jest.spyOn(backend, 'myWaiting').mockReturnValue(new Promise(() => {}));
  await renderWithProviders(<MyBookings />, { backend, signedIn: true, profile });
  expect(await screen.findByText(ar.bookings.emptyUpcomingTitle)).toBeTruthy();
  jest.restoreAllMocks();
  const failing = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([D1]) });
  jest.spyOn(failing, 'myWaiting').mockRejectedValue(new AppError('network'));
  await renderWithProviders(<MyBookings />, { backend: failing, signedIn: true, profile });
  expect((await screen.findAllByText(ar.bookings.emptyUpcomingTitle)).length).toBeGreaterThan(0);
  await waitFor(() => expect(failing.myWaiting).toHaveBeenCalled());
  expect(screen.queryByText(ar.errors.network)).toBeNull();
});

test('a booking change refreshes them with My bookings', async () => {
  const { queryClient, mine } = await setup();
  await screen.findByText(ar.waiting.heading);
  const before = mine.mock.calls.length;
  await act(async () => { await queryClient.invalidateQueries({ queryKey: qk.myBookings }); });
  expect(mine.mock.calls.length).toBeGreaterThan(before);
});

test('with the gate off they are not asked for and not shown', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([D1]) });
  Object.assign(backend, { capabilities: { ...backend.capabilities, waiting: false } });
  const mine = jest.spyOn(backend, 'myWaiting');
  await renderWithProviders(<MyBookings />, { backend, signedIn: true, profile });
  expect(await screen.findByText(ar.bookings.emptyUpcomingTitle)).toBeTruthy();
  expect(mine).not.toHaveBeenCalled();
  expect(screen.queryByText(ar.waiting.heading)).toBeNull();
});

test('in English', async () => {
  await setup({ lang: 'en' });
  expect(await screen.findByText(en.waiting.heading)).toBeTruthy();
  expect(screen.getAllByText(en.waiting.waiting).length).toBe(2);
  expect(screen.getAllByRole('button', { name: new RegExp(`^${en.waiting.stop}`) }).length).toBe(2);
  expect(screen.getAllByText('Haircut').length).toBe(2);
});
