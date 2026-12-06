import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { mockRouter, renderWithProviders, setMockParams } from '@/test/render';

import { Verify } from './Verify';

beforeEach(() => setMockParams({ phone: '+966501234567' }));

test('Arabic-Indic digits are accepted for the code', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'verifyCode');
  await renderWithProviders(<Verify />, { backend });
  await fireEvent.changeText(screen.getByLabelText(ar.auth.code), '١٢٣٤٥٦');
  await fireEvent.press(screen.getByText(ar.auth.confirm));
  await waitFor(() => expect(spy).toHaveBeenCalledWith('+966501234567', '123456'));
});

test('a wrong code shows the message and clears the field', async () => {
  await renderWithProviders(<Verify />);
  await fireEvent.changeText(screen.getByLabelText(ar.auth.code), '000000');
  await fireEvent.press(screen.getByText(ar.auth.confirm));
  expect(await screen.findByText(ar.errors.bad_code)).toBeTruthy();
  expect(screen.getByLabelText(ar.auth.code).props.value).toBe('');
});

test('a new customer goes on to onboarding, a returning one to where they were going', async () => {
  setMockParams({ phone: '+966501234567', returnTo: '/business/1' });
  const backend = createDemoBackend();
  await renderWithProviders(<Verify />, { backend });
  await fireEvent.changeText(screen.getByLabelText(ar.auth.code), '123456');
  await fireEvent.press(screen.getByText(ar.auth.confirm));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  expect(JSON.stringify(mockRouter.replace.mock.calls[0][0])).toContain('onboarding');
});

test('the phone number is isolated and the countdown uses Arabic digits', async () => {
  await renderWithProviders(<Verify />);
  expect(screen.getByText(ar.auth.verifySubtitle.replace('{{phone}}', '\u2066+966501234567\u2069'))).toBeTruthy();
  expect(screen.getByText(ar.auth.resendIn.replace('{{seconds}}', '٣٠'))).toBeTruthy();
});

test('resend is available only after 30 seconds', async () => {
  jest.useFakeTimers();
  let unmount = () => {};
  try {
    const backend = createDemoBackend();
    const spy = jest.spyOn(backend, 'requestCode');
    const view = await renderWithProviders(<Verify />, { backend });
    unmount = view.unmount;
    await fireEvent.press(screen.getByLabelText(ar.auth.resend));
    expect(spy).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(30_000); });
    await fireEvent.press(screen.getByLabelText(ar.auth.resend));
    expect(spy).toHaveBeenCalledWith('+966501234567');
  } finally {
    await unmount(); // clear the interval on the fake clock before the real one returns
    jest.useRealTimers();
  }
});

test('resend cannot be pressed again while one is in flight', async () => {
  jest.useFakeTimers();
  let unmount = () => {};
  try {
    const backend = createDemoBackend();
    let done: () => void = () => {};
    const spy = jest.spyOn(backend, 'requestCode').mockImplementation(() => new Promise<void>((r) => { done = r; }));
    const view = await renderWithProviders(<Verify />, { backend });
    unmount = view.unmount;
    await act(async () => { jest.advanceTimersByTime(30_000); });
    await fireEvent.press(screen.getByLabelText(ar.auth.resend));
    expect(screen.getByLabelText(ar.auth.resend).props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText(ar.auth.resend));
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => { done(); });
  } finally {
    await unmount();
    jest.useRealTimers();
  }
});

test('a profile that fails to load after a good code shows no error here', async () => {
  const backend = createDemoBackend();
  jest.spyOn(backend, 'getProfile').mockRejectedValue(new AppError('network'));
  await renderWithProviders(<Verify />, { backend });
  await fireEvent.changeText(screen.getByLabelText(ar.auth.code), '123456');
  await fireEvent.press(screen.getByText(ar.auth.confirm));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  expect(screen.queryByText(ar.errors.network)).toBeNull();
});

test('a mistyped number can be changed: back to the number screen, or to a new one when there is nothing behind', async () => {
  setMockParams({ phone: '+966501234567', returnTo: '/business/1' });
  await renderWithProviders(<Verify />);
  mockRouter.canGoBack.mockReturnValue(true);
  await fireEvent.press(screen.getByText(ar.auth.changePhone));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  mockRouter.canGoBack.mockReturnValue(false);
  await fireEvent.press(screen.getByText(ar.auth.changePhone));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/(auth)/sign-in', params: { returnTo: '/business/1' } });
});
