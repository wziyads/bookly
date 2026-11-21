import { fireEvent, screen } from '@testing-library/react-native';

import { ar } from '@/i18n/ar';
import { mockRouter, renderWithProviders } from '@/test/render';

import { MyBookingsTab } from './MyBookingsTab';

test('signed out shows the sign-in prompt, which leads to sign-in', async () => {
  await renderWithProviders(<MyBookingsTab />);
  expect(await screen.findByText(ar.bookings.signInPrompt)).toBeTruthy();
  await fireEvent.press(screen.getByText(ar.bookings.signIn));
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/sign-in?returnTo=%2Fbookings');
});

test('a customer who still needs a profile gets the prompt, not a blank screen', async () => {
  await renderWithProviders(<MyBookingsTab />, { signedIn: true, profile: { fullName: '', gender: null, consentedAt: null } });
  expect(await screen.findByText(ar.bookings.signInPrompt)).toBeTruthy();
  await fireEvent.press(screen.getByText(ar.bookings.signIn));
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/onboarding?returnTo=%2Fbookings');
});

test('a ready customer does not see the prompt', async () => {
  await renderWithProviders(<MyBookingsTab />, { signedIn: true });
  expect(await screen.findByText(ar.bookings.title)).toBeTruthy();
  expect(screen.queryByText(ar.bookings.signInPrompt)).toBeNull();
});
