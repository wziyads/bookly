import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { ar } from '@/i18n/ar';
import { memoryStorage, renderWithProviders, TEST_NOW } from '@/test/render';

import { NotificationsCard } from './NotificationsCard';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'proj-123' } } } } }));
const device = Device as { isDevice: boolean };
afterEach(() => { device.isDevice = false; });

test('on a simulator, the card says push works on a phone only', async () => {
  await renderWithProviders(<NotificationsCard />, { signedIn: true });
  await fireEvent.press(await screen.findByRole('button', { name: ar.notify.enable }));
  expect(await screen.findByText(ar.notify.no_device)).toBeTruthy();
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
