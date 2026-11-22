jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Switching direction reloads the app on a device; in tests there is nothing to reload.
jest.mock('expo', () => ({ ...jest.requireActual('expo'), reloadAppAsync: jest.fn(() => Promise.resolve()) }));

// Screens render outside a navigator in tests; see src/test/render.tsx for mockRouter and setMockParams.
jest.mock('expo-router', () => require('./src/test/expoRouterMock'));

// Push notifications need a real device; in tests the device is a simulator unless a test says otherwise.
jest.mock('expo-device', () => ({ isDevice: false }));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(async () => ({ status: 'undetermined' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[test-token-0001]' })),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
}));
