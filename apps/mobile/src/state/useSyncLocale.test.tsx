import { act, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { setLanguage } from '@/i18n';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { useSyncLocale } from './useSyncLocale';

const Probe = () => { useSyncLocale(); return null; };
const newBackend = () => createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });

test('sends the device language once when the saved locale differs', async () => {
  const backend = newBackend();
  const update = jest.spyOn(backend, 'updateProfile');
  await renderWithProviders(<Probe />, { backend, signedIn: true, lang: 'en' });
  await waitFor(() => expect(update).toHaveBeenCalledWith({ locale: 'en' }));
  expect(update.mock.calls.filter((c) => c[0].locale === 'en')).toHaveLength(1);
});

test('sends nothing when the saved locale already matches', async () => {
  const backend = newBackend();
  const update = jest.spyOn(backend, 'updateProfile');
  await renderWithProviders(<Probe />, { backend, signedIn: true, profile: { fullName: 'تجربة', gender: 'male', consentedAt: '2026-11-01T00:00:00Z', locale: 'ar' } });
  await new Promise((r) => setTimeout(r, 20));
  expect(update.mock.calls.filter((c) => 'locale' in c[0])).toHaveLength(1); // only the sign-in setup's own save
});

test('sends nothing when signed out', async () => {
  const backend = newBackend();
  const update = jest.spyOn(backend, 'updateProfile');
  await setLanguage('en');
  await renderWithProviders(<Probe />, { backend });
  await new Promise((r) => setTimeout(r, 20));
  expect(update).not.toHaveBeenCalled();
});

test('a second account on the same run gets its language sent too', async () => {
  const backend = newBackend();
  const update = jest.spyOn(backend, 'updateProfile');
  const sent = () => update.mock.calls.filter((c) => c[0].locale === 'en');
  await renderWithProviders(<Probe />, { backend, signedIn: true, lang: 'en' });
  await waitFor(() => expect(sent()).toHaveLength(1));
  // Account B: another id, its saved language also differs from the device's.
  const real = backend.getProfile.bind(backend);
  jest.spyOn(backend, 'getProfile').mockImplementation(async () => ({ ...(await real()), id: 'account-b', locale: 'ar' }));
  await act(async () => {
    await backend.signOut();
    await backend.verifyCode('+966500000002', '123456');
  });
  await waitFor(() => expect(sent()).toHaveLength(2));
  await new Promise((r) => setTimeout(r, 20));
  expect(sent()).toHaveLength(2);
});
