import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { expectNoAutocorrect, mockRouter, renderWithProviders, setMockParams } from '@/test/render';

import { Onboarding } from './Onboarding';

const blank = { fullName: '', gender: null, consentedAt: null } as const;

test('onboarding cannot continue without name, gender and consent', async () => {
  await renderWithProviders(<Onboarding />, { signedIn: true, profile: blank });
  const cont = () => screen.getByRole('button', { name: ar.auth.continue });
  expect(cont().props.accessibilityState.disabled).toBe(true);
  await fireEvent.changeText(screen.getByLabelText(ar.auth.fullName), 'سارة');
  expect(cont().props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByText(ar.auth.female));
  expect(cont().props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(screen.getByRole('checkbox'));
  expect(cont().props.accessibilityState.disabled).toBe(false);
});

test('onboarding saves the profile and marks the customer ready', async () => {
  setMockParams({ returnTo: '/business/1' });
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'updateProfile');
  await renderWithProviders(<Onboarding />, { backend, signedIn: true, profile: blank });
  await fireEvent.changeText(screen.getByLabelText(ar.auth.fullName), 'سارة');
  await fireEvent.press(screen.getByText(ar.auth.female));
  await fireEvent.press(screen.getByRole('checkbox'));
  await fireEvent.press(screen.getByRole('button', { name: ar.auth.continue }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/business/1'));
  expect(spy).toHaveBeenLastCalledWith(
    expect.objectContaining({ fullName: 'سارة', gender: 'female', consentedAt: expect.any(String), locale: 'ar' }),
  );
  expect((await backend.getProfile()).consentedAt).not.toBeNull();
});

test('the consent line links to the privacy text', async () => {
  await renderWithProviders(<Onboarding />, { signedIn: true, profile: blank });
  await fireEvent.press(screen.getByText(ar.auth.privacyLink));
  expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/privacy');
});

test('a half-finished profile is prefilled', async () => {
  await renderWithProviders(<Onboarding />, { signedIn: true, profile: { fullName: 'سارة', gender: 'female', consentedAt: null } });
  await waitFor(() => expect(screen.getByLabelText(ar.auth.fullName).props.value).toBe('سارة'));
  expect(screen.getByRole('radio', { name: ar.auth.female }).props.accessibilityState.selected).toBe(true);
});

test('the full name is not autocorrected', async () => {
  await renderWithProviders(<Onboarding />, { signedIn: true, profile: blank });
  expectNoAutocorrect(screen.getByLabelText(ar.auth.fullName));
});
