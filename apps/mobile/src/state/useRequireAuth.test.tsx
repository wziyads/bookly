import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { mockRouter, renderWithProviders } from '@/test/render';

import { useAuth } from './AuthProvider';
import { safeReturnTo, useRequireAuth } from './useRequireAuth';

let result: boolean | undefined;
function Probe() {
  const { status } = useAuth();
  const require = useRequireAuth();
  return (
    <>
      <Text>{`status:${status}`}</Text>
      <Text onPress={() => { result = require('/book/x?a=1'); }}>go</Text>
    </>
  );
}
const blank = { fullName: '', gender: null, consentedAt: null } as const;

beforeEach(() => { result = undefined; });

test('ready: true and no navigation', async () => {
  await renderWithProviders(<Probe />, { signedIn: true });
  await screen.findByText('status:ready');
  await fireEvent.press(screen.getByText('go'));
  expect(result).toBe(true);
  expect(mockRouter.push).not.toHaveBeenCalled();
});

test('signed out: sends to sign-in with the encoded return path', async () => {
  await renderWithProviders(<Probe />);
  await screen.findByText('status:signedOut');
  await fireEvent.press(screen.getByText('go'));
  expect(result).toBe(false);
  expect(mockRouter.push).toHaveBeenCalledWith(`/(auth)/sign-in?returnTo=${encodeURIComponent('/book/x?a=1')}`);
});

test('needs a profile: sends to onboarding', async () => {
  await renderWithProviders(<Probe />, { signedIn: true, profile: blank });
  await screen.findByText('status:needsProfile');
  await fireEvent.press(screen.getByText('go'));
  expect(result).toBe(false);
  expect(mockRouter.push).toHaveBeenCalledWith(`/(auth)/onboarding?returnTo=${encodeURIComponent('/book/x?a=1')}`);
});

test('safeReturnTo keeps in-app paths and refuses everything else', () => {
  expect(safeReturnTo('/book/x')).toBe('/book/x');
  expect(safeReturnTo('//evil.com')).toBe('/');
  expect(safeReturnTo('https://evil.com')).toBe('/');
  expect(safeReturnTo('/\\evil')).toBe('/');
  expect(safeReturnTo('')).toBe('/');
  expect(safeReturnTo(undefined)).toBe('/');
});
