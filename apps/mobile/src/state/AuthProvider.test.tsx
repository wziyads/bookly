import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { AppError } from '@/lib/errors';
import { useMyBookings } from '@/state/queries';
import { renderWithProviders } from '@/test/render';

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
