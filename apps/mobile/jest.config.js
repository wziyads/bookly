module.exports = {
  preset: 'jest-expo',
  setupFiles: ['./jest.setup.js'],
  // @app/core ships TypeScript source from the workspace root, so Babel must transform it.
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@app/core))',
    '/node_modules/react-native-reanimated/plugin/',
  ],
  // scripts/ holds Node scripts tested with `node --test` (npm run test:scripts at the repo root).
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/scripts/'],
  // Reanimated's resolver layered on React Native's (see jest.resolver.js).
  resolver: '<rootDir>/jest.resolver.js',
  setupFilesAfterEnv: ['./jest.setupAfterEnv.js'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};
