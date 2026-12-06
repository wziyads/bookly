import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { AppError } from '@/lib/errors';
import { getDraft, setDraft } from '@/state/draft';
import { mockRouter, renderWithProviders, setMockParams, TEST_NOW } from '@/test/render';
import { fullDays } from '@/test/waitingDays';

import { BookingFlow } from './BookingFlow';

// Plan 57: under "no times on this day" a full day can be waited for.
let mockPush: { state: string; enable: jest.Mock };
jest.mock('@/state/PushProvider', () => ({ ...jest.requireActual('@/state/PushProvider'), usePush: () => mockPush }));

const { ids } = SEED;
const SERVICE = ids.barberHaircut;
const BUSINESS = ids.barber;
const DAY = '2026-11-23'; // every start taken by someone else's bookings
const RETURN_TO = `/book/${SERVICE}?businessId=${BUSINESS}&step=confirm`;

async function renderTime(o: { signedIn?: boolean; lang?: 'en'; gate?: boolean; before?: (b: ReturnType<typeof createDemoBackend>) => Promise<void> } = {}) {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([DAY]) });
  if (o.gate === false) Object.assign(backend, { capabilities: { ...backend.capabilities, waiting: false } });
  if (o.before) { await backend.verifyCode('+966500000001', '123456'); await backend.updateProfile({ fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z' }); await o.before(backend); }
  const spies = {
    dayIsFull: jest.spyOn(backend, 'dayIsFull'), wait: jest.spyOn(backend, 'waitForDay'), mine: jest.spyOn(backend, 'myWaiting'),
    stop: jest.spyOn(backend, 'stopWaiting'), slots: jest.spyOn(backend, 'slotsOnDate'),
  };
  setDraft(SERVICE, { who: 'me', staffId: 'any', day: DAY });
  setMockParams({ serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: o.signedIn ?? true, lang: o.lang });
  return { backend, ...spies };
}

beforeEach(() => {
  jest.restoreAllMocks();
  mockPush = { state: 'on', enable: jest.fn(async () => {}) };
});

test('a full day offers to tell, and says that the time goes to whoever books first', async () => {
  const { dayIsFull } = await renderTime();
  expect(await screen.findByText(ar.booking.noSlotsTitle)).toBeTruthy();
  expect(await screen.findByRole('button', { name: ar.waiting.button })).toBeTruthy();
  expect(screen.getByText(ar.waiting.hint)).toBeTruthy();
  expect(dayIsFull).toHaveBeenCalledWith({ serviceId: SERVICE, gender: 'male', day: DAY });
});

test('the tap saves the request, then shows that it will tell, with a stop button', async () => {
  const { wait } = await renderTime();
  await fireEvent.press(await screen.findByRole('button', { name: ar.waiting.button }));
  expect(await screen.findByText(ar.waiting.asked)).toBeTruthy();
  expect(wait).toHaveBeenCalledWith({ serviceId: SERVICE, gender: 'male', day: DAY, forSelf: true });
  expect(screen.queryByRole('button', { name: ar.waiting.button })).toBeNull();
  expect(screen.getByRole('button', { name: ar.waiting.stop })).toBeTruthy();
  expect(mockPush.enable).not.toHaveBeenCalled(); // notifications are on already
  expect(screen.queryByText(ar.waiting.notifOff)).toBeNull();
});

test('with notifications off the app asks for them after the request was saved; if they stay off, a line says where to look', async () => {
  mockPush = { state: 'off', enable: jest.fn(async () => { mockPush.state = 'no_device'; }) };
  const { backend } = await renderTime();
  const saved = jest.spyOn(backend, 'waitForDay');
  await fireEvent.press(await screen.findByRole('button', { name: ar.waiting.button }));
  expect(await screen.findByText(ar.waiting.notifOff)).toBeTruthy();
  expect(mockPush.enable).toHaveBeenCalledTimes(1);
  expect(saved.mock.invocationCallOrder[0]).toBeLessThan(mockPush.enable.mock.invocationCallOrder[0]);
  expect(screen.queryByRole('button', { name: ar.notify.openSettings })).toBeNull();
});

test('refused notifications also offer the settings', async () => {
  const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  mockPush = { state: 'off', enable: jest.fn(async () => { mockPush.state = 'denied'; }) };
  await renderTime();
  await fireEvent.press(await screen.findByRole('button', { name: ar.waiting.button }));
  await fireEvent.press(await screen.findByRole('button', { name: ar.notify.openSettings }));
  expect(open).toHaveBeenCalled();
  expect(screen.getByText(ar.waiting.notifOff)).toBeTruthy();
});

test('coming back to the day shows that the customer is waiting, and stopping gives the button back', async () => {
  const { stop } = await renderTime({ before: async (b) => { await b.waitForDay({ serviceId: SERVICE, gender: 'male', day: DAY, forSelf: true }); } });
  expect(await screen.findByText(ar.waiting.asked)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.waiting.button })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: ar.waiting.stop }));
  expect(await screen.findByRole('button', { name: ar.waiting.button })).toBeTruthy();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(ar.waiting.asked)).toBeNull();
});

test('back with notifications off (refused before the app was last started): it says so and offers to turn them on', async () => {
  mockPush = { state: 'off', enable: jest.fn(async () => {}) };
  await renderTime({ before: async (b) => { await b.waitForDay({ serviceId: SERVICE, gender: 'male', day: DAY, forSelf: true }); } });
  expect(await screen.findByText(ar.waiting.notifOff)).toBeTruthy();
  expect(mockPush.enable).not.toHaveBeenCalled(); // only from a tap
  await fireEvent.press(screen.getByRole('button', { name: ar.notify.enable }));
  expect(mockPush.enable).toHaveBeenCalledTimes(1);
});

test('a request for someone else is not the customer\'s own: the guest has the button on their own day', async () => {
  await renderTime({ before: async (b) => { await b.waitForDay({ serviceId: SERVICE, gender: 'male', day: DAY, forSelf: false }); } });
  expect(await screen.findByRole('button', { name: ar.waiting.button })).toBeTruthy();
});

test('signed out: the tap sends to sign-in and back to the booking, with the draft kept, and asks nothing', async () => {
  const { wait } = await renderTime({ signedIn: false });
  await fireEvent.press(await screen.findByRole('button', { name: ar.waiting.button }));
  expect(mockRouter.push).toHaveBeenCalledWith(`/(auth)/sign-in?returnTo=${encodeURIComponent(RETURN_TO)}`);
  expect(wait).not.toHaveBeenCalled();
  expect(getDraft(SERVICE).day).toBe(DAY);
});

test('a failed answer: nothing, and no error (it is an extra)', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([DAY]) });
  jest.spyOn(backend, 'dayIsFull').mockRejectedValue(new AppError('network'));
  setDraft(SERVICE, { who: 'me', staffId: 'any', day: DAY });
  setMockParams({ serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: true });
  expect(await screen.findByText(ar.booking.noSlotsTitle)).toBeTruthy();
  await waitFor(() => expect(backend.dayIsFull).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: ar.waiting.button })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a day that is not full has no button', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: await fullDays([DAY]) });
  jest.spyOn(backend, 'dayIsFull').mockResolvedValue(false);
  setDraft(SERVICE, { who: 'me', staffId: 'any', day: DAY });
  setMockParams({ serviceId: SERVICE, businessId: BUSINESS, step: 'confirm' });
  await renderWithProviders(<BookingFlow />, { backend, signedIn: true });
  expect(await screen.findByText(ar.booking.noSlotsTitle)).toBeTruthy();
  await waitFor(() => expect(backend.dayIsFull).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: ar.waiting.button })).toBeNull();
  expect(screen.queryByText(ar.waiting.hint)).toBeNull();
});

test('times that opened meanwhile: the times load again and nothing is said', async () => {
  const { wait, slots } = await renderTime();
  wait.mockRejectedValue(new AppError('times_open'));
  await screen.findByRole('button', { name: ar.waiting.button });
  const before = slots.mock.calls.length;
  await fireEvent.press(screen.getByRole('button', { name: ar.waiting.button }));
  await waitFor(() => expect(slots.mock.calls.length).toBeGreaterThan(before));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('other refusals are said through the error line', async () => {
  const { wait } = await renderTime();
  wait.mockRejectedValue(new AppError('too_many_waiting'));
  await fireEvent.press(await screen.findByRole('button', { name: ar.waiting.button }));
  expect(await screen.findByText(ar.errors.too_many_waiting)).toBeTruthy();
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.getByRole('button', { name: ar.waiting.button })).toBeTruthy();
});

test('with the gate off nothing is asked and nothing shows', async () => {
  const { dayIsFull, wait, mine, stop } = await renderTime({ gate: false });
  expect(await screen.findByText(ar.booking.noSlotsTitle)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.waiting.button })).toBeNull();
  expect(screen.queryByText(ar.waiting.hint)).toBeNull();
  for (const spy of [dayIsFull, wait, mine, stop]) expect(spy).not.toHaveBeenCalled();
});

test('in English', async () => {
  await renderTime({ lang: 'en' });
  expect(await screen.findByRole('button', { name: en.waiting.button })).toBeTruthy();
  expect(screen.getByText(en.waiting.hint)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: en.waiting.button }));
  expect(await screen.findByText(en.waiting.asked)).toBeTruthy();
  expect(screen.getByRole('button', { name: en.waiting.stop })).toBeTruthy();
});
