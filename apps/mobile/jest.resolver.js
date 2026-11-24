// Reanimated's resolver (its worklets and native-only modules load their plain-JavaScript versions in tests) on top of
// React Native's own, which jest-expo uses by default (it lets tests reach react-native subpaths outside its exports).
const reactNative = require('@react-native/jest-preset/jest/resolver');
const reanimated = require('react-native-reanimated/jest/resolver');

module.exports = (request, options) =>
  reanimated(request, { ...options, defaultResolver: (req, opts) => reactNative(req, { ...opts, defaultResolver: options.defaultResolver }) });
