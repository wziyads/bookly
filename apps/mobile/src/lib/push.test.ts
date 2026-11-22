import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { getPushToken } from './push';

const constants = { expoConfig: { extra: { eas: { projectId: 'proj-123' } } } as { extra?: { eas?: { projectId?: string } } } | null };
jest.mock('expo-constants', () => ({ __esModule: true, get default() { return constants; } }));
const device = Device as { isDevice: boolean };

beforeEach(() => {
  device.isDevice = true;
  constants.expoConfig = { extra: { eas: { projectId: 'proj-123' } } };
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as never);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ status: 'granted' } as never);
});
afterAll(() => { device.isDevice = false; });

test('a simulator gets no token', async () => {
  device.isDevice = false;
  expect(await getPushToken(true)).toEqual({ problem: 'no_device' });
});

test('without an Expo project id the app is not set up for push', async () => {
  constants.expoConfig = { extra: {} };
  expect(await getPushToken(true)).toEqual({ problem: 'not_configured' });
});

test('a refused permission is reported; without asking, permission is not requested', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'undetermined' } as never);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ status: 'denied' } as never);
  expect(await getPushToken(false)).toEqual({ problem: 'denied' });
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(await getPushToken(true)).toEqual({ problem: 'denied' });
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
});

test('with permission, the Expo token for this project and the platform', async () => {
  expect(await getPushToken(true)).toEqual({ token: 'ExponentPushToken[test-token-0001]', platform: 'ios' });
  expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'proj-123' });
});

test('on Android the channel exists, with an Arabic name, before permission is asked', async () => {
  const { Platform } = jest.requireActual('react-native');
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'undetermined' } as never);
  jest.mocked(Notifications.setNotificationChannelAsync).mockClear();
  jest.mocked(Notifications.requestPermissionsAsync).mockClear();
  expect(await getPushToken(true)).toEqual({ token: 'ExponentPushToken[test-token-0001]', platform: 'android' });
  const channel = jest.mocked(Notifications.setNotificationChannelAsync);
  expect(channel).toHaveBeenCalledWith('default', expect.objectContaining({ name: 'الحجوزات' }));
  expect(channel.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(Notifications.requestPermissionsAsync).mock.invocationCallOrder[0]);
});
