import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { demoOwner, DEMO_USER } from '@/test/biz';
import { mockRouter, renderWithProviders, setMockParams } from '@/test/render';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BizGate } from '../BizGate';
import { BizBookingDetail } from './BizBookingDetail';

const RANGE = ['2026-11-21T21:00:00.000Z', '2026-11-22T21:00:00.000Z'] as const;
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

async function openDetail(pick: 'upcoming' | 'completed') {
  const { backend, businessId } = await demoOwner();
  const today = await backend.biz.bookings(businessId, ...RANGE);
  const booking = pick === 'completed'
    ? today.find((b) => b.status === 'completed')!
    : today.find((b) => b.status === 'confirmed' && b.source === 'app' && Date.parse(b.start) > Date.parse('2026-11-22T06:00:00Z'))!;
  setMockParams({ id: booking.id, day: '2026-11-22' });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  await screen.findByText(booking.serviceNameAr);
  const status = async () => (await backend.biz.bookings(businessId, ...RANGE, { includeCancelled: true })).find((b) => b.id === booking.id)!.status;
  return { backend, booking, status };
}

test('an upcoming booking can be cancelled after confirming', async () => {
  const { status } = await openDetail('upcoming');
  expect(screen.queryByRole('button', { name: ar.bizCal.markCompleted })).toBeNull();
  await press(ar.bizCal.cancel);
  expect(screen.getByText(ar.bizCal.cancelBody)).toBeTruthy();
  await press(ar.bizCal.cancelConfirm);
  await waitFor(async () => expect(await status()).toBe('cancelled_by_business'));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
});

test('a completed booking can be changed to no-show', async () => {
  const { status } = await openDetail('completed');
  await press(ar.bizCal.toNoShow);
  await waitFor(async () => expect(await status()).toBe('no_show'));
  expect(await screen.findByRole('button', { name: ar.bizCal.toCompleted })).toBeTruthy();
});

test('the customer\'s full name, phone and a call button are shown to the owner', async () => {
  const { booking } = await openDetail('upcoming');
  expect(screen.getByText(booking.personName!)).toBeTruthy();
  expect(screen.getByText(booking.personPhone!)).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.bizCal.call })).toBeTruthy();
});

// Plan 18: a booking that has ended is completed or a no-show, never cancelled (the server refuses it: too_late).
test('a booking that has ended is not offered for cancellation; marking it still is', async () => {
  const { backend, businessId, storage } = await demoOwner();
  const today = await backend.biz.bookings(businessId, ...RANGE);
  const booking = today.find((b) => b.status === 'confirmed' && b.source === 'app')!;
  const after = new Date(Date.parse(booking.end) + 60_000);
  const at = createDemoBackend({ now: () => after, storage });
  setMockParams({ id: booking.id, day: '2026-11-22' });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend: at, now: () => after });
  await screen.findByText(booking.serviceNameAr);
  expect(screen.queryByRole('button', { name: ar.bizCal.cancel })).toBeNull();
  expect(screen.getByRole('button', { name: ar.bizCal.markCompleted })).toBeTruthy();
  await expect(at.biz.setStatus(booking.id, 'cancelled_by_business')).rejects.toMatchObject({ code: 'too_late' });
  // under way it still can be
  const during = createDemoBackend({ now: () => new Date(Date.parse(booking.start) + 60_000), storage });
  await during.biz.setStatus(booking.id, 'cancelled_by_business');
});

test('a walk-in that has ended can still be cancelled: no customer is told of it (review I2)', async () => {
  const { backend, businessId, storage } = await demoOwner();
  const today = await backend.biz.bookings(businessId, ...RANGE);
  const booking = today.find((b) => b.status === 'confirmed' && b.source === 'app')!;
  const raw = JSON.parse((await storage.getItem('demo-state'))!);
  raw.biz.bookings.find((k: { id: string }) => k.id === booking.id).source = 'walk_in';
  await storage.setItem('demo-state', JSON.stringify(raw));
  const after = new Date(Date.parse(booking.end) + 60_000);
  const at = createDemoBackend({ now: () => after, storage });
  setMockParams({ id: booking.id, day: '2026-11-22' });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend: at, now: () => after });
  await screen.findByText(booking.serviceNameAr);
  expect(screen.getByRole('button', { name: ar.bizCal.cancel })).toBeTruthy();
  await at.biz.setStatus(booking.id, 'cancelled_by_business');
});

test('a cancellation the server finds too late says so in words for a cancellation', async () => {
  const { backend } = await openDetail('upcoming');
  jest.spyOn(backend.biz, 'setStatus').mockRejectedValueOnce(new AppError('too_late'));
  await press(ar.bizCal.cancel);
  await press(ar.bizCal.cancelConfirm);
  expect(await screen.findByText(ar.bizCal.cancelTooLate)).toBeTruthy();
});

// The customer was warned their cancellation is recorded as late; the owner now sees it, as on a venue booking.
test('a booking the customer cancelled late says so; a business cancellation does not', async () => {
  const { backend, businessId } = await demoOwner();
  const booking = (await backend.biz.bookings(businessId, ...RANGE)).find((b) => b.status === 'confirmed' && b.source === 'app')!;
  const read = backend.biz.bookings.bind(backend.biz);
  let late = { status: 'cancelled_by_customer' as const, lateCancel: true };
  jest.spyOn(backend.biz, 'bookings').mockImplementation(async (...args) =>
    (await read(...args)).map((b) => (b.id === booking.id ? { ...b, ...late } : b)));
  setMockParams({ id: booking.id, day: '2026-11-22' });
  await AsyncStorage.setItem('mode', JSON.stringify({ userId: DEMO_USER, businessId }));
  const view = await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  expect(await screen.findByText(ar.bizCal.lateCancel)).toBeTruthy();
  view.unmount();
  late = { status: 'cancelled_by_business' as never, lateCancel: true };
  await renderWithProviders(<BizGate><BizBookingDetail /></BizGate>, { backend });
  await screen.findByText(booking.serviceNameAr);
  expect(screen.queryByText(ar.bizCal.lateCancel)).toBeNull();
});
