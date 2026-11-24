import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { I18nManager, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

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

test('in Arabic the label and the error keep the right-to-left direction; +966 sits beside the input box', async () => {
  const wasRTL = I18nManager.isRTL;
  Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => true });
  try {
    await renderWithProviders(<SignIn />);
    await fireEvent.changeText(screen.getByLabelText(ar.auth.phone), '12345');
    await fireEvent.press(screen.getByText(ar.auth.sendCode));
    await screen.findByText(ar.errors.invalid_phone);
    // The nearest ancestor that sets direction: 'ltr' (the row that keeps +966 before the number), if any.
    type Node = { props: { style?: StyleProp<ViewStyle> }; parent: Node | null };
    const ltrRow = (node: Node | null): Node | null => {
      for (let n = node; n; n = n.parent) if (StyleSheet.flatten(n.props.style)?.direction === 'ltr') return n;
      return null;
    };
    expect(ltrRow(screen.getByText(ar.auth.phone) as unknown as Node)).toBeNull();
    expect(ltrRow(screen.getByText(ar.errors.invalid_phone) as unknown as Node)).toBeNull();
    // +966 and the input box share that row, so +966 lines up with the box even while the error shows under it.
    const row = ltrRow(screen.getByText('+966') as unknown as Node);
    expect(row).not.toBeNull();
    expect(within(row as never).getByLabelText(ar.auth.phone)).toBeTruthy();
    // The number itself starts next to +966.
    expect(StyleSheet.flatten(screen.getByLabelText(ar.auth.phone).props.style).textAlign).toBe('left');
  } finally {
    Object.defineProperty(I18nManager, 'isRTL', { configurable: true, get: () => wasRTL });
  }
});
