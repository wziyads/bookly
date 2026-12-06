import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { Privacy } from '@/features/auth/Privacy';
import { ar } from '@/i18n/ar';
import { renderWithProviders } from '@/test/render';

import { Profile } from './Profile';

test.each([true, false])('Profile links to the privacy policy (signed in: %s)', async (signedIn) => {
  await renderWithProviders(<Profile />, { signedIn });
  await fireEvent.press(await screen.findByRole('link', { name: ar.legal.privacyTitle }));
  expect(router.push).toHaveBeenCalledWith('/privacy');
});

test('the privacy policy has a way back', async () => {
  await renderWithProviders(<Privacy />);
  expect(screen.getByRole('header', { name: ar.legal.privacyTitle })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: ar.auth.back }));
  expect((router.back as jest.Mock).mock.calls.length + (router.replace as jest.Mock).mock.calls.length).toBe(1);
});
