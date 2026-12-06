import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, waitFor } from '@testing-library/react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Text } from 'react-native';

import { createDemoBackend } from '@/data/demo/demoBackend';
import { memoryStorage, mockRouter, renderWithProviders, TEST_NOW } from '@/test/render';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'proj-123' } } } } }));
const device = Device as { isDevice: boolean };
afterEach(() => { device.isDevice = false; });

test('tapping a notification opens the screen it points to', async () => {
  await renderWithProviders(<Text>app</Text>, { signedIn: true });
  const listener = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls.at(-1)![0];
  listener({ notification: { request: { content: { data: { open: '/booking/abc' } } } } } as never);
  expect(mockRouter.push).toHaveBeenCalledWith('/booking/abc');
  listener({ notification: { request: { content: { data: { open: 'https://elsewhere.example' } } } } } as never);
  expect(mockRouter.push).toHaveBeenCalledTimes(1);
});

test("tapping a pet's due reminder opens that pet's page (0039 sends /pet/<id>), whatever the mode", async () => {
  await renderWithProviders(<Text>app</Text>, { signedIn: true });
  const listener = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls.at(-1)![0];
  listener({ notification: { request: { content: { data: { open: '/pet/32000000-0000-4000-8000-000000000001' } } } } } as never);
  expect(mockRouter.push).toHaveBeenCalledWith('/pet/32000000-0000-4000-8000-000000000001');
  expect(JSON.parse((await AsyncStorage.getItem('mode')) ?? '{}').businessId).toBeUndefined();
});

test('tapping "a time opened" (0069 sends /waiting/<id>, with the business) opens that page in customer mode, with no query', async () => {
  await renderWithProviders(<Text>app</Text>, { signedIn: true });
  const listener = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls.at(-1)![0];
  const path = '/waiting/33000000-0000-4000-8000-000000000001';
  await act(async () => {
    listener({ notification: { request: { content: { data: { open: path } } } } } as never);
  });
  expect(mockRouter.push).toHaveBeenCalledWith(path);
  expect(JSON.parse((await AsyncStorage.getItem('mode')) ?? '{}').businessId).toBeUndefined();
  listener({ notification: { request: { content: { data: { open: `${path}?day=2026-11-23` } } } } } as never);
  expect(mockRouter.push).toHaveBeenCalledTimes(1); // the app follows only plain paths
});

test('tapping the admin push for a business waiting for review opens its admin screen, not business mode (0053)', async () => {
  await renderWithProviders(<Text>app</Text>, { signedIn: true });
  const listener = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls.at(-1)![0];
  const path = '/admin/business/00000000-0000-4000-8000-b00000000001';
  await act(async () => {
    listener({ notification: { request: { content: { data: { open: path } } } } } as never);
  });
  expect(mockRouter.push).toHaveBeenCalledWith(path);
  expect(JSON.parse((await AsyncStorage.getItem('mode')) ?? '{}').businessId).toBeUndefined();
});

test('signed in with permission already given, the device registers by itself; signing out removes it', async () => {
  device.isDevice = true;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as never);
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  const register = jest.spyOn(backend, 'registerPushToken');
  const unregister = jest.spyOn(backend, 'unregisterPushToken');
  await renderWithProviders(<Text>app</Text>, { backend, signedIn: true });
  await waitFor(() => expect(register).toHaveBeenCalledWith('ExponentPushToken[test-token-0001]', 'ios'));
  await backend.signOut();
  expect(unregister).toHaveBeenCalledWith('ExponentPushToken[test-token-0001]');
});

test('tapping a business notification switches to that business before opening the screen', async () => {
  const backend = createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() });
  await renderWithProviders(<Text>app</Text>, { backend, signedIn: true });
  const listener = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls.at(-1)![0];
  const businessId = '00000000-0000-4000-8000-b00000000001';
  await act(async () => {
    listener({ notification: { request: { content: { data: { open: '/biz/booking/xyz', business: businessId } } } } } as never);
  });
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/biz/booking/xyz'));
  expect(JSON.parse((await AsyncStorage.getItem('mode')) ?? '{}').businessId).toBe(businessId);
});
