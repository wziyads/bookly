import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { mockRouter, renderWithProviders, setMockParams } from '@/test/render';

import { SignIn } from './SignIn';

test('Arabic-Indic digits are accepted for the phone number', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'requestCode');
  await renderWithProviders(<SignIn />, { backend });
  await fireEvent.changeText(screen.getByLabelText(ar.auth.phone), '٠٥٠١٢٣٤٥٦٧');
  await fireEvent.press(screen.getByText(ar.auth.sendCode));
  await waitFor(() => expect(spy).toHaveBeenCalledWith('+966501234567'));
});

test('a bad number is refused without calling the backend', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'requestCode');
  await renderWithProviders(<SignIn />, { backend });
  await fireEvent.changeText(screen.getByLabelText(ar.auth.phone), '12345');
  await fireEvent.press(screen.getByText(ar.auth.sendCode));
  expect(await screen.findByText(ar.errors.invalid_phone)).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();
});

test('a good number moves on to the code screen and keeps the return path', async () => {
  setMockParams({ returnTo: '/business/1' });
  await renderWithProviders(<SignIn />);
  await fireEvent.changeText(screen.getByLabelText(ar.auth.phone), '0501234567');
  await fireEvent.press(screen.getByText(ar.auth.sendCode));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
  const arg = JSON.stringify(mockRouter.push.mock.calls[0][0]);
  expect(arg).toContain('verify');
  expect(arg).toContain('+966501234567');
  expect(arg).toContain('/business/1');
});

test('demo mode is announced with the demo code', async () => {
  await renderWithProviders(<SignIn />);
  expect(screen.getByText(ar.auth.demoMode.replace('{{code}}', '١٢٣٤٥٦'))).toBeTruthy();
});

test('there is a visible way back when sign-in was opened from another screen', async () => {
  await renderWithProviders(<SignIn />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.auth.back }));
  expect(mockRouter.back).toHaveBeenCalled();
});

test('sign-in with nothing to go back to: back goes Home', async () => {
  mockRouter.canGoBack.mockReturnValue(false);
  await renderWithProviders(<SignIn />);
  await fireEvent.press(await screen.findByRole('button', { name: ar.auth.back }));
  expect(mockRouter.replace).toHaveBeenCalledWith('/');
});
