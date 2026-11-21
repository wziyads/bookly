import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { formatSar } from '@/lib/money';
import { renderAsStaff, renderInBusiness } from '@/test/biz';
import { mockRouter } from '@/test/render';

import { BizGate } from '../BizGate';
import { Calendar } from './Calendar';

const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;
const cards = () => screen.getAllByTestId(/^booking-/).map((c) => c.props.testID.slice('booking-'.length));
const completedLine = (count: string, total: number) =>
  ar.bizCal.completedToday.replace('{{count}}', count).replace('{{total}}', formatSar(total, 'ar'));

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
  expect(within(today).getByText(ar.bizCal.bookingsCount.replace('{{count}}', '٤'))).toBeTruthy();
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
