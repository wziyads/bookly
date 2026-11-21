import { Platform } from 'react-native';

import { mapsUrl } from './maps';

const original = Platform.OS;
afterEach(() => { Platform.OS = original; });

test('iOS opens Apple Maps at the point', () => {
  Platform.OS = 'ios';
  expect(mapsUrl(26.326, 43.975, 'سبا')).toBe(`https://maps.apple.com/?ll=26.326,43.975&q=${encodeURIComponent('سبا')}`);
});
test('Android opens a geo intent', () => {
  Platform.OS = 'android';
  expect(mapsUrl(26.326, 43.975, 'Spa')).toBe('geo:26.326,43.975?q=26.326,43.975(Spa)');
});
test('web falls back to Google Maps', () => {
  Platform.OS = 'web';
  expect(mapsUrl(26.326, 43.975, 'Spa')).toBe('https://www.google.com/maps/search/?api=1&query=26.326,43.975');
});
