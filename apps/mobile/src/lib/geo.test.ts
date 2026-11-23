import { distanceKm, isLatLng } from './geo';

test('the straight-line distance in kilometres, as the database measures it', () => {
  expect(distanceKm(26.326, 43.975, 26.326, 43.975)).toBe(0);
  // one degree of latitude is about 111.2 km
  expect(distanceKm(26, 44, 27, 44)).toBeCloseTo(111.19, 1);
  // Buraydah to Unaizah, about 25 km
  expect(distanceKm(26.326, 43.975, 26.084, 43.993)).toBeGreaterThan(26);
  expect(distanceKm(26.326, 43.975, 26.084, 43.993)).toBeLessThan(28);
  expect(distanceKm(26.084, 43.993, 26.326, 43.975)).toBeCloseTo(distanceKm(26.326, 43.975, 26.084, 43.993), 9);
});

test('a usable location has both numbers in range', () => {
  expect(isLatLng(26.3, 43.9)).toBe(true);
  expect(isLatLng(-90, 180)).toBe(true);
  expect(isLatLng(91, 43.9)).toBe(false);
  expect(isLatLng(26.3, -181)).toBe(false);
  expect(isLatLng(Number.NaN, 43.9)).toBe(false);
  expect(isLatLng(null, 43.9)).toBe(false);
  expect(isLatLng(undefined, undefined)).toBe(false);
});
