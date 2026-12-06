import { screen, waitFor, fireEvent } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { getDraft, setDraft } from '@/state/draft';
import { useMyWaiting } from '@/state/queries';
import { mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';
import { fullDays } from '@/test/waitingDays';

import { WaitingLink } from './WaitingLink';

// Plan 57: where "a time opened" (the push, a waiting card) leads: the booking flow, with the day's choices in the draft.
const { ids } = SEED;
const SERVICE = ids.barberHaircut;
const BUSINESS = ids.barber;
const DAY = '2026-11-23';
const Q = { serviceId: SERVICE, gender: 'male' as const, day: DAY };
const BOOK = `/book/${SERVICE}?businessId=${BUSINESS}&step=confirm`;

async function setup(o: { signedIn?: boolean; gate?: boolean; ask?: (b: ReturnType<typeof createDemoBackend>) => Promise<string>; id?: string } = {}) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([DAY]) });
  if (o.gate === false) Object.assign(backend, { capabilities: { ...backend.capabilities, waiting: false } });
  let id = o.id ?? 'nothing';
  if (o.ask) {
    await backend.verifyCode('+966500000001', '123456');
    await backend.updateProfile({ fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' });
    id = await o.ask(backend);
  }
  const mine = jest.spyOn(backend, 'myWaiting');
  setMockParams({ id });
  await renderWithProviders(<WaitingLink />, { backend, signedIn: o.signedIn ?? true });
  return { backend, mine, id };
}

beforeEach(() => jest.restoreAllMocks());

test('a request found: the draft takes its day, staff member, place and who, with no slot, and the flow replaces this page', async () => {
  setDraft(SERVICE, { slot: { start: '2026-11-22T06:30:00.000Z', end: '2026-11-22T07:00:00.000Z', staffIds: [ids.barberStaff1] }, staffId: 'any', day: '2026-11-22' });
  await setup({ ask: (b) => b.waitForDay({ ...Q, staffId: ids.barberStaff2, forSelf: true }) });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(BOOK));
  expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  expect(getDraft(SERVICE)).toMatchObject({ day: DAY, slot: null, staffId: ids.barberStaff2, where: 'shop', who: 'me' });
});

test('a request for a guest keeps the guest details, the pet and the address the draft already holds', async () => {
  setDraft(SERVICE, { guest: { name: 'سالم', gender: 'male', phone: '0551234567' }, petId: 'pet-1', home: { lat: 1, lng: 2, address: 'شارع ١' } });
  await setup({ ask: (b) => b.waitForDay({ ...Q, forSelf: false }) });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(BOOK));
  expect(getDraft(SERVICE)).toMatchObject({ who: 'guest', day: DAY, staffId: 'any', petId: 'pet-1',
    guest: { name: 'سالم', gender: 'male', phone: '0551234567' }, home: { lat: 1, lng: 2, address: 'شارع ١' } });
});

test('a guest of the other gender in the draft is someone else: their details go', async () => {
  setDraft(SERVICE, { guest: { name: 'ليلى', gender: 'female', phone: '0551234567' } });
  await setup({ ask: (b) => b.waitForDay({ ...Q, forSelf: false }) });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(BOOK));
  expect(getDraft(SERVICE).guest).toEqual({ name: '', gender: 'male', phone: '' });
});

test('a request for the customer leaves a guest in the draft alone', async () => {
  setDraft(SERVICE, { guest: { name: 'ليلى', gender: 'female', phone: '0551234567' } });
  await setup({ ask: (b) => b.waitForDay({ ...Q, forSelf: true }) });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(BOOK));
  expect(getDraft(SERVICE)).toMatchObject({ who: 'me', guest: { name: 'ليلى', gender: 'female', phone: '0551234567' } });
});

test('a refresh that fails does not keep the page loading: the request as last known opens', async () => {
  const known = { id: 'w-1', businessId: BUSINESS, businessNameAr: 'أ', businessNameEn: '', serviceId: SERVICE, serviceNameAr: 'ب', serviceNameEn: '',
    staffId: null, staffName: null, day: DAY, gender: 'male' as const, atHome: false, forSelf: true, told: true };
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([DAY]) });
  const mine = jest.spyOn(backend, 'myWaiting').mockResolvedValueOnce([known]).mockRejectedValue(new AppError('network'));
  setMockParams({ id: 'w-1' });
  // My bookings has loaded the requests; the page it opens loads them again.
  function FromMyBookings() {
    const [open, setOpen] = useState(false);
    const loaded = useMyWaiting(true).data?.length === 1;
    return open ? <WaitingLink /> : loaded ? <Text onPress={() => setOpen(true)}>open</Text> : null;
  }
  await renderWithProviders(<FromMyBookings />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByText('open'));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(BOOK));
  expect(mine).toHaveBeenCalledTimes(2);
});

test('a guest without details yet gets the gender the request was made for', async () => {
  await setup({ ask: (b) => b.waitForDay({ ...Q, forSelf: false }) });
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  expect(getDraft(SERVICE).guest).toEqual({ name: '', gender: 'male', phone: '' });
});

test('not found (stopped, over or booked): a short page with a button to My bookings', async () => {
  await setup({ id: '33000000-0000-4000-8000-000000000099' });
  expect(await screen.findByText(ar.waiting.notFound)).toBeTruthy();
  expect(mockRouter.replace).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: ar.tabs.bookings }));
  expect(mockRouter.replace).toHaveBeenCalledWith('/bookings');
  expect(getDraft(SERVICE).day).toBeNull();
});

test('signed out: the sign-in prompt, which comes back to this page', async () => {
  const { mine } = await setup({ signedIn: false, id: 'w-1' });
  expect(await screen.findByText(ar.bookings.signInPrompt)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.bookings.signIn }));
  expect(mockRouter.push).toHaveBeenCalledWith(`/(auth)/sign-in?returnTo=${encodeURIComponent('/waiting/w-1')}`);
  expect(mine).not.toHaveBeenCalled();
});

test('with the gate off it is the short page, and nothing is asked', async () => {
  const { mine } = await setup({ gate: false, id: 'w-1' });
  expect(await screen.findByText(ar.waiting.notFound)).toBeTruthy();
  expect(mine).not.toHaveBeenCalled();
});
