import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { AppError } from '@/lib/errors';
import { qk, useMyBookings } from '@/state/queries';
import { memoryStorage, renderWithProviders } from '@/test/render';

import { useAuth } from './AuthProvider';

function Probe() {
  const { status } = useAuth();
  return <Text>{`status:${status}`}</Text>;
}
function Bookings() {
  const { status } = useMyBookings(true);
  return <Text>{`bookings:${status}`}</Text>;
}

test('signed out without a session', async () => {
  await renderWithProviders(<Probe />);
  expect(await screen.findByText('status:signedOut')).toBeTruthy();
});

test('a session with an incomplete profile needs a profile', async () => {
  await renderWithProviders(<Probe />, { signedIn: true, profile: { fullName: '', gender: null, consentedAt: null } });
  expect(await screen.findByText('status:needsProfile')).toBeTruthy();
});

test('a complete profile is ready', async () => {
  await renderWithProviders(<Probe />, { signedIn: true });
  expect(await screen.findByText('status:ready')).toBeTruthy();
});

test('completing the profile moves needsProfile to ready after a refresh', async () => {
  const backend = createDemoBackend();
  function Both() {
    const { status, refreshProfile } = useAuth();
    return <Text onPress={() => void refreshProfile()}>{`status:${status}`}</Text>;
  }
  await renderWithProviders(<Both />, { backend, signedIn: true, profile: { fullName: '', gender: null, consentedAt: null } });
  expect(await screen.findByText('status:needsProfile')).toBeTruthy();
  await backend.updateProfile({ fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' });
  await fireEvent.press(screen.getByText('status:needsProfile'));
  expect(await screen.findByText('status:ready')).toBeTruthy();
});

test('auth_required from a hook signs the customer out', async () => {
  const backend = createDemoBackend();
  jest.spyOn(backend, 'myBookings').mockRejectedValue(new AppError('auth_required'));
  await renderWithProviders(<><Probe /><Bookings /></>, { backend, signedIn: true });
  await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
  expect(backend.myBookings).toHaveBeenCalled();
  expect(await backend.getSession()).toBeNull();
});

const readyProfile = { fullName: 'سارة', gender: 'female', consentedAt: '2026-11-01T00:00:00Z' } as const;

test('a profile that fails to load is not treated as a new customer, and can be retried', async () => {
  const backend = createDemoBackend();
  const seen: string[] = [];
  function Full() {
    const { status, profileError, refreshProfile } = useAuth();
    seen.push(status);
    return <Text onPress={() => void refreshProfile()}>{`status:${status} error:${profileError}`}</Text>;
  }
  jest.spyOn(backend, 'getProfile').mockRejectedValueOnce(new AppError('network'));
  await renderWithProviders(<Full />, { backend, signedIn: true, profile: readyProfile });
  expect(await screen.findByText('status:loading error:network')).toBeTruthy();
  await fireEvent.press(screen.getByText('status:loading error:network'));
  expect(await screen.findByText('status:ready error:null')).toBeTruthy();
  expect(seen).not.toContain('needsProfile');
});

test('signing in a ready customer never shows needsProfile on the way', async () => {
  const backend = createDemoBackend();
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile(readyProfile);
  await backend.signOut();
  const seen: string[] = [];
  function Rec() {
    const { status } = useAuth();
    seen.push(status);
    return <Text>{`status:${status}`}</Text>;
  }
  await renderWithProviders(<Rec />, { backend });
  await screen.findByText('status:signedOut');
  await act(async () => { await backend.verifyCode('+966500000001', '123456'); });
  await screen.findByText('status:ready');
  expect(seen).not.toContain('needsProfile');
});

test('a slow profile load that finishes after sign-out sets nothing', async () => {
  const backend = createDemoBackend();
  let release: (p: Awaited<ReturnType<typeof backend.getProfile>>) => void = () => {};
  const real = backend.getProfile.bind(backend);
  jest.spyOn(backend, 'getProfile').mockImplementation(() => new Promise((r) => { release = r; }));
  function Who() {
    const { status, profile } = useAuth();
    return <Text>{`status:${status} name:${profile?.fullName ?? '-'}`}</Text>;
  }
  await renderWithProviders(<Who />, { backend, signedIn: true, profile: readyProfile });
  const late = await real();
  await act(async () => { await backend.signOut(); });
  expect(await screen.findByText('status:signedOut name:-')).toBeTruthy();
  await act(async () => { release(late); });
  expect(screen.getByText('status:signedOut name:-')).toBeTruthy();
});

test('signing out drops cached data', async () => {
  function Bookings2() {
    const { status } = useMyBookings(true);
    return <Text>{`bookings:${status}`}</Text>;
  }
  const { backend, queryClient } = await renderWithProviders(<><Probe /><Bookings2 /></>, { signedIn: true });
  await screen.findByText('bookings:success');
  expect(queryClient.getQueryData(qk.myBookingsList(true))).toBeDefined();
  await act(async () => { await backend.signOut(); });
  await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
  expect(queryClient.getQueryData(qk.myBookingsList(true))).toBeUndefined();
});

test('a repeat event for the same customer keeps the loaded profile', async () => {
  const backend = createDemoBackend();
  let fire: (s: Awaited<ReturnType<typeof backend.getSession>>) => void = () => {};
  const orig = backend.onAuthChange.bind(backend);
  jest.spyOn(backend, 'onAuthChange').mockImplementation((cb) => { fire = cb; return orig(cb); });
  const seen: string[] = [];
  function Rec() {
    const { status } = useAuth();
    seen.push(status);
    return <Text>{`status:${status}`}</Text>;
  }
  await renderWithProviders(<Rec />, { backend, signedIn: true });
  await screen.findByText('status:ready');
  const session = (await backend.getSession())!;
  const from = seen.length;
  await act(async () => { fire(session); });
  await act(async () => { await Promise.resolve(); });
  expect(seen.slice(from).every((x) => x === 'ready')).toBe(true);
  expect(screen.getByText('status:ready')).toBeTruthy();
});

test('the first session lookup does not overwrite a newer auth event', async () => {
  const backend = createDemoBackend({ storage: memoryStorage() });
  // A customer who is already signed up, so the event below carries a complete profile.
  await backend.verifyCode('+966500000001', '123456');
  await backend.updateProfile(readyProfile);
  let resolveFirst: (s: null) => void = () => {};
  jest.spyOn(backend, 'getSession').mockImplementation(() => new Promise((r) => { resolveFirst = r; }));
  function Rec() {
    return <Text>{`status:${useAuth().status}`}</Text>;
  }
  await renderWithProviders(<Rec />, { backend });
  await act(async () => { await backend.verifyCode('+966500000001', '123456'); });
  await screen.findByText('status:ready');
  await act(async () => { resolveFirst(null); });
  expect(screen.queryByText('status:signedOut')).toBeNull();
});
