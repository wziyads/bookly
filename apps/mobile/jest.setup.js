jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Switching direction reloads the app on a device; in tests there is nothing to reload.
jest.mock('expo', () => ({ ...jest.requireActual('expo'), reloadAppAsync: jest.fn(() => Promise.resolve()) }));

// Screens render outside a navigator in tests; see src/test/render.tsx for mockRouter and setMockParams.
jest.mock('expo-router', () => require('./src/test/expoRouterMock'));
