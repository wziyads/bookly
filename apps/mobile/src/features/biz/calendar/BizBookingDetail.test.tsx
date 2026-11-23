import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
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
