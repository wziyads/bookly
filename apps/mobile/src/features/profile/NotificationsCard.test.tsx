import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { NotificationsCard } from './NotificationsCard';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'proj-123' } } } } }));
const device = Device as { isDevice: boolean };
afterEach(() => { device.isDevice = false; });

test('on a simulator, the card says push works on a phone only, with no button that cannot help', async () => {
  await renderWithProviders(<NotificationsCard />, { signedIn: true });
  expect(await screen.findByText(ar.notify.no_device)).toBeTruthy();
  expect(screen.queryByRole('button', { name: ar.notify.enable })).toBeNull();
});

test('on a phone, turning notifications on registers this device', async () => {
  device.isDevice = true;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'undetermined' } as never);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ status: 'granted' } as never);
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const spy = jest.spyOn(backend, 'registerPushToken');
  await renderWithProviders(<NotificationsCard />, { backend, signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.notify.enable }));
  expect(await screen.findByText(ar.notify.on)).toBeTruthy();
  await waitFor(() => expect(spy).toHaveBeenCalledWith('ExponentPushToken[test-token-0001]', 'ios'));
});

test('refused: a button opens the device settings', async () => {
  device.isDevice = true;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'undetermined' } as never);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ status: 'denied' } as never);
  const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  await renderWithProviders(<NotificationsCard />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.notify.enable }));
  await fireEvent.press(await screen.findByRole('button', { name: ar.notify.openSettings }));
  expect(open).toHaveBeenCalled();
  // Back from the settings with notifications allowed, turning on must still be possible.
  expect(screen.getByRole('button', { name: ar.notify.enable })).toBeTruthy();
});
