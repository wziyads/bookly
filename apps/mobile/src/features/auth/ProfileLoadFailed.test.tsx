import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { renderWithProviders } from '@/test/render';

import { AuthGate } from './AuthGate';

function App() {
  const { status, profileError } = useAuth();
  return <Text>{`app status:${status} error:${profileError}`}</Text>;
}
const gated = <AuthGate><App /></AuthGate>;

test('the app shows normally when the profile loads', async () => {
  await renderWithProviders(gated, { signedIn: true });
  expect(await screen.findByText('app status:ready error:null')).toBeTruthy();
});

test('a failed profile load shows the message and a retry that recovers', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'getProfile').mockRejectedValue(new AppError('network'));
  await renderWithProviders(gated, { backend, signedIn: true });
  expect(await screen.findByText(ar.errors.network)).toBeTruthy();
  expect(screen.queryByText(/^app status/)).toBeNull();
  spy.mockRestore();
  await fireEvent.press(screen.getByRole('button', { name: ar.common.retry }));
  expect(await screen.findByText('app status:ready error:null')).toBeTruthy();
});

test('retry that fails again keeps the error view', async () => {
  const backend = createDemoBackend();
  jest.spyOn(backend, 'getProfile').mockRejectedValue(new AppError('network'));
  await renderWithProviders(gated, { backend, signedIn: true });
  await screen.findByText(ar.errors.network);
  await fireEvent.press(screen.getByRole('button', { name: ar.common.retry }));
  await waitFor(() => expect(screen.getByRole('button', { name: ar.common.retry }).props.accessibilityState.busy).toBe(false));
  expect(screen.getByText(ar.errors.network)).toBeTruthy();
});

test('sign out from the error view returns to signed out with no error', async () => {
  const backend = createDemoBackend();
  jest.spyOn(backend, 'getProfile').mockRejectedValue(new AppError('network'));
  await renderWithProviders(gated, { backend, signedIn: true });
  await screen.findByText(ar.errors.network);
  await fireEvent.press(screen.getByRole('button', { name: ar.auth.signOut }));
  expect(await screen.findByText('app status:signedOut error:null')).toBeTruthy();
});
