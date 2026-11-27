import { act, waitFor } from '@testing-library/react-native';

import type { Backend } from '@/data/backend';
import { createDemoBackend } from '@/data/demo/demoBackend';
import type { Profile, Session } from '@/data/types';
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

test('a different customer signing in on the same app start is synced too', async () => {
  const base = newBackend();
  let session: Session | null = null;
  const listeners = new Set<(s: Session | null) => void>();
  const emit = (s: Session | null) => act(async () => { session = s; listeners.forEach((l) => l(s)); });
  const profile = (): Profile => ({
    id: session?.userId ?? '', fullName: 'عميل', phone: session?.phone ?? null, gender: 'male', locale: 'ar', hijriFirst: true,
    consentedAt: '2026-11-01T00:00:00Z', isAdmin: false,
  });
  const update = jest.fn(async (_patch: object) => profile());
  const backend: Backend = {
    ...base,
    getSession: async () => session,
    onAuthChange: (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    getProfile: async () => profile(),
    updateProfile: update,
  };
  await renderWithProviders(<Probe />, { backend, lang: 'en' });
  await emit({ userId: 'user-a', phone: '+966500000001' });
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  await emit(null);
  await emit({ userId: 'user-b', phone: '+966500000002' });
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update).toHaveBeenLastCalledWith({ locale: 'en' });
});
