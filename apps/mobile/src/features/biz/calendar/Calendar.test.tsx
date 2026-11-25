import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { formatSar } from '@/lib/money';
import { businessSetup, demoOwner, ownerWithStatus, DEMO_USER, renderAsStaff, renderInBusiness } from '@/test/biz';
import { createDemoBackend } from '@/data/demo/demoBackend';
import { mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';

import { BizGate } from '../BizGate';
import { Calendar } from './Calendar';
import { separateNumbers } from '@/lib/separator';

const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;
const cards = () => screen.getAllByTestId(/^booking-/).map((c) => c.props.testID.slice('booking-'.length));
const completedLine = (count: string, total: number) =>
  separateNumbers(ar.bizCal.completedToday.replace('{{count}}', count).replace('{{total}}', formatSar(total, 'ar')), 'ar');

test('the day view lists the day\'s bookings in time order with the completed total', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  const expected = (await backend.biz.bookings(businessId, ...RANGE)).map((b) => b.id);
  expect(expected).toHaveLength(4);
  expect(cards()).toEqual(expected);
  expect(screen.getByText(completedLine('١', 30))).toBeTruthy();
  expect(screen.getAllByText(ar.bizCal.walkInBadge)).toHaveLength(1);
});

test('the staff filter shows one team member\'s bookings', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  const staff = await backend.biz.listStaff(businessId);
  const theirs = (await backend.biz.bookings(businessId, ...RANGE, { staffId: staff[1].id })).map((b) => b.id);
  expect(theirs).toHaveLength(2);
  await fireEvent.press(screen.getByRole('button', { name: staff[1].name }));
  await waitFor(() => expect(cards()).toEqual(theirs));
});

test('the week view counts each day, and a day opens the day view', async () => {
  await renderInBusiness(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizCal.week }));
  const today = await screen.findByTestId('week-2026-11-22');
  expect(within(today).getByText(ar.bizCal.bookings.few.replace('{{n}}', '٤'))).toBeTruthy();
  await fireEvent.press(today);
  expect((await screen.findAllByTestId(/^booking-/)).length).toBe(4);
  expect(screen.getByRole('radio', { name: ar.bizCal.day }).props.accessibilityState.selected).toBe(true);
});

test('a booking opens its detail screen for that day', async () => {
  await renderInBusiness(<BizGate><Calendar /></BizGate>);
  const [first] = await screen.findAllByTestId(/^booking-/);
  await fireEvent.press(first);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/biz/booking/[id]', params: { id: first.props.testID.slice(8), day: '2026-11-22' } });
});

test('needs attention lists bookings left uncovered by time off', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  const upcoming = (await backend.biz.bookings(businessId, ...RANGE)).find((b) => b.status === 'confirmed' && b.source === 'app')!;
  await backend.biz.addTimeOff(businessId, { staffId: upcoming.staffId, startsAt: upcoming.start, endsAt: upcoming.end, reason: '' });
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.attention }));
  await waitFor(() => expect(cards()).toEqual([upcoming.id]));
});

test('a team member sees only their own bookings, with no staff filter and no income', async () => {
  const { staffName } = await renderAsStaff(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  expect(cards()).toHaveLength(2);
  expect(screen.queryByRole('button', { name: ar.bizCal.all })).toBeNull();
  expect(screen.queryByRole('button', { name: staffName })).toBeNull();
  expect(screen.queryByText(/المكتملة/)).toBeNull();
});

test('day chips start at today; earlier days are one tap away', async () => {
  await renderInBusiness(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  const chips = screen.getAllByTestId(/^day-/).map((c) => c.props.testID);
  expect(chips[0]).toBe('day-2026-11-22');
  expect(chips).not.toContain('day-2026-11-15');
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.earlier }));
  const past = screen.getAllByTestId(/^day-/).map((c) => c.props.testID);
  expect(past[0]).toBe('day-2026-11-15');
  expect(past[past.length - 1]).toBe('day-2026-11-22');
  expect(screen.getByRole('button', { name: ar.bizCal.later })).toBeTruthy();
});

test('one booking on a day reads in the singular', async () => {
  const { backend, businessId } = await renderInBusiness(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  const [svc] = await backend.biz.listServices(businessId);
  const [m] = await backend.biz.listStaff(businessId);
  await backend.biz.addWalkIn({ serviceId: svc.id, staffId: m.id, start: '2026-11-23T08:00:00Z' });
  await fireEvent.press(screen.getByRole('radio', { name: ar.bizCal.week }));
  const tomorrow = await screen.findByTestId('week-2026-11-23');
  expect(within(tomorrow).getByText(ar.bizCal.bookings.one)).toBeTruthy();
});

test('needs attention reaches past 31 days, across the whole booking window', async () => {
  const { backend, businessId, render } = await businessSetup();
  const real = backend.biz.bookings.bind(backend.biz);
  const [sample] = await backend.biz.bookings(businessId, ...RANGE);
  const far = { ...sample, id: 'far-away', start: '2027-01-01T07:00:00.000Z', end: '2027-01-01T07:30:00.000Z', busyUntil: '2027-01-01T07:30:00.000Z', status: 'confirmed' as const, source: 'app' as const, conflict: true };
  jest.spyOn(backend.biz, 'bookings').mockImplementation(async (id, from, to, opts) => {
    const rows = await real(id, from, to, opts);
    return Date.parse(far.start) >= Date.parse(from) && Date.parse(far.start) < Date.parse(to) ? [...rows, far] : rows;
  });
  await render(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  await fireEvent.press(screen.getByRole('button', { name: ar.bizCal.attention }));
  expect(await screen.findByTestId('booking-far-away')).toBeTruthy();
});

test('day chips reach the end of the booking window', async () => {
  const { backend, businessId, render } = await businessSetup();
  await backend.biz.updateSettings(businessId, { maxDaysAhead: 90 });
  await render(<BizGate><Calendar /></BizGate>);
  await screen.findAllByTestId(/^booking-/);
  expect(screen.getByTestId('day-2027-02-20')).toBeTruthy();
});

// Plan 18: the business list says which calendar to show, so it no longer waits on the settings (offline, they may never come).
test("an ordinary business's calendar does not wait on the settings", async () => {
  const { backend, render } = await businessSetup();
  jest.spyOn(backend.biz, 'getSettings').mockImplementation(() => new Promise(() => {}));
  await render(<BizGate><Calendar /></BizGate>);
  expect((await screen.findAllByTestId(/^booking-/)).length).toBe(4);
});

test('when the business list cannot say what the business is, the settings decide; failing, an error with a retry', async () => {
  const { backend, render } = await businessSetup();
  const list = await backend.biz.myBusinesses();
  jest.spyOn(backend.biz, 'myBusinesses').mockResolvedValue(list.map((b) => ({ ...b, categorySlug: null })));
  const settings = jest.spyOn(backend.biz, 'getSettings').mockRejectedValueOnce(new AppError('network'));
  await render(<BizGate><Calendar /></BizGate>);
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.queryAllByTestId(/^booking-/)).toHaveLength(0);
  await fireEvent.press(screen.getByText(ar.common.retry));
  expect((await screen.findAllByTestId(/^booking-/)).length).toBe(4);
  expect(settings.mock.calls.length).toBeGreaterThanOrEqual(2);
});

test('the business list carries each business category', async () => {
  const { backend, businessId } = await businessSetup();
  expect((await backend.biz.myBusinesses()).find((b) => b.id === businessId)).toMatchObject({ categorySlug: 'barber' });
});

test('a rejected owner on the calendar can resubmit; staff cannot', async () => {
  const { backend, businessId } = await ownerWithStatus('rejected');
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><Calendar /></BizGate>, { backend });
  expect(await screen.findByRole('button', { name: ar.biz.resubmit })).toBeTruthy();
});

test('a rejected business shows staff no resubmit button on the calendar', async () => {
  const { businessId, storage } = await demoOwner();
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  const biz = raw.biz.businesses.find((b: { id: string }) => b.id === businessId);
  biz.status = 'rejected'; biz.statusNote = 'x'; biz.ownerId = '00000000-0000-4000-8000-0000000000aa';
  raw.biz.staff.filter((s: { businessId: string }) => s.businessId === businessId)[1].profileId = DEMO_USER;
  await storage.setItem('demo-state', JSON.stringify(raw));
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><Calendar /></BizGate>, { backend });
  expect(await screen.findByText(ar.biz.rejected)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.biz.resubmit })).toBeNull();
  // the admin's reason is the owner's (Plan 32)
  expect(screen.queryByText(ar.biz.reason.replace('{{note}}', 'x'))).toBeNull();
});
