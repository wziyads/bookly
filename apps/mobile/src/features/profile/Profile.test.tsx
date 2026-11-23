import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { SEED } from '@/data/demo/seed';
import { ar } from '@/i18n/ar';
import { en } from '@/i18n/en';
import { currentLang } from '@/i18n';
import { AppError } from '@/lib/errors';
import { qk } from '@/state/queries';
import { useBrowse } from '@/state/browse';
import { makeBooking, stubBookings } from '@/test/bookings';
import { expectNoAutocorrect, memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';
import { MyBookings } from '@/features/bookings/MyBookings';

import { Profile } from './Profile';

const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const radio = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));

async function open(opts: { signedIn?: boolean } = {}) {
  const backend = newBackend();
  const r = await renderWithProviders(<Profile />, { backend, signedIn: opts.signedIn ?? true });
  const update = jest.spyOn(backend, 'updateProfile'); // after sign-in, which saves a profile itself
  return { ...r, backend, update };
}

test('shows the name, gender and a read-only phone in Latin digits, left to right', async () => {
  await open();
  expect((await screen.findByLabelText(ar.profile.name)).props.value).toBe('تجربة');
  expect(screen.getByRole('radio', { name: ar.auth.male }).props.accessibilityState.selected).toBe(true);
  const phone = screen.getByText('+966500000001');
  expect(phone.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'ltr' })]));
  expect(screen.queryByLabelText(ar.profile.phone)).toBeNull();
});

test('the demo backend is labelled', async () => {
  await open();
  expect(await screen.findByText(ar.profile.demoMode)).toBeTruthy();
});

describe('name and gender', () => {
  test('the name is not autocorrected', async () => {
    await open();
    expectNoAutocorrect(await screen.findByLabelText(ar.profile.name));
  });

  test('saving sends the trimmed name and the gender, and says so', async () => {
    const { update } = await open();
    const field = await screen.findByLabelText(ar.profile.name);
    await fireEvent.changeText(field, '  سارة  ');
    await radio(ar.auth.female);
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
    expect(update).toHaveBeenCalledWith({ fullName: 'سارة', gender: 'female' });
  });

  test('the name is required', async () => {
    const { update } = await open();
    await fireEvent.changeText(await screen.findByLabelText(ar.profile.name), '   ');
    await press(ar.profile.save);
    expect(await screen.findByText(ar.errors.name_required)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  test('the name is at most 80 characters', async () => {
    const { update } = await open();
    await fireEvent.changeText(await screen.findByLabelText(ar.profile.name), 'ا'.repeat(81));
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.nameTooLong)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(ar.profile.name), 'ا'.repeat(80));
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
  });

  test('a failed save shows the translated error', async () => {
    const { update } = await open();
    update.mockRejectedValueOnce(new AppError('network'));
    await fireEvent.changeText(await screen.findByLabelText(ar.profile.name), 'سارة');
    await press(ar.profile.save);
    expect(await screen.findByText(ar.errors.network)).toBeTruthy();
    expect(screen.queryByText(ar.profile.saved)).toBeNull();
  });

  test('a note explains that bookings follow the gender', async () => {
    await open();
    expect(await screen.findByText(ar.profile.genderNote)).toBeTruthy();
  });

  test('saving a new gender also sets the browse gender', async () => {
    let browse: ReturnType<typeof useBrowse> | undefined;
    const Probe = () => { browse = useBrowse(); return null; };
    const backend = newBackend();
    await renderWithProviders(<><Profile /><Probe /></>, { backend, signedIn: true });
    await radio(ar.auth.female);
    await waitFor(() => expect(browse?.ready).toBe(true));
    await press(ar.profile.save);
    await screen.findByText(ar.profile.saved);
    expect(browse?.gender).toBe('female');
  });
});

describe('language', () => {
  test('English calls setLanguage and saves the locale', async () => {
    const { update } = await open();
    await fireEvent.press(await screen.findByRole('radio', { name: ar.profile.english }));
    await waitFor(() => expect(currentLang()).toBe('en'));
    expect(update).toHaveBeenCalledWith({ locale: 'en' });
    expect(await screen.findByText(en.profile.title)).toBeTruthy();
  });

  test('a failed locale save neither shows an error nor stops the language changing', async () => {
    const { update } = await open();
    update.mockRejectedValueOnce(new AppError('network'));
    await fireEvent.press(await screen.findByRole('radio', { name: ar.profile.english }));
    await waitFor(() => expect(currentLang()).toBe('en'));
    expect(screen.queryByText(en.errors.network)).toBeNull();
    expect(screen.queryByText(ar.errors.network)).toBeNull();
    expect(screen.getByRole('radio', { name: en.profile.english }).props.accessibilityState.selected).toBe(true);
  });

  test('signed out there is only the language and a sign-in button', async () => {
    const { update } = await open({ signedIn: false });
    expect(await screen.findByText(ar.profile.signInPrompt)).toBeTruthy();
    expect(screen.queryByLabelText(ar.profile.name)).toBeNull();
    expect(screen.queryByRole('button', { name: ar.profile.signOut })).toBeNull();
    await radio(ar.profile.english);
    await waitFor(() => expect(currentLang()).toBe('en'));
    expect(update).not.toHaveBeenCalled();
    await press(en.bookings.signIn);
    expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/sign-in?returnTo=%2Fprofile');
  });
});

test('saving without changing the gender leaves the browse gender alone', async () => {
  let browse: ReturnType<typeof useBrowse> | undefined;
  const Probe = () => { browse = useBrowse(); return null; };
  await renderWithProviders(<><Profile /><Probe /></>, { backend: newBackend(), signedIn: true });
  await waitFor(() => expect(browse?.ready).toBe(true));
  await fireEvent.changeText(await screen.findByLabelText(ar.profile.name), 'سارة');
  await press(ar.profile.save);
  await screen.findByText(ar.profile.saved);
  // Nothing was written as the browse choice (it falls back to the profile's own gender).
  expect(await AsyncStorage.getItem('browse')).toBeNull();
});

describe('date order', () => {
  test('Gregorian first saves the choice and the bookings list follows', async () => {
    const backend = newBackend();
    stubBookings(backend, [makeBooking()]);
    await renderWithProviders(<><Profile /><MyBookings /></>, { backend, signedIn: true });
    const update = jest.spyOn(backend, 'updateProfile');
    expect(await screen.findByText('١٢ جمادى الآخرة ١٤٤٨ هـ · ٢٢ نوفمبر ٢٠٢٦')).toBeTruthy();
    await radio(ar.profile.gregorianFirst);
    expect(await screen.findByText('٢٢ نوفمبر ٢٠٢٦ · ١٢ جمادى الآخرة ١٤٤٨ هـ')).toBeTruthy();
    expect(update).toHaveBeenCalledWith({ hijriFirst: false });
  });
});

describe('sign out', () => {
  test('asks first; keeping does nothing', async () => {
    const { backend } = await open();
    const out = jest.spyOn(backend, 'signOut');
    await fireEvent.press(await screen.findByRole('button', { name: ar.profile.signOut }));
    expect(await screen.findByText(ar.profile.signOutTitle)).toBeTruthy();
    await press(ar.profile.signOutKeep);
    await waitFor(() => expect(screen.queryByText(ar.profile.signOutTitle)).toBeNull());
    expect(out).not.toHaveBeenCalled();
  });

  test('confirming signs out', async () => {
    const { backend } = await open();
    const out = jest.spyOn(backend, 'signOut');
    await fireEvent.press(await screen.findByRole('button', { name: ar.profile.signOut }));
    await press(ar.profile.signOutConfirm);
    await waitFor(() => expect(out).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(ar.profile.signInPrompt)).toBeTruthy();
  });
});

describe('changing gender with upcoming bookings', () => {
  const READY = { fullName: 'تجربة', gender: 'male' as const, consentedAt: '2026-11-01T00:00:00Z' };

  /** A backend where the customer already has bookings: one for themself and/or one for a guest. */
  async function withBookings(opts: { self?: boolean; guest?: boolean }) {
    const backend = newBackend();
    await backend.verifyCode('+966500000001', '123456');
    await backend.updateProfile(READY);
    const slots = await backend.slotsOnDate({ serviceId: SEED.ids.barberHaircut, day: '2026-11-22', gender: 'male' });
    if (opts.self) await backend.createBooking({ serviceId: SEED.ids.barberHaircut, start: slots[0].start });
    if (opts.guest) await backend.createBooking({ serviceId: SEED.ids.barberHaircut, start: slots[4].start, guest: { name: 'علي', gender: 'male' } });
    const { queryClient } = await renderWithProviders(<Profile />, { backend, signedIn: true });
    const update = jest.spyOn(backend, 'updateProfile');
    await screen.findByLabelText(ar.profile.name);
    // Wait until the upcoming list is loaded and applied, so Save cannot race it.
    const count = (opts.self ? 1 : 0) + (opts.guest ? 1 : 0);
    await waitFor(() => {
      const state = queryClient.getQueryState(qk.myBookingsList(true));
      expect(state?.status).toBe('success');
      expect((state?.data as unknown[]).length).toBe(count);
    });
    await act(async () => {});
    return { backend, update, queryClient };
  }

  test('a self booking and a gender change ask first, with the count', async () => {
    const { update } = await withBookings({ self: true });
    await radio(ar.auth.female);
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.genderChangeTitle)).toBeTruthy();
    expect(screen.getByText(/^لديك حجز قادم واحد/)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });

  test('confirming saves the new gender', async () => {
    const { update } = await withBookings({ self: true });
    await radio(ar.auth.female);
    await press(ar.profile.save);
    await press(ar.profile.genderChangeConfirm);
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
    expect(update).toHaveBeenCalledWith({ fullName: 'تجربة', gender: 'female' });
  });

  test('keeping saves nothing and puts the choice back', async () => {
    const { update } = await withBookings({ self: true });
    await fireEvent.changeText(screen.getByLabelText(ar.profile.name), 'سارة');
    await radio(ar.auth.female);
    await press(ar.profile.save);
    await press(ar.profile.genderChangeKeep);
    await waitFor(() => expect(screen.queryByText(ar.profile.genderChangeTitle)).toBeNull());
    expect(update).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: ar.auth.male }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText(ar.profile.name).props.value).toBe('سارة');
  });

  test('confirming twice in one tick saves once', async () => {
    const { update } = await withBookings({ self: true });
    await radio(ar.auth.female);
    await press(ar.profile.save);
    const b = await screen.findByRole('button', { name: ar.profile.genderChangeConfirm });
    const tap = () => b.props.onClick({ nativeEvent: {}, persist() {} });
    await act(async () => { tap(); tap(); });
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
    expect(update).toHaveBeenCalledTimes(1);
  });

  test('only a guest booking upcoming: no dialog, saved', async () => {
    const { update } = await withBookings({ guest: true });
    await radio(ar.auth.female);
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
    expect(screen.queryByText(ar.profile.genderChangeTitle)).toBeNull();
    expect(update).toHaveBeenCalledWith({ fullName: 'تجربة', gender: 'female' });
  });

  test('no bookings: no dialog, saved', async () => {
    await withBookings({});
    await radio(ar.auth.female);
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
    expect(screen.queryByText(ar.profile.genderChangeTitle)).toBeNull();
  });

  test('a name-only change with a self booking never asks', async () => {
    await withBookings({ self: true });
    await fireEvent.changeText(screen.getByLabelText(ar.profile.name), 'سارة');
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
    expect(screen.queryByText(ar.profile.genderChangeTitle)).toBeNull();
  });

  test('a failed bookings list does not block saving', async () => {
    const backend = newBackend();
    const { queryClient } = await renderWithProviders(<Profile />, { backend, signedIn: true });
    jest.spyOn(backend, 'myBookings').mockRejectedValue(new AppError('network'));
    await act(async () => { await queryClient.invalidateQueries({ queryKey: qk.myBookings }); });
    await waitFor(() => expect(queryClient.getQueryState(qk.myBookingsList(true))?.status).toBe('error'));
    await radio(ar.auth.female);
    await press(ar.profile.save);
    expect(await screen.findByText(ar.profile.saved)).toBeTruthy();
  });
});

test('admins see the way into the admin panel; other customers do not', async () => {
  await renderWithProviders(<Profile />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.admin.entry }));
  expect(mockRouter.push).toHaveBeenCalledWith('/admin');
});

test('a customer who is not an admin sees no admin entry', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage(), admin: false });
  await renderWithProviders(<Profile />, { backend, signedIn: true });
  await screen.findByText(ar.profile.title);
  expect(screen.queryByRole('button', { name: ar.admin.entry })).toBeNull();
});
