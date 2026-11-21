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
test('negative and many-decimal coordinates and an Arabic label are encoded', () => {
  Platform.OS = 'ios';
  expect(mapsUrl(-33.8688197, -151.2092955, 'سبا الواحة & مركز'))
    .toBe(`https://maps.apple.com/?ll=-33.8688197,-151.2092955&q=${encodeURIComponent('سبا الواحة & مركز')}`);
  expect(mapsUrl(-33.8688197, -151.2092955, 'سبا الواحة & مركز')).toContain('%26');
  Platform.OS = 'android';
  expect(mapsUrl(-1.5, 0.123456789, 'سبا')).toBe(`geo:-1.5,0.123456789?q=-1.5,0.123456789(${encodeURIComponent('سبا')})`);
});
