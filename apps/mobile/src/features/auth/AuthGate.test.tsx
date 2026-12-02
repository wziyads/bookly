import { act, fireEvent, screen } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { AppError } from '@/lib/errors';
import { renderWithProviders } from '@/test/render';

import { AuthGate } from './AuthGate';

let bump: () => void = () => { throw new Error('the app is not mounted'); };
function Counter() {
  const [n, setN] = useState(0);
  useEffect(() => { bump = () => setN((x) => x + 1); }, []);
  return <View testID="app"><Text>{`count:${n}`}</Text></View>;
}
const gated = <AuthGate><Counter /></AuthGate>;

test('the app stays mounted under the retry view', async () => {
  const backend = createDemoBackend();
  const spy = jest.spyOn(backend, 'getProfile').mockRejectedValue(new AppError('network'));
  await renderWithProviders(gated, { backend, signedIn: true });
  await screen.findByText(ar.errors.network);
  await act(async () => { bump(); });
  spy.mockRestore();
  await fireEvent.press(screen.getByRole('button', { name: ar.common.retry }));
  expect(await screen.findByText('count:1')).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.common.retry })).toBeNull();
});

test('the hidden app is out of reach for screen readers', async () => {
  const backend = createDemoBackend();
  jest.spyOn(backend, 'getProfile').mockRejectedValue(new AppError('network'));
  await renderWithProviders(gated, { backend, signedIn: true });
  await screen.findByText(ar.errors.network);
  const wrapper = screen.getByTestId('app', { includeHiddenElements: true }).parent!;
  expect(wrapper.props.accessibilityElementsHidden).toBe(true);
  expect(wrapper.props.importantForAccessibility).toBe('no-hide-descendants');
});

test('no failure, no overlay', async () => {
  await renderWithProviders(gated, { signedIn: true });
  expect(await screen.findByText('count:0')).toBeTruthy();
  expect(screen.queryByText(ar.common.retry)).toBeNull();
});
