import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import type { Backend } from '@/data/backend';
import { createDemoBackend } from '@/data/demo/demoBackend';
import type { Session } from '@/data/types';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { useAuth } from './AuthProvider';
import { getAttempt, getDraft, setAttempt, setDraft } from './draft';

/** The demo backend with sessions we control, so two different customers can exist. */
function backendWithSessions() {
  const base = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  let session: Session | null = null;
  const listeners = new Set<(s: Session | null) => void>();
  const emit = (s: Session | null) => { session = s; listeners.forEach((l) => l(s)); };
  const backend: Backend = {
    ...base,
    getSession: async () => session,
    onAuthChange: (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    getProfile: async () => ({
      id: session?.userId ?? '', fullName: 'عميل', phone: session?.phone ?? null, gender: 'male', locale: 'ar', hijriFirst: true,
      consentedAt: '2026-11-01T00:00:00Z', isAdmin: false,
    }),
    signOut: async () => emit(null),
  };
  return { backend, emit: (s: Session | null) => act(async () => { emit(s); }) };
}

const A: Session = { userId: 'user-a', phone: '+966500000001' };
const B: Session = { userId: 'user-b', phone: '+966500000002' };

function Probe() {
  const { status, signOut } = useAuth();
  return <Text onPress={() => void signOut()}>{`status:${status}`}</Text>;
}

const seed = () => {
  setDraft('svc', { who: 'guest', guest: { name: 'سارة', gender: 'female', phone: '0501234567' }, notes: 'ملاحظة' });
  setAttempt('svc', { start: '2026-11-22T06:30:00.000Z', forSelf: false, personName: 'سارة', staffId: 'any' });
};
const kept = () => {
  expect(getDraft('svc').guest.name).toBe('سارة');
  expect(getAttempt('svc')).not.toBeNull();
};
const cleared = () => {
  expect(getDraft('svc').guest.name).toBe('');
  expect(getDraft('svc').notes).toBe('');
  expect(getAttempt('svc')).toBeNull();
};

test('an explicit sign-out clears every draft and attempt', async () => {
  const { backend, emit } = backendWithSessions();
  await renderWithProviders(<Probe />, { backend });
  await emit(A);
  await screen.findByText('status:ready');
  seed();
  await fireEvent.press(screen.getByText('status:ready'));
  await screen.findByText('status:signedOut');
  cleared();
});

test('the same customer back after an expired session keeps the drafts', async () => {
  const { backend, emit } = backendWithSessions();
  await renderWithProviders(<Probe />, { backend });
  await emit(A);
  await screen.findByText('status:ready');
  seed();
  await emit(null); // expired: signed out without the customer asking
  await screen.findByText('status:signedOut');
  kept();
  await emit(A);
  await screen.findByText('status:ready');
  kept();
});

test('a different customer clears the drafts, directly or after an expiry', async () => {
  const { backend, emit } = backendWithSessions();
  await renderWithProviders(<Probe />, { backend });
  await emit(A);
  await screen.findByText('status:ready');
  seed();
  await emit(B);
  cleared();

  seed();
  await emit(null);
  kept();
  await emit(A);
  await screen.findByText('status:ready');
  cleared();
});

test('a draft made signed out survives signing in (the booking detour)', async () => {
  const { backend, emit } = backendWithSessions();
  await renderWithProviders(<Probe />, { backend });
  await screen.findByText('status:signedOut');
  seed();
  await emit(A);
  await screen.findByText('status:ready');
  kept();
});
