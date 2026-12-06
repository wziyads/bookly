// Reanimated's test helpers (its testing guide): animations run on fake time and animated styles can be checked.
require('react-native-reanimated').setUpTests();

// React Native's test window has double-size text; the tests are about the normal size unless they set another (src/theme/largeText.test.tsx).
const { Dimensions } = require('react-native');
beforeEach(() => Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 1 } }));
