import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import type { Backend } from '@/data/backend';
import { createDemoBackend } from '@/data/demo/demoBackend';

import { BackendProvider, registerLiveBackend, useBackend } from './BackendProvider';

function Mode() {
  return <Text>{useBackend().mode}</Text>;
}
const live = { mode: 'live' } as Backend;

afterEach(() => registerLiveBackend(() => null));

test('the backend prop wins', async () => {
  registerLiveBackend(() => live);
  await render(<BackendProvider backend={createDemoBackend()}><Mode /></BackendProvider>);
  expect(screen.getByText('demo')).toBeTruthy();
});

test('a registered live backend is used when no prop is given', async () => {
  registerLiveBackend(() => live);
  await render(<BackendProvider><Mode /></BackendProvider>);
  expect(screen.getByText('live')).toBeTruthy();
});

test('demo is used when the live factory returns nothing', async () => {
  registerLiveBackend(() => null);
  await render(<BackendProvider><Mode /></BackendProvider>);
  expect(screen.getByText('demo')).toBeTruthy();
});

test('the backend is created once, not on every render', async () => {
  const factory = jest.fn(() => live);
  registerLiveBackend(factory);
  const { rerender } = await render(<BackendProvider><Mode /></BackendProvider>);
  await rerender(<BackendProvider><Mode /></BackendProvider>);
  expect(factory).toHaveBeenCalledTimes(1);
});
